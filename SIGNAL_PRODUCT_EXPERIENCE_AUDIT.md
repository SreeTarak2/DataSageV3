# SIGNAL Product Experience Audit

**Scope:** Source-level review of the active `version2` frontend and backend. No code, dependency, schema, or architecture changes were made. This is a code-path audit; reported live behavior cannot be confirmed without reproducing it against representative datasets and configured production services.

## Executive summary

Signal already has substantial building blocks for the proposed journey: upload and database connectors, asynchronous profiling/cleaning, dataset quality metadata, deterministic KPI arithmetic, chart generation, streamed AI chat, evidence storage, and PDF reporting. The main gap is the sequence and trust contract between them. A newly uploaded dataset does not lead directly to an understandable overview: project creation sends the user to a mandatory goal-writing stage. Meanwhile heuristic column interpretation can yield business-sounding metrics with unsupported units or meanings, while UI mapping and formatting can further obscure the underlying calculation. Advanced content such as a full correlation matrix is presented as a major dashboard section.

The highest-impact changes are:

1. **Make data understanding the default next step after upload:** show a readable data brief and quality/ambiguity review before asking for an analysis goal.
2. **Gate and explain KPIs:** publish only measures with defensible semantic labels, units, aggregation and provenance; label the rest as raw column summaries or omit them.
3. **Replace technical-column prompts with validated, plain-language starter questions:** exclude index/ID-like fields and never promote an unsupported inference as an investigation.
4. **Put useful business findings first; progressively disclose correlation and other advanced analysis.**
5. **Make AI evidence inspectable and optimize the critical path:** show calculation/query, scope and caveats with answers; instrument stages and shorten or bypass redundant model/tool calls where safe.

## 1. Current user journey

| Stage | What the user sees / must understand / decide | What happens automatically and backend processes | End-to-end status and user risks |
|---|---|---|---|
| 1. Registration and onboarding | Account form asks for name, email, password, and a terms checkbox; user must understand they need to register and then log in. No data-first guided onboarding is apparent. | `Register.jsx` calls auth store `register`; `POST /auth/register` creates a user. Registration returns to `/login`; login then establishes session cookies and workspace context. | Basic path exists, but the duplicate `RegisterPage.jsx` is not the route used by `App.jsx`. The routed `Register.jsx` returns to login instead of entering the app. Terms checkbox is not required in inspected submit handler. No product orientation beyond marketing copy. |
| 2. Project creation | Projects home explains project workspaces; user supplies a project name, then sees a two-step Add Data → What to Find flow. User must understand why a project is required before data. | Project CRUD is workspace-scoped. Project stores a name, optional problem statement, source references, and ordered cells. | Project CRUD and resume route exist. Creating a project without data/goal is supported; but the flow is problem-first by design. |
| 3. Dataset upload / connection | Inline upload accepts CSV, TSV, XLS/XLSX, JSON; existing datasets can be attached, and connector/database flows are available. User chooses file/source and may need to know which dataset is right. | Project store uploads through dataset API and then binds returned dataset ID. Dataset route stores upload metadata and starts `process_dataset`; connection APIs use sync/materialization. UI polls dataset status and stage data. | The common project upload/attach flow is wired. Connector variants rely on their own credential/permissions and external service setup; those deployments cannot be verified by source inspection. Upload progress can reflect transfer only and is not itself a truthful processing-completion measure. |
| 4. Profiling and cleaning | User sees rows/columns and pending “Recommended Data Fixes”; can apply all or keep raw. The project only shows this compact decision point, while fuller data briefing exists separately. User must decide whether to approve proposed number/category-changing actions without necessarily seeing before/after examples in this flow. | Pipeline loads, cleans/normalizes, profiles columns, creates quality metadata and cleaning manifest, runs column-quality suggestions and domain enrichment, persists profile/intelligence artifacts, then completes processing. Chat cleaning guard blocks analysis when critical pending actions exist. | Processing/profile path exists and is multi-stage. The brief project stage does not give a complete ambiguity resolution loop; exact fixes/impact review is fragmented with Data Briefing. Background model/enrichment failures are often logged as non-fatal. |
| 5. Investigation goal selection | After processing, user is required by default to write a business question; suggested prompts are generated from first detected measures/dimensions/time columns. “Skip & generate general overview” exists. User must formulate an analytical intent before seeing the dataset overview. | Goal is stored as `problem_statement`; frontend then calls dashboard design with selected columns and user intent, saves blueprint, and asks backend for next pivotal question. | Goal save/dashboard generation path exists, but generic or heuristic suggestions can use raw column names. Goal input is not needed for initial overview and imposes premature cognitive load. |
| 6. KPI generation | In dashboard, user sees up to six metric cards with title, value, optional delta, sparklines. Cards may be clickable to ask chat. User must infer definitions/units when omitted. | Dashboard overview lazily generates KPIs, caches them; generator profiles each column, classifies roles/categories, picks aggregation, computes values in Polars, creates comparisons/insights/provenance, and may use domain-template matching/LLM column mapping. Fallback can return basic rows/columns/completeness KPIs. | Deterministic calculations work, but semantic inputs and formats are heuristic. Some template values use separate logic. UI normalizes a subset of metadata. A precise run of the reported three cards depends on the dataset and exact generator branch, not source alone. |
| 7. Dashboard and visualizations | Overview includes KPI strip, generated chart grid, then a full Relationships section with correlation matrix and top pairs, then data preview. Cross-filtering and drill-down exist. | Dashboard loads KPIs and correlation; dashboard design/blueprints and charts are generated/hydrated separately. Correlation endpoint loads up to 20,000 rows, calculates Pearson correlations, and sends top pairs. | Dashboard is functional in architecture. The matrix’s placement and size give an advanced statistical view high prominence irrespective of user intent. Correlation does not establish causality; current pair prompts ask “what’s driving it and what should I do?” despite only providing correlation. |
| 8. AI Analyst conversations | User opens side chat and asks free-form questions; streamed tokens, thinking steps, charts/tables, technical SQL details, and pin-to-canvas actions may appear. Suggested questions can use detected columns. | Chat pipeline loads context/RAG/memory, applies privacy controls and cleaning/scope guards, calls query-understanding LLM, runs ReAct agent (up to five iterations) with SQL/stats/RAG/memory tools, synthesizes with narrative LLM, then persists asynchronously. Non-streaming synthesis can retry once on quality issues; streaming synthesis retries stream creation up to three times and only logs final quality failures. | Streaming interface exists, but streaming starts after context load, query understanding and ReAct work. Thus it cannot hide latency in those steps. There are multiple model/tool stages, with an agent-wide timeout but no single short deadline for the whole user-visible pipeline. Plausible source-level latency cause; observed >2 minutes needs trace evidence to apportion. |
| 9. Findings and reporting | Findings tab supports manual notes and saved cells; AI message can be pinned to the canvas. Cells can contain question/answer and provenance fields. PDF endpoints can generate/preview reports. | Project API stores cells with SQL, row count, date range and dataset IDs in provenance. Report generator builds from dataset insights. | Persistence and PDF generation exist. The inspected UI does not expose an obvious project-level “export/share these saved findings” action, and chat pinning is described as canvas rather than directly verified as project cell persistence. PDF reporting appears dataset-centric, not clearly assembled from project cells. Treat combined saved-findings-to-report as incomplete. |
| 10. Returning to a project | Home and Projects list show recent work; user selects a project and can switch attached datasets and tabs (Overview, Findings, Data & Rules). | `openProject` loads project, sources and cells, chooses the active dataset, and synchronizes it into dataset state. Project and dataset APIs are tenant/workspace scoped. | Reopen path exists. The home screen still emphasizes “problem-driven analysis”; list status asks the user to define a goal even after data is ready. Multiple attached datasets create a selection decision. |

## 2. Current system behavior with file references

### Auth, project, upload, and processing

- `version2/frontend/src/App.jsx` routes `/register` to `pages/Register.jsx`; authenticated app routes include `/app/dashboard`, `/app/projects`, `/app/projects/:projectId`.
- `version2/frontend/src/pages/Register.jsx` and `version2/frontend/src/store/authStore.jsx` implement registration then redirect to login. `version2/backend/api/auth/routes.py` exposes registration/login; auth service creates user and login sets HttpOnly cookies.
- `version2/frontend/src/pages/projects/ProjectsPage.jsx`, `components/features/projects/CreateProjectModal.jsx`, and `pages/projects/ProjectNotebookPage.jsx` implement project listing, project naming, two-step journey, data selection, and goal entry.
- `version2/frontend/src/store/projectStore.js` handles project CRUD, source binding, dataset upload, cell persistence, and resuming/synchronizing the active dataset. Server routes and models are in `version2/backend/api/projects/routes.py`, `services/projects/project_service.py`, and `db/schemas_projects.py`.
- `version2/backend/api/datasets/routes.py` and `services/datasets/enhanced_dataset_service.py` create uploads and start processing. `version2/backend/services/pipeline/process.py` performs load/clean/normalize, profile/intelligence, suggested cleaning actions, domain enrichment, metadata persistence and artifact status updates. Raw statistical profile structures live in `services/profiling/{engine,column_profiler,quality_scorer,models}.py`.
- Project notebook polls stage status and surfaces selected critical cleaning actions; detailed briefing and apply/keep controls also exist in `version2/frontend/src/pages/DataBriefing.jsx` and dataset API routes.

### Goal suggestions, KPI and dashboard

- `ProjectNotebookPage.jsx` contains `buildSmartGoalSuggestions`: it takes the first detected measure, dimension and time field, humanizes underscores, and directly inserts those labels in templated goal questions. It does not validate that fields represent a meaningful business concept.
- An additional starter-question path is `version2/frontend/src/components/features/chat/SideChatPanel.jsx`; it picks first numeric/category columns. Predictive question templates are in `version2/backend/services/predictive_questions/templates.py` and generation in `services/predictive_questions/generator.py`; that generator extracts semantically typed fields and may call an LLM for enrichment. These are distinct paths and may behave differently.
- `/api/dashboard/{dataset_id}/overview` in `version2/backend/api/dashboard/routes.py` calls `ensure_kpis` in `services/pipeline/on_demand.py`, then returns intelligent or structural fallback KPIs.
- KPI inference and calculation are in `services/ai/{intelligent_kpi_generator,kpi_profiler,kpi_gate,kpi_compute,kpi_insights,kpi_merge,kpi_templates}.py`. Metadata includes `column`, `aggregation`, `format`, `record_count`, provenance and comparison fields. KPI cache is per dataset/user.
- `frontend/src/hooks/useMetrics.js` maps backend KPI objects to `MetricCard` props; `components/kpi/MetricCard.jsx` formats `currency`, `percentage`, `integer` and default number, but does not show the backend `subtitle`, `aggregation`, `column`, `record_count`, or provenance. The shown card can therefore lose the best definition context.
- `frontend/src/pages/Dashboard/Dashboard.jsx` renders metric strip, chart grid, then correlation relationships/matrix and data preview. `useCorrelation.js` fetches by dataset/filter; backend endpoint in `api/dashboard/routes.py` computes Pearson values over a capped load and labels method/sample size. In the inspected dashboard the sample size/method is not surfaced adjacent to the matrix.
- Chart blueprint and chart generation/hydration reside in `pages/Dashboard/hooks/useDashboardGeneration.js`, `useBulkChartHydration.js`, `components/DashboardComponent.jsx`, and dashboard API routes.

### AI conversation and reporting

- WebSocket event handling and chat panel are in `api/chat/routes.py`, `services/chat/pipeline.py`, `agents/chat/chat_agent.py`, `agents/base_agent.py`, `services/chat/context_loader.py`, and `prompts/chat.py`.
- `BaseAgent.MAX_ITERATIONS = 5`; streaming emits reasoning/tool progress but the pipeline only yields the first visible thinking step after context has loaded and query-understanding has completed. Agent work occurs before synthesis tokens start. Non-streaming does additional synthesis quality retry; streaming cannot regenerate after partial output and logs quality failures.
- Data findings are summarized into short snippets for synthesis. The prompt says not to invent data and requires a numerical lead, but the rendered regular chat message does not consistently show the query/calculation and scope that support prose recommendations. Tables, charts, SQL (when available), transparency badges, and thinking steps are separate UI elements.
- Project cells have a provenance schema (`sql`, `metric_definition_id`, `row_count`, `date_range`, `dataset_ids`) in `db/schemas_projects.py`; project service persists cells. Chat message actions allow pinning to canvas in `components/features/chat/ChatMessage.jsx`; the project-findings persistence connection should be verified at runtime.
- Dataset PDF routes are in `backend/api/reports/routes.py`; generator in `services/report/pdf_generator.py`. API helper exists in `frontend/src/services/api.js`; no obvious project notebook export control was found.

## 3. Major usability and correctness problems

### KPI cards can be plausible but semantically wrong

The generator’s title, value and display format are derived from column-name patterns and generic statistics. For example, `_select_aggregation` treats `fee` and `service_charge` as unrecognized unless covered by named total patterns; it falls back to sum for high coefficient-of-variation columns or mean otherwise. `_infer_format` marks any name containing `fee` as currency, even though no currency metadata is inspected. `_humanize_title` adds “Total” or “Average” based on aggregation and strips underscores, but does not establish what a field means.

Percentage handling has a confirmed scale contract hazard: template ratio calculations multiply a percentage result by 100; the general `_infer_format` returns `percentage` for bounded 0–1 values; `MetricCard.formatPercentage` displays the numeric value directly with `%` and one decimal. Thus a raw ratio 0.23 is rendered as 0.2%, unless an upstream branch scaled it. Conversely, already-scaled percentage values may be rendered correctly. The API/schema currently does not give the renderer an explicit `fraction` versus `percentage_points` unit contract.

Cards also omit the backend subtitle and calculation/provenance fields. A user can see “Average Fee $0” without sample count, aggregation definition, source column, currency certainty, or a way to inspect the inputs. The exact “Total 2.9M” / “Average Fee $0” / “Average Service Charge +0.0%” outputs are not fully attributable without the actual dataset and API response; confirmed causes are the heuristic semantics, mixed scaling paths, generic rounding, and dropped metadata.

### Raw technical fields leak into suggested questions

The goal builder selects first-class lists based on dtype/domain metadata and uses `measures[0]`, `dimensions[0]`, and `timeCols[0]`. It performs only underscore replacement/title casing. The KPI classifier does recognize whole-word `index` as a rate-like role, and the KPI gate accepts RATE columns; predictive question templates do not apply a user-facing technical-name blacklist either. A numeric `index_col` can therefore be treated as a rate/measure and become a suggestion, depending on which generator feeds the screen and the stored intelligence classification. It is not accurate to call this one prompt problem: the name is never resolved into a semantic label or suppressed in the direct frontend path.

### User is asked to choose a goal before seeing what the data contains

`ProjectNotebookPage` computes `stage = 1` until data is processed, then `stage = 2` while no goal exists. The stage 2 view puts “What do you want to find?” first and treats skip as a secondary action. There is no default data brief overview in between. Profiling exists in backend and column chips/quality fixes are shown, but that is not an accessible summary of dataset contents, field meanings, time coverage, and ambiguity.

### Correlation receives overview-level prominence and its action overclaims

`Dashboard.jsx` renders a two-column-width correlation matrix in the main dashboard after charts. This places an expert statistical tool in the primary overview. The click prompt asks both what drives a relationship and what to do, but Pearson correlation alone does not identify a driver or support a recommendation. The endpoint supplies sample size and Pearson method, but those limitations are not made prominent in the UI.

### AI speed and groundedness are architectural concerns, not only copy

The request path serially loads context, runs query understanding, runs a multi-step ReAct agent (up to five reasoning/tool iterations), then synthesizes; only then does the main streaming path produce answer text. Non-streaming synthesis can add a second narrative LLM request if its rule-based quality gate fails. Query understanding has an explicit timeout/fallback; agent has a configurable total timeout. This makes multi-stage latency a verified design risk. The reported two-minute instances are runtime symptoms and should be correlated against stage latency, retries, provider, dataset size, SQL duration and queue/concurrency traces.

The synthesis prompt prohibits fabrication, and raw data work is typically via SQL/stat tools, but an instruction is not a proof. In non-streaming, quality checks only log after retry; streaming only logs quality failure after output. The AI UI shows table/chart and technical details only when present, plus occasional transparency flags; it does not make supporting values, date range, row count, calculation, and uncertainty consistently visible beside each explanatory/recommendation claim. Provenance exists for saved project cells, but is not a complete user-facing evidence contract on every response.

## 4. Verified root causes versus hypotheses

| Observation | Verified from source | Still requires live evidence |
|---|---|---|
| Unclear KPI titles/values | Naming-based aggregation/category/format inference; little definition metadata reaches card; format branches have different scaling and rounding behavior. | Which generator branch and input values produced the three reported cards, and whether any specific currency/percentage is numerically incorrect for that dataset. |
| `index_col` suggestions | Direct frontend suggestions use first detected measures/dimensions/time fields and only humanize text; KPI role regex includes `index`; suggestion filtering is not a semantic/business concept validation step. | Whether `index_col` in the observed project came from the frontend goal builder, predictive-question service, chat suggestions or LLM enrichment; exact profile classification and user-visible wording. |
| Goal before understanding | Project notebook stage logic requires a goal after processing before stage 3 overview; general overview exists only as a skip action. | How many users abandon or misunderstand the step; behavioral impact requires analytics/research. |
| Correlation dominates | Dashboard includes matrix in primary overview after charts; matrix uses a large two-thirds layout and backend result exposes no causality test. | Whether it dominates on actual viewport sizes/datasets and user behavior; product prominence impact requires usability observation. |
| Chat >2 minutes | Serial pre-stream path, up to five agent iterations, separate synthesis, retry and external LLM/tool calls; configurable timeout exists. | Actual bottleneck, frequency and p50/p95 duration; must inspect traces/logs and time a representative request. |
| Weakly evidenced recommendations | Prompt forbids invention, but streaming quality gate is log-only; visible evidence is conditional and not uniform. | Whether observed recommendations were unsupported or wrong; inspect representative trace, SQL/tool results and answer together. |
| Too much advanced analysis early | Correlations and chat modes are prominent in overview/workspace; low-friction ordinary flow does not progressively gate them. | Which exact concepts confuse which cohorts; validate with nontechnical user tests. |

## 5. Proposed improved user journey

1. **Register / enter:** create account, then land in a clear “Add data” action with examples and supported sources. Preserve authentication and workspace behavior.
2. **Upload or connect:** request only source selection and required access. Explain supported file types, size/refresh behavior, and where the data will be used.
3. **Understand the data:** show row/column count, fields grouped into likely date/category/amount/identifier types, date coverage, sample rows, missingness, duplicate/format issues, and confidence/unknown labels. Avoid pretending that a guessed business meaning is fact.
4. **Resolve ambiguity:** only ask targeted questions that change calculations (currency, unit, date grain, which field is revenue, what a rate means). Show suggested cleaning action, affected rows and before/after preview; default safe operations can be automatic, destructive or meaning-changing actions need review.
5. **Show a trustworthy overview by default:** deterministic structural facts and only defensible business KPIs. Each metric has definition, unit, included rows, calculation and data coverage. If no defensible metric exists, show field summaries and ask one clarification rather than inventing a KPI.
6. **Guide investigation:** present a few starter questions grounded in verified field semantics, each annotated with why it is answerable. Let user skip or edit; goal is optional and can be set after seeing overview.
7. **Explain findings:** deterministic query/stat result first; AI explains it with inline expandable evidence: method, filter, row count/date window, relevant calculation/query, source columns, and limitations. Recommendations must be explicitly separated from measured findings and withheld when evidence does not support them.
8. **Save/share:** save any finding, chart, or table into the project with version, dataset, query/calculation and timestamp; export/share a project report assembled from those saved artifacts with access controls.
9. **Return:** home shows recent project, source status, last updated time and pending data/definition questions. Reopening restores the same overview, filters, saved findings and data caveats.

## 6. Existing components that can be reused

- Registration/auth/session and tenant boundary: `Register.jsx`, auth store/service/routes, workspace middleware.
- Projects, source references, resume behavior and saved cells: project store, projects routes/service and project schemas.
- File/database/Sheets integrations and upload progress: dataset APIs, connector pages, project upload modal/store flow.
- Pipeline and profiling: `process.py`, unified profiling engine, column metadata, quality scorer and cleaning manifest.
- Cleaning review UI/API: Data Briefing and project critical-fix controls; extend rather than replace.
- Deterministic KPI infrastructure: Polars profile/calculation, comparison, provenance, quality checks and caching. Retain the compute layer while replacing unsupported semantic publication rules.
- Chart blueprint, chart components, cross-filter and drilldown machinery.
- Stream transport, visible thinking steps, rate/error handling, SQL/table/chart rendering, and project provenance schema.
- PDF generator and endpoint, plus project cell model as foundations for project report assembly.

## 7. Missing capabilities

- A default data brief stage between processing and goal entry.
- An explicit semantic confidence/ambiguity contract for fields, units, currency, aggregation and derived KPIs; UI currently receives descriptive metadata but no mandatory evidence-backed publication gate.
- Consistent unit normalization across KPI generator branches and renderer, especially ratio fractions versus percentage points.
- A shared suggestion service/filter that rejects technical IDs/indexes and only asks answerable questions using semantically validated columns.
- Metric-level explanation on cards: meaning, formula, source column(s), unit, rows included, null handling, sample/estimate status, comparison basis and provenance.
- User-visible answer evidence contract and claim-level support. Current saved-cell provenance shape is a useful start but not applied consistently to every chat response.
- Whole-request latency telemetry and budgets across context, query understanding, agent/tool calls, synthesis and retries, plus fast paths for deterministic questions.
- Progressive disclosure controls for matrix/correlations, SQL, confidence intervals and other expert analysis.
- A project report/export flow that assembles saved findings and their provenance; current PDF appears dataset-oriented.
- Clear project state for data readiness, definition questions, saved insight count, source refresh age and failures.

## 8. Recommended minimal MVP experience

Keep project, upload, pipeline, profile, chart, chat and cell infrastructure. Change the product sequence and trust boundary first:

1. After processing, land on **Data brief** with a profile summary and quality review, not a required goal textarea.
2. Offer **Continue with a general overview** as the default. Ask only high-impact clarification questions; keep unknown semantics visibly unknown.
3. Use a strict KPI allowlist: structural facts always safe; business KPI only if source meaning, aggregation and unit are supported. Show methodology and provenance on demand. Omit unsupported cards.
4. Generate three or fewer grounded starter questions, based on verified semantics; no identifiers, index fields, row numbers or technical plumbing names.
5. Reorder dashboard: key metrics and 1–3 useful charts/findings first; correlation moves under an “Explore relationships” collapsed/secondary section.
6. Provide answer evidence drawer (result table or computed values, filters/date range, rows, method and caveats) and a visible “Save to findings” action with provenance.
7. Add project-level PDF export using saved cells plus the relevant dataset overview. Sharing controls can follow; MVP should not create public links before access policy is defined.
8. Instrument end-to-end latency before optimizing model choices; prioritize deterministic query paths and avoid the redundant agent loop for simple aggregations where backend supports safe deterministic execution.

## 9. Prioritized implementation plan

| Priority | Work | Outcome | Dependencies / risk |
|---|---|---|---|
| P0 | Add structured semantic metadata and KPI publication gate; align ratio/unit representation between API and card. Drop invalid/uncertain card instead of fabricating label. | Fixes correctness and makes cards explainable. | Requires decision on canonical unit representation and when user clarification is required. |
| P0 | Reorder project stages: process → data brief/quality → overview; make goal optional and available as a follow-up. | Removes forced goal formulation before context. | Coordinate project `stage` state and existing Data Briefing behavior. |
| P0 | Centralize starter question generation and block technical identifiers/index-like fields; render business labels only when confidence is adequate. | Removes confusing `index_col` class suggestions. | Needs shared backend/frontend contract and field semantic quality. |
| P1 | Rebalance overview; collapse correlation matrix; qualify relationship prompts and display method/sample size/causality limitation. | Business outcomes first, advanced controls available. | Small UI change; test responsive layout. |
| P1 | Define response evidence schema and render “How we got this” with exact result, scope, row count, assumptions, method and provenance; separate recommendations from findings. | Trustworthy AI explanations. | Chat result/event schema and saved finding flow must agree. |
| P1 | Add stage-level tracing/latency SLOs; reduce serial LLM/tool work for simple questions; return partial/progress status early and bound retries. | Diagnosable, faster AI Analyst. | Provider/tool instrumentation; preserve answer quality and auditability. |
| P2 | Build project-level report from saved cells with data snapshot metadata; add explicit export control. | Close findings-to-report journey. | Report template and provenance aggregation. |
| P2 | Add usability analytics and moderated evaluation with nontechnical users; measure task completion, interpretation accuracy, correction/abandonment. | Evidence-led refinement. | Instrument privacy-conscious product events and recruit representative users. |

## 10. Acceptance criteria and tests

These are recommended checks for the implementation phase; none were run as part of this no-code audit.

### Product acceptance criteria

- A first-time user can upload a supported dataset and reach a useful data brief without entering an analytical goal.
- The brief distinguishes computed facts from inferred meanings; ambiguous units, currency, date grain, and key metric definitions are visibly unknown until confirmed.
- Every KPI shown has an inspectable formula/aggregation, source field(s), unit, covered rows, null handling, and comparison basis. Unsupported fields produce no business KPI card.
- Percentage APIs distinguish fractional rate from percentage points; a fixture value of `0.23` renders as `23.0%` only when metadata says fraction, while `23` renders as `23.0%` only when metadata says percentage points. No double-scaling or silent assumption.
- Identifier/index fixtures (`index`, `index_col`, `row_num`, `customer_id`, UUID, surrogate key) never appear as business measures or starter questions unless user explicitly selects/redefines them.
- Starter questions reference existing, validated business labels and backend-supported operations; each question can be answered without hallucinated fields.
- Correlation is secondary/collapsed by default; if opened, UI names Pearson method, sample size and warns that association does not prove cause.
- For every AI recommendation, user can inspect supporting computed result(s), query/calculation, row scope, time period, relevant data-quality caveats and explicit uncertainty; unsupported recommendation is omitted.
- End-to-end chat latency is traced by stage; simple supported aggregation requests use a deterministic path and do not require multiple LLM calls. Define and meet a product p95 target (suggested initial target: 15 seconds for simple supported questions, 45 seconds for complex requests) on representative datasets.
- Saved findings persist after reload and retain dataset ID/version, question, result, method/query, row count, date scope and timestamp.
- Project export includes saved findings and evidence metadata; reopened project restores source, tabs, findings and latest source status.

### Test plan

- **KPI unit fixtures:** fee-like raw count, actual currency, rate as 0–1 fraction, percentage points, zero denominator, all-null field, mixed currency strings, skewed price, index/ID, high-cardinality numeric identifier. Assert selection, title, value, format/unit and provenance.
- **Suggestion tests:** no technical/raw ID labels; appropriate handling of absent dates/measures/dimensions; only fields with acceptable semantic confidence; generated prompt field validity against actual dataset schema.
- **Journey integration tests:** registration/login → create project → upload → processing completion/failure → data brief → accept/reject fix → overview without goal → add goal later → save finding → reload project.
- **Chat evidence tests:** verify claims numerically match tool results; recommendations absent when no computed evidence; streaming and non-streaming preserve evidence metadata and surfaced caveats; failures/timeouts produce bounded, actionable states.
- **Correlation UI checks:** closed by default; method/sample count shown; interaction copy avoids causal claims; matrix rendering does not block overview.
- **Performance tests:** capture p50/p95 for context load, query understanding, each agent iteration/tool, synthesis, retry and total time across small/medium/large datasets and provider failure cases.
- **Usability tests:** nontechnical participants complete “understand what is in this file,” “find the main change,” and “save/share one finding”; measure time, misinterpretation, abandonment and confidence.

## Audit limits

This audit inspected source, not production traces, live API payloads, or a reproducible dataset for the reported KPI examples. Findings marked confirmed describe source behavior; claims about exact runtime card values, real latency distribution, actual unsupported recommendations, and user impact require targeted runtime reproduction and research.
