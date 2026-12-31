"""
app/agent/rag_graph.py - LangGraph RAG Agent (Backend Standard)
Memory: AsyncPostgresSaver - checkpoint luu trong CUNG Postgres DB voi
papers/chunks (settings.database_url), song sot qua redeploy (khac
AsyncSqliteSaver truoc do, luu tren dia ephemeral cua Railway va mat het
moi lan redeploy).

Phase 2: retrieve_node dung repository.hybrid_search() (Postgres/pgvector +
FTS) thay HybridRetriever (ChromaDB + rank_bm25) cua Phase 1. Toan bo graph
chuyen sang async vi asyncpg (thu vien Postgres) chi ho tro async - dung
asyncio.run() chap va o 1 node duy nhat se lam vo pool connection giua cac
lan goi (moi asyncio.run() tao 1 event loop moi, pool cache lai bi gan voi
loop cu da dong).
"""

import asyncio
import re
import sys
import uuid
from pathlib import Path
from typing import Annotated, TypedDict

BASE_DIR = Path(__file__).resolve().parent.parent.parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

from langchain_core.messages import AIMessage, HumanMessage
from langgraph.graph.message import add_messages

from app.config import settings

# =============================================================================
# STATE
# =============================================================================

class AgentState(TypedDict):
    # question: cau user go, KHONG bao gio bi ghi de - grade, generate va lich su chat dung no.
    # search_query: cau rewrite_node viet lai, CHI dung de tim (embed, tu khoa, rerank); "" = dung
    # question. Truoc 2026-11-18 rewrite ghi de question -> grader cham cau da bi "noi" nghia
    # (q49 "test set" -> "evaluation set") va noi "yes" voi cau bay.
    question: str
    search_query: str
    paper_id: str
    retrieved_chunks: list
    grade: str
    rewrite_count: int
    answer: str
    messages: Annotated[list, add_messages]


# 1 vong rewrite (truoc la 2). Du lieu eval 2026-11-02..17 (~170 luot hoi): vong 2 KHONG cuu
# duoc cau co dap an nao; lan duy nhat no doi grade sang "yes" la o cau bay (q49/q51/q53) ->
# tat canh bao INSUFFICIENT_CONTEXT_NOTE, q49 bia so. Bo vong 2 = bot 2 luot LLM + 1 embedding.
MAX_REWRITES = 1


def _text(response) -> str:
    """
    Lay noi dung chu cua AIMessage dang str. Gemini 3.x tra `content` la LIST cac
    block ({'type': 'text', 'text': ..., 'extras': {...}}) thay vi str, nen
    `response.content.lower()` / luu thang `content` vao answer se vo (AttributeError
    hoac AskResponse.answer khong phai str). `.text` gop cac block text lai
    (voi Groq content la str thuong thi `.text` == `.content`).
    """
    return str(response.text)


# Marker trich dan trong cau tra loi: [2], [1, 3], [2-4]. CUNG grammar voi web/lib/citations.ts
# va eval/metrics.py::citation_markers - doi 1 cho phai doi ca 3.
CITATION_MARKER_RE = re.compile(r"\[(\d{1,3}(?:\s*[,–-]\s*\d{1,3})*)\]")


def format_context(chunks: list[dict]) -> str:
    """
    Danh so [1]..[n] theo DUNG thu tu retrieved_chunks. /ask tra `sources` cung thu tu
    nay va web UI map marker [n] -> sources[n-1]; doi thu tu o 1 ben = trich dan tro
    sai doan.
    """
    blocks = []
    for i, c in enumerate(chunks, start=1):
        where = f"Section: {c.get('parent_section_name') or 'Unknown section'}"
        if c.get("page_num") is not None:
            where += f", page {c['page_num']}"
        blocks.append(f"[{i}] ({where})\n{c['text']}")
    return "\n\n---\n\n".join(blocks)


# gpt-oss (Groq) duoc train voi dinh dang trich dan "harmony" cua OpenAI: 【1】, 【1†L4-L5】
# (so doan + dong). Prompt da cam nhung model van hay viet theo thoi quen -> eval
# 2026-11-02: 6/21 cau trich dan dung doan nhung sai dinh dang, UI khong hien chip.
_HARMONY_CITATION_RE = re.compile(r"【(\d{1,3}(?:\s*[,–-]\s*\d{1,3})*)(?:†[^】\n]{0,40})?】")
# Doan code (fenced / inline) giu nguyen, giong quy tac copy cua web.
_CODE_SPAN_RE = re.compile(r"(```[\s\S]*?```|`[^`\n]*`)")


def normalize_citation_markers(text: str) -> str:
    """Doi 【n】 / 【n†...】 thanh [n] (grammar chung CITATION_MARKER_RE), bo qua code."""
    parts = _CODE_SPAN_RE.split(text)
    # split voi 1 nhom bat: phan tu chan = van ban thuong, le = code
    return "".join(p if i % 2 else _HARMONY_CITATION_RE.sub(r"[\1]", p) for i, p in enumerate(parts))


def strip_citation_markers(text: str) -> str:
    """Bo marker [n] khoi cau tra loi cu truoc khi dua vao chat history - so [n] cua luot
    truoc tro toi chunk cua luot truoc, de lai se lam LLM trich nham so o luot nay."""
    out = CITATION_MARKER_RE.sub("", text)
    # Gom khoang trang thua sau khi bo marker. Chi gom khoang trang GIUA dong (sau ky tu
    # khac whitespace) de khong pha indent cua list markdown.
    out = re.sub(r"[ \t]+([.,;:!?])", r"\1", out)
    out = re.sub(r"(?<=\S)[ \t]{2,}", " ", out)
    return re.sub(r"[ \t]+$", "", out, flags=re.MULTILINE)
FIRST_STAGE_K = 20
EMBED_TIMEOUT_SEC = 30  # embed 1 cau hoi binh thuong < 1 s  # so ung vien lay tu hybrid_search truoc khi rerank con 5


# =============================================================================
# NODES
# =============================================================================

def format_grade_context(chunks: list[dict]) -> str:
    """
    Context cho grade_node: DAY DU text moi chunk. Truoc day cat c['text'][:400] trong khi
    chunk ~800 ky tu -> evidence o nua sau bi giau, grader cham "no" oan 7/21 cau co dap an
    (chan doan 2026-11-06; xem day du thi con 2/21, 3 cau khong co dap an van "no").
    """
    return "\n\n---\n\n".join(
        f"[Chunk {i+1}] Section: {c['parent_section_name']}\n{c['text']}"
        for i, c in enumerate(chunks)
    )


# Chu cai co dau chi tieng Viet dung (tieng Anh gan nhu khong co). Can >= 2 ky tu de
# "naïve", "café" trong cau tieng Anh khong bi nham.
_VI_CHARS_RE = re.compile(
    r"[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]"
)


def is_vietnamese(text: str) -> bool:
    return len(_VI_CHARS_RE.findall(text.lower())) >= 2


async def sparse_query_for(question: str) -> str | None:
    """
    Cau dung cho nhanh tu khoa: cau hoi tieng Viet -> ban dich tieng Anh (full-text search tren
    bai bao tieng Anh khong khop duoc tu tieng Viet). None = dung cau goc (cau tieng Anh, tat
    dich, hoac dich loi). Dich loi CHI lam mat phan cai thien, khong duoc lam hong /ask.
    """
    from langchain_core.prompts import ChatPromptTemplate

    from app.llm.llm_factory import get_translator_llm
    from app.llm.prompt_templates import TRANSLATE_QUERY_TEMPLATE

    if not is_vietnamese(question):
        return None
    llm = get_translator_llm()
    if llm is None:
        return None
    try:
        response = await (ChatPromptTemplate.from_template(TRANSLATE_QUERY_TEMPLATE) | llm).ainvoke(
            {"question": question}
        )
    except Exception as e:  # dich la tuy chon: retrieval van chay voi cau goc
        print(f"[WARN] Dich cau hoi cho nhanh tu khoa that bai, dung cau goc: {type(e).__name__}", flush=True)
        return None
    translated = _text(response).strip()
    return translated or None


def search_query_of(state: AgentState) -> str:
    """Cau dung de tim: cau da rewrite neu co, khong thi cau user go."""
    return state.get("search_query") or state["question"]


async def retrieve_node(state: AgentState) -> dict:
    """Tim Top-5 chunks: repository.hybrid_search() (pgvector + FTS) -> rerank."""
    from app.indexing.embeddings import get_embedding_provider
    from app.indexing.reranker import get_reranker
    from app.storage import repository

    query = search_query_of(state)
    print("\n[NODE] retrieve", flush=True)

    provider = get_embedding_provider()
    # embed_query la ham SYNC (goi HTTP Gemini, co the retry/sleep) - chay trong
    # thread rieng de khong dong bang event loop cua ca server.
    # Embed (Gemini) va dich cho nhanh tu khoa (Groq) doc lap nhau -> chay song song.
    # wait_for: client embedding khong dam bao co timeout -> ket noi chet lang khong duoc lam treo /ask.
    query_embedding, sparse_query = await asyncio.gather(
        asyncio.wait_for(asyncio.to_thread(provider.embed_query, query), EMBED_TIMEOUT_SEC),
        sparse_query_for(query),
    )
    if sparse_query:
        print("[NODE] retrieve -- co ban dich EN cho tu khoa", flush=True)

    candidates = await repository.hybrid_search(
        paper_id=state["paper_id"],
        query_text=query,
        query_embedding=query_embedding,
        top_k=FIRST_STAGE_K,
        sparse_query_text=sparse_query,
    )

    # rerank cung SYNC (Cohere HTTP hoac CrossEncoder.predict tren CPU) -> to_thread.
    # get_reranker() la singleton: khong tao lai manager/client moi lan retrieve.
    chunks = await asyncio.to_thread(
        get_reranker().rerank, query, candidates, 5
    )

    print(f"[NODE] retrieve -- Tim duoc {len(chunks)} chunks.", flush=True)
    return {"retrieved_chunks": chunks}


def parse_grade(text: str) -> str:
    """
    "yes" chi khi cau tra loi BAT DAU bang yes (bo dau nhay/markdown o dau). Truoc day kiem
    `"yes" in text` nen "No, not yes" bi hieu thanh yes.
    """
    return "yes" if text.strip().lower().lstrip("\"'*` ").startswith("yes") else "no"


async def grade_node(state: AgentState) -> dict:
    """LLM cham diem context co du de tra loi khong."""
    from langchain_core.prompts import ChatPromptTemplate

    from app.llm.llm_factory import get_grader_llm
    from app.llm.prompt_templates import GRADE_DOCS_TEMPLATE

    print(f"[NODE] grade -- {len(state['retrieved_chunks'])} chunks...", flush=True)
    context = format_grade_context(state["retrieved_chunks"])
    chain = ChatPromptTemplate.from_template(GRADE_DOCS_TEMPLATE) | get_grader_llm()
    response = await chain.ainvoke({"context": context, "question": state["question"]})
    grade = parse_grade(_text(response))
    print(f"[NODE] grade -- {grade.upper()} (rewrite={state['rewrite_count']})", flush=True)
    return {"grade": grade}


async def rewrite_node(state: AgentState) -> dict:
    """Viet lai cau hoi ro rang hon."""
    from langchain_core.prompts import ChatPromptTemplate

    from app.llm.llm_factory import get_llm
    from app.llm.prompt_templates import REWRITE_QUERY_TEMPLATE

    print(f"[NODE] rewrite -- lan {state['rewrite_count'] + 1}", flush=True)
    chain = ChatPromptTemplate.from_template(REWRITE_QUERY_TEMPLATE) | get_llm()
    response = await chain.ainvoke({"question": state["question"]})
    new_q = _text(response).strip()
    print("[NODE] rewrite -- da co cau tim moi", flush=True)
    # Chi doi cau dung de TIM; question giu nguyen cho grade/generate/lich su.
    return {"search_query": new_q or state["question"], "rewrite_count": state["rewrite_count"] + 1}


def context_note(grade: str) -> str:
    """
    Toi generate voi grade "no" = da het luot rewrite ma grader van thay context khong du.
    Truyen ket luan do cho LLM sinh (truoc day bi bo di -> q49 bia so lieu).
    """
    from app.llm.prompt_templates import INSUFFICIENT_CONTEXT_NOTE

    return INSUFFICIENT_CONTEXT_NOTE if grade == "no" else ""


async def generate_node(state: AgentState) -> dict:
    """LLM tong hop cau tra loi. Tu dong lay chat history tu messages."""
    from langchain_core.prompts import ChatPromptTemplate

    from app.llm.llm_factory import get_llm
    from app.llm.prompt_templates import RAG_ANSWER_TEMPLATE

    print("[NODE] generate -- dang tong hop...", flush=True)
    if state.get("grade") == "no":
        print("[NODE] generate -- grader van noi 'khong du': them canh bao vao prompt", flush=True)

    # Format 6 tin nhan gan nhat thanh chuoi cho prompt
    recent = state.get("messages", [])[-6:]
    history = ""
    for msg in recent:
        if isinstance(msg, HumanMessage):
            history += f"User: {msg.content}\n"
        elif isinstance(msg, AIMessage):
            history += f"Assistant: {strip_citation_markers(_text(msg))}\n"

    context = format_context(state["retrieved_chunks"])

    chain = ChatPromptTemplate.from_template(RAG_ANSWER_TEMPLATE) | get_llm()
    response = await chain.ainvoke({
        "context": context,
        "chat_history": history,
        "question": state["question"],
        "context_note": context_note(state.get("grade", "")),
    })

    # Chuan hoa ngay tai day de API, lich su chat, web va eval deu chi thay [n].
    answer = normalize_citation_markers(_text(response))
    print("[NODE] generate -- hoan tat!", flush=True)

    # add_messages tu dong NOI THEM vao lich su cu
    return {
        "answer": answer,
        "messages": [
            HumanMessage(content=state["question"]),
            AIMessage(content=answer),
        ],
    }


# =============================================================================
# CONDITIONAL EDGE
# =============================================================================

def decide_after_grade(state: AgentState) -> str:
    if state["grade"] == "yes":
        print("[EDGE] --> generate", flush=True)
        return "generate"
    if state["rewrite_count"] < MAX_REWRITES:
        print(f"[EDGE] --> rewrite ({state['rewrite_count']+1}/{MAX_REWRITES})", flush=True)
        return "rewrite"
    print("[EDGE] --> generate (het luot rewrite)", flush=True)
    return "generate"


# =============================================================================
# BUILD GRAPH - lazy async singleton
#
# Compile can checkpointer, ma AsyncPostgresSaver can 1 pool psycopg (async)
# de tao - khong the goi await o module-level (luc import). Nen build 1 lan
# duy nhat, lazy, o lan goi ask() dau tien (KHONG phai luc app khoi dong),
# co asyncio.Lock bao ve de nhieu request dau tien dong thoi khong moi cai
# tu build 1 app/pool rieng (cac pool thua se bi ro ri, khong ai close).
# =============================================================================

_rag_app = None
_rag_app_lock = asyncio.Lock()

_checkpointer_pool = None


async def _get_checkpointer():
    """
    AsyncPostgresSaver - luu chat history vao CUNG Postgres DB voi
    papers/chunks (settings.database_url), thay AsyncSqliteSaver tam thoi
    truoc do (SQLite tren dia ephemeral, mat het moi lan Railway redeploy).

    Dung 1 pool psycopg RIENG, KHONG dung chung asyncpg pool cua
    app/storage/repository.py - AsyncPostgresSaver (thu vien
    langgraph-checkpoint-postgres) chi ho tro driver psycopg, khong ho tro
    asyncpg. 2 driver Postgres khac nhau cung tro toi 1 DATABASE_URL khong
    xung dot - Postgres cho phep nhieu client ket noi doc lap binh thuong.

    AsyncConnectionPool(min_size=1, max_size=1) thay vi 1 AsyncConnection tran:
    van dung dung 1 ket noi (giu tong ngan sach ket noi o muc 6 = 5 asyncpg +
    1 checkpointer), nhung pool tu mo lai ket noi moi neu ket noi cu bi rot
    (pooler restart, mang chap chon, idle timeout) - ket noi tran thi hong
    vinh vien, moi /ask sau do deu loi cho toi khi restart ca process.
    check=check_connection: kiem tra ket noi con song truoc khi giao ra.

    prepare_threshold=0: TAT cache prepared statement phia client. Can thiet
    neu DATABASE_URL tro toi pooler o che do TRANSACTION (PgBouncer transaction
    mode khong ho tro prepared statement xuyen client, se loi "prepared
    statement ... does not exist"). Du an hien dung Session pooler (moi client
    giu nguyen 1 ket noi server nen khong bi gioi han nay), nhung giu
    prepare_threshold=0 cho an toan neu sau nay doi sang transaction mode -
    gan nhu khong ton hieu nang voi so query it cua checkpointer.

    Khong bat except roi fallback im lang o day (khac ban SQLite cu) - neu
    DATABASE_URL sai/thieu hoac Postgres khong ket noi duoc, muon that bai
    ro rang, khong muon lich su chat am tham bien mat nhu bug cu (SqliteSaver
    thieu dependency, am tham roi ve MemorySaver) tung xay ra. Luu y: vi build lazy, loi chi
    lo ra o lan goi /ask DAU TIEN (khong phai luc khoi dong) - /health van
    xanh du DATABASE_URL cua checkpointer co van de.
    """
    global _checkpointer_pool
    from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
    from psycopg.rows import dict_row
    from psycopg_pool import AsyncConnectionPool

    if not settings.database_url:
        raise ValueError(
            "DATABASE_URL chua duoc cau hinh - AsyncPostgresSaver can Postgres "
            "de luu chat history. Xem .env.example."
        )

    pool = AsyncConnectionPool(
        settings.database_url,
        min_size=1,
        max_size=1,
        open=False,
        kwargs={"autocommit": True, "prepare_threshold": 0, "row_factory": dict_row},
        check=AsyncConnectionPool.check_connection,
    )
    try:
        await pool.open(wait=True)
        saver = AsyncPostgresSaver(pool)
        await saver.setup()
    except BaseException:
        # Dong pool vua mo roi raise lai nguyen loi - khong nuot loi, chi tranh
        # ro ri pool khi setup() that bai giua chung.
        await pool.close()
        raise
    _checkpointer_pool = pool
    print("[INFO] Checkpointer: AsyncPostgresSaver (Postgres, psycopg pool)", flush=True)
    return saver


async def close_checkpointer() -> None:
    """Dong pool psycopg cua checkpointer luc app shutdown - goi trong
    FastAPI lifespan cua app/api/main.py, cung cho voi repository.close_pool()."""
    global _checkpointer_pool, _rag_app
    if _checkpointer_pool is not None:
        await _checkpointer_pool.close()
        _checkpointer_pool = None
    _rag_app = None


async def _build_rag_app():
    from langgraph.graph import END, START, StateGraph

    graph = StateGraph(AgentState)
    graph.add_node("retrieve", retrieve_node)
    graph.add_node("grade", grade_node)
    graph.add_node("rewrite", rewrite_node)
    graph.add_node("generate", generate_node)
    graph.add_edge(START, "retrieve")
    graph.add_edge("retrieve", "grade")
    graph.add_edge("rewrite", "retrieve")
    graph.add_edge("generate", END)
    graph.add_conditional_edges(
        "grade", decide_after_grade,
        {"generate": "generate", "rewrite": "rewrite"},
    )
    checkpointer = await _get_checkpointer()
    return graph.compile(checkpointer=checkpointer)


async def _get_rag_app():
    global _rag_app
    if _rag_app is not None:
        return _rag_app
    async with _rag_app_lock:
        # Kiem tra lai sau khi co lock - request khac co the vua build xong
        # trong luc request nay dang cho.
        if _rag_app is None:
            _rag_app = await _build_rag_app()
    return _rag_app


# =============================================================================
# PUBLIC API - Interface duy nhat cho FastAPI va Frontend
# =============================================================================

async def ask(question: str, paper_id: str, thread_id: str = "default", groq_key: str | None = None) -> dict:
    """
    Goi RAG Agent. Cac module khac chi can dung ham nay.

    Voi cung thread_id, Agent tu dong nho lich su cac luot truoc.
    FastAPI se tao thread_id = str(uuid4()) moi cho moi user session.
    groq_key: khoa Groq rieng cua nguoi hoi. KHONG bao gio dua vao state hay config (LangGraph luu ca hai).
    """
    from app.llm.llm_factory import using_groq_key

    app = await _get_rag_app()
    config = {"configurable": {"thread_id": thread_id}}
    initial_state = {
        "question": question,
        # Phai reset moi luot: checkpointer giu state theo thread_id, khong reset thi cau
        # rewrite cua luot TRUOC se bi dung de tim cho cau hoi moi.
        "search_query": "",
        "paper_id": paper_id,
        "retrieved_chunks": [],
        "grade": "",
        "answer": "",
        "rewrite_count": 0,
        "messages": [],
    }
    with using_groq_key(groq_key):
        return await app.ainvoke(initial_state, config=config)


# =============================================================================
# TEST
# =============================================================================

if __name__ == "__main__":
    async def _main():
        PAPER_ID = "test_cortex_ode"
        THREAD_ID = f"test_{uuid.uuid4().hex[:8]}"

        print("=" * 60, flush=True)
        print("[TEST] LangGraph RAG Agent (Phase 2 - Postgres retrieval)", flush=True)
        print(f"[INFO] Thread ID: {THREAD_ID}", flush=True)
        print("=" * 60, flush=True)

        query1 = "What is CortexODE and how does it use neural ODE for surface reconstruction?"
        print(f"\n[TURN 1] {query1}", flush=True)
        r1 = await ask(question=query1, paper_id=PAPER_ID, thread_id=THREAD_ID)
        print("\n[KET QUA TURN 1]", flush=True)
        print(f"  Grade       : {r1['grade']}", flush=True)
        print(f"  Rewrite     : {r1['rewrite_count']}", flush=True)
        print(f"  Messages    : {len(r1.get('messages', []))}", flush=True)
        print(f"  Tra loi:\n{r1['answer']}", flush=True)

        query2 = "What are the limitations of this approach?"
        print(f"\n{'=' * 60}", flush=True)
        print(f"[TURN 2] {query2}", flush=True)
        print("  (Agent tu dong nho Turn 1 qua thread_id)", flush=True)
        r2 = await ask(question=query2, paper_id=PAPER_ID, thread_id=THREAD_ID)
        print("\n[KET QUA TURN 2]", flush=True)
        print(f"  Rewrite     : {r2['rewrite_count']}", flush=True)
        print(f"  Messages    : {len(r2.get('messages', []))} (nen la 4)", flush=True)
        print(f"  Tra loi:\n{r2['answer']}", flush=True)

        print(f"\n{'=' * 60}", flush=True)
        print("[SUCCESS] Test hoan tat!", flush=True)
        print("=" * 60, flush=True)

    asyncio.run(_main())
