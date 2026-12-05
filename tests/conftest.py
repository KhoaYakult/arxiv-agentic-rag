"""
Chot an toan cho unit test (moi test NGOAI tests/integration/): khong bao gio cham DB that.

Neu 1 unit test quen mock repository, no se doc DATABASE_URL trong .env (Supabase that) va
co the ghi/xoa du lieu that. Fixture nay ep database_url ve dia chi khong ket noi duoc
(cong 1) va bo pool dang cache, nen test quen mock se loi ngay thay vi am tham dung DB that.
Integration test (tests/integration/) tu dat TEST_DATABASE_URL trong conftest rieng.
"""

import pytest

from app.config import settings
from app.storage import repository

UNROUTABLE_DB_URL = "postgresql://guard:guard@127.0.0.1:1/guard"


@pytest.fixture(autouse=True)
def _never_touch_real_database(request, monkeypatch):
    if "tests/integration" in str(request.node.fspath).replace("\\", "/"):
        return
    monkeypatch.setattr(settings, "database_url", UNROUTABLE_DB_URL)
    monkeypatch.setattr(repository, "_pool", None)
