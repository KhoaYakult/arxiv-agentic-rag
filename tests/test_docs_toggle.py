"""Trang tai lieu API tat tren Vercel (bien VERCEL), bat o may."""

from app.api.main import app, docs_kwargs


def test_docs_on_locally():
    assert docs_kwargs({}) == {"docs_url": "/docs", "redoc_url": "/redoc", "openapi_url": "/openapi.json"}


def test_docs_off_on_vercel():
    assert docs_kwargs({"VERCEL": "1"}) == {"docs_url": None, "redoc_url": None, "openapi_url": None}


def test_empty_vercel_value_counts_as_unset():
    assert docs_kwargs({"VERCEL": ""})["docs_url"] == "/docs"


def test_app_built_with_factory_output():
    # Test chay khong co bien VERCEL -> app o may co docs.
    import os

    expected = docs_kwargs(os.environ)
    assert app.docs_url == expected["docs_url"] and app.openapi_url == expected["openapi_url"]
