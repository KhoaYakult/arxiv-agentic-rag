"""
app/storage/rate_limit.py
=========================
Chan gui don dap theo tai khoan (vai phut), khac quota.py (theo ngay).

Dem trong Postgres, khong trong RAM: Vercel chay nhieu may, moi may chi thay mot phan request.
Moi (nguoi, loai) dung dung 1 dong: het cua so thi dong do tu dem lai tu 1, nen bang khong phinh ra.
Admin cung bi dem: day la chan script chay vong lap, khong phai phan quyen.
"""

from __future__ import annotations

from typing import Literal

from app.storage import repository

Bucket = Literal["ask", "ingest", "own_key"]

# loai: (so lan, trong bao nhieu giay)
LIMITS: dict[Bucket, tuple[int, int]] = {
    "ask": (3, 60),
    "ingest": (5, 600),   # tinh ca lan bi tu choi: server da phai tai PDF ve de xem
    "own_key": (5, 600),  # moi lan thu la 1 lan goi Groq; cung chan viec do xem khoa nhat duoc con dung khong
}

# Mot cau lenh duy nhat nen 2 request cung luc khong dem sot.
_HIT_SQL = """
INSERT INTO rate_limits AS r (person, bucket, window_start, hits) VALUES ($1, $2, now(), 1)
ON CONFLICT (person, bucket) DO UPDATE SET
    hits = CASE WHEN r.window_start + $3 * interval '1 second' <= now() THEN 1 ELSE r.hits + 1 END,
    window_start = CASE WHEN r.window_start + $3 * interval '1 second' <= now() THEN now() ELSE r.window_start END
RETURNING hits, ceil(extract(epoch FROM window_start + $3 * interval '1 second' - now()))::int AS wait
"""


class TooFast(Exception):
    def __init__(self, bucket: str, retry_after: int):
        super().__init__(bucket)
        self.bucket = bucket
        self.retry_after = retry_after  # giay


async def hit(person: str, bucket: Bucket) -> None:
    """Ghi 1 lan gui. Vuot muc thi raise TooFast kem so giay phai cho."""
    limit, seconds = LIMITS[bucket]
    pool = await repository.get_pool()
    row = await pool.fetchrow(_HIT_SQL, person, bucket, seconds)
    if row["hits"] > limit:
        raise TooFast(bucket, max(1, row["wait"]))
