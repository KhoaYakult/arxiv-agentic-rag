"""
app/ingestion/pipeline.py
==========================
Nap 1 bai bao thanh nhieu BUOC ngan, vi 2 gioi han mien phi dung nhau: Gemini nhan khoang 100
doan/phut, Vercel cat moi lan chay o 300 s. Moi buoc chay vai giay roi tra ve viec tiep theo;
ai goi lo viec cho: hang doi (app/worker.py) khi chay tren Vercel, vong lap run_inline() tren may.

    buoc 0      doc PDF -> cat doan -> luu doan CHUA co vector
    buoc 1..n   lay 100 doan chua co vector -> goi Gemini -> luu
    buoc cuoi   het doan thieu vector -> 'ready'

Khong co bang tien do rieng: doan chua co vector chinh la viec con lai. Nho vay buoc nao hong thi
chay lai dung buoc do, va 1 tin bi giao 2 lan cung khong ghi trung.
"""

import asyncio
import os
import tempfile
from dataclasses import asdict, dataclass, replace
from pathlib import Path

from app.config import settings
from app.indexing.embeddings import get_embedding_provider
from app.observability import capture_error, flush, paper_ref

BATCH = 100       # Gemini free tier: toi da 100 doan moi phut
COOLDOWN_SEC = 61

# Chi dung khi chay tren may: 2 bai nap cung luc se vuot han muc Gemini va ton gap doi RAM luc doc PDF.
_inline_lock = asyncio.Lock()


class IngestFailed(Exception):
    """Loi ma thu lai cung vay (PDF hong, PDF chi co anh quet): bo cuoc ngay."""


@dataclass(frozen=True)
class Job:
    """Mot buoc can lam. event_id = dong usage_events giu luot them bai cua nguoi dung."""

    paper_id: str
    event_id: int
    step: int = 0
    has_pdf: bool = False   # PDF da nam tren Supabase Storage (khong thi chi co ban tren may)
    delay: float = 0        # cho bao lau roi moi lam

    def payload(self) -> dict:
        data = asdict(self)
        del data["delay"]
        return data

    @classmethod
    def from_payload(cls, data: dict) -> "Job":
        return cls(**data)


async def run_step(job: Job) -> Job | None:
    """Lam 1 buoc. Tra ve buoc ke tiep, hoac None khi khong con gi de lam. Loi thi raise."""
    from app.storage import quota, repository

    if not await quota.is_running(job.event_id):
        return None  # viec nay da xong hoac da bi huy: tin giao lai lan nua
    if await repository.get_paper(job.paper_id) is None:
        await quota.finish(job.event_id, ok=False)  # bai bi xoa giua chung
        return None

    if job.step == 0:
        await _parse(job)
        return replace(job, step=1, delay=0)

    pending = await repository.chunks_without_embedding(job.paper_id, BATCH)
    if pending:
        vectors = await asyncio.to_thread(get_embedding_provider().embed_documents, [text for _, text in pending])
        await repository.set_embeddings([chunk_pk for chunk_pk, _ in pending], vectors)

    total, done = await repository.index_progress(job.paper_id)
    if done < total:
        return replace(job, step=job.step + 1, delay=COOLDOWN_SEC)
    await repository.mark_ready(job.paper_id, total, job.has_pdf)
    try:
        await quota.finish(job.event_id, ok=True)
    except Exception as e:
        # Bai da xong: loi ghi so luot khong duoc bien bai 'ready' thanh 'failed'
        capture_error(e, "ingest_bookkeeping", paper_id=paper_ref(job.paper_id))
        await flush()
    return None


async def _parse(job: Job) -> None:
    """Doc PDF, luu section + doan (chua co vector). Da co doan roi thi thoi: doc lai se xoa mat vector da lam."""
    from app.ingestion.chunker import process_paper_ingestion
    from app.storage import pdf_store, repository

    total, _ = await repository.index_progress(job.paper_id)
    if total:
        return
    with tempfile.TemporaryDirectory() as tmp:
        if job.has_pdf:
            path = Path(tmp) / "paper.pdf"
            path.write_bytes(await pdf_store.download_pdf(job.paper_id))
        else:
            path = settings.data_dir / f"{job.paper_id}.pdf"
        try:
            sections, chunks = await asyncio.to_thread(process_paper_ingestion, path, paper_id=job.paper_id)
        except Exception as e:
            raise IngestFailed("Khong doc duoc PDF.") from e
    if not chunks:
        raise IngestFailed("PDF khong co chu (co the la ban quet).")
    pks = await repository.insert_sections(job.paper_id, sections)
    await repository.insert_chunks(job.paper_id, chunks, None, pks)
    await repository.set_paper_status(job.paper_id, "processing", num_chunks=len(chunks))


def uses_queue() -> bool:
    return bool(os.environ.get("VERCEL"))


async def enqueue(job: Job) -> None:
    """Bo 1 buoc vao hang doi. Khoa chong trung: buoc nay da gui roi thi gui lai cung chi tinh 1 lan."""
    from vercel.queue import send

    await send("ingest", job.payload(), delay=job.delay, idempotency_key=f"{job.event_id}-{job.step}")


async def run_inline(job: Job | None) -> None:
    """Chay het cac buoc ngay trong tien trinh nay (tren may, khong co hang doi). Khong thu lai."""
    async with _inline_lock:
        while job:
            await asyncio.sleep(job.delay)
            try:
                job = await run_step(job)
            except Exception as e:
                await give_up(job, e)
                return


async def give_up(job: Job, exc: BaseException) -> None:
    """Bo cuoc: danh dau 'failed', tra lai luot, bao Sentry. KHONG BAO GIO raise."""
    from app.storage import quota, repository

    ref = paper_ref(job.paper_id)
    print(f"[ERROR] Nap bai that bai o buoc {job.step}: {type(exc).__name__}", flush=True)
    for write in (
        lambda: repository.set_paper_status(job.paper_id, "failed"),
        lambda: quota.finish(job.event_id, ok=False),
    ):
        try:
            await write()
        except Exception as e:
            # Khong ghi duoc 'failed' thi GET status tu danh dau sau STUCK_JOB_AFTER
            capture_error(e, "ingest_bookkeeping", paper_id=ref)
    capture_error(exc, "ingest", paper_id=ref, step=job.step)
    await flush()
