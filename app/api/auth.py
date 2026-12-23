"""
app/api/auth.py
================
Xac thuc API key don gian cho ban deploy cong khai (chua co tai khoan nguoi dung).
Phase 2.6: them current_user - kiem JWT Supabase bang JWKS.

Cach dung: routes.py gan `require_api_key` lam dependency cho router "protected".
Neu settings.app_api_key rong (dev local) -> khong kiem tra gi. Neu co gia tri ->
moi request vao route protected phai gui header `X-API-Key` bang dung gia tri do,
neu khong tra 401. /health va /health/db KHONG qua dependency nay (load-balancer
va Vercel cron can goi duoc ma khong co key).
"""

import asyncio
import hmac
from dataclasses import dataclass

import jwt  # PyJWT
from fastapi import Header, HTTPException, status

from app.config import settings
from app.observability import capture_error, capture_event, flush
from app.storage import accounts


async def require_api_key(
    x_api_key: str | None = Header(default=None, alias="X-API-Key"),
) -> None:
    """FastAPI dependency: 401 neu app_api_key duoc bat ma header X-API-Key sai/thieu."""
    expected = settings.app_api_key
    if not expected:
        return

    # compare_digest chong timing attack; encode ra bytes vi no nem TypeError
    # neu so sanh str co ky tu non-ASCII.
    supplied = (x_api_key or "").encode("utf-8")
    if not hmac.compare_digest(supplied, expected.encode("utf-8")):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Thieu hoac sai header X-API-Key.",
            headers={"WWW-Authenticate": "ApiKey"},
        )


@dataclass(frozen=True)
class CurrentUser:
    id: str
    email: str
    name: str | None
    avatar_url: str | None
    is_admin: bool


_jwk_client: "jwt.PyJWKClient | None" = None


def _jwks_client() -> "jwt.PyJWKClient":
    """JWKS cua Supabase (khoa CONG KHAI, cache 10 phut). Can project dung khoa ky bat doi xung."""
    global _jwk_client
    if _jwk_client is None:
        base = settings.supabase_url.rstrip("/")
        _jwk_client = jwt.PyJWKClient(f"{base}/auth/v1/.well-known/jwks.json", cache_jwk_set=True, lifespan=600)
    return _jwk_client


def _error(status_code: int, code: str, message: str) -> HTTPException:
    headers = {"WWW-Authenticate": "Bearer"} if status_code == 401 else None
    return HTTPException(status_code=status_code, detail={"code": code, "message": message}, headers=headers)


def _invalid_token() -> HTTPException:
    return _error(401, "invalid_token", "Phien dang nhap khong hop le hoac da het han.")


def verify_supabase_jwt(token: str) -> dict:
    """Kiem chu ky + exp/aud/iss + provider cua JWT Supabase. Loi mang -> 503; token sai -> 401.

    Chi nhan dang nhap Google (app_metadata.provider == 'google'): khong tin email cua tai khoan
    dang ky kieu khac (email/anonymous) vi quyen admin xet theo email. Log [WARN] (khong in noi
    dung token) khi JWKS hong/khong co khoa de nguoi van hanh thay nguyen nhan 401 hang loat.
    """
    if not settings.supabase_url:
        capture_event("auth_no_supabase_url", level="error", every=600)
        raise _error(503, "backend_down", "Server chua cau hinh SUPABASE_URL.")
    base = settings.supabase_url.rstrip("/")
    try:
        key = _jwks_client().get_signing_key_from_jwt(token).key
        claims = jwt.decode(
            token, key, algorithms=["ES256", "RS256"], audience="authenticated",
            issuer=f"{base}/auth/v1", options={"require": ["exp", "sub", "aud", "iss"]},
            leeway=30,  # lech dong ho nho giua Supabase va server khong gay 401
        )
    except jwt.PyJWKClientConnectionError as e:
        capture_error(e, "jwks_unreachable", every=600)
        raise _error(503, "backend_down", "Khong lay duoc khoa kiem ve cua Supabase.")
    except (jwt.PyJWKClientError, jwt.PyJWKSetError) as e:
        # Vd "Unable to find a signing key": project dung khoa HS256 cu / Ed25519 / JWKS rong
        print(f"[WARN] JWKS khong dung duoc ({type(e).__name__}): {e}", flush=True)
        capture_error(e, "jwks", every=600)
        raise _invalid_token()
    except jwt.PyJWTError as e:
        if isinstance(e, jwt.InvalidAlgorithmError | jwt.InvalidIssuerError | jwt.InvalidAudienceError):
            print(f"[WARN] Token bi tu choi ({type(e).__name__})", flush=True)
        raise _invalid_token()
    meta = claims.get("app_metadata")
    if not isinstance(meta, dict) or meta.get("provider") != "google":
        raise _invalid_token()
    return claims


async def current_user(authorization: str | None = Header(default=None)) -> CurrentUser:
    """FastAPI dependency: kiem ve -> tao/cap nhat users -> chan tai khoan bi khoa / nguoi moi khi dong dang ky."""
    if not authorization or not authorization.lower().startswith("bearer "):
        raise _error(401, "invalid_token", "Thieu ve dang nhap.")
    # Lan dau (hoac khi xoay khoa) co the mo ket noi JWKS -> chay trong thread, khong chan event loop
    try:
        claims = await asyncio.to_thread(verify_supabase_jwt, authorization[7:].strip())
    except HTTPException as e:
        # verify_supabase_jwt chay trong thread nen khong flush duoc o do; co bao loi: 503 va 401 do JWKS.
        jwks_401 = e.status_code == 401 and isinstance(e.__context__, jwt.PyJWKClientError | jwt.PyJWKSetError)
        if e.status_code == 503 or jwks_401:
            await flush()
        raise
    meta = claims.get("user_metadata") or {}
    email = (claims.get("email") or "").strip()
    row = await accounts.touch_user(
        claims["sub"], email,
        meta.get("full_name") or meta.get("name"),
        meta.get("avatar_url") or meta.get("picture"),
        allow_create=settings.allow_new_users,
    )
    if row is None:
        raise _error(403, "signups_closed", "Tam ngung nhan tai khoan moi.")
    if row.blocked:
        raise _error(403, "blocked", "Tai khoan dang bi khoa.")
    return CurrentUser(
        id=row.id, email=row.email, name=row.name, avatar_url=row.avatar_url,
        is_admin=email.lower() in settings.admin_email_set,
    )
