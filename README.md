# Vietnamese Paper Library

Read English research papers, ask questions in Vietnamese, and get answers that cite the exact page.

**Live demo:** https://paper-research-web.vercel.app (sign in with Google)

![Reading screen: the answer on the left, the original PDF on the right with the cited passage highlighted](assets/reading.png)

## What it does

- Add a paper by uploading a PDF or importing it by its arXiv ID.
- Ask in Vietnamese or English. Answers come from the paper only, and the agent says so when the paper does not contain the answer.
- Answers carry page chips. Clicking one opens the original PDF at that page with the quoted passage highlighted.
- Google sign-in, private chats saved on the server, and a small free daily quota per user.

## How it works

```mermaid
flowchart LR
    subgraph Ingest
        PDF[PDF or arXiv ID] --> PARSE[Parse to Markdown<br/>keep page numbers]
        PARSE --> CHUNK[Section-aware chunks]
        CHUNK --> EMB[Gemini embeddings]
        EMB --> DB[(Postgres<br/>pgvector + full-text)]
    end
    subgraph Ask
        Q[Question] --> HYB[Dense + keyword search]
        DB -.-> HYB
        HYB --> RRF[RRF fusion] --> RR[Multilingual rerank]
        RR --> GRADE{Enough context?}
        GRADE -- no, once --> REW[Rewrite search query] --> HYB
        GRADE -- yes --> GEN[Answer with numbered citations]
    end
    GEN --> UI[Page chips open the PDF<br/>and highlight the passage]
```

## Design decisions

| Decision | Why | Trade-off |
|---|---|---|
| One Postgres (Supabase: pgvector + full-text search) holds vectors, keywords, chat memory and quotas | Serverless functions lose local state on every deploy. The first version used four separate stores and lost chat history on redeploy. One database also keeps the project free. | A free Supabase project pauses after 7 idle days, so a daily cron pings it. |
| Hybrid retrieval (dense + keyword) fused with RRF, then a multilingual reranker | The keyword branch had been silently returning nothing. After fixing it and switching to a multilingual reranker (rerank-v3.5), Hit@5 (lenient) on a hand-written golden set went from 0.667 to 0.905, and from 0.33 to 0.83 for Vietnamese questions. | Only 21 answerable questions, so the numbers are directional, not statistically solid. |
| Corrective RAG: grade the retrieved context, rewrite the search query at most once | A second rewrite never rescued an answerable question; it only let trap questions through. On the first pass the grader let 0 of 15 unanswerable questions through. | One extra LLM call (the grader) on every question, two more when it rewrites. |
| Numbered citations mapped to a page and a passage | Answers can be checked in one click. 20 of 21 answers carry a valid citation; 92% of citations support their sentence (ALCE-style check). | The model often cites once per paragraph: only 53% of claims are fully supported. |
| Page-aware chunking | Every chunk knows its page, so a citation opens the PDF in the right place. | Page markers must be stripped before embedding so they never leak into answers. |
| Web and API as two deployments; secrets only on the server; Row Level Security on every table | The browser never sees an API key or a database credential, and the public database key cannot read any table. | Two projects to deploy and keep in sync. |
| Per-user daily quota plus a global cap; Groq with automatic fallback to Gemini | Free LLM tiers are shared by every user, and one provider being down should not break answers. | Shared free tier limits everyone; bring-your-own-key is planned. |

## Tech stack

| Layer | Choice |
|---|---|
| Parsing | PyMuPDF4LLM (layout mode) |
| Retrieval | Postgres pgvector (HNSW) + full-text search, Reciprocal Rank Fusion, Cohere rerank-v3.5 |
| Embeddings | Gemini `gemini-embedding-001` (768 dimensions) |
| Agent | LangGraph (Corrective RAG), chat memory in Postgres |
| LLM | Groq, automatic fallback to Gemini |
| API | FastAPI on Vercel |
| Web | Next.js, React, Tailwind, react-pdf, on Vercel |
| Data and auth | Supabase: Postgres, Google sign-in, private storage for the PDFs |
