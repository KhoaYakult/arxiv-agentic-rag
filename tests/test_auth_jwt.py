"""Test kiem ve JWT Supabase (app/api/auth.py) - khoa ky sinh trong test, JWKS gia, khong mang."""

import time
from types import SimpleNamespace
from typing import Annotated

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient

from app.api import auth
from app.config import settings
from app.storage.accounts import UserRow

SUPA = "https://proj.supabase.co"
PRIV = ec.generate_private_key(ec.SECP256R1())
OTHER = ec.generate_private_key(ec.SECP256R1())


def token(key=PRIV, algorithm="ES256", drop=(), **over):
    now = int(time.time())
    claims = {
        "sub": "11111111-1111-1111-1111-111111111111", "email": "a@x.com", "aud": "authenticated",
        "iss": f"{SUPA}/auth/v1", "exp": now + 600, "iat": now,
        "app_metadata": {"provider": "google"},
        "user_metadata": {"full_name": "A", "avatar_url": "http://img"},
    }
    claims.update(over)
    for k in drop:
        claims.pop(k, None)
    return jwt.encode(claims, key, algorithm=algorithm, headers={"kid": "k1"})


@pytest.fixture(autouse=True)
def _setup(monkeypatch):
    monkeypatch.setattr(settings, "supabase_url", SUPA)
    monkeypatch.setattr(settings, "admin_emails", "boss@x.com")
    monkeypatch.setattr(settings, "allow_new_users", True)
    monkeypatch.setattr(auth, "_jwks_client", lambda: SimpleNamespace(
        get_signing_key_from_jwt=lambda t: SimpleNamespace(key=PRIV.public_key())))
    calls = []

    async def fake_touch(uid, email, name, avatar, *, allow_create):
        calls.append(allow_create)
        if not allow_create and email == "new@x.com":
            return None
        return UserRow(id=uid, email=email, name=name, avatar_url=avatar, blocked=email == "blocked@x.com")

    monkeypatch.setattr("app.storage.accounts.touch_user", fake_touch)
    return calls


def client():
    app = FastAPI()

    @app.get("/me")
    def me(user: Annotated[auth.CurrentUser, Depends(auth.current_user)]):
        return {"id": user.id, "email": user.email, "admin": user.is_admin, "name": user.name}

    return TestClient(app)


def call(tok=None, header=None):
    h = {"Authorization": header} if header else ({"Authorization": f"Bearer {tok}"} if tok else {})
    return client().get("/me", headers=h)


def test_valid_token_ok():
    r = call(token())
    assert r.status_code == 200
    assert r.json() == {"id": "11111111-1111-1111-1111-111111111111", "email": "a@x.com", "admin": False, "name": "A"}


def test_admin_by_email_case_insensitive():
    assert call(token(email="Boss@X.com")).json()["admin"] is True


@pytest.mark.parametrize("bad", [
    {"exp": int(time.time()) - 120},  # leeway 30 s nen -10 s van hop le
    {"aud": "anon"},
    {"iss": "https://other.supabase.co/auth/v1"},
])
def test_bad_claims_401(bad):
    r = call(token(**bad))
    assert r.status_code == 401 and r.json()["detail"]["code"] == "invalid_token"


def test_wrong_signature_401():
    r = call(token(key=OTHER))
    assert r.status_code == 401 and r.json()["detail"]["code"] == "invalid_token"


def test_missing_or_malformed_header_401():
    assert call().status_code == 401
    assert call(header="Token abc").status_code == 401


def test_blocked_user_403():
    r = call(token(email="blocked@x.com"))
    assert r.status_code == 403 and r.json()["detail"]["code"] == "blocked"


def test_signups_closed_403_for_new_user(monkeypatch, _setup):
    monkeypatch.setattr(settings, "allow_new_users", False)
    r = call(token(email="new@x.com"))
    assert r.status_code == 403 and r.json()["detail"]["code"] == "signups_closed"
    assert _setup[-1] is False


def test_jwks_unreachable_is_503(monkeypatch):
    def boom(_t):
        raise jwt.PyJWKClientConnectionError("down")

    monkeypatch.setattr(auth, "_jwks_client", lambda: SimpleNamespace(get_signing_key_from_jwt=boom))
    r = call(token())
    assert r.status_code == 503 and r.json()["detail"]["code"] == "backend_down"


def _is_401(r):
    return r.status_code == 401 and r.json()["detail"]["code"] == "invalid_token"


@pytest.mark.parametrize("meta", [{"provider": "email"}, {"provider": "anonymous"}, {}, "google", None])
def test_non_google_provider_401(meta):
    assert _is_401(call(token(app_metadata=meta)))


def test_missing_app_metadata_401():
    assert _is_401(call(token(drop=("app_metadata",))))


def test_hs256_token_401():
    assert _is_401(call(token(key="any-shared-secret-of-sufficient-length-0123456789", algorithm="HS256")))


def test_alg_none_token_401():
    assert _is_401(call(token(key=None, algorithm="none")))


@pytest.mark.parametrize("claim", ["exp", "sub"])
def test_missing_required_claim_401(claim):
    assert _is_401(call(token(drop=(claim,))))


def test_small_clock_skew_is_accepted():
    # Supabase chay truoc dong ho server <= 30 s: iat/nbf trong tuong lai gan van hop le
    now = int(time.time())
    assert call(token(iat=now + 20, nbf=now + 20)).status_code == 200


def test_big_clock_skew_still_rejected():
    assert _is_401(call(token(iat=int(time.time()) + 300)))


@pytest.mark.parametrize("exc", [jwt.PyJWKClientError("Unable to find a signing key"), jwt.PyJWKSetError("empty")])
def test_jwks_without_usable_key_logs_warn_and_401(monkeypatch, capsys, exc):
    def boom(_t):
        raise exc

    monkeypatch.setattr(auth, "_jwks_client", lambda: SimpleNamespace(get_signing_key_from_jwt=boom))
    tok = token()
    r = call(tok)
    out = capsys.readouterr().out
    assert _is_401(r)
    assert "[WARN]" in out and tok not in out
