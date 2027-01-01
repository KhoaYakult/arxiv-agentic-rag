"""
app/api/key_routes.py
=====================
Gan / xoa khoa AI rieng cua nguoi dang dang nhap. Khong co route nao doc lai khoa.
"""

from fastapi import APIRouter, Depends, HTTPException, status

from app import user_keys
from app.api.auth import CurrentUser, current_user, require_api_key
from app.api.limits import slow_down
from app.api.schemas import OwnKeyInfo, SaveKeyRequest
from app.observability import capture_event, flush, redact_for_request

key_routes = APIRouter(prefix="/me/keys", tags=["Account"], dependencies=[Depends(require_api_key)])


def _error(status_code: int, code: str, message: str) -> HTTPException:
    return HTTPException(status_code=status_code, detail={"code": code, "message": message})


@key_routes.put("/groq", response_model=OwnKeyInfo, summary="Gan khoa Groq cua toi")
async def save_groq_key(body: SaveKeyRequest, user: CurrentUser = Depends(current_user)) -> OwnKeyInfo:
    secret = body.key.get_secret_value().strip()
    redact_for_request(secret)  # loi nao trong request nay cung khong duoc mang theo khoa
    if not user_keys.enabled():
        raise _error(status.HTTP_503_SERVICE_UNAVAILABLE, "own_key_off", "Tinh nang khoa rieng dang tat.")
    await slow_down(user, "own_key")
    try:
        await user_keys.check("groq", secret)
    except user_keys.KeyRejected:
        raise _error(status.HTTP_422_UNPROCESSABLE_CONTENT, "own_key_invalid", "Khoa Groq khong dung duoc.")
    except user_keys.KeyCheckUnavailable as e:
        capture_event("own_key_check_failed", every=600, reason=str(e))
        await flush()
        raise _error(status.HTTP_503_SERVICE_UNAVAILABLE, "own_key_check_failed", "Chua kiem duoc khoa voi Groq.")
    return OwnKeyInfo(last4=await user_keys.save(user.id, "groq", secret))


@key_routes.delete("/groq", status_code=status.HTTP_204_NO_CONTENT, summary="Xoa khoa Groq cua toi")
async def delete_groq_key(user: CurrentUser = Depends(current_user)) -> None:
    # Van xoa duoc khi tinh nang dang tat: nguoi dung luon phai rut lai duoc khoa cua ho.
    await user_keys.remove(user.id, "groq")
