# SIGNAL — Project Discovery & Technical Assessment

**Product:** Signal (formerly "DataSage AI")
**Document type:** Evidence-based repository discovery — not a roadmap, not a redesign
**Assessment date:** 26 November 2026
**Scope inspected:** `backend/` (FastAPI service, ~1,000 Python modules incl. tests), `frontend/` (React SPA), `docs/`, deployment configs, test suites
**Method:** Static source inspection, module/dependency resolution, test execution (backend + frontend), route/caller cross-checking. No code was modified.

### How to read the evidence labels

| Label | Meaning |
|---|---|
| **Verified** | Directly supported by code, config, or an executed check |
| **Inferred** | Reasonable interpretation of evidence, not explicitly confirmed |
| **Unknown** | Insufficient evidence in the repository |

### Limits of this assessment

- **Git history was not inspectable.** `git log` fails with `fatal: detected dubious ownership` for the repository, so commit chronology, authorship and PR history could not be reviewed. Everything below is derived from the current working tree.
- **No live system was run.** MongoDB, Redis, FalkorDB and OpenRouter were not available; no end-to-end user flow was exercised. Behavioural claims are from code paths, not observed behaviour.
- **`.env` files were deliberately not read** (they hold credentials). Configuration findings are based on `core/config.py` and `.env.example` semantics.
- **No penetration testing** was performed. Security findings are code-level and are labelled accordingly.
- **Benchmark datasets** (`backend/benchmark/datasets/`, 100+ CSVs) and benchmark result JSONs were treated as research assets, not product code.

---

## 1. Executive Project Summary

Signal is a **web-based, AI-assisted analytics application**. A user uploads a tabular dataset (CSV/Excel), imports a Google Sheet, or extracts a table from a connected database; the system profiles it, proposes data-cleaning actions, then produces a dashboard of deterministic KPI cards and charts, and lets the user interrogate the data in natural language through a streaming chat agent that generates and executes SQL over DuckDB.

The repository is **large and unusually deep for a prototype** — roughly 40 API route modules, ~250 service modules, a multi-agent layer, a semantic/metric layer, a feedback-and-belief memory system, tenant isolation plumbing, and 500+ backend tests. Most of it is real implementation, not scaffolding: the chat pipeline, KPI engine, chart renderer, cleaning state machine, workspace isolation and auth flows all have substantive code behind them.

The central product claim, stated in `frontend/PRODUCT.md`, is: *"a context-aware AI analytics platform that captures business knowledge automatically as a byproduct of use… It solves the tribal-knowledge problem that makes traditional AI BI tools plateau at 80% accuracy."* The code supports a narrower, more defensible version of that claim: **deterministic metrics + LLM-generated SQL + correction memory + tenant-scoped persistence**. The "learning" story exists in code (corrections rewriter, belief store, preference learner, metric definitions) but is only partially wired into the user-visible loop.

**Headline assessment: a functional prototype that is close to MVP-candidate status, held back by three classes of problem** — (1) an authentication fallback on the WebSocket chat endpoint that accepts unauthenticated connections (Verified, static), (2) stateful data (uploads, vector indices, beliefs) stored on local disk while the deployment target is multi-instance Cloud Run, and (3) a meaningful amount of disconnected surface (advertised connectors that cannot run, frontend API calls with no backend route, an orphaned LangGraph analysis pipeline).

---

## 2. Product Identity & Current Value Proposition

### 2.1 What Signal is

**Verified.** The application presents itself as *"Signal API v4.0 — A professionally refactored, modular, AI-powered data visualization and analysis platform"* (`backend/main.py`, `FastAPI(title=...)`). Branding is consistent through the SPA (`frontend/index.html`, `Logo`, landing pages) while residual "DataSage" naming remains in docs (`docs/COMPETITIVE_STRATEGY.md`, `docs/SECURITY.md`), the S3 bucket default (`datasage-datasets` in `core/config.py`), and the Docker/Cloud Run service name `signal-backend`.

### 2.2 Problem it addresses

**Inferred from product docs + implementation.** Two problems are being attacked simultaneously:

1. **Analytics onboarding friction** — a business user with a CSV has no fast path to a trustworthy dashboard. Signal's zero-setup path (upload → profile → cleaning review → KPI dashboard → chat) compresses that to one session.
2. **LLM reliability on business data** — instead of letting the model invent metrics, the KPI layer is fully deterministic (`services/ai/intelligent_kpi_generator.py` docstring: *"Generate deterministic insights — NO LLM calls, purely data-driven"*), and question answering is grounded in executed SQL rather than model recall.

### 2.3 Intended users

| Source | Stated audience | Confidence |
|---|---|---|
| `frontend/PRODUCT.md` | "Mid-market data teams, BI managers, and operations leads" | **Verified** (documented intention) |
| `docs/COMPETITIVE_STRATEGY.md` §4 | "SaaS-native AI analytics … for non-technical business users" | **Verified** (documented intention) |
| Implementation signals | Archetype/persona system (`services/ai/personas.py`; explorer / analyst / expert) adjusts answer style and KPI emphasis | **Verified** — the product really does adapt to a stated audience |
| Landing pages | Pricing tiers, "trusted by" section, demo | **Verified** existence; **Unknown** whether any of it reflects real customers |

The product is **not** a general-purpose BI tool for data engineers (no semantic modelling UI, no scheduling, no join builder). The `docs/` framing and the implementation both point at a business-user-first product with analyst-grade internals.

### 2.4 Core capabilities (as built)

- Dataset ingestion: CSV / XLSX / XLS upload, Google Sheets URL import, database table extraction (PostgreSQL, MySQL, MongoDB, Supabase-style Postgres).
- Automated profiling, domain detection, cleaning-suggestion manifest with per-action approval.
- Deterministic KPI cards — hero metric, period comparison, sparkline, anomaly flag, top driver, forecast.
- AI dashboard blueprint generation (layout + chart components) and per-chart hydration.
- 28+ chart types rendered through one ECharts pipeline, with cross-filtering, brush selection, drill-down breadcrumbs and shared hover.
- Streaming conversational analytics (WebSocket) with SQL generation, repair, execution and narrative synthesis.
- Governed semantic layer (`/api/v2/semantic/*`): intent → validate → metric resolve → compile → execute.
- Async SQL editor with query history, cancellation and result TTL.
- BYOK (bring-your-own-key) LLM support for 7 providers, encrypted at rest.
- Workspaces with RBAC (owner/admin/member/viewer) and a fail-closed tenant guard.
- PDF report export; in-app notifications; PII detection/redaction; privacy audit log.

### 2.5 What makes it different from a conventional dashboard

**Verified differentiators, in order of evidentiary strength:**

1. **The chat is real, not decorative.** `services/chat/pipeline.py` implements a 9-stage pipeline (guards → context → cleaning gate → scope → corrections → query understanding → routing → ReAct agent → synthesis → persist). The agent calls a real DuckDB executor (`services/query/executor.py`) with a SQL allowlist and a repair loop (`services/query/sql_repair_agent.py`). Answers are grounded in query results.
2. **KPIs are deterministic.** Selection, aggregation choice (sum vs median based on skew), comparison windows, sparklines, driver attribution and forecasts are computed in Polars (`services/ai/kpi_*.py`), with LLM use confined to *domain classification*, not metric values.
3. **Corrections persist and rewrite future queries.** `services/feedback/correction_rewriter.py` is invoked before query understanding in the chat pipeline, so a stored correction changes subsequent queries. This is the most concrete implementation of the "tribal knowledge" thesis.
4. **Analyst-grade trust plumbing**: SQL allowlist, prompt-injection guard, circuit breakers, per-run token budgets, agent traces, audit log, cleaning guard that *blocks analysis on unreviewed data*.

**What is different in the documentation but not yet a differentiator in the product:** user-editable governed metrics (backend exists, no UI), scheduled/proactive reports (no scheduler), cross-dataset joins (absent). These are stated as product direction in `docs/COMPETITIVE_STRATEGY.md` and are correctly marked there as gaps, but a buyer reading the landing pages would not know that.

### 2.6 General platform or industry-specific?

**Verified: a general platform with vertical awareness.** `services/kpi/templates.py` ships 11 domain templates (`saas-metrics`, `ecommerce-metrics`, `finance-metrics`, `healthcare-metrics`, `real-estate-metrics`, `hr-metrics`, `marketing-metrics`, `education-metrics`, `manufacturing-metrics`, `logistics-metrics`, `automotive-metrics`) plus a general fallback. Domain detection is hybrid: pattern scoring on column names/types, then an LLM classifier verified against the known template list (`services/intelligence/domain_detector_llm.py`).

### 2.7 Actual user journey (short form)

Register/login → project hub → create project → attach a data source → **Data Briefing** (review/approve cleaning actions) → **Overview** (KPI cards, charts, insights) → **Chat** (ask questions, get SQL-backed answers) → **SQL editor** (advanced) → **Findings**. Detailed reconstruction in §8.

---

## 3. Technology Stack

### 3.1 Frontend

| Concern | Technology | Evidence | Why it's there |
|---|---|---|---|
| Framework | React 19 + Vite 7 | `frontend/package.json`, `vite.config.js` | Fast dev loop, modern concurrent React |
| Routing | `react-router-dom` 7 | `src/App.jsx` | Public marketing routes + protected `/app/*` shell |
| State | Zustand (11 stores) | `src/store/*.js(x)` | Lightweight global state: auth, datasets, projects, canvas, chat, theme, notifications, personas |
| Styling | Tailwind 4 (`@tailwindcss/vite`), CSS vars, `cn()` helper | `assets/styles/index.css`, `lib/utils.js` | Utility-first styling with dark-first theme |
| UI primitives | Radix UI + hand-rolled shadcn-style components | `components/ui/*` | Dialog, dropdown, tooltip, toast, checkbox |
| Charts | ECharts 6 + custom Plotly→ECharts converter | `utils/plotlyToECharts.js`, `renderers/index.jsx` | Single renderer for 30+ chart types; the backend emits Plotly-shaped traces, the frontend converts them |
| Motion | Framer Motion, Konva/react-konva | `package.json` | Page transitions; canvas-based drag layout (playground) |
| SQL editing | CodeMirror 6 + `@codemirror/lang-sql` | `components/features/sql/*` | Autocomplete + syntax for the SQL editor |
| Markdown | `react-markdown`, `remark-gfm`, `marked`, `dompurify`, `react-syntax-highlighter` | `components/features/chat/*` | Streaming chat rendering, sanitised HTML |
| HTTP | axios with interceptors | `services/api.js` | Single-flight token refresh, exponential retry on 429/502/503/504 |
| Tests | Vitest 4 + Testing Library + jsdom/happy-dom | `package.json` | Component/adapter tests |

**Package-manager ambiguity (Verified):** the repo carries `package-lock.json`, `pnpm-lock.yaml` and `pnpm-workspace.yaml`. `frontend/node_modules/.pnpm/` shows pnpm was actually used. Two lockfiles is a reproducibility hazard.

### 3.2 Backend

| Concern | Technology | Evidence | Why it's there |
|---|---|---|---|
| Framework | FastAPI + Uvicorn | `main.py`, `Dockerfile` | Async APIs, auto OpenAPI, WebSocket support |
| App structure | Layered: `api/` (routers) → `services/` (domain logic) → `repositories/`, `db/` | 40+ routers in `main.py` | Domain separation, though boundaries are porous in places |
| Validation | Pydantic v2 models per route module (`schemas.py`) | `api/*/schemas.py`, `db/schemas_*.py` | Request/response contracts |
| Primary DB | MongoDB via Motor (async) + PyMongo (sync, pipeline) | `db/database.py`, `services/pipeline/process.py` | Flexible documents for heterogeneous profiles/blueprints |
| Query engine | DuckDB over in-memory/Parquet dataframes | `services/query/executor.py`, `services/query/duckdb_helpers.py` | SQL over uploaded files without a warehouse |
| Dataframes | Polars (primary), Pandas (interop) | `services/pipeline/*`, `services/ai/kpi_*.py` | Columnar performance for profiling/KPI math |
| Stats / ML | NumPy, SciPy, scikit-learn | `requirements.txt`, `services/analysis/advanced_stats.py` | Correlations, hypothesis tests, isolation forests, PCA |
| Embeddings | sentence-transformers `BAAI/bge-large-en-v1.5` | `core/config.py:EMBEDDING_MODEL` | Semantic search + belief store |
| Vector stores | FAISS (per-dataset/query indices) + ChromaDB (beliefs) | `services/datasets/faiss_vector_service.py`, `agents/belief/belief_store.py` | RAG over schema/history; durable "beliefs" |
| Graph DB | FalkorDB (Neo4j fallback) | `services/knowledge_graph/graph_client.py`, `config.py` | Entity/knowledge graph and Graph-RAG |
| Caching | DiskCache (SQL results), in-process caches, optional Redis | `services/query/query_cache.py`, `services/cache/*` | Cost/latency control |
| Rate limiting | SlowAPI per-route groups; custom WS limiter | `core/rate_limiter.py`, `services/rate_limiter_chat.py` | Abuse protection |
| PDF | WeasyPrint + matplotlib | `services/report/pdf_generator.py` | Report export |
| Object storage | Supabase S3 (optional, `S3_ENABLED=false` default) | `core/config.py`, `services/storage/s3_service.py` | Off-box persistence option |
| Tests | pytest (504 collected) + custom harness suites | `backend/tests/` | Unit/integration coverage of core services |

**Declared but not installed (Verified):** `dlt` is used by `services/dlt/sources.py` and the `/api/dlt/*` routes, but appears **in neither `requirements.txt` nor `pyproject.toml`, and is not importable in the project venv** (`ModuleNotFoundError: No module named 'dlt'`). Every dlt sync/setup would fail at the first source factory import.

**Declared but effectively unused (Verified):** `langgraph` is imported only by `agents/quis/quis_graph.py`, which no running module imports (only tests reference it). `rank-bm25` is lazy-imported by hybrid search.

### 3.3 AI / inference

| Concern | Implementation | Evidence |
|---|---|---|
| Gateway | OpenRouter chat completions (single HTTP client, no SDK) | `llm/router.py`, `core/config.py:OPENROUTER_BASE_URL` |
| Model catalogue | 9 role-mapped models: Gemini 2.5 Flash Lite, Mistral Small 3.2, DeepSeek V3.2 / V4 Flash, DeepSeek R1T2 Chimera, MiniMax M2.5, Qwen 2.5 72B, Mistral Nemo | `core/config.py:OPENROUTER_MODELS` |
| Role routing | 25+ task roles (`chat_engine`, `sql_generator`, `kpi_suggestion`, `layout_designer`, `intent_engine`, `column_cleaning_suggestion`, …) → model key → ordered fallback list | `OPENROUTER_ROLE_MAPPING`, `FALLBACKS` |
| BYOK | Per-user encrypted keys for openai / anthropic / deepseek / google / mistral / glm, role→model priority mapping, provider adapters | `services/api_keys/service.py`, `llm/providers/*`, `db/models/user_api_key.py`; gated by `BYOK_ENABLED` (**default false**) |
| Self-hosted option | Colab/Ollama tunnel for SQL generation (`COLAB_OLLAMA_URL`) with OpenRouter fallback | `llm/router.py`, `/health` check |
| Budgets | Per-user $5/day, global $100/day, configurable; pre-call budget gate | `llm/cost_tracker.py`, `core/config.py` |
| Concurrency | Priority semaphore (interactive vs background lanes), request staggering | `llm/router.py:PriorityLLMSemaphore` |
| Orchestration | Custom ReAct loop (`agents/base_agent.py`), not a framework | `MAX_ITERATIONS = 5` |
| Agents | `chat`, `analyst`, `kpi`, `chart`, `profile`, `eda` registered in `AgentRegistry` | `main.py` startup |

### 3.4 Auth, tenancy, infrastructure

- **Auth:** JWT access token (50 min) + opaque refresh token (30 days) rotated per refresh, stored hashed in `sessions` with a TTL index; HttpOnly cookie scoped to `/api/auth`; bcrypt passwords; Google OAuth; per-device session list and revocation (`api/auth/routes.py`, `services/auth/sessions.py`).
- **Tenancy:** workspaces + members + roles (`core/permissions.py`), request middleware (`middleware/workspace.py`), and a fail-closed DB guard (`db/tenant_guard.py`) applied to the nine tenant-scoped collections.
- **Deployment:** backend Dockerfile (multi-stage, non-root, `$PORT` 8080), Cloud Run via `cloudbuild.yaml` and `.github/workflows/deploy.yml` (Workload Identity, health gate). **No frontend container, no `docker-compose.yml`, no IaC for MongoDB/Redis/FalkorDB.**
- **Background work:** no worker/queue. Ingestion runs as `asyncio.create_task` inside the API process; a startup recovery pass re-queues datasets orphaned by a restart (`services/pipeline/recovery.py`, `PIPELINE_RECOVER_STUCK_ON_STARTUP`). The only periodic loop is belief decay (every 6 h).

---

## 4. System Architecture

### 4.1 Implemented architecture

```mermaid
flowchart TB
    subgraph Client["Browser"]
        SPA["React 19 SPA<br/>Vite · Zustand · ECharts"]
        WSC["WebSocket chat client"]
    end

    subgraph API["FastAPI process (Cloud Run)"]
        MW["Middleware<br/>CSRF · Security headers · CORS · Rate limit"]
        R["40+ routers<br/>auth · datasets · chat · dashboard · charts · ai<br/>semantic · query v2 · projects · workspace · dlt<br/>privacy · reports · notifications · beliefs · feedback"]
        PIPE["Dataset pipeline (in-process task)<br/>load → clean → normalize → profile<br/>→ column suggestions → domain → save → vector index"]
        CHAT["ChatPipeline<br/>guards → context → agent → synthesis"]
        AG["Agents<br/>BaseAgent ReAct · Chat · KPI · Chart · Profile · EDA"]
        KPIS["KPI engine (deterministic, Polars)"]
        CHARTS["Chart render service<br/>hydrate · semantics · overlays"]
        SEM["Semantic layer<br/>intent → validate → compile SQL"]
        QE["DuckDB query executor + repair"]
        LLM["LLM router<br/>roles · fallbacks · budget · BYOK"]
    end

    subgraph Data["State"]
        MG[("MongoDB<br/>users · workspaces · uploads · profiles<br/>blueprints · conversations · sessions<br/>query_log · audit · traces")]
        DISK[("Local disk<br/>uploads/ · faiss_db/ · chroma_db/<br/>data/query_cache")]
        S3[("S3 (optional)")]
        FDB[("FalkorDB (optional)<br/>knowledge graph")]
        RDS[("Redis (optional)<br/>cache / WS limits")]
    end

    subgraph Ext["External"]
        OR["OpenRouter<br/>9 models"]
        BYOK["BYOK providers"]
        GCP["Google OAuth / Sheets"]
        DBX["Postgres / MySQL / MongoDB"]
    end

    SPA -->|"HTTPS + HttpOnly cookie"| MW
    WSC -->|"WSS /api/chat/ws"| MW
    MW --> R
    R --> PIPE
    R --> CHAT
    R --> KPIS
    R --> CHARTS
    R --> SEM
    R --> QE
    CHAT --> AG
    AG --> QE
    AG --> LLM
    CHAT --> LLM
    SEM --> QE
    KPIS --> DISK
    PIPE --> MG
    PIPE --> DISK
    PIPE --> S3
    PIPE --> LLM
    R --> MG
    R --> FDB
    LLM --> OR
    LLM --> BYOK
    R --> GCP
    R --> DBX
    R --> RDS
```

### 4.2 Component responsibilities

| Layer | Modules | Notes |
|---|---|---|
| Router layer | `api/*/routes.py` | Thin for most domains (datasets, dashboard), thick for chat (`api/chat/routes.py`, 936 lines with WS protocol) |
| Orchestration | `services/chat/pipeline.py`, `agents/*` | Single chat pipeline replaces earlier duplicated chat services (documented in module docstring) |
| Domain services | `services/ai`, `services/pipeline`, `services/charts`, `services/intelligence`, `services/semantic`, `services/query`, `services/feedback`, `services/privacy`, `services/workspace`, `services/knowledge_graph` | Largest surface; some overlap between `services/ai` and `services/kpi` |
| Persistence | `db/database.py` (Motor), `services/pipeline/process.py` (sync PyMongo), `db/tenant_guard.py` | Two drivers by design (async reads, sync background writes) |
| Cross-cutting | `core/auth.py`, `core/rate_limiter.py`, `core/prompt_sanitizer.py`, `services/prompt_injection_guard.py`, `services/observability/metrics.py`, `agents/telemetry` | Security, limits, telemetry |

### 4.3 Frontend↔backend communication

- **REST** for everything except chat streaming; base URL from `VITE_API_URL` (default `http://localhost:8000/api`), `withCredentials: true`.
- **WebSocket** `/api/chat/ws`, token via query param or cookie, application-level ping/pong plus a 30 s server heartbeat with a 90 s dead-client cutoff, and `clientMessageId` deduplication of retried messages.
- **Client resilience:** axios interceptor retries 429/502/503/504 with exponential backoff (1/2/4 s), performs a single-flight `/auth/refresh` on 401 and replays the original request once.
- **Route overlap (Verified):** `chat_router` is mounted twice — at `/api/chat` and again at `/api` — which exposes conversation endpoints under two prefixes and makes the surface harder to reason about.

### 4.4 Proposed vs implemented

`docs/architecture/HANDLING_BILLIONS_OF_ROWS.md` and `docs/features/INSTANT_SQL_ON_BILLIONS.md` describe a scale story beyond what the running system does by default. What is implemented: DuckDB memory/thread limits, AQP toggle with approximate aggregates, row-count pre-checks, result TTL, query timeout/queue/concurrency caps. What is not implemented as described: no warehouse pushdown, no distributed query layer, no partitioned/catalogued storage — data is loaded from local Parquet into DuckDB per query.

---

## 5. Complete Feature Inventory

Status key: **Implemented** = usable end-to-end · **Partial** = works but a leg of the journey is missing · **Prototype** = code exists, not productised · **Planned** = documented only · **Unclear** = cannot confirm.

### 5.1 Onboarding, identity, account

| Feature | Purpose | Status | Evidence | Dependencies | Known limitations |
|---|---|---|---|---|---|
| Email/password registration + login | Account creation | Implemented | `api/auth/routes.py`, `services/auth/service.py` | MongoDB, bcrypt, JWT | No email verification, no password reset flow found |
| Google OAuth | Frictionless signup | Implemented | `/api/auth/google`, callback handler | Google credentials | Private Google Sheets still unsupported |
| Cookie session + refresh rotation | Long-lived sessions without JS token exposure | Implemented | `core/auth.py`, `services/auth/sessions.py`, `sessions` TTL index | MongoDB | CSRF enforcement off by default (`CSRF_ENABLED=false`) |
| Device/session management | Revoke other sessions | Implemented | `/api/auth/sessions`, `SessionsSection.jsx` | Sessions | — |
| Workspaces + member roles | Team tenancy | Implemented | `api/workspace/routes.py`, `core/permissions.py`, `TeamManagement.jsx` | MongoDB | No invitations/email flow — members added by user id/email directly |
| BYOK API keys | User-supplied LLM keys | Implemented but disabled | `api/api_keys/*`, `services/api_keys/service.py`, `ApiKeysSection.jsx` | `BYOK_ENABLED=true`, `DB_ENCRYPTION_KEY` | Off by default; docs elsewhere still say "don't ship BYOK" |

### 5.2 Data ingestion

| Feature | Purpose | Status | Evidence | Dependencies | Known limitations |
|---|---|---|---|---|---|
| CSV/XLSX upload | Primary ingestion | Implemented | `POST /api/datasets/upload` → `enhanced_dataset_service.upload_dataset` | Local disk (or S3) | Extension allowlist only (`ALLOWED_FILE_TYPES=csv,xlsx,xls`); MIME check is warning-only |
| Duplicate detection | Avoid re-ingesting same file | Implemented | SHA-256 `content_hash` + workspace-scoped index | — | Duplicate returns 409 with existing dataset |
| Tiered size limits | Cost/abuse control | Implemented | `services/datasets/size_limits.py`, `TIER_FILE_SIZE_LIMITS_MB` | User tier field | Tier derived from user doc fields; no billing integration |
| Google Sheets import | No-file ingestion | Implemented | `POST /api/datasets/import-gsheet`, `_download_google_sheet` | Public sheet | Auth-walled sheets rejected with a clear message |
| PostgreSQL / MySQL / MongoDB connectors | Direct DB analysis | Implemented | `services/databases/connectors/*`, `api/databases/routes.py` | Network reachability, `DB_ENCRYPTION_KEY` | Credentials Fernet-encrypted; no SSH tunnel/private-link |
| Schema discovery + FK detection | Relationship awareness | Implemented | `services/databases/schema_discovery.py`, `RelationshipGraph.jsx` | Connector | Single-level; no cross-connection joins |
| dlt connector catalogue (37 sources) | SaaS ingestion | **Broken** | `services/dlt/sources.py`, `api/dlt/routes.py`, `ConnectorsPage` | `dlt` package — **not installed or declared** | `/api/dlt/sources` lists metadata, but any setup/sync raises `ModuleNotFoundError` |
| TSV import | Advertised in connector catalog | **Not supported** | `connectorCatalog.js` lists `tsv`; `ALLOWED_FILE_TYPES` excludes it | — | UI advertises a format the backend rejects |
| Cross-dataset joins | Combine uploads | Planned | Listed as gap in `docs/COMPETITIVE_STRATEGY.md` §5 | — | Not implemented |

### 5.3 Processing, quality, semantics

| Feature | Purpose | Status | Evidence | Dependencies | Known limitations |
|---|---|---|---|---|---|
| Tier-1 processing pipeline | Fast ingestion (<5 s target) | Implemented | `services/pipeline/process.py` (`_PROGRESS_MAP`) | Polars, MongoDB | Runs in-process; no queue → contention under load |
| Structural fixers | Header/type/unpivot repair | Implemented | `structural_fixers.py`, `unpivot_fixer.py`, `date_fixer.py`, `category_fixer.py` | — | Heuristic; each has unit tests |
| Column profiling | Types, cardinality, roles, semantic types | Implemented | `services/profiling/*`, `services/ai/kpi_profiler.py` | Polars | — |
| Domain detection | Pick a vertical template | Implemented | `services/intelligence/domain_detector_llm.py`, `domain_hypothesis.py` | 1 LLM call | Skipped for small datasets |
| Cleaning manifest + per-action approval | Human-in-the-loop data quality | Implemented | `services/cleaning/mutation_engine.py`, `api/datasets/routes.py` (`cleaning-action`, `apply-cleaning`), `DataBriefing.jsx` | Parquet rewrite + downstream refresh | Bulk approve is all-or-nothing per run |
| Cleaning guard in chat | Refuse analysis on unreviewed data | Implemented | `services/chat/cleaning_guard.py`, called in both chat paths | Manifest state | Blocks *number-changing* actions; label renames only warn |
| Entity/relationship discovery | Know what a row represents | Implemented (heuristic + LLM) | `services/intelligence/entity_detector.py`, `relationship_detector.py`, `hierarchy_inference_v2.py` | — | Accuracy not verified here; benchmark assets exist |
| Ontology assumptions state machine | "Act-then-validate" for hierarchies | Partial | `api/assumptions/routes.py`, `semantic_assumptions` indexes | MongoDB | No dedicated UI surface found |
| PII detection / redaction | Privacy controls | Implemented | `services/privacy/*`, `api/privacy/routes.py`, `PrivacySettings` endpoints | — | Regex+heuristic detection; no ML classifier |
| Analysis-ready summary | "Is this data fit to analyse?" | Implemented | `GET /api/datasets/{id}/analysis-ready`, `services/datasets/analysis_ready.py` | — | — |

### 5.4 Insight, dashboard, visualisation

| Feature | Purpose | Status | Evidence | Dependencies | Known limitations |
|---|---|---|---|---|---|
| Deterministic KPI cards | The core "value in 5 seconds" | Implemented | `services/ai/intelligent_kpi_generator.py` (810 lines + 6 submodules) | Polars | Capped at 6 KPIs by default |
| KPI personas | Same data, different audience | Implemented | `services/ai/personas.py`, `personaStore.js`, `PersonaBar.jsx` | — | Persona must be supplied in metadata |
| KPI override / edit | User-adjusted KPI definitions | Partial | `PUT /api/datasets/{id}/kpis/{kpi_id}` | — | Override API exists; scope is value/label-level, not governed-metric-level |
| AI dashboard blueprint | Components + layout from data | Implemented | `services/ai/ai_designer_service.py`, `POST /api/ai/{id}/design-dashboard` | LLM `layout_designer` role | Blueprint quality unmeasured here |
| Chart hydration | Fill blueprint charts with data | Implemented | `POST /api/ai/{id}/retry-chart`, `hydrate-charts` | DuckDB/Polars | Persistence match can silently miss when titles are normalised (documented in `CHART_SYSTEM.md`) |
| 28+ chart types | Broad visual coverage | Implemented with gaps | `prompts/chart.py`, `services/charts/hydrate.py`, `plotlyToECharts.js` | ECharts | `facet`/`small_multiples` map to plain line/scatter — not true grids |
| Semantic types + auto-layout | Correct formatting ($, %, baselines) | Implemented | `services/charts/semantic_types.py` | — | 28 unit tests in `services/tests/test_semantic_types.py` |
| Cross-filtering, brush, drill-down | Exploratory analysis | Implemented | `DashboardComponent.jsx`, `dashboardActionStore.js`, `applyDimEffect` | Shared ECharts group | Filters are session-only; no URL state or sharing |
| Correlations | Statistical relationships | Implemented | `GET /api/dashboard/{id}/analytics/correlation`, `CorrelationMatrix.jsx` | SciPy | — |
| Surprising-pattern engine | Non-obvious insight surfacing | Implemented | `services/ai/surprising_patterns.py` (BH-FDR corrected) | Polars/SciPy | Significance depends on sample size |
| Anomalies | Outlier detection + investigation | Implemented | `services/analysis/advanced_stats.py`, `services/anomaly_investigator/*`, `AnomalyFeed.jsx` | scikit-learn | — |
| Insight accept/reject/dismiss | Feedback loop | Implemented | `api/insights/routes.py`, `InsightFeedback.jsx` | MongoDB | Feeds learning system — effect unmeasured |
| Predictive questions | Suggested next questions | Implemented | `services/predictive_questions/*` (~400-line template library) | — | Template-driven, not model-generated |
| Narrative/story | Plain-English summary | Implemented | `services/narrative/story_weaver.py` | LLM `narrative_story` | Deterministic scaffolding + LLM prose |
| Chart bookmarks / layout snapshots | Save/restore dashboard layout | Partial | `api/datasets/layout_snapshots.py` | MongoDB | Restore UI removed (documented in `CHART_SYSTEM.md` §3) |
| PDF report export | Shareable artefact | Implemented | `GET /api/reports/{dataset_id}/pdf`, `services/report/pdf_generator.py` | WeasyPrint | No scheduling/email delivery |
| Scheduled / proactive reports | Push insights to users | **Not implemented** | No scheduler/queue in repo; `docs/COMPETITIVE_STRATEGY.md` marks it "BUILT" | — | Only on-demand notification triggers exist |

### 5.5 Conversation & analysis

| Feature | Purpose | Status | Evidence | Dependencies | Known limitations |
|---|---|---|---|---|---|
| Streaming chat (WS) | Primary interaction | Implemented | `api/chat/routes.py` WS + `services/chat/pipeline.py` | LLM, DuckDB | **Unauthenticated fallback** (§10.1) |
| Multi-turn memory | Context across turns | Implemented | `context_loader.load_context`, conversation messages in synthesis | MongoDB | Windowed by `ContextWindowManager` |
| Message branching / regenerate | Compare answer versions | Implemented | `services/conversations/message_tree_service.py`, `VersionSwitcher.jsx` | MongoDB | — |
| SQL generation + repair | Grounded answers | Implemented | `services/query/executor.py`, `sql_repair_agent.py` | DuckDB, LLM | Repair is rule-first; LLM validators non-blocking |
| Stats tools in agent | Correlation/tests/anomalies mid-conversation | Implemented | `ChatAgent._handle_stats` | SciPy/sklearn | Requires a prior SQL observation |
| RAG over history/schema | Retrieve similar prior queries | Implemented | `faiss_vector_service`, `services/rag/hybrid_search.py` (BM25 optional) | FAISS | Index is per-dataset, local disk |
| Belief store / novelty | "Have we said this before?" | Implemented | `services/belief/…`, `agents/belief/belief_store.py`, decay task | ChromaDB + embeddings | Noisy on small datasets; 1.3 GB model preloaded at boot |
| Correction capture + rewrite | Learn from user fixes | Implemented | `services/feedback/*`, `correction_rewriter` in chat pipeline | LLM classification | Effect on accuracy unmeasured |
| Governed semantic query | Metric-accurate answers | Implemented (backend) | `api/semantic/routes.py`, `services/semantic/*` | Metric definitions | No UI to define metrics; LLM validation gate is non-blocking |
| Async SQL editor | Analyst power tool | Partial | `api/v2/query_routes.py`, `SqlEditorPage.jsx` | DuckDB | "AI Fix"/"Explain" call routes that don't exist (§11.2) |
| Multi-agent debug endpoint | `POST /api/agentic/analyze` | Prototype | `api/agentic/routes.py`, `agents/multi/*` | — | Not surfaced in main UI flow |
| LangGraph QUIS graph | Cyclic plan/critique analysis | **Orphaned** | `agents/quis/quis_graph.py` (only tests import it) | langgraph | Never wired; `enhanced_quis` is the live path |
| Project notebook | Analysis container with cells + journey | Implemented | `api/projects/routes.py`, `ProjectNotebookPage.jsx` | MongoDB | Cell types limited; "journey next question" is template-driven |

---

## 6. Data Processing & Analytics Architecture

### 6.1 Supported sources and formats

- **Files:** CSV, XLSX, XLS (`ALLOWED_FILE_TYPES`). Encoding detection via `charset-normalizer` with latin-1 fallback; delimiter sniffing in `services/pipeline/load.py`.
- **Google Sheets:** public CSV export URL.
- **Databases:** PostgreSQL (asyncpg), MySQL (pymysql-style), MongoDB, Supabase (Postgres-compatible).
- **dlt SaaS sources:** catalogued (37) but **not operational** — dependency missing.

### 6.2 Execution sequence

**Tier 1 — runs on upload, in-process, target <5 s** (`services/pipeline/process.py`, stages from `_PROGRESS_MAP`):

1. `loading` (5%) — `load_dataset()`: read with Polars, detect encoding/delimiter, coerce numeric columns where safe.
2. `cleaning` (15%) — `clean_dataframe()`: header normalisation, triage of duplicates/nulls, quality metrics computed (also stored for the quality badge).
3. `normalizing` (25%) — `normalize_column_names()` + structural fixers (date/category/unpivot candidates *detected*, not applied).
4. `profiling` (50%) — `profiling_engine`: deterministic per-column stats, roles, semantic types. **No LLM.**
5. `column_suggestions` (55%) — `suggest_cleaning_actions()`: LLM proposals for renames/merges, confidence-gated (`COLUMN_CLEANING_CONFIDENCE_AUTO` 0.85 / `SUGGEST` 0.50, max 50 candidates).
6. `domain_detection` (75%) — one lightweight LLM call (`llm_domain_detector`) with template validation; skipped below `SMALL_DATASET_THRESHOLD`.
7. `saving` (85%) — write `uploads` document + `dataset_profiles`; Parquet cache written; cleaning manifest persisted as *pending*.
8. `vector_indexing` (95%) — FAISS chunk/query index build.
9. `completed` (100%).

Guards: `PIPELINE_TIMEOUT` (120 s) scaled by file size up to `PIPELINE_TIMEOUT_MAX` (1800 s); compare-and-swap `pending → running` for idempotency; tenant assertion before every write; failure marks the dataset `failed` with a message; startup recovery re-queues orphans.

**Tier 2 — on demand** (`services/pipeline/on_demand.py`): `ensure_kpis`, dashboard blueprint, insights, QUIS analysis. Pattern is cache-check → compute → cache-write.

**Tier 3 — per interaction:** chart hydration, per-chart explanation, correlation refresh, anomaly investigation.

### 6.3 Deterministic vs AI

| Stage | Deterministic | AI |
|---|---|---|
| Parsing, type coercion, dedupe | ✅ | — |
| Profiling, roles, semantic types | ✅ | — |
| Domain detection | fallback pattern scoring | ✅ (1 call) |
| Cleaning suggestions | detection of candidates | ✅ proposals |
| KPI selection/value/comparison/forecast | ✅ entirely | — |
| Dashboard layout + chart choice | validators/formatting | ✅ blueprint |
| Chart data | ✅ (DuckDB/Polars) | — |
| Chart explanation / narrative | numbers | ✅ prose |
| Question answering | SQL execution | ✅ NL→SQL, synthesis |
| Insight ranking | statistics (BH-FDR) | prose |

This split is the strongest architectural idea in the codebase: *AI chooses, math computes.*

### 6.4 Missing values, outliers, data quality

- Quality metrics computed at clean time (`calculate_quality_metrics`) and surfaced via `DataQualityIndicator` and the Briefing page.
- Null handling: profiling reports null rates; KPI aggregation drops nulls per column; cleaning manifest can propose drops/merges (user-approved).
- Outliers: `anomaly_detector` (IsolationForest/z-score) in `advanced_stats`; KPI cards compute rolling-baseline z-scores and flag anomalies.
- **Limitation (Verified by inspection):** row-level exclusions are never applied automatically — the design deliberately requires approval, which is correct for trust but means "dirty" datasets can sit blocked until the user acts.

### 6.5 Dataset storage, isolation, deletion

- **Storage:** file at `uploads/datasets/{user_id}/{uuid}.{ext}` plus a `.parquet` cache; document in `uploads` with `user_id` **and** `workspace_id`; `content_hash` for dedupe; optional S3 mirror when `S3_ENABLED`.
- **Isolation:** `db/tenant_guard.py` enforces workspace-scoped reads on nine collections (`uploads`, `dataset_profiles`, `dataset_intelligence`, `dataset_analytics`, `pipeline_stages`, `projects`, `project_sources`, `project_cells`, `semantic_assumptions`). `assert_doc_workspace` guards document-level access. This is a genuine, fail-closed implementation — better than the `docs/SECURITY.md` description implies.
- **Gaps (Verified):** several services still query `uploads` directly by `_id` without the guard (e.g. `services/pipeline/on_demand.py:84` `find_one({"_id": dataset_id}, …)`), so the guard is not yet universal.
- **Deletion:** `DELETE /api/datasets/{id}` → `enhanced_dataset_service.delete_dataset` (soft-delete flags + file removal). TTL indexes purge `chunks`, `query_log` and `sessions`. No "hard purge everything for this user" job was found.

### 6.6 Large datasets

Implemented controls: per-connection DuckDB `memory_limit` (2 GB) and `threads` (4), temp directory spill, query timeout (120 s), queue cap (20) and worker cap (4), Approximate Query Processing toggle, `MAX_ROWS_WARNING_THRESHOLD` (10 000), KPI downsampling with estimated-value flagging, chart hydration row cap (10 000), `AGENT_MAX_CONTEXT_ROWS/COLS` for prompt context. Result sets are stored in MongoDB with a 24 h TTL.

**Honest limit:** the path is single-node, single-file DuckDB. Nothing in the running system supports billions of rows at interactive latency, whatever the docs describe.

### 6.7 Correctness and performance limitations

- Aggregation choice is heuristic (skew-based sum/median), not business-aware unless a rule or metric definition exists.
- LLM domain misclassification propagates into KPI templates; the validator only checks that the returned id exists.
- Chart hydration persistence keys on component `id → title → config signature`, which can silently skip (documented in `CHART_SYSTEM.md`).
- `POST /api/datasets/{id}/kpis` path recomputes KPIs on cache miss — the first dashboard load after a cache flush is materially slower.
- Every upload triggers a ~1.3 GB embedding model load at process start (preloaded in `main.py`), which dominates cold-start time on Cloud Run.

---

## 7. AI Architecture & Capabilities

### 7.1 Providers and configuration

OpenRouter is the primary gateway (`llm/router.py`). Nine models are mapped to 25+ roles with ordered fallbacks; every role has a documented rationale in `core/config.py` comments (cost per million tokens, strengths, intended tasks). BYOK can override per user, and an optional Colab/Ollama tunnel can take over `sql_generator`/`sql_repair`.

Fallback chain behaviour: on auth errors a cooldown is set (`_auth_error_cooldown_until`); on budget exhaustion the call is refused before dispatch; on provider failure the next model in the role's list is tried; prompt-size fit is checked (`_prompt_fits_model`) before dispatch.

### 7.2 Agent design

`agents/base_agent.py` is a hand-rolled ReAct loop:

- **Reason:** first turn uses a *planner* prompt (`intent_engine` role, JSON, 256 tokens) to choose one tool; later turns use a *reasoning* prompt (`complex_analysis` role, 32 tokens) returning a tool name or `DONE`. If the planner fails, it defaults to the first tool; if reasoning fails, it returns `DONE`.
- **Act:** tool call under a circuit breaker, a fail-closed write-permission check (`ALLOW_WRITE_TOOLS`), and per-agent concurrency limiting.
- **Observe:** `ToolResult` with a reasoning summary; the loop breaks after a successful `memory` call or at `MAX_ITERATIONS = 5`.
- **Synthesize:** narrative prompt (`narrative_story`). `ChatAgent` deliberately overrides this with a cheap placeholder because `ChatPipeline` performs the authoritative synthesis (documented in the override comment — a deliberate cost optimisation).
- **Guardrails:** prompt-injection sanitisation on entry, correlation id, run timeout (`AGENT_RUN_TIMEOUT` 300 s), token budget per run, trace + audit persistence.

### 7.3 Chat pipeline (the flagship AI feature)

`services/chat/pipeline.py` — 9 stages, ids/roles in parentheses:

1. Off-topic guard, vocabulary-based, no LLM (`prompts/guards.check_off_topic`).
2. Context load in parallel: dataset summary, RAG chunks, memory, privacy controls (`context_loader.load_context`).
3. **Cleaning guard** — blocks analysis if number-changing cleaning actions are pending; redirects to the Briefing.
4. Scope guard — query must reference data terms or known columns.
5. Stored correction rewrite (`correction_rewriter.apply_corrections`) — cross-session learning.
6. Query understanding (`services/ai/query_rewrite.understand_query`): fast-path routing for obvious cases, LLM intent extraction + enrichment, post-validation fallback to the original query, archetype detection.
7. Semantic routing — `conversational` queries get a canned capability message (no LLM spend).
8. ReAct agent run over `sql`, `stats`, `rag`, `memory`.
9. Synthesis with archetype-aware prompt + quality gate (**log-only**) + style/humanisation passes; persistence and background learning run as a separate task.

Streaming shares stages 1–8 and streams synthesis tokens.

### 7.4 Prompt management

`prompts/` is a structured package (`chat`, `sql`, `chart`, `kpi`, `dashboard`, `narrative`, `react`, `guards`, `builder`, `schema_scoper`, `measure_templates`, `output_format`, `version`, `_identity`). Token budgets are registered at startup (`init_token_budgets`). A `PROMPT_VERSION` (`2026.09.1`) and `AGENT_CONFIG_VERSION` are stamped on traces and audits so outputs can be tied to the exact prompt generation.

### 7.5 RAG, vector search, memory

- **FAISS:** per-dataset chunk index and a query-history index (`services/datasets/faiss_vector_service.py`), LRU-capped in memory (`CHUNK_INDEX_CACHE_MAX=100`).
- **Hybrid search:** BM25 (lazy import) + vector, with a cross-encoder reranker initialised lazily (`services/rag/reranker_service.py`).
- **ChromaDB belief store:** semantic memory of "findings", with `calculate_semantic_surprisal` to decide novelty, plus a 6-hourly decay task so stale beliefs stop suppressing novelty.
- **Correction memory:** file-backed (`correction_memory.json`) plus MongoDB-backed feedback stores.

### 7.6 Hallucination prevention and output validation

| Mechanism | Status | Evidence |
|---|---|---|
| Answers grounded in executed SQL | Implemented | `query_executor.execute_query` returns rows; synthesis prompt receives result snippets |
| SQL allowlist + forbidden keywords | Implemented | `SQLValidator.FORBIDDEN_KEYWORDS` / `ALLOWED_OPERATIONS` |
| Pre-execution dry-plan / AST validation | **Not implemented** | Doc acknowledges gap; only post-error repair |
| LLM intent/SQL validators blocking | **Not implemented** | `semantic_query_service` step 2 is explicitly labelled "non-blocking"; results only logged |
| Chart type / output whitelisting | Implemented | `core/output_validator.py`, `services/charts/chart_validator.py`, `explanation_validator.py` |
| KPI value provenance | Implemented | `ProvenanceInfo` on KPI cards; `query_log` + show-SQL |
| Trust verifier against stored metrics | Implemented | `services/trust/verifier.py` — confidence from metric coverage, warning-only |
| Response quality gate | Implemented but log-only | `prompts/chat.check_response_quality` |
| Checkpoint confirmation for risky queries | Implemented | `services/semantic/checkpoint_gate.py` → `requires_confirmation` |

**Net:** hallucination is mostly prevented by *not letting the model produce numbers* — the deterministic KPI engine and DuckDB execution carry that weight. The weaker link is *interpretation* (which column, which aggregation, which comparison), where validation exists but does not block.

### 7.7 Cost, latency, failure handling

- Per-user and global daily budgets enforced before the call; per-role model choice optimised for price (`deepseek_v4_flash` for structured output, `mistral_nemo` for titling).
- Priority semaphore keeps background work from starving interactive chat.
- Circuit breakers registered per tool (`tool:sql`, `tool:profiler`, `tool:rag`, `tool:memory`, `tool:classifier`) with fail thresholds and reset windows.
- Degradation is generally graceful: agent errors produce an "I'm having trouble" answer rather than a 500; `/health` reports breaker state and LLM reachability.

### 7.8 Genuine AI vs deterministic "AI"

| Marketed as intelligence | Reality |
|---|---|
| KPI cards | Deterministic statistics (LLM only for domain label) |
| Insight/novelty ranking | Statistical tests + FDR correction; LLM writes prose |
| Chart recommendations | Rule engine (`chart_recommender.py`) + LLM blueprint |
| Anomaly detection | scikit-learn / z-scores |
| "Learns from corrections" | Real: rules stored and re-applied to the query string — but coverage/accuracy unmeasured |
| "Every insight compounds" | Partially real: beliefs persist and decay; nothing in the repo demonstrates compounding quality |

This is not a criticism — the deterministic core is why the product can claim accuracy at all — but the marketing language overstates the model's role in metric generation.

---

## 8. User Journeys

### 8.1 Entry and onboarding

`/` → landing page (hero, interactive demo, feature bento, pricing, FAQ) → `/register` or `/login` (or Google). `ProtectedRoute` gates `/app/*`; `initAuth()` runs on mount and the axios interceptor silently refreshes expired access tokens. After login the user lands on `/app/dashboard` — a **project hub** (`MainDashboard.jsx`), not an analysis view.

**Friction (Inferred from structure):** three parallel entry points to data exist — Projects, Datasets (`/app/datasets`) and Connectors (`/app/connectors`) — with overlapping purposes. A new user has no single obvious next action; the hub shows projects, notifications, and a "create project" CTA, while the Datasets page is reachable from the sidebar as "Workspace".

### 8.2 Getting to a first result (primary path)

1. **Create project** (`CreateProjectModal`).
2. **Add data** — upload CSV/Excel, pick an existing dataset, or connect a database (`AddData` tabs in `ProjectNotebookPage`).
3. **Wait for Tier-1 processing** — modal/polling against `/api/datasets/{id}/stages`; sub-5-second target; failures surface a message and a retry (`reprocess`).
4. **Data Briefing** (`/app/datasets/:id/briefing`, `DataBriefing.jsx`, 1 434 lines) — quality badge, cleaning manifest, per-action approve/reject, bulk approve, focus tags. This is the product's trust gate and the only place the "don't analyse dirty data" rule can be satisfied.
5. **Overview tab** — KPI strip (`MetricCard`/`MetricStrip`), chart grid (`DashboardComponent`), insights bar, cross-filter badge, correlation matrix, anomaly feed.
6. **Ask a question** — chat panel (WS). Possible outcomes: answer with table + narrative, guard redirect (off-topic), cleaning redirect (blocked), "I'm having trouble" (context failure).
7. **Save/reopen** — project cells, layout snapshots, bookmarks, conversation history (`ChatHistoryModal`).

### 8.3 Secondary journeys

- **SQL editor** (`/app/projects/:id/sql` or `/app/sql`): write/execute SQL against the dataset, results table, history drawer, cancel. **The "AI Fix" and "Explain" affordances call backend routes that do not exist** (see §11.2) — a visible dead end for the power-user path.
- **Playground** (`/app/playground`): free-form canvas of chart cards with config wells.
- **Observatory**: visual evidence panel and chat history modal components exist; the page exists in the tree but is **not routed** in `App.jsx` — unreachable.
- **Settings**: profile, sessions, API keys (BYOK), privacy/PII, usage analytics, team management.
- **Connectors**: catalogue → setup → sync. DB connectors work; dlt-backed ones cannot sync.
- **Reports**: download PDF for a dataset (no in-app report library).

### 8.4 Where users can get blocked or confused

| Point | Evidence | Severity |
|---|---|---|
| Chat silently authenticates as `default_user` when the token is absent/invalid | `api/chat/routes.py:243-246` | **Critical** (see §10.1) — but user-visible effect is "my data isn't found", not a clear auth error |
| Analysis blocked until cleaning is approved | `cleaning_guard.py` | Medium — correct by design, but the redirect must be understood |
| SQL editor's AI Fix always fails | client `/v2/sql/fix` has no route | Medium — looks like an AI failure, is a missing endpoint |
| TSV upload rejected though advertised | `connectorCatalog.js` vs `ALLOWED_FILE_TYPES` | Low |
| dlt connector setup/sync fails | missing `dlt` dependency | Medium |
| Project hub is not an analysis view; "Dashboard" means two different pages in the code | `MainDashboard.jsx` vs `Dashboard.jsx` | Low (naming) |
| Observatory components exist but the page is unrouted | `observatory/ObservatoryPage.jsx`, absent from `App.jsx` | Low |
| Blueprint chart data can fail to persist across reloads | documented in `CHART_SYSTEM.md` §4 note | Low/Medium |

### 8.5 Transparency and feedback

Strong: provenance on KPI cards, show-SQL in chat, visible guard messages, cleaning manifest with rationale per action, agent traces, usage analytics, per-chart "AI Explain", data quality indicator.
Weak: the quality gate logs but never tells the user; trust-verifier warnings are not surfaced; no confidence indicator on free-form answers; no way for the user to see *which model* answered without inspecting requests.

---

## 9. Backend & Database Assessment

### 9.1 API design

- **Scale:** ~110 route handlers across 40 modules; versioned inconsistently (`/api/v2/...` semantic and query, everything else unversioned).
- **Validation:** Pydantic request models on most POST/PUT paths (`api/*/schemas.py`); query params bounded (`page`, `limit` caps).
- **Consistency:** decent for a project this size, but with overlap — `analysis_router` mounted at both `/api/ai` and `/api/analysis`, `chat_router` mounted twice, a commented-out route left in `api/ai/routes.py` (`dashboard-story`).
- **Error handling:** global JSON sanitiser converts NaN/Inf to `null` and datetimes to ISO (`main.py:CustomJSONResponse`) — a real production concern handled well. Handlers generally return typed 4xx messages.
- **Rate limiting:** SlowAPI groups per endpoint class (`RateLimits.DATASET_UPLOAD`, `CHAT_MESSAGE`, `AUTH_LOGIN`, …) plus a WebSocket connection limiter.

### 9.2 Data model

MongoDB, ~30 collections. Index creation is centralised and thoughtful (`db/database.py:create_indexes`):

- Unique: `users.email`, `users.username`, `user_settings.user_id`, `chunks.chunk_id`, `sessions.refresh_token_hash`, `kpi_configs(user_id,dataset_id)`, `db_relationships(connection_id,user_id)`.
- Tenant-first compounds: `uploads(workspace_id,is_active)`, `(workspace_id,upload_date)`, `(workspace_id,content_hash)`, `projects(workspace_id,updated_at)`, `project_cells(workspace_id,project_id,order)`, `semantic_assumptions(workspace_id,dataset_id,state)`.
- TTL: `query_log.ttl_expire_at`, `chunks.expire_at`, `sessions.expires_at`.
- Partial unique index on `user_api_keys(user_id, provider)` where `is_active: true`.

**Weaknesses:** no schema validation at the database layer (documents are dict-shaped); `uploads._id` is a UUID string while several other collections use ObjectId (mixed id types — `core/objectid_utils.py` exists to cope); sync and async drivers both in play, so transactionality across the pipeline is not guaranteed.

### 9.3 Authorisation and tenant isolation

- Every dataset route depends on `get_current_user` and derives `workspace_id` from the user document.
- `db/tenant_guard.py` is fail-closed: `tenant_scope_query` **raises** if no workspace is supplied, and `assert_doc_workspace` rejects cross-workspace documents.
- `core/permissions.py` defines hierarchical RBAC with a permission map.
- **Gap (Verified):** role checks are defined but not consistently enforced in routes — `has_permission` is available, yet most dataset/analysis routes gate only on authentication. A `viewer` can call analysis endpoints. (Inferred from absence of `require_permission` dependencies in route signatures.)

### 9.4 Upload and input security

- Extension allowlist, streaming size enforcement, SHA-256 hashing, non-root container, CSV formula-injection detection (`_check_csv_formula_injection`), MIME verification (warning-only by design), SQL allowlist, prompt-injection guard.
- **Gap:** MIME mismatch is logged but not rejected; a renamed binary with a `.csv` extension proceeds to the loader (which will fail later, but after disk write).

### 9.5 AI-generated code/query execution risk

Low risk by design: DuckDB runs against in-memory/Parquet dataframes, not the server filesystem, and the SQL text is filtered against a forbidden-keyword list (no `ATTACH`, `COPY`, `LOAD_FILE`, `CREATE TABLE`, etc.). `ALLOWED_OPERATIONS` is advisory rather than a parse-level allowlist, so its safety comes from the keyword denylist. No Python sandbox exists — good decision.

### 9.6 Resource limits, concurrency, recovery

- Limits: pipeline timeout scaled to size, DuckDB memory/threads, query timeout/queue/workers, agent timeout/concurrency, LLM concurrency, per-user and global LLM budgets, file-size tiers.
- Concurrency: per-dataset KPI file locks (`_kpi_file_locks` in `api/datasets/routes.py`), mutation lock in `mutation_engine`, compare-and-swap status transitions.
- Recovery: startup re-queue of stuck datasets; circuit breakers; retry with backoff in the client (not the server) for transient statuses.

### 9.7 Observability

Correlation IDs propagated into log records (`_CorrelationFormatter` + `CorrelationFilter`), OpenTelemetry spans for agent run/reason/act/synthesize, `agent_traces` collection with tool I/O and LLM metadata, `audit_service` (hashed queries, GDPR export/erase), `query_log` with TTL, `/health` (Mongo ping, LLM router, Colab reachability, breaker states) and `/health/agents`.

### 9.8 Test coverage

| Suite | Result | Notes |
|---|---|---|
| Backend collection | **504 tests collected** | `pytest --collect-only`, no errors |
| `tests/unit` + `tests/integration` | **422 passed, 3 failed** | Failures are `tests/unit/test_quis_cache.py` — they pass when the file runs alone (`4 passed`), i.e. **order-dependent test pollution**, not a broken feature |
| `services/tests/` | Not executed here | Includes chart/semantic/KPI/entity suites |
| Frontend (Vitest) | **128 tests, 126 passed, 2 failed** | Failures are in `renderers/__tests__/integration.test.jsx` (theme/background assertions) |

Coverage skews toward pure logic (fixers, KPI, semantic types, validators, tenant guard, token budget, circuit breaker). There is essentially **no end-to-end test** of upload → briefing → dashboard → chat, and no test of the WebSocket auth path.

### 9.9 Deployment readiness

Present: multi-stage Dockerfile, non-root user, healthcheck, Cloud Run configs, CI with Workload Identity and post-deploy health gate, `.dockerignore`, dev bootstrap script (`execute.sh`).
Missing: frontend deployment artefacts, infrastructure for MongoDB/Redis/FalkorDB, migrations run automatically (only two manual scripts in `migrations/`), secret manager integration (env-var based), and any multi-instance coordination (no shared queue, local-disk state).

---

## 10. Security, Performance & Reliability

### 10.1 CRITICAL — WebSocket chat accepts unauthenticated connections

**Verified (static).** `api/chat/routes.py:243-246`:

```python
dev_user_id = getattr(settings, "DEV_USER_ID", "default_user")
if (getattr(settings, "ENVIRONMENT", "development") == "development"
        or getattr(settings, "DEBUG", True)
        or not getattr(settings, "REQUIRE_AUTH", False)):
    user = {"id": dev_user_id, "workspace_id": "default_workspace"}
```

`core/config.py:Settings` defines **none** of `ENVIRONMENT`, `DEBUG`, `REQUIRE_AUTH`, or `DEV_USER_ID`. Consequently `getattr(settings, "ENVIRONMENT", "development")` always returns `"development"`, the condition is always true, and any client presenting no token — or an invalid one — is accepted as `default_user` in `default_workspace`.

Consequences: unauthenticated use of LLM budget against the global pool; access to conversations bound to `default_workspace`; a guaranteed "no data" experience for a legitimate user whose cookie expired mid-session. Note the Cloud Run deployment sets `ENVIRONMENT=production` as an environment variable, but nothing reads it into `Settings`, so it has no effect.

**Impact:** Critical. **Fix direction:** remove the fallback entirely, or gate it on an explicit `ALLOW_DEV_AUTH` flag that defaults to false and is never set in production.

### 10.2 HIGH — Stateful data on local disk with a multi-instance deployment

**Verified.** Uploads (`services/datasets/file_storage_service.py`, `base_path="uploads"`), Parquet caches, FAISS indices (`VECTOR_DB_PATH=./faiss_db`), ChromaDB beliefs (`./chroma_db`), SQL result cache (`./data/query_cache`), and correction memory (`./correction_memory.json`) all live on the container filesystem. The deployment config permits `--max-instances 100` with `--min-instances 1`.

Consequences: a second instance cannot see a dataset uploaded to the first; a cold start loses index/cache warmth; any scale-to-zero or redeploy destroys uploaded files while MongoDB still references them. The S3 path exists (`S3_ENABLED`, default **false**) and is not used for uploads by default.

### 10.3 HIGH — CSRF protection disabled by default

**Verified.** `CSRF_ENABLED = os.getenv("CSRF_ENABLED", "false")`. The middleware is registered outermost but inert unless the flag is set. The frontend already sends `X-CSRF-Protection: 1` on every request, so the switch can be flipped, but the default shipped is the unsafe one.

### 10.4 MEDIUM — CSP permits `unsafe-eval` and `unsafe-inline`

**Verified** (`main.py:SecurityHeadersMiddleware`). The rationale comment cites Plotly.js requiring `new Function()`, but the app is ECharts-only and loads Plotly only in an unreachable legacy renderer. `strict-dynamic` partially mitigates for modern browsers; the policy is still weaker than necessary.

### 10.5 MEDIUM — RBAC defined but not enforced on most routes

**Inferred from code structure.** `core/permissions.py` implements a complete role→action map, but route signatures depend on `get_current_user` rather than a permission dependency. A workspace `viewer` can therefore trigger analysis, run SQL and spend LLM budget. Team-management endpoints do check roles.

### 10.6 MEDIUM — Secrets in environment variables, no secret manager

**Verified.** `SECRET_KEY` and `DB_ENCRYPTION_KEY` are required env vars; the app refuses to start without them (good), and `services/encryption.py` refuses to encrypt with the placeholder value (good). Key rotation would require re-encrypting every stored credential and BYOK key.

### 10.7 MEDIUM — Advertised-but-unavailable surface

`dlt` connectors (`/api/dlt/*`) and the TSV format are exposed to users but cannot work. Frontend calls to `/v2/sql/fix`, `/v2/sql/explain`, `/v2/metrics`, `/charts/insights`, `/charts/dashboard/save|list`, `/datasets/{id}/summary` have **no backend implementation** (Verified by route enumeration; `/v2/sql/fix` is actively invoked by `SqlEditorPanel.jsx:383`).

### 10.8 Performance characteristics (observed from configuration, not measured)

| Factor | Observation |
|---|---|
| Cold start | ~1.3 GB embedding model preloaded in `startup_event` — the dominant boot cost; Cloud Run has no `--cpu-boost`/min-instances>1 |
| Upload latency | Sub-5-second target for Tier 1; includes one LLM call |
| Chat latency | 2–4 sequential LLM hops (planner → tool → reasoning → synthesis) plus DuckDB; 120 s chat timeout, 300 s stream |
| Dashboard first load | KPI generation on cache miss; chart hydration per component |
| LLM cost | Default per-user $5/day, global $100/day — implies intentional cost ceilings, not unlimited usage |

### 10.9 Reliability behaviours worth noting

Positive: graceful LLM failure paths, circuit breakers per tool, dataset recovery on restart, idempotent pipeline transitions, client-side retry/refresh, health endpoints that report degraded dependencies rather than lying.
Negative: in-process background tasks mean a crashed instance strands work until restart; no dead-letter queue; LLM rate-limit storms degrade to canned messages rather than queuing; no backup/restore story for MongoDB or object storage in the repo.

---

## 11. Technical Debt & Incomplete Work

### 11.1 Documentation drift

| Document | Claim | Reality |
|---|---|---|
| `docs/SECURITY.md` §3 | "Confirmed TODO: `services/pipeline/process.py` hardcodes `workspace_id` to `user_id`… **Highest-priority real vulnerability**" | **Fixed.** `process.py` resolves the real workspace via `workspace_service.resolve_effective_workspace_id` and asserts tenancy on writes |
| `docs/COMPETITIVE_STRATEGY.md` §5 (4.1, 4.2) | "Scheduled reports — ✅ BUILT", "Anomaly alerts — ✅ BUILT" | Anomaly feed exists; **no scheduler exists**. Notifications are triggered on demand |
| `docs/COMPETITIVE_STRATEGY.md` §6 | "BYOK: don't copy" | BYOK is fully built and shipped behind `BYOK_ENABLED` |
| `docs/COMPETITIVE_STRATEGY.md` §4 | "User-editable metric UI missing" | Still accurate — but a `/v2/metrics` client call exists with no route |
| `backend/README.md` | `core/prompt_templates.py`; `services/agents/` | Neither path exists (`prompts/` and `agents/` at root) |
| `main.py` CSP comment | Plotly.js requires `unsafe-eval` | Plotly is not loaded by the dashboard renderer |
| `docs/SECURITY.md` product name | "DataSage" | Renamed to Signal |

### 11.2 Confirmed dead or broken surface

| Item | Evidence | Severity |
|---|---|---|
| `/v2/sql/fix` and `/v2/sql/explain` — called by the SQL editor, no route exists | `SqlEditorPanel.jsx:383`; route enumeration of `api/v2/query_routes.py` | High (user-facing) |
| `/v2/metrics`, `/charts/insights`, `/charts/dashboard/save|list`, `/datasets/{id}/summary` — client methods, no routes | `services/api.js:175, 574–…` | Medium |
| `agents/quis/quis_graph.py` (LangGraph, ~1 600 lines) — nothing in the app imports it | only `tests/unit/test_quis_*` reference it; live path is `services/analysis/enhanced_quis.py` | Medium (maintenance burden + misleading architecture) |
| `PlotlyRenderer.jsx` / `PlotlyAdapter.js` — lazily import `plotly.js-dist-min`, which is **not** in `package.json` | `PlotlyRenderer.jsx:353`; `package.json` has `echarts` only | Medium (fails if ever selected) |
| `api/debug/routes.py` — never registered | absent from `main.py` router list | Low (good hygiene, dead file) |
| `ObservatoryPage.jsx` — not routed | absent from `App.jsx` | Low |
| `layout_snapshots` restore UI removed | `CHART_SYSTEM.md` §3 | Low |
| Duplicated ownership: `services/auth_service.py` **and** `services/auth/service.py` | both present and imported | Low/Medium |
| Duplicated KPI surfaces: `services/ai/kpi_*` (8 modules) **and** `services/kpi/*` (5 modules) | both imported in different paths | Medium |
| Two chat mounts (`/api/chat` and `/api`) and two analysis mounts (`/api/ai`, `/api/analysis`) | `main.py` | Low |

### 11.3 Repository hygiene

- One-off maintenance scripts committed at `backend/patch_routes.py`, `backend/scripts/fix_chat_routes_indent.py`, `fix_data_prep_mode.py`, `patch_prompts.py`, `refactor_prompt_architecture.py` — evidence of in-place patching rather than migrations.
- Runtime artefacts in the tree: `backend/correction_memory.json`, `backend/entity_extraction_audit.jsonl`, `frontend/frontend.log`, `frontend/vite.log`, `frontend/dist/`, `frontend/dashboard.html`.
- **Real uploaded datasets are present on disk** under `backend/uploads/datasets/<user>/…` (gitignored, so likely not committed). They should be purged before any handover; if any were committed historically this is a privacy issue.
- Duplicate lockfiles (`package-lock.json` + `pnpm-lock.yaml`).
- Misplaced test module: `backend/services/knowledge_graph/primary_object_discovery_test.py` (inside the service package).

### 11.4 Hardcoded values and mock data

- **No mock data found in the product code paths** (searches for `mock`/`dummy`/`placeholder` in `backend/` return only legitimate uses: test doubles, redaction masks, a disabled Neo4j stub).
- Landing-page demo content (`components/landing/InteractiveDemo.jsx`, `DemoPage.jsx`) is illustrative — **Inferred** marketing mock, not live product data.
- Hardcoded operational values are mostly in `core/config.py` with env overrides (budgets, timeouts, limits, model pricing) — appropriate.
- Hardcoded *business* assumptions live in `services/kpi/templates.py` and `patterns.py` (column-name regexes, KPI formulas). These are the accuracy ceiling for non-standard schemas.

### 11.5 Architectural inconsistencies

1. **Two persistence styles in one pipeline** — async Motor for API reads, sync PyMongo inside the background pipeline (`services/pipeline/process.py:_get_db`).
2. **Tenant guard not universal** — enforced in routers and the pipeline, bypassed by direct `_id` queries in some services.
3. **Feature flags that hide built features** — BYOK off by default while the Settings UI offers it.
4. **In-process background work** under a deployment designed for horizontal scale.
5. **Chat duplicated at two mounts** with legacy payload shapes (`legacy_chat_message` handling in `api/chat/routes.py`).

### 11.6 Severity summary

| Severity | Count | Items |
|---|---|---|
| **Critical** | 1 | WebSocket auth fallback (§10.1) |
| **High** | 4 | Local-disk state vs multi-instance; CSRF default off; SQL editor AI endpoints missing; RBAC not enforced on routes |
| **Medium** | 8 | CSP strength; dlt dependency missing; unguarded `_id` queries; orphaned LangGraph pipeline; dual lockfiles; KPI module duplication; validators non-blocking; documentation drift |
| **Low** | 9 | TSV mismatch, dead client methods, unrouted Observatory, legacy renderer, duplicate mounts, staging scripts, misplaced test, log files, naming |

---

## 12. Product Maturity Assessment

### Classification: **Functional prototype — a strong MVP candidate**

Not a concept, not an early prototype: the core loop genuinely runs end-to-end in code, with real data processing, real SQL execution and real persistence. Not yet a production candidate, because a security bypass on the main conversational endpoint and non-durable state both break under real users.

| Dimension | Rating | Evidence |
|---|---|---|
| Core value delivery | **Strong** | Upload → profile → briefing → deterministic KPIs → grounded chat is fully implemented |
| Workflow completeness | **Moderate** | Analysis is complete; save/share/export partially (`PDF` yes, layout restore UI no, scheduling no) |
| Data correctness | **Moderate–Strong** | Deterministic metrics + SQL grounding; interpretation layer under-validated; aggregation heuristics unproven on non-standard schemas |
| Security & privacy | **Weak** | One critical auth bypass, CSRF off by default, RBAC unused, no secret manager; offset by real tenant guard, encryption, PII tooling, audit |
| Reliability | **Moderate** | Recovery, breakers, timeouts, idempotency exist; in-process jobs and local disk undermine them |
| Performance | **Unknown/Moderate** | Sensible limits configured; no measurement possible here; cold-start cost is a concern |
| Deployment | **Moderate** | Backend deploy is credible; frontend and stateful dependencies are not covered |
| UX | **Moderate** | Rich, dense, ambitious; three overlapping data entry points and two "dashboard" concepts |
| Operational cost | **Controllable** | Explicit budgets and cheap-model routing; embedding model + LLM usage are the main drivers |

### What would move it to MVP candidate
1. Close the WebSocket auth fallback.
2. Move uploads + indices to durable shared storage, or pin deployment to `--max-instances 1` with explicit acceptance of the trade-off.
3. Remove or implement the advertised surface that cannot work (dlt, TSV, `/v2/sql/fix`).
4. Enable CSRF; enforce RBAC on write/analysis routes.

### What would move it to production candidate
Add E2E tests of the primary journey, a real job queue, secret management, backup/restore, measured latency/cost, and a decision on whether governed metrics ship with a UI (backend is already there).

---

## 13. Critical Findings & Risks

| # | Finding | Label | Impact |
|---|---|---|---|
| 1 | WebSocket chat accepts unauthenticated clients as `default_user`; `ENVIRONMENT`/`DEBUG`/`REQUIRE_AUTH` never exist on `Settings`, so the guard always passes | **Verified** (static) | Unauthenticated LLM spend, cross-user conversation exposure in a shared workspace, broken expiry UX |
| 2 | Uploads, FAISS, ChromaDB, query cache and correction memory are local-disk; Cloud Run config allows 100 instances | **Verified** | Data loss on restart, invisible datasets across instances, unreproducible answers |
| 3 | CSRF protection ships disabled (`CSRF_ENABLED=false`) | **Verified** | Cookie-authenticated state-changing requests are forgeable |
| 4 | SQL editor "AI Fix"/"Explain" call non-existent backend routes | **Verified** | Visible product failure on a flagship power-user feature |
| 5 | `dlt` is neither declared nor installed while 37 connectors are advertised | **Verified** | Connector catalogue overpromises; syncs fail at runtime |
| 6 | RBAC map exists but routes gate only on authentication | **Inferred** | A `viewer` can run analysis and consume LLM budget |
| 7 | LLM intent/SQL validation is explicitly non-blocking | **Verified** | Wrong-but-plausible interpretations reach execution |
| 8 | Tenant guard bypassed by direct `_id` lookups in some services (e.g. `on_demand.py`) | **Verified** | Isolation depends on per-call discipline, not architecture |
| 9 | Orphaned LangGraph pipeline + legacy Plotly renderer with a missing dependency | **Verified** | Maintenance cost and misleading architecture claims |
| 10 | Documentation materially out of date (security TODO fixed; scheduled reports claimed built; BYOK "don't ship") | **Verified** | Misleads engineers and investors alike |
| 11 | No end-to-end test of the primary user journey; 3 order-dependent backend failures + 2 frontend failures | **Verified** (executed) | Regressions in the core loop would not be caught |
| 12 | No scheduler/queue, so "proactive insights" is on-demand only | **Verified** | The differentiator described in strategy docs does not exist as a product behaviour |

**Explicitly not claimed:** no evidence of SQL injection through the DuckDB path was found; no evidence of credential leakage in the repository was found (`.env` files exist but are gitignored on the backend and were not read); no evidence of fabricated customer or revenue claims was sought or found.

---

## 14. Unknowns Requiring Founder Input

### Business questions (cannot be answered from code)

1. **Primary customer profile** — is the wedge "mid-market BI manager replacing spreadsheet chaos", "non-technical operator who has never had BI", or "analyst augmenting an existing stack"? The code supports all three, which weakens all three.
2. **Beachhead vertical** — 11 domain templates exist. Which one is actually being sold, and is the general fallback good enough for the other ten?
3. **Differentiation versus DIY** — what stops a buyer from pairing an LLM with DuckDB directly? The answer in code (deterministic KPIs + correction memory + governance) needs to be the same answer in the pitch.
4. **Business model** — pricing tiers exist in the UI (`PricingSection`, `PricingTiers`) and tier-based file limits exist in the backend, but there is **no billing integration anywhere in the repo**. Is revenue intended to be per-seat, per-GB, or per-analysis?
5. **Deployment model** — is single-tenant/VPC deployment a requirement? That changes the storage architecture entirely.
6. **Compliance posture** — is SOC 2 / GDPR / HIPAA on the roadmap? `docs/SECURITY.md` is aspirational; nothing in code addresses certification evidence.
7. **Positioning against TextQL / WrenAI / Julius** — the competitive doc is thoughtful but dated and self-assessed; is it still the strategy of record?
8. **Scale expectations** — the docs describe billions of rows; the implementation is single-node DuckDB. What is the realistic 12-month ceiling: 10 MB CSVs or 50 GB warehouses?
9. **Current users** — are there real users, and what do their datasets look like? Nothing in the repo indicates usage levels.
10. **Near-term goal** — design partner demo, paid pilot, or fundraise artefact? Each implies a different next ten engineering tasks.

### Technical unknowns (need instrumentation or access I did not have)

1. Actual latency and cost per chat turn, per dataset size, on the configured model set.
2. KPI selection accuracy on real (non-benchmark) schemas — the benchmark suite exists; its results were not evaluated.
3. Whether the belief store and correction memory measurably improve answers, or only add latency.
4. Whether the domain templates fire correctly outside English-language, English-named columns.
5. Whether `INTENT`/`SQL` validators would have blocked real failures if made blocking (needs labelled failure data).
6. Frontend deployment target and whether `frontend/dist/` is the artefact of record.
7. Whether FalkorDB / Redis are provisioned in any environment (the graph and cache degrade silently without them).
8. Git history, branch strategy and contributor distribution — **not inspectable** in this environment.
9. Whether the `uploads/` directory on disk contains real customer data that must be purged.
10. Whether any production instance has run with `BYOK_ENABLED=true`, and if key rotation has ever been exercised.

---

## 15. Questions for Future Product Research

**Accuracy and trust** — What would make a BI manager trust a number produced by Signal over one from a spreadsheet? Which artefacts (SQL, provenance, comparison basis, row counts) change that decision? The code already produces them; it is not known whether they are shown prominently enough to matter.

**The correction loop** — Is the "every correction teaches the system" promise observable to a user? Test: does a user who corrects "revenue" once see a different answer next week, and can they tell? This is the central product claim and it is currently invisible.

**Time-to-first-insight** — How long from signup to a dashboard the user considers correct? The design suggests minutes; nothing measures it. Instrument it before optimising anything else.

**Cleaning as a feature or a wall?** The cleaning guard blocks analysis until actions are approved. Does that build trust or cause abandonment? This is a genuine product fork: a "preview anyway" path may be needed for evaluators.

**Personas** — Three archetypes (explorer/analyst/expert) exist. Do users notice, or is it extra state? A cheap test is whether the same dataset produces meaningfully different dashboards for two archetypes and whether users prefer their own.

**Governed metrics without a UI** — The semantic layer can answer metric-accurate questions, but nothing lets a business user define "revenue". Is the correct next artifact a metric editor, or is it better to infer definitions from corrections (already half-built)?

**Chat vs dashboard primacy** — Which surface actually delivers value first? The product invests equally in both; usage data would say which one is the wedge.

**The SQL editor audience** — It is the only place the current build visibly breaks. Is it core to the buyer (analyst-led adoption) or an escape hatch that could be hidden until finished?

**Dataset shapes** — What do real uploads look like: wide denormalised exports, multi-sheet workbooks, or tidy transactional tables? Every heuristic in `kpi_templates.py` and `patterns.py` assumes one of these.

**Willingness to pay per analysis** — Cost per chat turn is bounded and cheap; cost per dashboard generation is higher. Would usage-based pricing be acceptable, or does the market expect seats? The absence of billing code makes this an open question, not a technical one.

---

### Appendix A — Key file map

| Concern | Path |
|---|---|
| App entry / middleware / router wiring | `backend/main.py` |
| Settings, model catalogue, role mapping, limits | `backend/core/config.py` |
| Auth (cookies, JWT, CSRF) | `backend/core/auth.py`, `backend/services/auth/sessions.py` |
| Tenant guard | `backend/db/tenant_guard.py` |
| RBAC definitions | `backend/core/permissions.py` |
| Upload + dataset service | `backend/services/datasets/enhanced_dataset_service.py` |
| Tier-1 pipeline | `backend/services/pipeline/process.py` |
| On-demand stages | `backend/services/pipeline/on_demand.py` |
| Chat orchestration | `backend/services/chat/pipeline.py` |
| ReAct agent base | `backend/agents/base_agent.py` |
| Chat agent tools | `backend/agents/chat/chat_agent.py` |
| LLM routing / fallbacks / budgets | `backend/llm/router.py`, `backend/llm/cost_tracker.py` |
| SQL generation + validation + repair | `backend/services/query/executor.py`, `sql_repair_agent.py` |
| Deterministic KPIs | `backend/services/ai/intelligent_kpi_generator.py` + `kpi_*.py` |
| Domain templates | `backend/services/kpi/templates.py`, `definitions.py` |
| Chart rendering | `backend/services/charts/hydrate.py`, `chart_render_service.py`, `semantic_types.py` |
| Semantic layer | `backend/services/semantic/*`, `backend/api/semantic/routes.py` |
| Cleaning state machine | `backend/services/cleaning/mutation_engine.py` |
| WebSocket chat | `backend/api/chat/routes.py` |
| SPA routes | `frontend/src/App.jsx` |
| API client | `frontend/src/services/api.js` |
| Dashboard / notebook | `frontend/src/pages/projects/ProjectNotebookPage.jsx`, `pages/Dashboard/*` |
| Briefing | `frontend/src/pages/DataBriefing.jsx` |
| Chart renderer | `frontend/src/components/features/charts/renderers/index.jsx` |
| Plotly→ECharts converter | `frontend/src/utils/plotlyToECharts.js` |

### Appendix B — Checks actually executed

| Check | Command | Result |
|---|---|---|
| Backend test collection | `pytest tests/ --collect-only -q` | 504 tests collected, 0 errors |
| Backend unit + integration | `pytest tests/unit tests/integration -q` | 422 passed, 3 failed (order-dependent; pass in isolation) |
| Flake confirmation | `pytest tests/unit/test_quis_cache.py -q` | 4 passed |
| Frontend tests | `npx vitest run` | 128 tests, 126 passed, 2 failed |
| `dlt` availability | `python -c "import dlt"` | `ModuleNotFoundError` |
| dlt source catalogue | `list_available_sources()` | 37 entries returned (metadata only) |
| Git history | `git log` | Failed — repository ownership restriction |

No application code was modified. The only file created by this assessment is this report.
