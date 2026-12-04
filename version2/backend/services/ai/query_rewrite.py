"""
Query Understanding & Rewrite Layer
------------------------------------
Evolved from: meaning-preserving rewriter (v1)
Now handles:  intent detection + query enrichment + clarification offer (v2)

Three failure modes this layer fixes:
  1. UNDERSPECIFIED — "show me something interesting" → enriched to specific ask
  2. MISSPECIFIED   — user asks for the wrong thing to answer their real question
  3. VOCABULARY GAP — "average price" when they need median (skewed column)

Pipeline:
  raw query
    → detect_query_intent()        [Fast model — cheap, fast, structured JSON]
    → enrich_query()              [extends REWRITE_SYSTEM_PROMPT logic]
    → QueryUnderstanding result    [carries enriched_query + what_i_understood]
    → caller decides: show clarification card or proceed silently

Internal use only — NEVER shown raw to end-users.
The what_i_understood field IS shown to users (plain English confirmation).

Backward compatibility:
  rewrite_query() still exists and works exactly as before.
  New entry point: understand_query() — use this for conversational + dashboard paths.
"""

import logging
import re
from dataclasses import dataclass, field
from typing import Optional

from llm.router import llm_router
from prompts.sql import REWRITE_SYSTEM_PROMPT
from prompts.guards import _METADATA_VOCAB, _is_metadata_question

logger = logging.getLogger(__name__)


# =============================================================================
# DATA STRUCTURES
# =============================================================================


@dataclass
class QueryUnderstanding:
    """
    Full output of the query understanding pipeline.
    Callers use enriched_query for downstream LLM calls.
    what_i_understood is shown in the UI clarification card.
    routing drives the execution path: sql | metadata | conversational.
    """

    original_query: str
    enriched_query: str
    what_i_understood: str
    failure_mode: Optional[str] = None
    needs_clarification: bool = False
    archetype: str = "analyst"
    decision_at_stake: str = ""
    was_enriched: bool = False
    routing: str = "sql"  # "sql" | "metadata" | "conversational"


# =============================================================================
# VOCABULARY FINGERPRINTS  (rule-based pre-classifier — no LLM call needed)
# =============================================================================
# _METADATA_VOCAB / _is_metadata_question are imported from prompts.guards
# (canonical definitions — single source of truth).


_CHART_NOUN_RE = re.compile(
    r"\b(charts?|plots?|graphs?|visualizations?|visualisations?|multi[- ]?series"
    r"|heatmaps?|funnel|histograms?|boxplots?|box plot|scatter plots?|scatter|donut)\b",
    re.IGNORECASE,
)


def _is_chart_capability_question(query: str) -> bool:
    """True for questions about WHETHER charts are possible — e.g.
    "do we have any multi-series charts in our data?" — as opposed to
    requests to plot data ("show me a chart of revenue by month",
    "can you draw a multi-series chart ..."), which must stay on the
    SQL path. Deterministic, no LLM call."""
    q = query.lower()
    if not _CHART_NOUN_RE.search(q):
        return False
    # Explicit capability phrasing about kinds/types of charts
    if re.search(r"\bwhat (kinds|types) of\b", q):
        return True
    # Capability/possession phrasing — tight patterns so a later "have" in
    # "...data that you have provided" can never false-match.
    if re.search(r"\b(do|does|did)\b[^.?]*\b(have|any)\b", q):
        return True
    if re.search(
        r"\b(can|could|is|are|was|were|does|did|do)\b[^.?]*"
        r"\b(possible|support\w*|allow\w*|enable\w*|available|permitted|any)\b",
        q,
    ):
        return True
    # Bare capability question ending right at the noun, no data object:
    # "can you draw charts?" / "do you support line charts?" — but NOT
    # "can you draw a multi-series chart by considering the above data"
    # (trailing data reference keeps it a request below).
    if re.search(
        r"\b(can|could|will|would|do|does|did|is|are)\s+(you|we|i|it|this)\s+"
        r"(draw|make|create|show|plot|generate|build|produce|give)\s+"
        r"(me\s+)?(charts?|plots?|graphs?|visualizations?|visualisations?)\s*\??\s*$",
        q,
    ):
        return True
    if re.search(
        r"\b(charts?|plots?|graphs?|visualizations?|visualisations?)\s+"
        r"(can|could|do|does|are|supported|possible|available)\b",
        q,
    ):
        return True
    # Imperative request to produce a chart — even phrased as a question
    # ("can you draw a multi-series chart by considering the above data").
    if re.search(
        r"\b(draw|plot|graph|visualize|visualise|show|make|create|build|generate|display|give)\b",
        q,
    ):
        return False
    # Data request: "chart of X", "graph of X"
    if re.search(
        r"\b(charts?|plots?|graphs?|visualizations?|visualisations?)\s+of\b", q
    ):
        return False
    return False


_CHART_REQUEST_VERB_RE = re.compile(
    r"\b(draw|plot|graph|visualize|visualise|show|make|create|build|generate|display|give)\b",
    re.IGNORECASE,
)


def _is_chart_request(query: str) -> bool:
    """True when the user asks to PRODUCE a chart from data — even phrased as a
    question or referencing the previous answer ("can you show a multi-series
    chart by considering the above columns"). Such queries must always route
    to sql; the LLM intent path must never downgrade them to metadata or
    conversational."""
    q = query.lower()
    # Capability questions ("can you draw charts?") are not requests, even
    # though they contain a chart noun + verb — check first so standalone
    # callers (snippet budget, chart plan) agree with the pipeline routing.
    if _is_chart_capability_question(query):
        return False
    if _CHART_NOUN_RE.search(q) and _CHART_REQUEST_VERB_RE.search(q):
        return True
    # "chart of revenue by month", "heatmap of stress by country" — a chart
    # noun with a data object is a request even without an imperative verb.
    return bool(
        re.search(
            r"\b(charts?|plots?|graphs?|visualizations?|visualisations?|heatmaps?"
            r"|funnel|histograms?|boxplots?|box plot|scatter|donut)\s+of\b",
            q,
        )
    )


def _fast_routing(query: str) -> str:
    """
    Vocabulary-based routing hint for the fast path.
    Returns "metadata" | "sql" only — conversational detection is left to
    the full LLM intent path because false positives are too risky.
    """
    if _is_metadata_question(query) or _is_chart_capability_question(query):
        return "metadata"
    return "sql"


_EXPERT_TERMS = {
    "correlation",
    "regression",
    "quartile",
    "percentile",
    "distribution",
    "p-value",
    "r-value",
    "coefficient",
    "variance",
    "std",
    "standard deviation",
    "cohort",
    "segmentation",
    "yoy",
    "mom",
    "cagr",
    "ltv",
    "churn",
    "multivariate",
    "hypothesis",
    "statistical",
    "significance",
    "outlier",
    "skew",
    "kurtosis",
    "median",
    "interquartile",
    "delta",
    "benchmark",
    "autocorrelation",
    "heteroscedasticity",
    "time series",
    "stationarity",
}

_ANALYST_TERMS = {
    "average",
    "trend",
    "breakdown",
    "compare",
    "group by",
    "filter",
    "top",
    "bottom",
    "highest",
    "lowest",
    "by region",
    "by category",
    "over time",
    "monthly",
    "weekly",
    "segment",
    "split",
    "ratio",
    "rank",
    "sort",
    "aggregate",
    "sum",
    "count",
    "total",
}

_CASUAL_SIGNALS = {
    "show me",
    "what is",
    "how many",
    "which",
    "hey",
    "yo",
    "quick",
    "just",
    "can you",
    "tell me",
    "give me",
    "i want",
    "what's",
    "whats",
    "wanna",
    "wana",
    "pls",
    "please",
    "thanks",
}

_VAGUE_PATTERNS = [
    r"^show me (something|anything)",
    r"^(what('s| is) (interesting|important|useful|cool))",
    r"^(analyse|analyze|analyse|look at) (my |the |this )?(data|dataset)?\.?$",
    r"^(give me|show me) (some |a few )?(insight|insights|finding|findings)\.?$",
    r"^(what (can|should) (i|we) (know|look at|check))\.?$",
    r"^(explore|summarize|summarise) (the |my |this )?(data|dataset)?\.?$",
    r"^(help|help me)\.?$",
    r"^(anything interesting)\.?$",
]
_COMPILED_VAGUE = [re.compile(p, re.IGNORECASE) for p in _VAGUE_PATTERNS]

_SKEW_PRONE_COLUMNS = {
    "price",
    "revenue",
    "salary",
    "income",
    "cost",
    "spend",
    "spending",
    "mileage",
    "age",
    "distance",
    "value",
    "profit",
    "loss",
    "tax",
    "quantity",
    "order_value",
    "transaction",
    "amount",
}


def _fast_archetype(query: str) -> str:
    """Rule-based archetype detection — runs in microseconds, no LLM call."""
    q = query.lower()
    words = q.split()
    word_count = len(words)

    expert_hits = sum(1 for t in _EXPERT_TERMS if t in q)
    analyst_hits = sum(1 for t in _ANALYST_TERMS if t in q)
    has_snake_case = bool(re.search(r"\b[a-z]+_[a-z]+\b", q))
    is_diagnostic = q.startswith(
        ("why", "does", "how does", "what drives", "which factors", "is there a", "do ")
    )

    if expert_hits >= 2 or (word_count > 15 and is_diagnostic):
        return "expert"
    if (
        analyst_hits >= 2
        or has_snake_case
        or (word_count > 10 and not any(q.startswith(s) for s in _CASUAL_SIGNALS))
    ):
        return "analyst"
    return "explorer"


def _is_vague(query: str) -> bool:
    """Check if query matches known underspecified patterns."""
    q = query.strip()
    if len(q.split()) <= 4:
        if not any(col_hint in q.lower() for col_hint in _ANALYST_TERMS | _EXPERT_TERMS):
            return True
    return any(p.search(q) for p in _COMPILED_VAGUE)


def _has_vocabulary_gap(query: str, available_columns: Optional[list] = None) -> bool:
    """Detect if user said 'average' for a likely skew-prone column."""
    q = query.lower()
    if "average" not in q and "mean" not in q:
        return False

    cols_to_check = available_columns or list(_SKEW_PRONE_COLUMNS)
    return any(col.lower() in q for col in cols_to_check if col.lower() in _SKEW_PRONE_COLUMNS)


# =============================================================================
# PROMPT BUILDERS
# =============================================================================


def _build_intent_detection_prompt(
    query: str,
    dataset_context: str,
    available_columns: list,
    archetype: str,
) -> str:
    cols_preview = ", ".join(available_columns[:25]) if available_columns else "not provided"

    return f"""You are the Intent Engine for Signal — a data analytics assistant.
A user has submitted a query. Your job: understand the REAL business question
behind their words, detect what is missing or wrong, and produce an enriched
version that will get them a genuinely useful answer.

USER QUERY: "{query}"
USER ARCHETYPE: {archetype}  (explorer=non-technical | analyst=comfortable with data | expert=statistical)
AVAILABLE COLUMNS: {cols_preview}
DATASET CONTEXT (summary):
{dataset_context[:600] if dataset_context else "Not provided"}

══════════════════════════════════════════════════════════
FAILURE MODE DETECTION — check all three
══════════════════════════════════════════════════════════

UNDERSPECIFIED: Query is too vague to produce a specific, useful answer.
  Examples: "show me something interesting", "analyse my data", "what's important"
  Fix: Replace with the single most commercially valuable question this dataset can answer.

MISSPECIFIED: What they asked won't actually answer their real question.
  Example: User wants to know which product to stock more of.
  They asked: "show me total sales by product" (correct data, wrong framing —
  they need sell-through rate or margin per unit, not raw sales volume).
  Fix: Reframe to answer their real question, not their literal words.

VOCABULARY_GAP: They used an imprecise term for a skew-prone column.
  Example: "average price" when the price column is right-skewed —
  mean will overstate the typical value; they almost certainly want median.
  Fix: Substitute the correct statistical term and explain in what_i_understood.

══════════════════════════════════════════════════════════
ENRICHMENT RULES — apply to enriched_query
══════════════════════════════════════════════════════════

A good analyst automatically adds context a non-technical user omits:
  ✓ Specify aggregation type (sum, median, count) — not just "show me X"
  ✓ Add sort order for rankings ("descending by revenue")
  ✓ Add a percentage/share alongside absolute values for context
  ✓ Specify top N for long lists ("top 10 products")
  ✓ Add comparison dimension if implied ("vs last period", "vs average")
  ✓ Fix mean→median for price, revenue, salary, mileage, tax columns

Explorer archetype: enrich heavily (they don't know what to ask for)
Analyst archetype:  enrich moderately (fill gaps, fix vocabulary)
Expert archetype:   enrich minimally (they usually specify well — trust their words)

══════════════════════════════════════════════════════════
what_i_understood WRITING RULES
══════════════════════════════════════════════════════════

This sentence is shown to the user as a confirmation card before answering.
  ✓ Plain English — no column names, no jargon
  ✓ States WHAT you will show AND WHY it answers their real question
  ✓ If you fixed a vocabulary gap: mention it naturally
  ✓ Maximum 2 sentences
  ✗ NEVER start with "I" or "Signal"
  ✗ NEVER be robotic ("Processing your request to display...")

  GOOD: "Showing median price by fuel type — median is more reliable than average
         here because a few expensive outliers would skew the average upward."
  GOOD: "Ranking all products by revenue share (not just total sales) so you can
         see which ones actually drive the business vs which just have high volume."
  BAD:  "I will now show you the data you requested."

══════════════════════════════════════════════════════════
OUTPUT FORMAT — return ONLY valid JSON
══════════════════════════════════════════════════════════

{{
  "surface_request": "What they literally asked for in plain English",
  "real_question": "The actual business question behind their words",
  "decision_at_stake": "What decision a good answer would help them make",
  "failure_mode": "underspecified | misspecified | vocabulary_gap | none",
  "needs_clarification": true if failure_mode is not "none" and not "vocabulary_gap",
  "enriched_query": "Fully specified query. References exact column names if available.
                     Adds aggregation type, sort order, N limit, comparison context.
                     For Explorer: rewrite substantially. For Expert: minimal changes.",
  "what_i_understood": "1-2 plain English sentences shown to user. States what will
                        be shown and why it answers their real question.",
  "archetype_confirmed": "explorer | analyst | expert",
  "routing": "sql | metadata | conversational"
}}

routing values:
  "sql"           → needs actual data retrieval or a chart PRODUCED from the data:
                    query, aggregate, filter, trend — AND any request to draw/plot/
                    show/make a chart, EVEN IF PHRASED AS A QUESTION
                    ("can you draw a multi-series chart...", "show me a plot of X")
  "metadata"      → questions about WHETHER something is possible or what the dataset
                    contains — capability/structure questions only:
                    "do we have any multi-series charts in our data?",
                    "what columns exist?", "are line charts supported?",
                    "what kinds of charts can we make?"
                    (NOT "draw me a chart of X" — that is sql)
  "conversational"→ off-topic, chitchat, greetings — nothing to do with the data
"""


def _build_enrichment_only_prompt(query: str, dataset_context: str) -> str:
    """Lightweight enrichment for well-specified queries."""
    return f"""{REWRITE_SYSTEM_PROMPT}

ENRICHMENT EXTENSION (apply after meaning-preserving rewrite):
Beyond clarity, a good analyst adds what the user implicitly needs:
  - If ranking: add "in descending order" and "top 10" if N not specified
  - If comparing groups: add "include percentage share alongside absolute value"
  - If asking about price/revenue/salary: use median not mean (skew-prone columns)
  - If time-related: specify the period explicitly if inferable from context
  - If asking about relationships: specify both columns explicitly

DATASET CONTEXT (for column name reference):
{dataset_context[:400] if dataset_context else "Not provided"}

User Query: {query}"""


# =============================================================================
# EXISTING _post_validate  (unchanged — backward compatible)
# =============================================================================


def _post_validate(original: str, rewritten: str) -> str:
    """Validate rewritten query. If empty, too short, or malformed, fall back to original."""
    if not rewritten or rewritten.strip() == "":
        logger.info("Rewrite validation: empty result, using original")
        return original

    rewritten_clean = rewritten.strip()
    original_clean = original.strip()

    # Check if rewritten is SQL instead of natural language — reject
    sql_pattern = re.compile(
        r"\b(SELECT|FROM|WHERE|GROUP BY|ORDER BY|INSERT|UPDATE|DELETE)\b", re.IGNORECASE
    )
    if sql_pattern.search(rewritten_clean):
        logger.warning(
            f"Rewrite validation: rewriter produced SQL instead of natural language. "
            f"Using original: {original_clean[:50]}"
        )
        return original

    if len(rewritten_clean.split()) <= max(3, len(original_clean.split()) // 4):
        logger.warning(
            f"Rewrite validation: too short "
            f"({len(rewritten_clean.split())} words vs {len(original_clean.split())}), "
            f"using original"
        )
        return original

    if rewritten_clean.lower() == original_clean.lower():
        logger.debug("Rewrite validation: identical to original, no improvement")
        return original

    answer_indicators = [
        "i'm here to help",
        "i am here to help",
        "i don't have",
        "i do not have",
        "i can help",
        "let me help",
        "sure!",
        "of course!",
        "absolutely!",
        "here's",
        "here is",
        "based on the",
        "looking at the",
        "it seems",
        "it appears",
        "you might want to",
        "you may want to",
        "to get started",
        "to begin",
        "unfortunately",
        "however,",
        "great question",
        "good question",
        "the answer is",
        "answer:",
        "i found that",
        "i can see that",
        "after analyzing",
        "upon review",
    ]
    rewritten_lower = rewritten_clean.lower()
    for indicator in answer_indicators:
        if rewritten_lower.startswith(indicator) or f"\n{indicator}" in rewritten_lower:
            logger.warning(
                f"Rewrite validation: detected answer pattern '{indicator}', using original"
            )
            return original

    if len(rewritten_clean.split()) > len(original_clean.split()) * 5:
        logger.warning(
            f"Rewrite validation: too long "
            f"({len(rewritten_clean.split())} vs {len(original_clean.split())}), "
            f"using original"
        )
        return original

    logger.info(
        f"Rewrite validation: SUCCESS - '{original_clean[:30]}...' -> '{rewritten_clean[:30]}...'"
    )
    return rewritten_clean


# =============================================================================
# CORE PIPELINE FUNCTIONS
# =============================================================================


async def understand_query(
    user_query: str,
    dataset_context: str = "",
    available_columns: Optional[list] = None,
    force_full_intent: bool = False,
) -> QueryUnderstanding:
    """
    Full query understanding pipeline — NEW entry point.

    Use this instead of rewrite_query() for:
      - Conversational chat
      - Dashboard generation
      - Any path where query quality directly affects insight quality

    Args:
        user_query        : Raw user input
        dataset_context   : Formatted context string
        available_columns : List of actual column names
        force_full_intent : Always run full intent call (skip fast-path)

    Returns:
        QueryUnderstanding — use .enriched_query for downstream LLM calls,
                             .what_i_understood for UI clarification card,
                             .needs_clarification to decide whether to show card.
    """
    if not user_query or not user_query.strip():
        return QueryUnderstanding(
            original_query=user_query,
            enriched_query=user_query,
            what_i_understood="",
            needs_clarification=False,
        )

    query = user_query.strip()
    cols = available_columns or []

    # Deterministic routing for chart-capability questions ("do we have any
    # multi-series charts in our data?"). These are schema questions and must
    # never reach the SQL pipeline — the LLM intent path previously
    # mis-routed them to "sql", producing answers about unrelated queries.
    if _is_chart_capability_question(query):
        return QueryUnderstanding(
            original_query=query,
            enriched_query=query,
            what_i_understood=f"Answering from the dataset schema: {query}",
            archetype="explorer",
            routing="metadata",
        )

    # Hard override, applied BEFORE the intent LLM call: an explicit chart
    # request ("draw/plot/show ... chart") is always a data query. Skipping
    # the intent call here saves a full LLM round-trip on the most common
    # high-value path and removes any chance the LLM misreads meta phrasing
    # ("considering the above data") as conversational.
    if _is_chart_request(query):
        enriched = await _run_enrichment_only(query, dataset_context)
        return QueryUnderstanding(
            original_query=query,
            enriched_query=_post_validate(query, enriched),
            what_i_understood=_generate_simple_confirmation(query, enriched),
            failure_mode=None,
            needs_clarification=False,
            archetype=_fast_archetype(query),
            was_enriched=(enriched.lower() != query.lower()),
            routing="sql",
        )

    archetype = _fast_archetype(query)
    is_vague = _is_vague(query)
    vocab_gap = _has_vocabulary_gap(query, cols)
    failure_mode = "underspecified" if is_vague else "vocabulary_gap" if vocab_gap else None

    use_fast_path = (
        not force_full_intent
        and not is_vague
        and not vocab_gap
        and archetype in ("analyst", "expert")
    )

    if use_fast_path:
        logger.debug(f"understand_query: fast path — archetype={archetype}")
        enriched = await _run_enrichment_only(query, dataset_context)
        routing = _fast_routing(query)  # vocabulary-based, no LLM
        return QueryUnderstanding(
            original_query=query,
            enriched_query=enriched,
            what_i_understood=_generate_simple_confirmation(query, enriched),
            failure_mode=None,
            needs_clarification=False,
            archetype=archetype,
            was_enriched=(enriched.lower() != query.lower()),
            routing=routing,
        )

    logger.debug(
        f"understand_query: full intent path — archetype={archetype}, "
        f"vague={is_vague}, vocab_gap={vocab_gap}"
    )

    intent_prompt = _build_intent_detection_prompt(query, dataset_context, cols, archetype)

    try:
        import json

        raw = await llm_router.call(
            prompt=intent_prompt,
            model_role="intent_engine",
            expect_json=True,
        )

        if isinstance(raw, str):
            raw = raw.strip().lstrip("```json").lstrip("```").rstrip("```").strip()
            intent = json.loads(raw)
        elif isinstance(raw, dict):
            intent = raw
        else:
            raise ValueError(f"Unexpected intent response type: {type(raw)}")

    except Exception as e:
        logger.error(f"Intent detection failed: {e} — falling back to enrichment only")
        enriched = await _run_enrichment_only(query, dataset_context)
        return QueryUnderstanding(
            original_query=query,
            enriched_query=enriched,
            what_i_understood=_generate_simple_confirmation(query, enriched),
            failure_mode=failure_mode,
            needs_clarification=is_vague,
            archetype=archetype,
            was_enriched=(enriched.lower() != query.lower()),
        )

    enriched_query = intent.get("enriched_query", query)
    what_i_understood = intent.get("what_i_understood", "")
    detected_failure = intent.get("failure_mode", failure_mode or "none")
    needs_clarification = intent.get("needs_clarification", is_vague)
    archetype_confirmed = intent.get("archetype_confirmed", archetype)
    decision_at_stake = intent.get("decision_at_stake", "")
    # Routing: trust LLM, but fall back to vocabulary-based check
    routing = intent.get("routing", "")
    if routing not in ("sql", "metadata", "conversational"):
        routing = _fast_routing(query)  # vocabulary fallback
    # Hard override: an explicit chart request is always a data query, even if
    # the LLM read the meta phrasing ("considering the above...") as
    # conversational or metadata.
    if _is_chart_request(query):
        routing = "sql"

    enriched_query = _post_validate(query, enriched_query)

    if not what_i_understood.strip():
        what_i_understood = _generate_simple_confirmation(query, enriched_query)

    logger.info(
        f"understand_query: "
        f"routing={routing}, "
        f"archetype={archetype_confirmed}, "
        f"failure={detected_failure}, "
        f"clarification={needs_clarification}, "
        f"enriched='{enriched_query[:50]}...'"
    )

    return QueryUnderstanding(
        original_query=query,
        enriched_query=enriched_query,
        what_i_understood=what_i_understood,
        failure_mode=detected_failure if detected_failure != "none" else None,
        needs_clarification=bool(needs_clarification),
        archetype=archetype_confirmed,
        decision_at_stake=decision_at_stake,
        was_enriched=(enriched_query.lower() != query.lower()),
        routing=routing,
    )


async def _run_enrichment_only(query: str, dataset_context: str) -> str:
    """Lightweight enrichment for clear queries."""
    prompt = _build_enrichment_only_prompt(query, dataset_context)
    try:
        result = await llm_router.call(
            prompt=prompt,
            model_role="rewrite_engine",
            expect_json=False,
        )
        if isinstance(result, dict):
            result = result.get("response") or result.get("text") or result.get("content", "")
        return _post_validate(query, str(result).strip()) if result else query
    except Exception as e:
        logger.warning(f"Enrichment only failed: {e} — using original")
        return query


def _generate_simple_confirmation(original: str, enriched: str) -> str:
    """Fallback what_i_understood when LLM doesn't return one."""
    if enriched.lower() == original.lower():
        return f"Answering: {original}"
    return f"Here's what I'll look at: {enriched[:120]}{'...' if len(enriched) > 120 else ''}"


# =============================================================================
# BACKWARD-COMPATIBLE ENTRY POINT
# =============================================================================


async def rewrite_query(
    user_query: str,
    dataset_context: Optional[str] = None,
) -> str:
    """
    Backward-compatible rewrite entry point.
    Existing callers (RAG/FAISS, chart insight generation) continue to work.
    """
    if not user_query or not user_query.strip():
        return user_query

    logger.debug(f"rewrite_query (compat): '{user_query[:50]}...'")

    understanding = await understand_query(
        user_query=user_query,
        dataset_context=dataset_context or "",
        available_columns=None,
        force_full_intent=False,
    )
    return understanding.enriched_query

__all__ = [
    "understand_query",
    "rewrite_query",
    "QueryUnderstanding",
]
