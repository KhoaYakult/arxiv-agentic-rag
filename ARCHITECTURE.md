# Architecture

How the system works, in five diagrams. Read them in order; the first three are enough to follow the main flow.

1. [System overview](#1-system-overview)
2. [Ingestion: from PDF to searchable chunks](#2-ingestion)
3. [The agent: Corrective RAG](#3-the-agent-corrective-rag)
4. [Retrieval in detail](#4-retrieval-in-detail)
5. [Citations: from `[n]` to a highlighted page](#5-citations)

## 1. System overview

```mermaid
flowchart LR
    U["Browser"]

    subgraph V1["Vercel project 1: web (Next.js)"]
        W["Library index + reading screen<br/>(chat + PDF viewer)"]
        P["Route handlers /api/*<br/>(server-side proxy)"]
    end

    subgraph V2["Vercel project 2: API (FastAPI)"]
        A["/api/v1/*"]
        G["LangGraph agent"]
        I["Ingestion<br/>(parse → chunk → embed)"]
    end

    subgraph S["Supabase"]
        AU["Auth<br/>Google sign-in"]
        DB[("Postgres + pgvector<br/>papers, chunks, vectors,<br/>chat checkpoints,<br/>users, chats, usage")]
        ST[("Storage<br/>original PDFs")]
    end

    subgraph AI["Model APIs"]
        GROQ["Groq<br/>gpt-oss-120b: answers<br/>qwen3.8-27b: grading, translation"]
        GEM["Gemini<br/>embeddings + fallback LLM"]
        CO["Cohere<br/>rerank-v3.5"]
    end

    U --> W --> P -->|"Bearer JWT + X-API-Key"| A
    U -.->|"Google sign-in"| AU
    A -.->|"verify JWT (JWKS)"| AU
    A --> G
    A --> I
    G --> DB
    I --> DB
    I --> ST
    G --> GROQ
    G --> GEM
    G --> CO
    I --> GEM
    U -.->|"signed URL"| ST
```

- The browser never calls the API directly. The web app's server-side handlers add the API key and the user's Supabase access token (`Authorization: Bearer`).
- Everything that must survive a redeploy lives in Supabase. Vercel's filesystem is ephemeral.
- PDFs go straight from Storage to the browser through a short-lived signed URL, which avoids Vercel's 4.5 MB response limit.

**Accounts and quotas.** Anyone with a Google account can sign in (Supabase Auth). The API verifies each token against the project's public JWKS, so it holds no JWT secret, then loads or creates the user row (blocked accounts and a closed sign-up switch are checked there). The paper library is shared; chats are private: the server issues every `thread_id` and rejects one that does not belong to the caller and the paper. Questions and new papers are counted per user and globally per day (Vietnam time) in `usage_events`, inside a transaction with an advisory lock so parallel requests cannot overshoot; a failed request refunds its unit. Row Level Security is enabled (without policies) on every table because the Supabase anon key is public; the API connects as the table owner and is not affected.

**Public landing page.** The public landing page (`/`) shows a shelf of real papers. It reads `GET /library/showcase`, which needs only the API key (no user), returns at most 8 `ready` arXiv papers and only their `arxiv_id` and title, so papers a user uploaded are never exposed. The Next.js server caches the answer for one hour and streams the shelf in a Suspense boundary, so a cold API never blocks the page. Signed-in users get the abstract of a paper from `GET /papers/{id}/summary`, which reads it from the stored `sections` row (no model call).

**Library index and reading screen** (branch `phase-2.7a-reading`, not deployed yet). There is no sidebar anywhere in the web app. `/thu-vien` is an index list: one numbered row per paper with a one-line preview, and a row of tabs that filter by arXiv primary category. `GET /papers` carries what the list needs (`arxiv_category`, `created_at`, `abstract_preview`), so filtering and the preview cost no extra request; the abstract peek opens in the row through the summary route. The category is read from the arXiv API when a paper is imported (older imports are filled once by `scripts/backfill_arxiv_meta.py`; papers without a category fall under "Khác", and only uploaded PDFs are "Tải lên"). `/p/<id>` is the reading screen: a header with a Chat / Both / PDF switch, and chat and PDF side by side with a draggable splitter (the layout and the chat width are kept in the browser's `localStorage`). Below 1024 px the PDF is a full-screen panel. A paper whose original PDF is not stored shows no switch, and a citation chip opens a panel that says so. The API docs are not served in production (`/docs`, `/redoc`, `/openapi.json` are off when `VERCEL` is set), and every web response carries hardening headers (`nosniff`, no framing, strict referrer policy).

## 2. Ingestion

```mermaid
flowchart TD
    A["Upload PDF (≤ 4 MB)<br/>or arXiv ID"] --> B{"Same bytes already indexed?<br/>(sha256)"}
    B -->|"yes, ready"| R200["200: return existing paper"]
    B -->|"no"| C["Save file, insert paper row<br/>status = processing"]
    C --> R202["202 right away"]
    C --> BG

    subgraph BG["Background task"]
        D["parser.py<br/>PDF → Markdown per page<br/>(page markers)"]
        E["chunker.py<br/>split by headings into sections<br/>→ 800-char chunks, 150 overlap"]
        F["Gemini embeddings<br/>768 dimensions"]
        H[("Postgres<br/>sections + chunks")]
        K["status = ready"]
        L[("Storage<br/>original PDF")]
        D --> E --> F --> H --> K --> L
    end

    R202 --> P["Client polls<br/>GET /papers/{id}/status"]
```

- Parsing and embedding can take minutes on the free Gemini tier, so the API answers `202` and does the work in the background.
- Every chunk keeps its page number, so a citation can open the right page.
- Any failure ends as `failed` instead of hanging. A job stuck in `processing` for more than 15 minutes is also reported as `failed`.

## 3. The agent: Corrective RAG

```mermaid
flowchart TD
    S(["User question"]) --> R["retrieve<br/>top 5 chunks<br/>(uses the rewritten search query if any)"]
    R --> GR["grade<br/>qwen3.8-27b reads all 5 chunks<br/>answers yes / no"]
    GR --> D{"Result"}
    D -->|"yes"| GEN["generate<br/>gpt-oss-120b, one [n] marker per sentence"]
    D -->|"no, not rewritten yet"| RW["rewrite<br/>new SEARCH query only<br/>(the user's question is kept)"]
    RW --> R
    D -->|"no, already rewritten once"| GENW["generate with a warning:<br/>answer only if a passage states it,<br/>otherwise say the paper does not"]
    GEN --> E(["Answer + sources"])
    GENW --> E
```

- At most one rewrite. Evaluation logs showed a second round never rescued an answerable question and only let trap questions through.
- The rewrite is used for retrieval only. Grading, the answer and the chat history all use what the user typed.
- Chat memory is a LangGraph Postgres checkpointer keyed by `thread_id`. The last six messages go into the answer prompt.

## 4. Retrieval in detail

```mermaid
flowchart TD
    Q["Search query"] --> EMB["Gemini embedding"]
    Q --> VI{"Vietnamese?"}
    VI -->|"yes"| TR["qwen translates to English<br/>(on failure: original query)"]
    VI -->|"no"| KW["as is"]

    EMB --> DENSE["Dense: pgvector cosine (HNSW)<br/>top 20"]
    TR --> SPARSE["Sparse: Postgres full-text,<br/>lexemes OR-ed, top 20"]
    KW --> SPARSE

    DENSE --> RRF["Reciprocal Rank Fusion (k = 60)<br/>20 candidates"]
    SPARSE --> RRF
    RRF --> RR["Cohere rerank-v3.5<br/>keep 5"]
```

- Dense search catches paraphrases. Sparse search catches exact names and numbers. RRF merges the two by rank, so their different score scales do not matter.
- The multilingual reranker is the largest single gain: Hit@5 from 0.619 to 0.905 on the golden set.
- Every query is filtered by `paper_id`. The papers are in English, which is why Vietnamese questions are translated for the keyword branch.

## 5. Citations

```mermaid
flowchart LR
    C["5 chunks<br/>(with page numbers)"] --> F["numbered [1]..[5]<br/>in list order"]
    F --> L["LLM writes<br/>'... 28.4 BLEU [2].'"]
    L --> N["normalize 【2】 → [2]"]
    N --> API["/ask returns answer +<br/>sources in the SAME order"]
    API --> WEB["web: [2] → sources[1]<br/>→ 'p. 8' chip"]
    WEB -->|"click"| PDF["PDF opens at page 8<br/>with the passage highlighted"]
```

- The invariant: marker `[n]` maps to `sources[n-1]`. Reordering one side breaks every citation.
- The marker grammar is shared by `app/agent/rag_graph.py`, `eval/metrics.py` and `web/lib/citations.ts`, and must stay identical in all three.
- Markers are stripped from earlier answers before they go into chat history.
