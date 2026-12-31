"""
app/user_keys.py
================
Khoa AI rieng cua nguoi dung (BYOK): kiem, ma hoa, cat, lay ra.

- Ma hoa AES-256-GCM trong app. Khoa ma hoa (BYOK_ENCRYPTION_KEY) nam o Vercel, ban ma nam o
  Postgres: lo rieng database hoac rieng ban sao luu thi khong doc duoc khoa cua ai.
- Ban ma gan voi user_id + ten nha cung cap: chep dong cua nguoi nay sang nguoi khac thi giai ma hong.
- Khong co ham nao tra khoa ra ngoai API; trinh duyet chi thay 4 ky tu cuoi.
- BYOK_ENCRYPTION_KEY rong hoac sai dang -> tinh nang tat, app chay nhu cu.
"""

from __future__ import annotations

import base64
import binascii
import os
import re
from typing import Literal

import httpx
from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from app.config import settings
from app.storage import repository

Provider = Literal["groq"]

# Byte dau cua ban ma: sau nay doi cach ma hoa hoac doi khoa thi biet dong nao la kieu cu.
_VERSION = b"\x01"
_NONCE_LEN = 12
_FORMATS = {"groq": re.compile(r"gsk_[A-Za-z0-9]{20,200}")}
_CHECK_URLS = {"groq": "https://api.groq.com/openai/v1/models"}  # chi liet ke model, khong ton token
_CHECK_TIMEOUT_SEC = 10
_transport: httpx.AsyncBaseTransport | None = None  # test gan MockTransport


class KeyRejected(Exception):
    """Khoa sai dang, hoac nha cung cap noi khoa khong dung duoc."""


class KeyCheckUnavailable(Exception):
    """Chua kiem duoc khoa (nha cung cap loi hoac mat mang): bao nguoi dung thu lai."""


class KeyUnreadable(Exception):
    """Khong giai ma duoc: BYOK_ENCRYPTION_KEY da doi, hoac dong bi sua."""


def _master_key() -> bytes | None:
    try:
        raw = base64.b64decode(settings.byok_encryption_key, validate=True)
    except (binascii.Error, ValueError):
        return None
    return raw if len(raw) == 32 else None


def enabled() -> bool:
    return _master_key() is not None


def _cipher() -> AESGCM:
    key = _master_key()
    if key is None:
        raise RuntimeError("BYOK_ENCRYPTION_KEY chua cau hinh dung (can 32 byte, base64).")
    return AESGCM(key)


def _owner(user_id: str, provider: str) -> bytes:
    return f"{user_id}:{provider}".encode()


def encrypt(user_id: str, provider: Provider, secret: str) -> bytes:
    nonce = os.urandom(_NONCE_LEN)
    return _VERSION + nonce + _cipher().encrypt(nonce, secret.encode(), _owner(user_id, provider))


def decrypt(user_id: str, provider: Provider, blob: bytes) -> str:
    if blob[:1] != _VERSION:
        raise KeyUnreadable("Ban ma khong dung phien ban.")
    nonce, body = blob[1:1 + _NONCE_LEN], blob[1 + _NONCE_LEN:]
    try:
        return _cipher().decrypt(nonce, body, _owner(user_id, provider)).decode()
    except (InvalidTag, ValueError):
        raise KeyUnreadable("Khong giai ma duoc khoa.") from None


def provider_error(exc: BaseException) -> str | None:
    """Ma loi neu Groq tu choi khoa RIENG cua nguoi hoi; None = loi khac (cua app, cua Gemini...)."""
    cur: BaseException | None = exc
    for _ in range(5):
        if cur is None:
            break
        if type(cur).__module__.split(".")[0] == "groq":
            status = getattr(cur, "status_code", None)
            if status in (401, 403):
                return "own_key_invalid"
            if status == 429:
                return "own_key_busy" if "per minute" in str(cur).lower() else "own_key_quota"
        cur = cur.__cause__ or cur.__context__
    return None


async def check(provider: Provider, secret: str) -> None:
    """Dung dang chua, va nha cung cap co nhan khong. Khong dua khoa vao thong bao loi."""
    if not _FORMATS[provider].fullmatch(secret):
        raise KeyRejected("Sai dang.")
    try:
        async with httpx.AsyncClient(timeout=_CHECK_TIMEOUT_SEC, transport=_transport) as client:
            r = await client.get(_CHECK_URLS[provider], headers={"Authorization": f"Bearer {secret}"})
    except httpx.HTTPError as e:
        raise KeyCheckUnavailable(type(e).__name__) from None
    if r.status_code in (401, 403):
        raise KeyRejected("Nha cung cap tu choi.")
    if r.status_code != 200:
        raise KeyCheckUnavailable(f"HTTP {r.status_code}")


async def save(user_id: str, provider: Provider, secret: str) -> str:
    """Cat khoa (de len khoa cu neu co). Tra 4 ky tu cuoi."""
    last4 = secret[-4:]
    pool = await repository.get_pool()
    await pool.execute(
        """
        INSERT INTO user_api_keys (user_id, provider, ciphertext, last4) VALUES ($1, $2, $3, $4)
        ON CONFLICT (user_id, provider) DO UPDATE SET
            ciphertext = EXCLUDED.ciphertext, last4 = EXCLUDED.last4, created_at = now()
        """,
        user_id, provider, encrypt(user_id, provider, secret), last4,
    )
    return last4


async def load(user_id: str, provider: Provider) -> str | None:
    """Khoa that, CHI de goi nha cung cap. None = nguoi nay khong gan khoa, hoac tinh nang dang tat."""
    if not enabled():
        return None
    pool = await repository.get_pool()
    blob = await pool.fetchval(
        "SELECT ciphertext FROM user_api_keys WHERE user_id = $1 AND provider = $2", user_id, provider
    )
    return None if blob is None else decrypt(user_id, provider, blob)


async def hints(user_id: str) -> dict[str, str]:
    """{nha cung cap: 4 ky tu cuoi} cua cac khoa dang gan."""
    if not enabled():
        return {}
    pool = await repository.get_pool()
    rows = await pool.fetch("SELECT provider, last4 FROM user_api_keys WHERE user_id = $1", user_id)
    return {r["provider"]: r["last4"] for r in rows}


async def remove(user_id: str, provider: Provider) -> None:
    pool = await repository.get_pool()
    await pool.execute("DELETE FROM user_api_keys WHERE user_id = $1 AND provider = $2", user_id, provider)
