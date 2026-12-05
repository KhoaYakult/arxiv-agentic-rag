"""
app/storage/accounts.py
=======================
Phase 2.6: nguoi dung (users), cuoc tro chuyen (threads) va tin nhan hien thi (chat_messages).
Dung chung pool asyncpg cua app/storage/repository.py.

chat_messages khac checkpoint LangGraph: checkpoint la tri nho cua LLM (cau tra loi da bo [n]),
chat_messages la ban de HIEN THI lai tren may khac (giu nguyen [n] + sources dung thu tu).
"""

from __future__ import annotations

import json
import uuid
from dataclasses import dataclass

from app.storage import repository

# Bang checkpoint cua langgraph-checkpoint-postgres (tao boi saver.setup()).
CHECKPOINT_TABLES = ("checkpoint_writes", "checkpoint_blobs", "checkpoints")

_USER_COLS = "id::text AS id, email, name, avatar_url, blocked"


@dataclass(frozen=True)
class UserRow:
    id: str
    email: str
    name: str | None
    avatar_url: str | None
    blocked: bool


def _user(row) -> UserRow | None:
    if row is None:
        return None
    return UserRow(
        id=row["id"],
        email=row["email"],
        name=row["name"],
        avatar_url=row["avatar_url"],
        blocked=row["blocked"],
    )


async def touch_user(
    user_id: str, email: str, name: str | None, avatar_url: str | None, *, allow_create: bool
) -> UserRow | None:
    """Cap nhat thong tin + last_seen_at; tao moi neu allow_create. Chua co va khong duoc tao -> None."""
    pool = await repository.get_pool()
    if allow_create:
        row = await pool.fetchrow(
            f"""
            INSERT INTO users (id, email, name, avatar_url) VALUES ($1, $2, $3, $4)
            ON CONFLICT (id) DO UPDATE SET
                email = EXCLUDED.email, name = EXCLUDED.name,
                avatar_url = EXCLUDED.avatar_url, last_seen_at = now()
            RETURNING {_USER_COLS}
            """,
            user_id, email, name, avatar_url,
        )
    else:
        row = await pool.fetchrow(
            f"""
            UPDATE users SET email = $2, name = $3, avatar_url = $4, last_seen_at = now()
            WHERE id = $1 RETURNING {_USER_COLS}
            """,
            user_id, email, name, avatar_url,
        )
    return _user(row)


async def delete_user(user_id: str) -> None:
    """Xoa user: threads/chat_messages xoa theo (CASCADE); papers.uploaded_by va usage_events.user_id
    -> NULL (luot da dung van tinh vao tran toan he thong)."""
    pool = await repository.get_pool()
    await pool.execute("DELETE FROM users WHERE id = $1", user_id)


async def create_thread(user_id: str, paper_id: str) -> str:
    thread_id = str(uuid.uuid4())
    pool = await repository.get_pool()
    await pool.execute(
        "INSERT INTO threads (thread_id, user_id, paper_id) VALUES ($1, $2, $3)",
        thread_id, user_id, paper_id,
    )
    return thread_id


async def get_thread(thread_id: str) -> dict | None:
    pool = await repository.get_pool()
    row = await pool.fetchrow(
        "SELECT thread_id, user_id::text AS user_id, paper_id FROM threads WHERE thread_id = $1", thread_id
    )
    return dict(row) if row else None


async def current_thread(user_id: str, paper_id: str) -> str | None:
    """Cuoc tro chuyen hien tai = thread moi nhat cua (user, paper)."""
    pool = await repository.get_pool()
    return await pool.fetchval(
        """
        SELECT thread_id FROM threads WHERE user_id = $1 AND paper_id = $2
        ORDER BY created_at DESC, thread_id DESC LIMIT 1
        """,
        user_id, paper_id,
    )


async def add_exchange(thread_id: str, question: str, answer: str, sources: list[dict]) -> None:
    """Ghi 1 luot hoi-dap (2 dong) trong 1 transaction."""
    pool = await repository.get_pool()
    async with pool.acquire() as conn, conn.transaction():
        await conn.execute(
            "INSERT INTO chat_messages (thread_id, role, content) VALUES ($1, 'user', $2)", thread_id, question
        )
        await conn.execute(
            "INSERT INTO chat_messages (thread_id, role, content, sources) VALUES ($1, 'assistant', $2, $3::jsonb)",
            thread_id, answer, json.dumps(sources, ensure_ascii=False),
        )


async def list_messages(thread_id: str) -> list[dict]:
    pool = await repository.get_pool()
    rows = await pool.fetch(
        "SELECT id, role, content, sources, created_at FROM chat_messages WHERE thread_id = $1 ORDER BY id",
        thread_id,
    )
    out = []
    for r in rows:
        sources = r["sources"]
        out.append({
            "id": r["id"],
            "role": r["role"],
            "content": r["content"],
            "sources": json.loads(sources) if isinstance(sources, str) else (sources or []),
            "created_at": r["created_at"],
        })
    return out


async def thread_ids_for_paper(paper_id: str) -> list[str]:
    pool = await repository.get_pool()
    return [r["thread_id"] for r in await pool.fetch("SELECT thread_id FROM threads WHERE paper_id = $1", paper_id)]


async def thread_ids_for_user(user_id: str) -> list[str]:
    pool = await repository.get_pool()
    return [r["thread_id"] for r in await pool.fetch("SELECT thread_id FROM threads WHERE user_id = $1", user_id)]


async def delete_checkpoints(thread_ids: list[str]) -> None:
    """Xoa tri nho LLM (checkpoint LangGraph) cua cac thread. Bang chua ton tai -> bo qua."""
    if not thread_ids:
        return
    pool = await repository.get_pool()
    async with pool.acquire() as conn:
        for table in CHECKPOINT_TABLES:
            if await conn.fetchval("SELECT to_regclass($1)", table) is None:
                continue
            await conn.execute(f"DELETE FROM {table} WHERE thread_id = ANY($1::text[])", thread_ids)
