"""
services/datasets/analysis_ready.py — "Analysis-Ready Data" summary builder
============================================================================

Assembles the single deliverable the product sells — *analysis-ready data with
receipts* — into one artifact per dataset:

    {
      dataset:            identity + domain + row/col counts + schema hash
      profile_facts:      current statistical profile per column (pure facts)
      quality:            current quality, before→after delta vs. baseline,
                          and the baseline source (original file / stored)
      semantic:           per-column semantic roles, domain info, governed
                          metric definitions, hierarchy assumptions
      decisions:          cleaning manifest review state (proposed / applied /
                          rejected …) as the "receipts"
      recipe:             replayable export of the manifest decisions
      readiness:          quick judgement (pending review, issues, defs)
    }

Every section is best-effort: a failure inside one section records
``{"status": "error", "reason": …}`` instead of failing the whole artifact —
the demo and the UI always get *something* useful back.

Baseline semantics (the "before" of the before/after delta):

  1. ``uploads.quality_baseline``  — persisted snapshot of the quality computed
     at first processing (post-automatic cleaning, pre-user-approved
     suggestions).  Kept for datasets processed after this field exists.
  2. Original uploaded file         — if no stored baseline, the endpoint
     re-profiles the *raw* upload (bounded by size, parquet excluded) so
     existing / demo datasets still get an honest "your original file vs. the
     analysis-ready version" story.
  3. ``None``                       — otherwise, with a reason.

Pure helpers at the top are unit-testable without a database.
"""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any, Optional

import polars as pl

from core.config import settings

logger = logging.getLogger(__name__)

# Raw-file baseline profiling is bounded — a 100 MB CSV export is far beyond
# what the 30-minute demo needs, and profiling raw uploads has a real cost.
DEFAULT_RAW_BASELINE_MAX_BYTES: int = 100 * 1024 * 1024
_MAX_METRIC_DEFINITIONS: int = 100
_MAX_HIERARCHY_ITEMS: int = 20
_MANIFEST_RECIPE_RULESET: str = "1.0"


# ═══════════════════════════════════════════════════════════════════════════
# Pure helpers (no DB, no engines) — unit-tested
# ═══════════════════════════════════════════════════════════════════════════


def _null_count_of(col: dict[str, Any]) -> int:
    """Read null count from either the stored-profile shape or the legacy
    column-metadata shape."""
    cardinality = col.get("cardinality")
    if isinstance(cardinality, dict):
        value = cardinality.get("null_count")
        if value is not None:
            return int(value)
    value = col.get("null_count")
    return int(value) if value is not None else 0


def compute_quality_metrics(
    columns: list[dict[str, Any]],
    row_count: int,
    duplicates_removed: int = 0,
    deduplication_applied: bool = False,
) -> dict[str, Any]:
    """Mirror ``services.pipeline.clean.calculate_quality_metrics`` on the
    dict shapes actually stored in Mongo (profile columns or column_metadata).

    Returns the same keys the rest of the system uses so deltas are computed
    between like-for-like values.
    """
    total_nulls = sum(_null_count_of(col) for col in columns)
    total_cells = row_count * len(columns) if columns else 0

    return {
        "completeness": round(100.0 - (total_nulls / total_cells * 100), 2)
        if total_cells > 0
        else 100.0,
        "uniqueness": round(100.0 - (duplicates_removed / row_count * 100), 2)
        if row_count > 0
        else 100.0,
        "duplicates_removed": duplicates_removed,
        "deduplication_applied": deduplication_applied,
        "original_rows": row_count,
        "cleaned_rows": row_count - duplicates_removed,
        "null_cells": total_nulls,
        "total_cells": total_cells,
    }


def _quality_of(col: dict[str, Any]) -> dict[str, Any]:
    q = col.get("quality")
    return q if isinstance(q, dict) else {}


def _null_pct_of(col: dict[str, Any]) -> float:
    q = _quality_of(col)
    value = q.get("null_percentage")
    if value is None:
        total = _null_count_of(col)
        total_count = 0
        cardinality = col.get("cardinality")
        if isinstance(cardinality, dict):
            total_count = int(cardinality.get("total_count") or 0)
        value = (total / max(total_count, 1)) * 100
    return float(value or 0.0)


def columns_with_issues(columns: list[dict[str, Any]]) -> list[str]:
    """Columns whose quality_score is below 0.9 (mirrors QualityScorer)."""
    return [
        col.get("name", "?")
        for col in columns
        if float(_quality_of(col).get("quality_score", 1.0)) < 0.9
    ]


def potential_issues(columns: list[dict[str, Any]]) -> list[str]:
    """Human-readable warnings, mirroring QualityScorer.potential_issues."""
    issues: list[str] = []
    for col in columns:
        name = col.get("name", "?")
        null_pct = _null_pct_of(col)
        if null_pct > 20:
            issues.append(f"'{name}' has {null_pct:.0f}% missing values")
    return issues[:10]


def quality_delta(
    current: Optional[dict[str, Any]],
    baseline: Optional[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Compute before→after for comparable keys.

    Direction: bigger-is-better for completeness/uniqueness; smaller-is-better
    for null_cells / duplicates_removed / issue counts.  ``delta`` is always
    after − before; ``improved`` interprets it through the direction map.
    """
    if not current or not baseline:
        return []
    bigger_is_better = {
        "completeness",
        "uniqueness",
    }
    smaller_is_better = {
        "null_cells",
        "columns_with_issues",
        "duplicates_removed",
    }
    deltas: list[dict[str, Any]] = []
    for key in tuple(bigger_is_better) + tuple(smaller_is_better):
        if key not in current or key not in baseline:
            continue
        if current[key] is None or baseline[key] is None:
            continue
        after = float(current[key])
        before = float(baseline[key])
        raw = round(after - before, 2)
        improved = raw < 0 if key in smaller_is_better else raw > 0
        deltas.append(
            {
                "key": key,
                "before": round(before, 2),
                "after": round(after, 2),
                "delta": raw,
                "improved": bool(improved),
            }
        )
    return deltas


def compact_profile_columns(columns: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Small per-column view of the stored profile for the artifact."""
    result: list[dict[str, Any]] = []
    for col in columns:
        stats = col.get("stats") or {}
        quality = _quality_of(col)
        cardinality = col.get("cardinality") or {}
        result.append(
            {
                "name": col.get("name", "?"),
                "dtype": col.get("dtype", "unknown"),
                "unique_count": int(cardinality.get("unique_count") or 0),
                "null_percentage": round(_null_pct_of(col), 2),
                "completeness": quality.get("completeness"),
                "quality_score": quality.get("quality_score"),
                "sample_values": (col.get("sample_values") or [])[:5],
                "top_values": (col.get("top_values") or [])[:5],
                "stats_min": stats.get("min"),
                "stats_max": stats.get("max"),
                "stats_mean": stats.get("mean"),
            }
        )
    return result


def compact_intelligence_columns(intel_columns: list[dict[str, Any]]) -> list[dict[str, Any]]:
    result: list[dict[str, Any]] = []
    for col in intel_columns:
        entity = col.get("entity_info") or {}
        result.append(
            {
                "name": col.get("name", "?"),
                "semantic_role": col.get("semantic_role"),
                "business_category": col.get("business_category"),
                "polarity": col.get("polarity"),
                "entity_type": entity.get("entity_type"),
                "classification_confidence": col.get("classification_confidence"),
                "needs_review": col.get("needs_review"),
            }
        )
    return result


def summarize_manifest(manifest: list[dict[str, Any]]) -> dict[str, Any]:
    """Turn the raw cleaning manifest into receipts: state counts, per-type
    counts, and a compact action list with derived state labels."""
    from services.cleaning.mutation_engine import entry_state

    if not manifest:
        return {
            "total": 0,
            "pending": 0,
            "state_counts": {},
            "by_action_type": {},
            "actions": [],
        }

    state_counts: dict[str, int] = {}
    by_type: dict[str, int] = {}
    actions: list[dict[str, Any]] = []
    pending = 0

    for entry in manifest:
        state = entry_state(entry)
        state_counts[state] = state_counts.get(state, 0) + 1
        action_type = entry.get("action_type", "unknown")
        by_type[action_type] = by_type.get(action_type, 0) + 1
        if entry.get("approved") is None:
            pending += 1
        actions.append(
            {
                "action_type": action_type,
                "tier": entry.get("tier"),
                "confidence": entry.get("confidence"),
                "approved": entry.get("approved"),
                "state": state,
                "target_columns": entry.get("target_columns") or [],
                "original_name": entry.get("original_name"),
                "normalized_name": entry.get("normalized_name"),
                "reasoning": entry.get("reasoning"),
            }
        )

    return {
        "total": len(manifest),
        "pending": pending,
        "state_counts": state_counts,
        "by_action_type": by_type,
        "actions": actions,
    }


def build_replay_recipe(
    manifest: list[dict[str, Any]],
    schema_hash: Optional[str] = None,
) -> dict[str, Any]:
    """Portable, replayable export of the decisions — apply to next month's
    file of the same shape."""
    recipe_actions: list[dict[str, Any]] = []
    for entry in manifest:
        recipe_actions.append(
            {
                "action_type": entry.get("action_type"),
                "target_columns": entry.get("target_columns") or [],
                "original_name": entry.get("original_name"),
                "normalized_name": entry.get("normalized_name"),
                "approved": entry.get("approved"),
                "confidence": entry.get("confidence"),
            }
        )
    return {
        "ruleset_version": _MANIFEST_RECIPE_RULESET,
        "schema_hash": schema_hash,
        "action_count": len(recipe_actions),
        "actions": recipe_actions,
    }


# ═══════════════════════════════════════════════════════════════════════════
# Orchestrator — assembles the full artifact (DB + engines, best-effort)
# ═══════════════════════════════════════════════════════════════════════════


def _failure(reason: str) -> dict[str, Any]:
    return {"status": "error", "reason": str(reason)[:300]}


async def _load_profile_columns(
    db: Any,
    dataset_id: str,
    user_id: str,
    workspace_id: str,
    parquet_path: Optional[str],
) -> tuple[list[dict[str, Any]], dict[str, Any], dict[str, Any]]:
    """Best-effort current profile facts.

    Prefers the stored ``dataset_profiles`` doc (kept fresh by process and by
    every cleaning-mutation refresh); falls back to a live re-profile from the
    parquet so the artifact still works for legacy datasets.
    """
    from db.tenant_guard import tenant_scope_query

    try:
        query = tenant_scope_query("dataset_profiles", {"dataset_id": dataset_id}, workspace_id)
        profile_doc = await db.dataset_profiles.find_one(query)
        if profile_doc and isinstance(profile_doc.get("profile"), dict):
            profile = profile_doc["profile"]
            columns = profile.get("columns") or []
            if columns:
                return (
                    columns,
                    {"profile": profile, "updated_at": profile_doc.get("updated_at")},
                    {"source": "stored", "detail": "dataset_profiles collection"},
                )
    except Exception as exc:  # noqa: BLE001
        logger.warning("[AnalysisReady] Stored profile read failed: %s", exc)

    if not parquet_path or not Path(parquet_path).exists():
        return [], {}, {"source": None, "detail": "no profile source available"}

    try:
        from services.pipeline.process import _unified_profile_to_dict
        from services.profiling.engine import profiling_engine

        df = pl.read_parquet(parquet_path)
        profiling = profiling_engine.run(df, file_type="parquet")
        profile_dict = _unified_profile_to_dict(profiling)
        columns = profile_dict.get("columns") or []
        if columns:
            return (
                columns,
                {"profile": profile_dict},
                {"source": "live", "detail": "re-profiled from parquet"},
            )
    except Exception as exc:  # noqa: BLE001
        logger.warning("[AnalysisReady] Live re-profile failed: %s", exc)
    return [], {}, {"source": None, "detail": "profile unavailable"}


async def _load_raw_baseline(
    file_path: Optional[str],
    max_bytes: int,
) -> tuple[Optional[dict[str, Any]], str]:
    """Re-profile the original uploaded file (bounded) to build the 'before'."""
    if not file_path:
        return None, "no original file on disk"
    path = Path(file_path)
    if not path.exists():
        return None, "original file missing on disk"
    if path.suffix.lower() == ".parquet":
        return None, "source is already parquet (no separate raw file)"
    try:
        size = path.stat().st_size
    except OSError as exc:  # noqa: BLE001
        return None, f"cannot stat original file: {exc}"
    if size > max_bytes:
        return None, f"original file too large for baseline profiling ({size} bytes)"

    try:
        from services.pipeline.load import load_dataset
        from services.pipeline.process import _unified_profile_to_dict
        from services.profiling.engine import profiling_engine

        df, meta = load_dataset(str(path))
        file_type = meta.get("file_type") or path.suffix.lstrip(".").lower()
        profiling = profiling_engine.run(df, file_type=file_type)
        profile_dict = _unified_profile_to_dict(profiling)
        columns = profile_dict.get("columns") or []
        if not columns:
            return None, "raw file produced no profile columns"
        row_count = len(df)
        metrics = compute_quality_metrics(columns, row_count)
        metrics["columns_with_issues"] = columns_with_issues(columns)
        metrics["potential_issues"] = potential_issues(columns)
        metrics["profile_row_count"] = row_count
        return metrics, f"re-profiled original file ({path.name})"
    except Exception as exc:  # noqa: BLE001
        logger.warning("[AnalysisReady] Raw baseline failed: %s", exc)
        return None, f"raw baseline profiling failed: {str(exc)[:200]}"


async def build_analysis_ready_summary(
    dataset_id: str,
    user_id: str,
    workspace_id: str,
    *,
    include_raw_baseline: bool = True,
    raw_baseline_max_bytes: int = DEFAULT_RAW_BASELINE_MAX_BYTES,
) -> dict[str, Any]:
    """Assemble the full analysis-ready artifact for one dataset.

    Raises ``ValueError`` only for ownership/state errors the caller should
    surface (dataset missing, still processing).  Section failures degrade to
    ``{"status": "error", "reason": …}`` entries.
    """
    from db.database import get_database
    from db.tenant_guard import tenant_scope_query

    db = get_database()
    # Workspace-scoped read — the caller already supplies the tenant, so pin
    # it rather than falling back to a bare _id+user_id lookup.
    doc = await db.uploads.find_one(
        tenant_scope_query("uploads", {"_id": dataset_id}, workspace_id, user_id)
    )
    if not doc:
        raise ValueError("Dataset not found")

    status = doc.get("processing_status")
    if status in ("pending", "queued", "running"):
        raise ValueError(
            "Dataset is still processing — the analysis-ready summary becomes "
            "available once processing finishes."
        )

    metadata = doc.get("metadata") or {}
    name = doc.get("name") or doc.get("filename") or dataset_id
    row_count = int(doc.get("row_count") or 0)
    column_count = int(doc.get("column_count") or 0)
    file_path = doc.get("file_path")
    parquet_path = doc.get("parquet_path")

    # ── Profile facts (current) ───────────────────────────────────────────
    profile_columns: list[dict[str, Any]] = []
    profile_provenance: dict[str, Any] = {}
    try:
        profile_columns, profile_doc, profile_provenance = await _load_profile_columns(
            db, dataset_id, user_id, workspace_id, parquet_path
        )
        if not row_count and profile_doc:
            dataset_info = (profile_doc.get("profile") or {}).get("dataset") or {}
            row_count = int(dataset_info.get("row_count") or 0)
    except Exception as exc:  # noqa: BLE001
        profile_provenance = _failure(exc)

    # ── Quality: current + baseline + delta ───────────────────────────────
    quality_section: dict[str, Any] = {}
    try:
        stored_quality = metadata.get("data_quality") or {}
        duplicates_removed = int(stored_quality.get("duplicates_removed") or 0)
        current_metrics = compute_quality_metrics(
            profile_columns,
            row_count,
            duplicates_removed=duplicates_removed,
            deduplication_applied=bool(stored_quality.get("deduplication_applied")),
        )
        current_metrics["columns_with_issues"] = columns_with_issues(profile_columns)
        current_metrics["potential_issues"] = potential_issues(profile_columns)

        baseline: Optional[dict[str, Any]] = None
        baseline_source: Optional[str] = None
        baseline_detail: str = ""
        stored_baseline = doc.get("quality_baseline")
        if isinstance(stored_baseline, dict) and stored_baseline:
            baseline = stored_baseline
            baseline_source = "stored_baseline"
            baseline_detail = "quality snapshot captured at first processing"
        elif include_raw_baseline:
            baseline, baseline_detail = await _load_raw_baseline(
                file_path, raw_baseline_max_bytes
            )
            if baseline is not None:
                baseline_source = "original_file"

        deltas = quality_delta(current_metrics, baseline)
        quality_section = {
            "current": current_metrics,
            "baseline": baseline,
            "baseline_source": baseline_source,
            "baseline_detail": baseline_detail,
            "deltas": deltas,
            "profile_source": profile_provenance,
        }
    except Exception as exc:  # noqa: BLE001
        quality_section = _failure(exc)

    # ── Semantic layer ────────────────────────────────────────────────────
    semantic_section: dict[str, Any] = {}
    try:
        from db.tenant_guard import tenant_scope_query

        intel_columns: list[dict[str, Any]] = []
        try:
            query = tenant_scope_query(
                "dataset_intelligence", {"dataset_id": dataset_id}, workspace_id
            )
            intel_doc = await db.dataset_intelligence.find_one(query)
            intel = intel_doc.get("intelligence") if intel_doc else None
            if isinstance(intel, dict):
                intel_columns = compact_intelligence_columns(intel.get("columns") or [])
        except Exception as exc:  # noqa: BLE001
            logger.warning("[AnalysisReady] Intelligence read failed: %s", exc)

        domain_info = metadata.get("domain_intelligence") or {}

        metric_definitions: list[dict[str, Any]] = []
        try:
            from services.semantic.metric_definition_store import metric_definition_store

            definitions = await metric_definition_store.get_definitions(
                dataset_id, user_id=user_id, workspace_id=workspace_id
            )
            ordered = sorted(definitions.values(), key=lambda d: (d.priority, d.name))
            metric_definitions = [
                {
                    "name": d.name,
                    "display_name": d.display_name,
                    "description": d.description,
                    "source": d.source.value if hasattr(d.source, "value") else str(d.source),
                    "source_column": d.source_column,
                    "aggregation": d.aggregation,
                    "formula": d.formula,
                    "confidence": d.confidence,
                    "status": d.status,
                }
                for d in ordered[:_MAX_METRIC_DEFINITIONS]
            ]
        except Exception as exc:  # noqa: BLE001
            logger.warning("[AnalysisReady] Metric definitions read failed: %s", exc)

        hierarchy_items: list[dict[str, Any]] = []
        hierarchy_counts: dict[str, Any] = {}
        try:
            from services.semantic.assumption_store import TYPE_HIERARCHY, assumption_store

            hierarchy_counts = await assumption_store.counts(dataset_id, workspace_id)
            assumptions = await assumption_store.list(
                dataset_id, workspace_id, type=TYPE_HIERARCHY
            )
            for a in assumptions[:_MAX_HIERARCHY_ITEMS]:
                definition = a.definition if isinstance(a.definition, dict) else {}
                hierarchy_items.append(
                    {
                        "state": a.state,
                        "confidence": getattr(a, "confidence", None),
                        "columns": definition.get("columns", []),
                        "hierarchy_type": definition.get("hierarchy_type")
                        or a.type,
                        "description": getattr(a, "description", ""),
                    }
                )
        except Exception as exc:  # noqa: BLE001
            logger.warning("[AnalysisReady] Assumptions read failed: %s", exc)

        semantic_section = {
            "status": "ok",
            "columns": intel_columns,
            "domain": domain_info,
            "metric_definitions": metric_definitions,
            "metric_definition_count": len(metric_definitions),
            "hierarchy_assumptions": hierarchy_items,
            "hierarchy_counts": hierarchy_counts,
        }
    except Exception as exc:  # noqa: BLE001
        semantic_section = _failure(exc)

    # ── Manifest decisions (receipts) + replay recipe ─────────────────────
    manifest_section: dict[str, Any] = {}
    recipe: dict[str, Any] = {}
    try:
        manifest = doc.get("cleaning_manifest") or metadata.get("cleaning_manifest") or []
        if not isinstance(manifest, list):
            manifest = []
        manifest_section = summarize_manifest(manifest)
        manifest_section["status"] = "ok"

        schema_hash = None
        if profile_doc:
            dataset_info = (profile_doc.get("profile") or {}).get("dataset") or {}
            schema_hash = dataset_info.get("schema_hash") or doc.get("schema_hash")
        recipe = build_replay_recipe(manifest, schema_hash=schema_hash)
    except Exception as exc:  # noqa: BLE001
        manifest_section = _failure(exc)

    # ── Readiness judgement ───────────────────────────────────────────────
    try:
        state_counts = (manifest_section or {}).get("state_counts") or {}
        current_quality = (quality_section or {}).get("current") or {}
        readiness = {
            "review_pending": int(manifest_section.get("pending") or 0),
            "changes_applied": int(
                state_counts.get("applied", 0) + state_counts.get("confirmed", 0)
            ),
            "changes_reverted": int(
                state_counts.get("reverted", 0) + state_counts.get("rejected", 0)
            ),
            "completeness_percent": current_quality.get("completeness"),
            "columns_with_issues": current_quality.get("columns_with_issues"),
            "has_governed_metric_definitions": bool(
                (semantic_section or {}).get("metric_definitions")
            ),
            "has_validated_hierarchies": any(
                (item or {}).get("state") == "validated"
                for item in (semantic_section or {}).get("hierarchy_assumptions") or []
            ),
        }
    except Exception as exc:  # noqa: BLE001
        readiness = _failure(exc)

    return {
        "analysis_ready_schema_version": "1.0",
        "generated_with": {
            "prompt_version": getattr(settings, "PROMPT_VERSION", None),
            "agent_config_version": getattr(settings, "AGENT_CONFIG_VERSION", None),
        },
        "dataset": {
            "dataset_id": dataset_id,
            "name": name,
            "row_count": row_count,
            "column_count": column_count if column_count else len(profile_columns),
            "file_type": doc.get("file_type")
            or metadata.get("dataset_overview", {}).get("file_type"),
            "domain": (metadata.get("domain_intelligence") or {}).get("domain"),
            "updated_at": doc.get("updated_at"),
        },
        "profile_facts": {
            "status": "ok" if profile_columns else "error",
            "source": profile_provenance,
            "columns": compact_profile_columns(profile_columns),
        },
        "quality": quality_section,
        "semantic": semantic_section,
        "decisions": manifest_section,
        "recipe": recipe,
        "readiness": readiness,
    }
