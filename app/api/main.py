"""
app/api/main.py
================
Diem khoi dong chinh cua FastAPI server.

Chuc nang:
  - Tao FastAPI app voi metadata (title, description, version).
  - Cau hinh CORS cho client trinh duyet goi thang API (neu co).
  - Dang ky router chua cac endpoint.
  - Cung cap tai lieu Swagger UI tai /docs va ReDoc tai /redoc.

Cach chay server:
    uvicorn app.api.main:app --reload --port 8000

Sau khi chay, mo trinh duyet va truy cap:
    http://localhost:8000/docs   → Swagger UI (test API truc tiep)
    http://localhost:8000/redoc  → ReDoc (tai lieu dep hon)
"""

import os
import sys
from pathlib import Path

# Them thu muc goc du an vao sys.path de cac import tuong doi hoat dong
BASE_DIR = Path(__file__).resolve().parent.parent.parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import router
from app.config import settings
from app.observability import call_reporting, init_sentry

# ──────────────────────────────────────────────────────────────────────────────
# LIFESPAN — dong connection pool Postgres luc app shutdown
# get_pool() trong app/storage/repository.py la lazy singleton (tao 1 lan,
# tai su dung xuyen suot vong doi process) - khong co lifespan thi pool
# khong bao gio duoc dong tuong minh khi Uvicorn/Railway tat process.
# Tren Vercel phan cleanup sau `yield` chi duoc toi da 500 ms sau SIGTERM - dong
# pool la thao tac nhanh nen van vua; ket noi con sot se bi Postgres tu dong.
# ──────────────────────────────────────────────────────────────────────────────

@asynccontextmanager
async def lifespan(app: FastAPI):
    yield
    from app.agent.rag_graph import close_checkpointer
    from app.storage import repository

    await close_checkpointer()
    await repository.close_pool()


# ──────────────────────────────────────────────────────────────────────────────
# KHOI TAO FASTAPI APP
# ──────────────────────────────────────────────────────────────────────────────

def docs_kwargs(env) -> dict:
    """Tai lieu API (/docs, /redoc, /openapi.json) khong mo cong khai tren production:
    tat khi co bien moi truong VERCEL (khac rong), bat o may de dev."""
    off = bool(env.get("VERCEL"))
    return {
        "docs_url": None if off else "/docs",
        "redoc_url": None if off else "/redoc",
        "openapi_url": None if off else "/openapi.json",
    }


class ReportingFastAPI(FastAPI):
    """FastAPI co them lop ngoai cung gui not bao loi khi request nem loi (xem call_reporting).
    Ghi de __call__ thay vi add_middleware: middleware nam BEN TRONG lop bat loi cua Sentry."""

    async def __call__(self, scope, receive, send) -> None:
        await call_reporting(super().__call__, scope, receive, send)


# Sentry phai khoi dong TRUOC khi tao app (SDK bat cac tich hop FastAPI luc do)
init_sentry()

app = ReportingFastAPI(
    title="ArXiv Agentic RAG API",
    lifespan=lifespan,
    description=(
        "API Backend cho he thong Agentic RAG tren bai bao ArXiv.\n\n"
        "## Tinh nang\n"
        "- **Upload** file PDF bai bao khoa hoc\n"
        "- **Hoi** Agent ve noi dung bai bao (co nho lich su hoi thoai)\n"
        "- **Xem** danh sach bai bao da duoc index\n\n"
        "## Cong nghe\n"
        "- LangGraph (Corrective RAG Agent)\n"
        "- Postgres/pgvector + Postgres FTS (Hybrid Retrieval)\n"
        "- Cohere Rerank API\n"
        "- Groq Cloud LLM (tu dong chon model)\n"
        "- Gemini Embedding API (Embeddings)\n"
    ),
    version="1.0.0",
    **docs_kwargs(os.environ),
)


# ──────────────────────────────────────────────────────────────────────────────
# CAU HINH CORS
# Danh sach origin lay tu settings.allowed_origins (env ALLOWED_ORIGINS, phan tach
# bang dau phay) - mac dinh rong: web UI (web/) goi API tu server Next.js nen
# khong can CORS. Chi them origin khi co client trinh duyet goi thang API,
# KHONG dung "*".
# allow_credentials=False: API xac thuc bang header X-API-Key, khong dung cookie,
# nen khong can credentials (va "*" + credentials la to hop khong an toan).
# ──────────────────────────────────────────────────────────────────────────────

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins_list,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ──────────────────────────────────────────────────────────────────────────────
# DANG KY ROUTER
# ──────────────────────────────────────────────────────────────────────────────

# Tat ca endpoint duoc dinh nghia trong routes.py
# deu co prefix /api/v1 (vi du: /api/v1/health, /api/v1/ask)
app.include_router(router, prefix="/api/v1")


# ──────────────────────────────────────────────────────────────────────────────
# REDIRECT GOC / VE DOCS
# ──────────────────────────────────────────────────────────────────────────────

from fastapi.responses import RedirectResponse


@app.get("/", include_in_schema=False)
def root():
    """Chuyen huong trang chu sang Swagger UI (tren Vercel docs tat -> khong redirect)."""
    if app.docs_url is None:
        return {"status": "ok"}
    return RedirectResponse(url="/docs")


# ──────────────────────────────────────────────────────────────────────────────
# CHAY TRUC TIEP (python app/api/main.py)
# ──────────────────────────────────────────────────────────────────────────────

if __name__ == "__main__":
    import uvicorn

    print("=" * 60, flush=True)
    print("[SERVER] Khoi dong ArXiv Agentic RAG API...", flush=True)
    print("[SERVER] Swagger UI : http://localhost:8000/docs", flush=True)
    print("[SERVER] ReDoc      : http://localhost:8000/redoc", flush=True)
    print("=" * 60, flush=True)

    uvicorn.run(
        "app.api.main:app",
        host="0.0.0.0",
        port=8000,
        reload=True,         # Tu dong reload khi sua code
        reload_dirs=[str(BASE_DIR / "app")],
        log_level="info",
    )
