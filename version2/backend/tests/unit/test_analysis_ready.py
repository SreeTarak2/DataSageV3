"""
Unit tests for services/datasets/analysis_ready.py — pure helpers only
(no DB / no engines). The orchestrator is exercised through the route tests
elsewhere; these lock down the artifact maths and manifest "receipts".
"""

import pytest

from services.datasets.analysis_ready import (
    build_replay_recipe,
    columns_with_issues,
    compact_intelligence_columns,
    compact_profile_columns,
    compute_quality_metrics,
    potential_issues,
    quality_delta,
    summarize_manifest,
)


# ── Fixtures ────────────────────────────────────────────────────────────────


def _profile_column(
    name: str,
    null_count: int,
    total_count: int = 100,
    quality_score: float = 0.99,
) -> dict:
    """Stored-profile shape (dataset_profiles -> profile -> columns)."""
    return {
        "name": name,
        "dtype": "Int64",
        "cardinality": {"null_count": null_count, "total_count": total_count, "unique_count": 90},
        "quality": {
            "null_percentage": round(null_count / total_count * 100, 2),
            "completeness": round(100 - null_count / total_count * 100, 2),
            "quality_score": quality_score,
        },
        "sample_values": ["a", "b"],
        "top_values": [{"value": "a", "count": 50}],
    }


# ── compute_quality_metrics ─────────────────────────────────────────────────


class TestComputeQualityMetrics:
    def test_stored_profile_shape(self):
        cols = [
            _profile_column("clean", null_count=0),
            _profile_column("sparse", null_count=50, total_count=100),
        ]
        metrics = compute_quality_metrics(cols, row_count=100)

        assert metrics["completeness"] == 75.0  # (200 cells, 50 nulls)
        assert metrics["null_cells"] == 50
        assert metrics["total_cells"] == 200
        assert metrics["original_rows"] == 100

    def test_legacy_metadata_shape(self):
        cols = [
            {"name": "a", "dtype": "Utf8", "null_count": 10},
            {"name": "b", "dtype": "Utf8", "null_count": 0},
        ]
        metrics = compute_quality_metrics(cols, row_count=100)
        assert metrics["null_cells"] == 10
        assert metrics["completeness"] == 95.0

    def test_empty_columns_guard(self):
        metrics = compute_quality_metrics([], row_count=0)
        assert metrics["completeness"] == 100.0
        assert metrics["total_cells"] == 0


# ── Issue detection ─────────────────────────────────────────────────────────


class TestIssueDetection:
    def test_columns_with_issues_threshold(self):
        cols = [
            _profile_column("good", null_count=0, quality_score=0.99),
            _profile_column("bad", null_count=30, quality_score=0.7),
        ]
        assert columns_with_issues(cols) == ["bad"]

    def test_potential_issues_high_nulls(self):
        cols = [
            _profile_column("ok", null_count=5, total_count=100),
            _profile_column("holes", null_count=40, total_count=100),
        ]
        issues = potential_issues(cols)
        assert len(issues) == 1
        assert "holes" in issues[0]


# ── quality_delta ───────────────────────────────────────────────────────────


class TestQualityDelta:
    def test_bigger_is_better_keys(self):
        current = {"completeness": 96.0, "uniqueness": 99.0}
        baseline = {"completeness": 74.0, "uniqueness": 99.0}
        deltas = {d["key"]: d for d in quality_delta(current, baseline)}

        assert deltas["completeness"]["delta"] == 22.0
        assert deltas["completeness"]["improved"] is True
        assert deltas["uniqueness"]["delta"] == 0.0
        assert deltas["uniqueness"]["improved"] is False

    def test_smaller_is_better_keys(self):
        current = {"null_cells": 25, "columns_with_issues": 2}
        baseline = {"null_cells": 400, "columns_with_issues": 7}
        deltas = {d["key"]: d for d in quality_delta(current, baseline)}

        assert deltas["null_cells"]["delta"] == -375.0
        assert deltas["null_cells"]["improved"] is True
        assert deltas["columns_with_issues"]["delta"] == -5.0
        assert deltas["columns_with_issues"]["improved"] is True

    def test_regression_detected(self):
        deltas = quality_delta(
            {"completeness": 80.0, "columns_with_issues": 4},
            {"completeness": 90.0, "columns_with_issues": 1},
        )
        by_key = {d["key"]: d for d in deltas}
        assert by_key["completeness"]["improved"] is False
        assert by_key["columns_with_issues"]["improved"] is False

    def test_none_and_missing_keys_skipped(self):
        assert quality_delta(None, {"completeness": 1.0}) == []
        assert quality_delta({"completeness": 1.0}, None) == []
        assert quality_delta({"rows": 10}, {"rows": 5}) == []  # not a tracked key


# ── Compact views ───────────────────────────────────────────────────────────


class TestCompactViews:
    def test_compact_profile_columns(self):
        cols = [_profile_column("x", null_count=10, total_count=100)]
        compact = compact_profile_columns(cols)
        assert compact[0]["name"] == "x"
        assert compact[0]["null_percentage"] == 10.0
        assert compact[0]["unique_count"] == 90
        assert len(compact[0]["sample_values"]) == 2

    def test_compact_intelligence_columns(self):
        intel = [
            {
                "name": "revenue",
                "semantic_role": "MEASURE",
                "business_category": "revenue",
                "polarity": "positive",
                "entity_info": {"entity_type": None},
                "classification_confidence": 0.9,
                "needs_review": False,
            }
        ]
        compact = compact_intelligence_columns(intel)
        assert compact[0]["semantic_role"] == "MEASURE"
        assert compact[0]["entity_type"] is None


# ── Manifest receipts + recipe ──────────────────────────────────────────────


class TestManifestSummary:
    def test_state_mapping_and_counts(self):
        manifest = [
            # deterministic rename — applied silently, then user-approved
            {"action_type": "rename", "original_name": "Revenue ", "normalized_name": "revenue", "approved": True},
            # deterministic rename — user rejected (reverted)
            {"action_type": "rename", "original_name": "Tot al", "normalized_name": "total", "approved": False},
            # AI proposal — pending
            {"action_type": "remove", "target_columns": ["junk"], "tier": "suggested", "confidence": 0.85, "approved": None},
            # AI proposal — approved → applied
            {"action_type": "merge", "target_columns": ["a", "b"], "tier": "suggested", "confidence": 0.99, "approved": True},
        ]
        summary = summarize_manifest(manifest)

        assert summary["total"] == 4
        assert summary["pending"] == 1
        assert summary["state_counts"] == {
            "confirmed": 1,
            "reverted": 1,
            "proposed": 1,
            "applied": 1,
        }
        assert summary["by_action_type"]["remove"] == 1
        states = {a["state"] for a in summary["actions"]}
        assert states == {"confirmed", "reverted", "proposed", "applied"}

    def test_empty_manifest(self):
        summary = summarize_manifest([])
        assert summary["total"] == 0
        assert summary["actions"] == []

    def test_replay_recipe(self):
        manifest = [
            {"action_type": "rename", "original_name": "X ", "normalized_name": "x", "approved": True},
            {"action_type": "remove", "target_columns": ["junk"], "approved": None},
        ]
        recipe = build_replay_recipe(manifest, schema_hash="abc123")
        assert recipe["ruleset_version"] == "1.0"
        assert recipe["schema_hash"] == "abc123"
        assert recipe["action_count"] == 2
        assert recipe["actions"][0]["normalized_name"] == "x"
