"""Test moc ngay theo gio Viet Nam (UTC+7) cua app/storage/quota.py - khong can DB."""

from datetime import UTC, datetime

from app.storage.quota import day_start, next_reset


def test_day_start_before_vn_midnight_is_previous_vn_day():
    # 16:59 UTC = 23:59 VN ngay 4/12 -> ngay bat dau 17:00 UTC ngay 3/12
    assert day_start(datetime(2026, 12, 4, 16, 59, tzinfo=UTC)) == datetime(2026, 12, 3, 17, 0, tzinfo=UTC)


def test_day_start_after_vn_midnight_is_same_vn_day():
    # 17:00 UTC = 00:00 VN ngay 5/12
    assert day_start(datetime(2026, 12, 4, 17, 0, tzinfo=UTC)) == datetime(2026, 12, 4, 17, 0, tzinfo=UTC)


def test_next_reset_is_next_vn_midnight():
    assert next_reset(datetime(2026, 12, 5, 3, 0, tzinfo=UTC)) == datetime(2026, 12, 5, 17, 0, tzinfo=UTC)
