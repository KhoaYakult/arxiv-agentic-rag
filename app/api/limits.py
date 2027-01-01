"""Chan gui don dap: dung chung cho routes.py va key_routes.py."""

from fastapi import HTTPException, status

from app.api.auth import CurrentUser
from app.observability import capture_event, flush
from app.storage import quota, rate_limit


async def slow_down(user: CurrentUser, bucket: rate_limit.Bucket) -> None:
    """429 rate_limited neu nguoi nay gui qua nhanh. Goi DAU TIEN trong route, truoc moi viec ton kem."""
    try:
        await rate_limit.hit(quota.person_id(user.email), bucket)
    except rate_limit.TooFast as e:
        capture_event("rate_limited", level="info", every=3600, bucket=e.bucket)
        await flush()
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail={"code": "rate_limited", "message": f"Gui qua nhanh, thu lai sau {e.retry_after} giay."},
            headers={"Retry-After": str(e.retry_after)},
        )
