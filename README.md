# ArXiv Agentic RAG

Corrective-RAG (CRAG) question-answering system over scientific PDF papers. Upload a paper (or import it by arXiv ID), ask questions about it in Vietnamese or English, and get answers grounded in the paper's content with source citations (section and page).

```mermaid
flowchart TD
    subgraph CLIENT ["Client and API"]
        WEB["Web UI: Next.js<br/>(own Vercel project)"] -->|"HTTPS + Bearer JWT + X-API-Key<br/>(added server-side)"| API["FastAPI<br/>(Vercel)"]
        WEB -.->|"signed URL"| STORE[("Supabase Storage<br/>original PDFs")]
    end

    subgraph INGESTION ["Ingestion (background task)"]
        PDF["PDF upload (up to 4 MB)<br/>or arXiv import (up to 30 MB)"] --> PARSER["parser.py<br/>PyMuPDF4LLM"]
        PDF --> STORE
        PARSER --> CHUNKER["chunker.py<br/>parent-child chunking"]
        CHUNKER --> EMB["Gemini embeddings"]
        EMB --> DB[("Supabase Postgres<br/>pgvector + full-text index")]
    end

    subgraph AGENT ["LangGraph agent (Corrective RAG)"]
        RETRIEVE["Retrieve"] --> DENSE["Dense: pgvector"]
        RETRIEVE --> SPARSE["Sparse: Postgres FTS (OR)"]
        DENSE & SPARSE --> RRF["RRF fusion"]
        RRF --> RERANK["Cohere rerank-v3.5<br/>(local CrossEncoder fallback)"]
        RERANK --> GRADE{"Grade: enough<br/>context?"}
        GRADE -->|"no, at most once"| REWRITE["Rewrite search query"]
        REWRITE --> RETRIEVE
        GRADE -->|"yes"| GEN["Generate answer<br/>with citations"]
    end

    API --> PDF
    API --> RETRIEVE
    DB -.-> DENSE
    DB -.-> SPARSE
```

More diagrams (ingestion, the agent, retrieval, citations): [ARCHITECTURE.md](ARCHITECTURE.md).

## Status

- **Phase 1 (hardening) and Phase 2 (one Postgres for everything) are done.** Supabase Postgres + pgvector, Gemini embeddings, Postgres full-text search, Postgres-backed chat memory.
- **Web UI:** a Next.js app in `web/`, named **Paper Library** (a public landing page with a live demo and a shelf of real arXiv papers, a signed-in library as an index list with arXiv-category tabs and an inline abstract peek, a reading screen with chat and the original PDF side by side in switchable layouts and a draggable splitter, clickable page citations that highlight the quoted passage in the PDF, one dark-green theme and one motion system across the whole app, no sidebar), deployed as its own Vercel project. Its server-side route handlers add the API key and the user's token, so neither the key nor any secret reaches the browser. It replaced the earlier Streamlit UI. See [`web/README.md`](web/README.md) (Vietnamese) for running and deploying it. The landing page lists only arXiv papers (title and arXiv id), never uploaded PDFs.
- **Accounts (Phase 2.6, code complete on branch `phase-2.6-accounts`, not deployed yet):** sign in with Google (Supabase Auth, open to anyone with a Google account); the paper library is shared, chats are private and stored server-side (any device sees them); a free daily quota of 10 questions and 1 new paper per user plus a global daily cap, because the free Groq/Gemini quota is shared by everyone; an admin allow-list (`ADMIN_EMAILS`) and a switch to pause new sign-ups. Row Level Security is on for every table.
- **Reading screen and index list (Phase 2.7a, on branch `phase-2.7a-reading`, not deployed yet):** `/thu-vien` is an index list (numbered rows, one-line preview, tabs by arXiv category, "Tóm tắt" opens the abstract in place); `/p/<id>` has a header with a Chat / Both / PDF switch and a draggable splitter. `GET /papers` gained `arxiv_category`, `created_at` and `abstract_preview`; an arXiv import now stores its primary category. Needs `db/migrations/2026-12-06_arxiv_category.sql` and a one-off backfill, see [Deploy](#deploy). The API docs (`/docs`, `/redoc`, `/openapi.json`) are off when `VERCEL` is set.
- **Deployed:** API and web UI on Vercel (the live version still uses the shared-password gate until Phase 2.6 is deployed). The API is protected by an `X-API-Key` header.
- **Citations:** 20/21 answers carry a valid `[n]` marker (was 10/21), and 92% of citations support their sentence in an ALCE-style check (see [Evaluation](#evaluation)). The model never invents citation numbers.
- **Phase 3 (evaluation) is nearly done:** golden set with answerable and trap questions, retrieval benchmark, citation checks, a follow-up-question set. Each has driven fixes (see [Evaluation](#evaluation)).
- **Next:** deploy Phase 2.6, then tracing with Langfuse, memory for follow-up questions, then multi-paper querying, an MCP server and other extensions.

## Stack

- **Parsing**: PyMuPDF4LLM (layout mode, with raw `fitz` fallback), page-aware
- **Chunking**: section-based parent-child (regex heading detection + sliding window), every chunk carries its section and page
- **Retrieval**: Postgres/pgvector (dense, HNSW) + Postgres full-text search (sparse, OR semantics over the question's lexemes) -> Reciprocal Rank Fusion -> Cohere `rerank-v3.5` (multilingual; local CrossEncoder fallback when `sentence-transformers` is installed)
- **Embeddings**: Gemini (`gemini-embedding-001`, 768 dimensions)
- **Agent**: LangGraph Corrective-RAG (`retrieve -> grade -> rewrite-if-insufficient -> generate`), chat memory in Postgres (`AsyncPostgresSaver`)
- **LLM**: Groq (primary) with automatic runtime fallback to Gemini
- **Backend**: FastAPI
- **Frontend**: Next.js 16 + React 19 + Tailwind 4 + shadcn/ui, react-pdf for the viewer (`web/`)
- **Storage**: Supabase Storage (private bucket) keeps the original PDFs for the viewer
- **Deploy**: Vercel (API and web UI as two projects)

## Evaluation

Retrieval quality is measured with a small hand-written golden set (`eval/golden_set.jsonl`): questions over three arXiv papers (Attention Is All You Need, DPR, CRAG; 427 chunks), each with a reference answer and a verbatim evidence quote plus its page. A retrieved chunk counts as relevant if it contains the quote (*strict*: exact substring; *lenient*: at least 80% of the quote's 8-character shingles, which tolerates the parser scrambling table cells). The numbers below use **lenient** matching on the **21 answerable questions** (15 English, 6 Vietnamese).

| Pipeline | Hit@1 | Hit@5 | MRR@20 | nDCG@10 | Hit@5 EN / VI |
|---|---|---|---|---|---|
| Baseline: "hybrid" (its sparse half silently returned nothing, so effectively dense-only) + Cohere `rerank-english-v3.0` | 0.381 | 0.667 | 0.503 | 0.508 | 0.80 / 0.33 |
| Dense only, no rerank (reference) | 0.381 | 0.571 | 0.508 | 0.565 | 0.53 / 0.67 |
| **Current**: OR-semantics sparse + RRF + Cohere `rerank-v3.5` | **0.619** | **0.905** | **0.735** | **0.756** | **0.93 / 0.83** |

What the evaluation found and what was fixed:

- **Sparse search returned zero results on 21/21 questions.** `websearch_to_tsquery` ANDs every word of a long natural-language question, so no chunk matched. Now the question's lexemes are OR-ed (`plainto_tsquery(...)` with `&` replaced by `|`) and ranked with `ts_rank_cd`.
- **The English-only reranker hurt Vietnamese questions** (Hit@5 0.67 -> 0.33). Switching to the multilingual `rerank-v3.5` brought Vietnamese to 0.83. The model is configurable via `COHERE_RERANK_MODEL`.
- Strict matching gives a lower bound for the current pipeline: Hit@5 = 0.857. Table and numeric questions remain the weakest spot (the parser loses some table structure).

**Caveat: n = 21.** One question is worth about 4.8 points, so only the large jumps above should be trusted, and even those are directional rather than statistically solid. Answer-quality evaluation is not done yet. Per-question ranks and per-type / per-language breakdowns are written to `eval/results/<date>_<label>.md`.

**Citation check.** `make eval-citations` runs the golden questions through the real agent and checks the `[n]` markers in each answer. The first run (`eval/results/2026-10-25_citations.md`) found only 10/21 answers with a valid marker. Two fixes raised that to 20/21 (`2026-11-06_grade-fulltext.md`): normalizing gpt-oss's own `【1】` citation format to `[n]`, and letting the grader read full chunks instead of the first 400 characters. An ALCE-style check with an LLM judge (`2026-11-17_alce-baseline-v2.md`) gives citation precision 49/53 = 92%, but recall only 34/64 = 53%, because the model cited once per paragraph; the prompt now asks for a marker on every sentence (not re-measured yet). On the 15 unanswerable questions, the grader let 0/15 through (`2026-11-16_grader-ab.md`).

To reproduce, you need a throwaway Postgres with pgvector (never point this at a real database; the scripts refuse URLs containing `supabase`), a `GEMINI_API_KEY`, and the three PDFs in `eval/papers/` (named `1706.03762.pdf`, `2004.04906.pdf`, `2401.15884.pdf`; PDFs are not committed):

```bash
docker run -d --name pgeval -e POSTGRES_PASSWORD=postgres -p 55434:5432 \
    -v arxiv_eval_pg:/var/lib/postgresql/data pgvector/pgvector:pg16
export EVAL_DATABASE_URL=postgresql://postgres:postgres@localhost:55434/postgres

python eval/index_papers.py   # index eval/papers/*.pdf (sleeps 61 s between papers: Gemini free-tier quota)
make eval                     # all configs: sparse, dense, rrf, rrf+rerank (query embeddings are cached in eval/cache/)
make eval ARGS="--label my-change --configs rrf,rrf+rerank"
```

Metrics: Hit@1/3/5/10/20, MRR@20, nDCG@10, plus the count of questions where a config returned nothing. `make eval` also needs `COHERE_API_KEY` for the `rrf+rerank` config.

## Setup

```bash
pip install -r requirements-dev.txt   # runtime deps + local CrossEncoder + pytest/ruff
# (requirements.txt alone is the slim runtime set that Vercel installs)
cp .env.example .env   # fill in DATABASE_URL, GROQ_API_KEY, GEMINI_API_KEY, COHERE_API_KEY, HF_TOKEN
```

`DATABASE_URL` is a Supabase **Session pooler** URI (the direct connection is IPv6-only). Run `db/schema.sql` once on a fresh database (e.g. in the Supabase SQL editor).

## Running

```bash
# API (from repo root, auto-reloads)
make run        # uvicorn app.api.main:app --reload --port 8000
# Swagger UI: http://localhost:8000/docs (local only: /docs, /redoc and /openapi.json are switched off when the VERCEL env var is set)
```

```bash
# Web UI (Next.js, needs the API running)
cp web/.env.example web/.env.local   # API_BASE, APP_API_KEY, NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY
make web-dev                         # cd web && npm run dev, http://localhost:3000
make web-test                        # lint + typecheck + Vitest
```

End-to-end tests (`cd web && npm run e2e`) run against a mock backend, so they use no API quota. See `web/README.md` (Vietnamese).

## API

All routes live under `/api/v1`. Every route except the two health checks and `GET /library/showcase` requires a signed-in user: the header `Authorization: Bearer <Supabase access token>` (verified against the project's JWKS; HTTP 401 `invalid_token` otherwise). Every route except the two health checks also requires, when `APP_API_KEY` is set, `X-API-Key: <APP_API_KEY>`; `/library/showcase` needs only that key. Errors look like `{"detail": {"code": "...", "message": "..."}}`.

| Method and path | Purpose |
|---|---|
| `GET /health` | Liveness (public) |
| `GET /health/db` | `SELECT 1` against Postgres (public; a daily Vercel cron calls it so Supabase free does not auto-pause) |
| `GET /library/showcase` | For the public landing page: up to 8 `ready` arXiv papers (`arxiv_id` and `title` only). Needs only the `X-API-Key` header, no signed-in user; uploaded PDFs are never listed |
| `GET /papers` | List papers that are `ready` (each includes `arxiv_id` and `arxiv_category` (both null for uploaded PDFs; `arxiv_category` is also null for arXiv papers imported before the backfill), `created_at`, `abstract_preview` (one line from the stored Abstract, null if the parser found none), `has_pdf` and `can_delete`) |
| `GET /papers/{paper_id}/summary` | Title, authors, page count when known and the abstract of a `ready` paper. The abstract is the stored `sections` row named "Abstract" (page markers stripped, at most 1500 characters, no AI call); `null` if the parser found none. `404 not_found` if the paper is missing or not ready |
| `POST /upload` | Upload a PDF (up to 4 MB, must start with `%PDF`). Returns `202` and indexes in the background, or `200` with the existing paper when the same bytes were already indexed (sha256 dedup; an existing paper costs no quota). A new paper uses the user's daily ingest quota (`429` when used up) |
| `POST /papers/arxiv` | Import by arXiv ID, body `{"arxiv_id": "2401.15884"}`. The server downloads the PDF itself (up to 30 MB), then behaves like `/upload`; `paper_id` is `arxiv-<id>` |
| `GET /papers/{paper_id}/status` | Poll `processing` / `ready` / `failed` (a job stuck in `processing` for over 15 minutes is reported as `failed`); also reports `has_pdf` |
| `GET /papers/{paper_id}/pdf-url` | Signed URL (valid 1 hour) for the original PDF in Supabase Storage, so the browser downloads it directly. `404` if the paper has no stored PDF or Storage is not configured |
| `DELETE /papers/{paper_id}` | Delete a paper with its sections, chunks, chats and PDF. Only the user who added it, or an admin (`403 forbidden` otherwise) |
| `GET /papers/{paper_id}/conversation` | The caller's current conversation for that paper: `{thread_id, messages}` (messages keep their `[n]` markers and ordered `sources`) |
| `POST /papers/{paper_id}/conversation` | Start a new conversation for that paper (the old one is kept but no longer shown); returns `{thread_id}` |
| `POST /ask` | Ask a question about one paper: answer, sources (section, page, chunk `text`), number of query rewrites. The `thread_id` is issued by the server and must belong to the caller and to that paper (`404` otherwise). Uses one unit of the daily ask quota (refunded on failure). Returns `429` for a quota (`ask_quota`, `global_ask_quota`) or when the upstream AI quota is exhausted |
| `GET /me` | The signed-in user: email, name, avatar, `is_admin` and today's remaining quota (`asks_left`, `ingests_left`, `resets_at`) |
| `DELETE /me` | Delete the account: the user's chats, checkpoints and the Supabase Auth user. Usage counts stay, anonymised (so the global daily cap still holds). Papers they added stay in the library |

## Deploy

> **Deploy order:** run `db/migrations/2026-10-25_has_pdf.sql` (if not done yet), **`db/migrations/2026-12-04_accounts.sql`** and **`db/migrations/2026-12-06_arxiv_category.sql`** on Supabase **before** pushing/deploying this version of the API (pushing `main` auto-deploys it). Otherwise uploads, imports, the paper list and questions fail (500): the API now reads and writes `has_pdf`, `papers.uploaded_by`, `papers.arxiv_category` and the account tables.
>
> **After the API is deployed (Phase 2.7a):** run `python scripts/backfill_arxiv_meta.py` once as a dry run (prints what it would write, touches nothing), then `python scripts/backfill_arxiv_meta.py --apply`. It asks the arXiv API (at most 50 ids per call, 3 s pause) and fills `authors` and `arxiv_category` only where they are NULL, for papers imported earlier. Until then those papers sit under the "Khác" tab of the library. Also switch the Supabase **Email** provider off (Authentication -> Sign In / Providers): only Google is used.
>
> **Phase 2.6 checklist** (details in Vietnamese in `web/README.md`):
> 1. Google Cloud Console: OAuth consent screen **External**, then **Publish app** (the email/profile/openid scopes need no Google review); create a Web OAuth client whose redirect URI is `https://<project-ref>.supabase.co/auth/v1/callback`.
> 2. Supabase: Authentication -> Providers: enable **Google only** (**Email off, Anonymous sign-ins off**; the API also rejects any token whose `app_metadata.provider` is not `google`, because admin rights are decided by email). Set the Site URL and add `<web origin>/auth/callback` (and `http://localhost:3000/auth/callback`) as Redirect URLs.
> 3. Supabase -> Project Settings -> JWT Keys: use an **asymmetric** signing key (ECC/RSA). The API verifies tokens with the project's JWKS and holds no JWT secret.
> 4. Run `db/migrations/2026-12-04_accounts.sql`, then check that Row Level Security is on everywhere (the anon key is public, so a table without RLS would be readable through the Supabase Data API):
>    `SELECT relname FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r','p') AND NOT relrowsecurity;` -> must return **zero rows**. The `checkpoint*` tables are created by LangGraph on the first `/ask`; after the API has started once, re-run the migration's final `DO` block so they get RLS too.
> 5. Set the new variables on both Vercel projects (below), deploy, test with two Google accounts, then delete `ACCESS_PASSWORD` and `SESSION_SECRET` from the web project.
> 6. Optional: turn on Zero Data Retention in the Groq console (Settings -> Data Controls).

**API on Vercel (Hobby plan)** - the FastAPI app is deployed as a single Python function.

1. Import the GitHub repo in Vercel. `vercel.json` defines one `api` service (FastAPI, entrypoint `app.api.main:app`, `maxDuration` 300 s, `excludeFiles` to keep the bundle small, a rewrite of all paths to the service and a daily cron). `.python-version` pins Python 3.12.
2. **Dependencies come from `pyproject.toml`**: Vercel reads `[project].dependencies` before `requirements.txt`. Keep the two files identical (`tests/test_dependency_sync.py` enforces this and forbids `torch` / `sentence-transformers` / `streamlit` in the runtime list).
3. Set these environment variables (Project -> Settings -> Environment Variables):
   - `DATABASE_URL` - Supabase Session pooler URI
   - `GEMINI_API_KEY` (embeddings + fallback LLM), optionally `GROQ_API_KEY`
   - `COHERE_API_KEY` - strongly recommended: without it (and without `sentence-transformers`, which is not installed on Vercel) reranking is disabled and chunks keep their RRF order
   - `APP_API_KEY` - the value clients must send as `X-API-Key`; always set it on a production deployment, and the web project must use the same value
   - optional `ALLOWED_ORIGINS` - comma-separated browser origins allowed to call the API directly; the web UI calls it server-side, so it needs none
   - `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` - enable storing the original PDFs for the web UI's viewer (the service role key stays on the API project only). `STORAGE_BUCKET` defaults to `papers`. Without them the API still works, but papers have `has_pdf=false`
   - `ADMIN_EMAILS` - comma-separated admin emails (case-insensitive): admins can delete any paper and are not limited per user, though their questions still count towards the global cap. Keep your own email out of the repo; set it only in Vercel
   - Quotas (day = Vietnam time, UTC+7, resets at 00:00): `FREE_ASKS_PER_DAY` (10), `FREE_INGESTS_PER_DAY` (1), `GLOBAL_ASKS_PER_DAY` (40), `GLOBAL_INGESTS_PER_DAY` (5); `ALLOW_NEW_USERS` (`true`; `false` pauses new sign-ups, existing accounts keep working). Block one account with `UPDATE users SET blocked = true WHERE email = '...'` in the SQL editor
   - optional: `GEMINI_MODEL_NAME`, `COHERE_RERANK_MODEL`, `MAX_UPLOAD_MB`
4. The cron in `vercel.json` calls `GET /api/v1/health/db` daily at 06:00 UTC (production deployments only).

Platform limits that shaped the code:
- A request body is capped at 4.5 MB, so `POST /upload` rejects files over 4 MB (`MAX_UPLOAD_MB`, HTTP 413). For larger PDFs use `POST /papers/arxiv`, where the server downloads the file.
- A function is cut off after 300 s (`maxDuration`); a paper whose indexing is killed stays `processing` and is reported as `failed` after 15 minutes.
- The filesystem is writable only under `/tmp` (not shared across instances); data and caches go there when `VERCEL` is set, while papers live in Postgres.
- Gemini free tier allows 100 embeddings/min and 1000/day; indexing is serialized per process and pauses between batches to stay inside it.

**Supabase Storage (one-time, for the web UI's PDF viewer)** - create a **private** bucket named `papers`, and run `db/migrations/2026-10-25_has_pdf.sql` in the SQL editor (adds `papers.has_pdf`; safe to re-run). Then add the two Supabase variables above to the API project and redeploy.

**Web UI on Vercel (second project)** - import the same repo as a new project with **Root Directory = `web`** (framework Next.js). Set `API_BASE` (the API project's URL, without `/api/v1`), `APP_API_KEY` (same value as the API's, which must be set in production), `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` (Supabase -> Project Settings -> API; both are public by design, the service role key must never go in this project). `ACCESS_PASSWORD` and `SESSION_SECRET` from the old shared-password gate are no longer used; delete them once sign-in works. Limits: uploads up to 4 MB, arXiv imports up to 30 MB, and the Gemini free tier allows 1000 embeddings per day (resets at midnight Pacific: about 14:00 Vietnam time, or 15:00 after US daylight saving ends). Papers indexed before the Storage setup have `has_pdf=false`, and re-importing one returns the existing paper unchanged, so delete it and import again to get a PDF. A paper whose embedding hits the quota may end up `failed`. Step-by-step guide (Vietnamese): `web/README.md`.

## Docker

```bash
docker build -t arxiv-rag .
docker run -p 8000:8000 --env-file .env arxiv-rag
```

## Testing & linting

```bash
make test               # unit tests, no network or API keys needed
make test-integration   # needs a throwaway Postgres+pgvector (never Supabase), see the Makefile
make lint               # ruff check .
```

CI (`.github/workflows/ci.yml`) runs `ruff` and the unit tests on every push/PR to `main`.

## Project layout

- `app/ingestion/` - PDF parsing (`parser.py`) and parent-child chunking (`chunker.py`)
- `app/indexing/` - embedding provider (`embeddings.py`) and reranking (`reranker.py`)
- `app/storage/` - Postgres repository layer (`repository.py`): CRUD for papers/sections/chunks + `hybrid_search()` (dense pgvector + sparse Postgres FTS, fused with RRF), and Supabase Storage client for the original PDFs (`pdf_store.py`, signed URLs); users, server-side chats and daily quotas (`quota.py`)
- `app/agent/` - LangGraph Corrective-RAG agent (`rag_graph.py`)
- `app/llm/` - LLM provider factory (`llm_factory.py`) and prompt templates (`prompt_templates.py`)
- `app/api/` - FastAPI app, routes, API-key auth and Supabase JWT verification (`auth.py`)
- `web/` - Next.js web UI (Google sign-in): pages, `/api/*` proxy route handlers, PDF viewer, Vitest and Playwright tests (Vietnamese `README.md`)
- `db/migrations/` - one-off SQL migrations (`2026-10-25_has_pdf.sql`, `2026-12-04_accounts.sql`, `2026-12-06_arxiv_category.sql`)
- `scripts/` - one-off maintenance scripts (`backfill_arxiv_meta.py`: fills authors and arXiv category of older imports, dry run by default)
- `eval/` - Phase 3 retrieval evaluation: golden set, metrics, runner, indexer and results (`eval/results/`)
- `db/schema.sql` - Postgres schema
- `tests/` - unit tests (`tests/integration/` needs Postgres)
- `vercel.json`, `pyproject.toml`, `requirements*.txt` - deployment and dependency configuration
