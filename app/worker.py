"""
app/worker.py
==============
Ham nhan viec tu Vercel Queues (khai bao o pyproject.toml, [[tool.vercel.subscribers]]). Vercel chay
file nay thanh 1 ham rieng, tach khoi API, va goi no moi khi co tin trong hang "ingest".

Moi tin = 1 buoc nap bai (app/ingestion/pipeline.py). Lam xong thi gui tin cho buoc sau kem gio hen.
"""

from vercel.queue import Message, RetryAfter, subscribe

from app.ingestion.pipeline import COOLDOWN_SEC, IngestFailed, Job, enqueue, give_up, run_step
from app.observability import init_sentry

TOPIC = "ingest"
MAX_TRIES = 5

init_sentry()


# max_concurrency=1: hai bai nap cung luc se vuot han muc 100 doan/phut cua Gemini.
@subscribe(topic=TOPIC, max_attempts=MAX_TRIES, max_concurrency=1)
async def ingest_step(message: Message[dict[str, object]]) -> None:
    await handle(Job.from_payload(message.payload), message.metadata.delivery_count)


async def handle(job: Job, tries: int) -> None:
    """tries = lan thu may cua buoc nay. Phai bat MOI loi: loi lot ra ngoai thi Vercel cho 5 phut moi
    goi lai (do 2026-12-26), con RetryAfter thi dung gio hen."""
    try:
        following = await run_step(job)
        if following:
            await enqueue(following)
    except IngestFailed as e:
        await give_up(job, e)
    except Exception as e:
        if tries >= MAX_TRIES:
            await give_up(job, e)
            return
        print(f"[WARN] Buoc {job.step} loi lan {tries} ({type(e).__name__}), thu lai sau {COOLDOWN_SEC} s", flush=True)
        raise RetryAfter(COOLDOWN_SEC) from None
