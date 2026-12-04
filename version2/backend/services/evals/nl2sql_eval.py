"""
NL2SQL eval harness — regression gate for the text-to-SQL pipeline
=====================================================================

Runs a fixed set of natural-language questions against a small fixture
dataset, executes the generated SQL in DuckDB (same engine as the
executor, table name ``data``), and checks the result against
expectations. Every case also records into the per-level metrics module
(``services.metrics.data_agent_levels``) so eval runs show up in the
same scoreboard as production answers.

Usage:
    python -m services.evals.nl2sql_eval --cases evals/nl2sql_cases.json
    python -m services.evals.nl2sql_eval --cases evals/nl2sql_cases.json --json out.json

Case file format (JSON list):
    [
      {
        "id": "median_stress_by_country",
        "question": "What is the median stress_score per country?",
        "csv": "country,age,stress_score\\nUS,30,8\\n...",
        "expect_sql_contains": ["median", "stress_score", "group by"],
        "expect_sql_not_contains": ["pivot"],
        "min_rows": 1,
        "expect_columns": ["country"]
      }
    ]

The SQL generator is injectable so tests can run without an LLM:
    await run_eval(path, sql_generator=my_fake_generator)
Default generator uses the production QueryExecutor.generate_sql.
"""

from __future__ import annotations

import argparse
import json
import logging
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Awaitable, Callable, Dict, List, Optional

logger = logging.getLogger(__name__)

SqlGenerator = Callable[[str, Any], Awaitable[str]]  # (question, df) -> sql


@dataclass
class EvalCase:
    id: str
    question: str
    csv: str
    expect_sql_contains: List[str] = field(default_factory=list)
    expect_sql_not_contains: List[str] = field(default_factory=list)
    min_rows: int = 0
    expect_columns: List[str] = field(default_factory=list)


@dataclass
class CaseResult:
    case_id: str
    passed: bool
    sql: str = ""
    error: Optional[str] = None
    row_count: int = 0
    columns: List[str] = field(default_factory=list)
    failures: List[str] = field(default_factory=list)


def load_cases(path: str | Path) -> List[EvalCase]:
    raw = json.loads(Path(path).read_text())
    return [EvalCase(**c) for c in raw]


def _df_from_csv(csv_text: str):
    import io

    import polars as pl

    return pl.read_csv(io.StringIO(csv_text))


def _duckdb_type(dtype) -> str:
    s = str(dtype).lower()
    if "int" in s:
        return "BIGINT"
    if "float" in s or "decimal" in s:
        return "DOUBLE"
    if "bool" in s:
        return "BOOLEAN"
    if "datetime" in s or s.startswith("time") or "duration" in s:
        return "TIMESTAMP"
    if "date" in s:
        return "DATE"
    return "VARCHAR"


def _register_df(conn, df) -> None:
    """Register the Polars fixture as table ``data`` without pandas/pyarrow
    (mirrors the executor's no-pyarrow fallback, but dependency-free)."""
    cols = df.columns
    defs = ", ".join(f'"{c}" {_duckdb_type(t)}' for c, t in zip(cols, df.dtypes))
    conn.execute(f"CREATE TABLE data ({defs})")
    if df.height:
        placeholders = ", ".join(["?"] * len(cols))
        conn.executemany(f"INSERT INTO data VALUES ({placeholders})", df.rows())


def _execute_sql(sql: str, df) -> tuple[Optional[Any], Optional[str], int, List[str]]:
    """Execute SQL against the fixture with DuckDB, mirroring the executor
    (Polars df registered as table ``data``). Returns (result_df, error,
    row_count, columns)."""
    import duckdb

    conn = duckdb.connect(":memory:")
    try:
        _register_df(conn, df)
        cur = conn.execute(sql)
        rows = cur.fetchall()
        columns = [d[0] for d in cur.description] if cur.description else []
        return rows, None, len(rows), columns
    except Exception as e:
        return None, str(e), 0, []
    finally:
        conn.close()


def _token_present(sql_l: str, token: str) -> bool:
    """Identifier-boundary literal match so 'from d' does not match 'from data'."""
    t = token.lower()
    pre = r"(?<![a-z0-9_])" if re.match(r"[a-z0-9_]", t[0]) else ""
    post = r"(?![a-z0-9_])" if re.match(r"[a-z0-9_]", t[-1]) else ""
    return re.search(pre + re.escape(t) + post, sql_l) is not None


async def run_case(case: EvalCase, sql_generator: SqlGenerator) -> CaseResult:
    from services.metrics.data_agent_levels import record_answer_outcome

    df = _df_from_csv(case.csv)
    failures: List[str] = []
    try:
        sql = await sql_generator(case.question, df)
    except Exception as e:
        record_answer_outcome("sql_failed", dataset_id=f"eval:{case.id}")
        return CaseResult(case.id, False, error=f"generator raised: {e}", failures=["generator_error"])

    sql_clean = (sql or "").strip().rstrip(";")
    sql_l = sql_clean.lower()
    for token in case.expect_sql_contains:
        if not _token_present(sql_l, token):
            failures.append(f"sql missing expected token: {token!r}")
    for token in case.expect_sql_not_contains:
        if _token_present(sql_l, token):
            failures.append(f"sql contains forbidden token: {token!r}")

    result_df, error, row_count, columns = _execute_sql(sql_clean + ";", df)
    if error:
        failures.append(f"execution error: {error[:200]}")
    else:
        if case.min_rows and row_count < case.min_rows:
            failures.append(f"row_count {row_count} < min_rows {case.min_rows}")
        for col in case.expect_columns:
            if col not in columns:
                failures.append(f"missing expected column: {col!r}")

    record_answer_outcome("sql_failed" if failures else "sql_ok", dataset_id=f"eval:{case.id}")
    return CaseResult(
        case_id=case.id,
        passed=not failures,
        sql=sql_clean,
        error=error,
        row_count=row_count,
        columns=columns,
        failures=failures,
    )


async def default_sql_generator(question: str, df) -> str:
    """Production generator: the real QueryExecutor.generate_sql."""
    from services.query.executor import query_executor

    sql, err = await query_executor.generate_sql(question, df)
    if err:
        raise RuntimeError(err)
    return sql


async def run_eval(
    cases_path: str | Path,
    sql_generator: Optional[SqlGenerator] = None,
) -> Dict[str, Any]:
    generator = sql_generator or default_sql_generator
    cases = load_cases(cases_path)
    results: List[CaseResult] = []
    for case in cases:
        logger.info(f"[NL2SQL-Eval] running case {case.id}: {case.question[:60]}")
        results.append(await run_case(case, generator))

    passed = sum(1 for r in results if r.passed)
    report = {
        "total": len(results),
        "passed": passed,
        "accuracy": passed / len(results) if results else 0.0,
        "cases": [
            {
                "id": r.case_id,
                "passed": r.passed,
                "sql": r.sql[:500],
                "error": r.error,
                "row_count": r.row_count,
                "columns": r.columns,
                "failures": r.failures,
            }
            for r in results
        ],
    }
    try:
        from services.metrics.data_agent_levels import snapshot

        report["metrics_snapshot"] = snapshot()
    except Exception:
        pass
    return report


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    parser = argparse.ArgumentParser(description="NL2SQL eval harness")
    parser.add_argument("--cases", default="evals/nl2sql_cases.json")
    parser.add_argument("--json", dest="json_out", default=None, help="write report JSON here")
    args = parser.parse_args()

    import asyncio

    report = asyncio.run(run_eval(args.cases))
    print(json.dumps({k: v for k, v in report.items() if k != "metrics_snapshot"}, indent=2))
    print(f"\nACCURACY: {report['passed']}/{report['total']} = {report['accuracy']:.0%}")
    if args.json_out:
        Path(args.json_out).write_text(json.dumps(report, indent=2))
    raise SystemExit(0 if report["accuracy"] >= 1.0 else 1)


if __name__ == "__main__":
    main()
