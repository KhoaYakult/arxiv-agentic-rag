"""Chot conftest.py: unit test khong the cham DB that qua .env."""

from app.config import settings
from app.storage import repository


def test_unit_tests_run_with_unroutable_database_url():
    assert settings.database_url == "postgresql://guard:guard@127.0.0.1:1/guard"
    assert repository._pool is None
