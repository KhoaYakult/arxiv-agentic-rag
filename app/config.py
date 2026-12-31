"""
app/config.py
==============
Quản lý cấu hình toàn bộ hệ thống và cache/database lưu trữ trên ổ D.
"""

import contextlib
import os
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

# Đường dẫn thư mục gốc dự án: D:\Project\arxiv-agentic-rag
BASE_DIR = Path(__file__).resolve().parent.parent

# Tren Vercel (env VERCEL=1) filesystem cua function la read-only, chi /tmp ghi duoc
# (va /tmp chi song trong vong doi 1 instance) - nen data/cache chuyen sang /tmp.
IS_VERCEL = bool(os.environ.get("VERCEL"))
DEFAULT_DATA_DIR = Path("/tmp/data") if IS_VERCEL else BASE_DIR / "data"

# Thư mục cache cô lập hoàn toàn trên ổ D
CACHE_DIR = Path("/tmp/cache") if IS_VERCEL else BASE_DIR / "cache"
with contextlib.suppress(OSError):  # filesystem read-only (serverless): cache khong bat buoc
    CACHE_DIR.mkdir(parents=True, exist_ok=True)

# Ghi đè biến môi trường hệ thống để HuggingFace và Ollama không lưu vào ổ C (C:\Users\HP\...)
os.environ["HF_HOME"] = str(CACHE_DIR / "huggingface")
os.environ["OLLAMA_MODELS"] = str(CACHE_DIR / "ollama")

# Tắt cảnh báo symlinks trên Windows (không cần Developer Mode / Admin)
os.environ["HF_HUB_DISABLE_SYMLINKS_WARNING"] = "1"

class Settings(BaseSettings):
    """Cấu hình ứng dụng với Pydantic BaseSettings"""

    # ── ĐƯỜNG DẪN ──
    base_dir: Path = BASE_DIR                          # Thư mục gốc dự án
    data_dir: Path = DEFAULT_DATA_DIR                  # Thư mục lưu file bài báo PDF (env DATA_DIR ghi de)

    # ── CẤU HÌNH EMBEDDING & LLM ──
    ollama_llm_model: str = "qwen2.5:1.5b"
    groq_model_name: str = "llama3-70b-8192"
    # gemini-2.0-flash da bi Google tat 2026-06-01; 2.5-flash-lite tra 404 voi key moi -> dung 3.5-flash-lite (da goi thuc te OK 2026-10-24)
    gemini_model_name: str = "gemini-3.5-flash-lite"
    # Model rieng cho grade_node (env GRADER_MODEL; de trong = dung get_llm() nhu buoc generate).
    # A/B 2026-11-16 tren 36 cau (eval/results/2026-11-16_grader-ab.md): qwen3.8-27b tat suy luan
    # cham oan 1/21 (gpt-oss-120b 3/21), lot 0/15, 2 token ra, 1,3 s; quota Groq tinh rieng tung model.
    grader_model: str = "qwen/qwen3.8-27b"
    # Model Groq dich cau hoi tieng Viet sang tieng Anh CHO NHANH TU KHOA (env TRANSLATE_MODEL;
    # de trong = tat dich). Eval 2026-11-16 (eval/results/2026-11-16_crosslingual.md, 21 cap cau):
    # Hit@5 cau tieng Viet 0.810 -> 0.857 (tieng Anh 0.905); qwen dich tot ngang nguoi dich.
    translate_model: str = "qwen/qwen3.8-27b"


    # ── CẤU HÌNH CHUNKING ──
    chunk_size: int = 800    # Kích thước tối đa mỗi chunk tính theo ký tự (characters)
    chunk_overlap: int = 150 # Số ký tự gối đầu (overlap) giữa 2 chunk liên tiếp

    # ── API KEYS ──
    cohere_api_key: str = ""
    # Model Cohere Rerank (env COHERE_RERANK_MODEL ghi de). "rerank-v3.5" la ban da ngon ngu
    # (co tieng Viet); "rerank-english-v3.0" chi tot cho tieng Anh. Eval 2026-10-24:
    # Hit@5 0.905 vs 0.619, tieng Viet 0.833 vs 0.333 - xem eval/results/.
    cohere_rerank_model: str = "rerank-v3.5"
    # Du phong khi Cohere loi hoac het luot (app/indexing/reranker.py). Rong = khong co bac nay.
    jina_api_key: str = ""
    jina_rerank_model: str = "jina-reranker-v3.5"
    # False = nem loi thay vi doi ben. Chi dung khi chay eval.
    rerank_fallback: bool = True
    gemini_api_key: str = ""
    groq_api_key: str = ""
    hf_token: str = ""

    # ── PHASE 2: SUPABASE POSTGRES (app/storage/repository.py) ──
    # Connection string dang: postgresql://postgres:[PASSWORD]@...supabase.co:5432/postgres
    # Lay tu Supabase: Project -> Connect -> URI. Rong = repository.py chua dung duoc.
    database_url: str = ""

    # ── DEPLOY CONG KHAI (Vercel) ──
    # Gioi han upload 4 MB: Vercel cat request body o 4.5 MB. File lon hon -> dung
    # POST /papers/arxiv (server tu tai PDF tu arxiv.org, khong qua body request).
    max_upload_mb: float = 4.0
    # So doan toi da cua 1 bai. Gemini mien phi cho khoang 1.000 doan/ngay CHO CA APP (ke ca cau hoi),
    # nen 1 bai khong duoc chiem gan het. 600 doan = khoang 42-60 trang dac chu, nap mat khoang 6 phut.
    # Qua nguong -> 422 paper_too_long TRUOC khi giu luot (khong ton luot).
    max_estimated_chunks: int = 600
    # Rong = khong bat auth. Co gia tri = moi route /api/v1 (tru /health, /health/db)
    # phai gui header X-API-Key bang dung gia tri nay.
    app_api_key: str = ""
    # Danh sach origin duoc phep goi API tu trinh duyet, phan tach bang dau phay.
    # Rong: web UI goi API tu server Next.js nen khong can CORS.
    allowed_origins: str = ""

    # ── SUPABASE STORAGE (luu PDF goc cho khung xem PDF cua web UI) ──
    # Thieu 1 trong 2 -> app/storage/pdf_store.py tu tat (has_pdf=false), app van chay.
    # Service role key CHI dat o API (server), tuyet doi khong dua xuong trinh duyet.
    supabase_url: str = ""
    supabase_service_role_key: str = ""
    storage_bucket: str = "papers"

    # ── PHASE 2.6: TAI KHOAN + QUOTA (xem docs spec 2026-12-04) ──
    admin_emails: str = ""            # email admin, phan tach dau phay; khong ghi vao code
    allow_new_users: bool = True      # false = tam ngung nhan tai khoan moi
    free_asks_per_day: int = 5        # muon hoi nhieu hon thi gan khoa Groq rieng
    own_key_asks_per_day: int = 0     # hoi bang khoa rieng: 0 = khong gioi han; dat so khi can siet gap
    free_ingests_per_day: int = 1
    global_asks_per_day: int = 40     # Groq free ~60-65 cau/ngay; chua 1/3 cho hoi lai + phat trien
    global_ingests_per_day: int = 5   # Gemini free 1.000 embedding/ngay

    # ── KHOA RIENG CUA NGUOI DUNG (app/user_keys.py) ──
    # 32 byte dang base64: openssl rand -base64 32. Rong = tat. Mat khoa nay thi moi nguoi phai dan lai khoa.
    byok_encryption_key: str = ""

    # ── SENTRY (bao loi production) ── rong = tat han
    sentry_dsn: str = ""

    @property
    def admin_email_set(self) -> set[str]:
        return {e.strip().lower() for e in self.admin_emails.split(",") if e.strip()}

    @property
    def allowed_origins_list(self) -> list[str]:
        return [o.strip() for o in self.allowed_origins.split(",") if o.strip()]

    model_config = SettingsConfigDict(
        env_file=str(BASE_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore"
    )


# Khởi tạo instance cấu hình dùng chung toàn ứng dụng
settings = Settings()

# Truyền HF_TOKEN vào môi trường nếu đã được cấu hình trong .env
# → tắt cảnh báo "unauthenticated requests" từ HuggingFace Hub
if settings.hf_token:
    os.environ["HF_TOKEN"] = settings.hf_token

# Tự động tạo các thư mục dữ liệu trên ổ D (bo qua neu filesystem read-only)
with contextlib.suppress(OSError):
    settings.data_dir.mkdir(parents=True, exist_ok=True)

if __name__ == "__main__":
    print("=" * 60)
    print("  XAC NHAN CAU HINH DU AN (ISOLATED ON DRIVE D)")
    print("=" * 60)
    print(f"  - Base Dir    : {settings.base_dir}")
    print(f"  - Data Dir    : {settings.data_dir}")
    print(f"  - HF Cache    : {os.environ.get('HF_HOME')}")
    print(f"  - Ollama Cache: {os.environ.get('OLLAMA_MODELS')}")
    print(f"  - HF Token    : {'Da cai dat' if settings.hf_token else 'Chua cai dat'}")
    print("=" * 60)
