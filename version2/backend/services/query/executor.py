"""
Dynamic Query Executor Service
==============================
Converts natural language questions to SQL, executes against data, returns real results.

This is the CRITICAL component that makes chat actually useful by:
1. Generating SQL from natural language using LLM
2. Validating SQL for safety and correctness
3. Executing SQL against the actual dataset using DuckDB
4. Returning computed results (NO hallucinations)

Architecture:
    User Query → SQL Generation (LLM) → SQL Validation → DuckDB Execution → Result Formatting
"""

import logging
import re
import hashlib
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple, Union
from datetime import datetime
import json
import os
import threading

import duckdb
import polars as pl
import pandas as pd
from fastapi import HTTPException

from llm.router import llm_router
from core.config import settings
from prompts.sql import (
    get_sql_generation_prompt,
    get_direct_sql_prompt,
    get_result_interpretation_prompt,
)
from services.query.sql_repair_agent import (
    SQLRepairAgent,
    extract_columns_from_df,
    build_column_whitelist_block,
)
from services.query.approximate_engine import approximate_rewriter
from services.query.duckdb_helpers import create_duckdb_connection

# understand_query is the single routing authority — imported lazily to avoid circular imports
from services.ai.query_rewrite import understand_query

# metric_resolution_service is imported lazily inside execute_query() to avoid
# a circular import: executor → metric_resolution_service → semantic_query_service → executor

logger = logging.getLogger(__name__)


# ============================================================
#                    SQL VALIDATOR
# ============================================================
class SQLValidator:
    """
    Validates generated SQL for safety and correctness.
    Prevents SQL injection and dangerous operations.
    """

    # Dangerous operations that should NEVER be executed
    FORBIDDEN_KEYWORDS = [
        r"\bDROP\b",
        r"\bDELETE\b",
        r"\bTRUNCATE\b",
        r"\bINSERT\b",
        r"\bUPDATE\b",
        r"\bALTER\b",
        r"\bCREATE\s+TABLE\b",
        r"\bEXEC\b",
        r"\bEXECUTE\b",
        r"\bGRANT\b",
        r"\bREVOKE\b",
        r"\bATTACH\b",
        r"\bDETACH\b",
        r"\bCOPY\b",
        r"\bIMPORT\b",
        r";\s*--",
        r"/\*",
        r"\*/",  # Comment injection
        r"\bINTO\s+OUTFILE\b",
        r"\bLOAD_FILE\b",  # File operations
    ]

    # Allowed SQL operations (whitelist approach)
    # Includes DuckDB-specific operations — DuckDB supports PIVOT, UNPIVOT,
    # QUALIFY (window filter), SAMPLE (random sampling), FILTER (aggregate
    # filter clause), EXCLUDE/REPLACE (SELECT * column list), COLUMNS()
    # expression list, and APPROXIMATE aggregates.
    ALLOWED_OPERATIONS = [
        "SELECT",
        "WITH",
        "FROM",
        "WHERE",
        "GROUP BY",
        "ORDER BY",
        "HAVING",
        "LIMIT",
        "OFFSET",
        # ── DuckDB-specific query clauses ────────────────────────────
        "PIVOT",
        "UNPIVOT",
        "QUALIFY",
        "SAMPLE",
        "FILTER",         # Aggregate FILTER (WHERE) clause
        "EXCLUDE",        # SELECT * EXCLUDE col
        "REPLACE",        # SELECT * REPLACE (col / 100 AS col)
        "COLUMNS",        # COLUMNS() expression list
        "APPROXIMATE",    # APPROXIMATE COUNT DISTINCT
        # ── JOIN variants ────────────────────────────────────────────
        "JOIN",
        "LEFT JOIN",
        "RIGHT JOIN",
        "INNER JOIN",
        "CROSS JOIN",
        "NATURAL",
        "POSITIONAL",     # DuckDB POSITIONAL JOIN
        "ASOF",           # DuckDB ASOF JOIN
        "SEMI",           # DuckDB SEMI JOIN
        "ANTI",           # DuckDB ANTI JOIN
        "USING",
        # ── Set operations ───────────────────────────────────────────
        "UNION",
        "INTERSECT",
        "EXCEPT",
        # ── Conditional expressions ──────────────────────────────────
        "CASE",
        "WHEN",
        "THEN",
        "ELSE",
        "END",
        # ── Aliases and modifiers ────────────────────────────────────
        "AS",
        "DISTINCT",
        "ALL",
        "ANY",
        "SOME",
        "EXISTS",
        # ── Aggregate functions ──────────────────────────────────────
        "COUNT",
        "SUM",
        "AVG",
        "MIN",
        "MAX",
        "COALESCE",
        "NULLIF",
        # ── Scalar functions ─────────────────────────────────────────
        "CAST",
        "ROUND",
        "ABS",
        "UPPER",
        "LOWER",
        "TRIM",
        "LENGTH",
        "SUBSTRING",
        "CONCAT",
        # ── Comparison / pattern ─────────────────────────────────────
        "LIKE",
        "ILIKE",
        "IN",
        "NOT IN",
        "BETWEEN",
        "IS NULL",
        "IS NOT NULL",
        "AND",
        "OR",
        "NOT",
        # ── Ordering ─────────────────────────────────────────────────
        "ASC",
        "DESC",
        "NULLS FIRST",
        "NULLS LAST",
        # ── Window functions ─────────────────────────────────────────
        "OVER",
        "PARTITION BY",
        "ROWS",
        "RANGE",
        "UNBOUNDED PRECEDING",
        "UNBOUNDED FOLLOWING",
        "CURRENT ROW",
        "ROW_NUMBER",
        "RANK",
        "DENSE_RANK",
        "NTILE",
        "LAG",
        "LEAD",
        "FIRST_VALUE",
        "LAST_VALUE",
        "NTH_VALUE",
        "CUME_DIST",
        "PERCENT_RANK",
        # ── Statistical functions ────────────────────────────────────
        "PERCENTILE_CONT",
        "PERCENTILE_DISC",
        "MEDIAN",
        "MODE",
        "STDDEV",
        "STDDEV_SAMP",
        "STDDEV_POP",
        "VARIANCE",
        "VAR_SAMP",
        "VAR_POP",
        "CORR",
        "COVAR_POP",
        "COVAR_SAMP",
        "REGR_SLOPE",
        "REGR_INTERCEPT",
        "REGR_R2",
        "APPROX_COUNT_DISTINCT",
        "APPROX_QUANTILE",
        "QUANTILE_CONT",
        "QUANTILE_DISC",
        "MAD",
        # ── Date / time functions ────────────────────────────────────
        "DATE_TRUNC",
        "DATE_PART",
        "DATEPART",
        "DATEDIFF",
        "DATEADD",
        "EXTRACT",
        "EPOCH",
        "EPOCH_MS",
        "NOW",
        "CURRENT_DATE",
        "CURRENT_TIMESTAMP",
        "STRFTIME",
        "DATE_DIFF",
        "DATE_ADD",
        "DATE_SUB",
        "INTERVAL",
        # ── String functions ─────────────────────────────────────────
        "REGEXP_MATCHES",
        "REGEXP_REPLACE",
        "STRING_SPLIT",
        "STRING_AGG",
        "ARRAY_AGG",
        "LIST",
        "LIST_SORT",
        "LIST_DISTINCT",
        "UNNEST",
        # ── Array / generate ─────────────────────────────────────────
        "GENERATE_SERIES",
        "GREATEST",
        "LEAST",
        "IIF",
        "IFNULL",
        "NVL",
    ]

    @classmethod
    def validate(cls, sql: str) -> Tuple[bool, str]:
        """
        Validate SQL for safety.

        Returns:
            (is_valid, error_message)
        """
        if not sql or not sql.strip():
            return False, "Empty SQL query"

        sql_upper = sql.upper()

        # Check for forbidden operations
        for pattern in cls.FORBIDDEN_KEYWORDS:
            if re.search(pattern, sql_upper, re.IGNORECASE):
                return False, f"Forbidden SQL operation detected: {pattern}"

        # Must start with SELECT or WITH (CTE)
        sql_stripped = sql_upper.strip()
        if not (sql_stripped.startswith("SELECT") or sql_stripped.startswith("WITH")):
            return False, "Query must be a SELECT statement"

        # Check for multiple statements (semicolon injection)
        # Allow semicolon only at the very end
        sql_no_end_semicolon = sql.rstrip().rstrip(";")
        if ";" in sql_no_end_semicolon:
            return False, "Multiple SQL statements not allowed"

        # Require FROM clause when the SELECT references identifiers (not just
        # literal expressions like SELECT 1+1 or SELECT CURRENT_DATE).
        if "SELECT" in sql_upper and "FROM" not in sql_upper:
            # Allow only if every column expression looks like a literal/function
            # with no bare word that could be a column reference.
            # Heuristic: if the SELECT list contains any bare identifier that is
            # not a known aggregate/scalar function name, reject it.
            known_no_from = re.compile(
                r"^SELECT\s+(?:[\d\'\"\.\s,+\-\*\/()]+|"
                r"(?:CURRENT_DATE|CURRENT_TIMESTAMP|NOW|TRUE|FALSE|NULL)"
                r")\s*(?:;)?$",
                re.IGNORECASE,
            )
            if not known_no_from.match(sql.strip()):
                return False, "SELECT statement is missing a FROM clause"

        return True, ""

    @classmethod
    def sanitize_column_names(cls, columns: List[str]) -> Dict[str, str]:
        """
        Create safe aliases for column names that might contain special characters.
        """
        safe_names = {}
        for col in columns:
            # Replace problematic characters
            safe = re.sub(r"[^\w]", "_", col)
            safe = re.sub(r"^(\d)", r"col_\1", safe)  # Can't start with digit
            safe_names[col] = safe if safe != col else col
        return safe_names


# ============================================================
#                  QUERY EXECUTOR
# ============================================================
class QueryExecutor:
    """
    Executes natural language queries against datasets using DuckDB.

    This is the core component that eliminates hallucinations by:
    1. Converting questions to SQL (interpretable)
    2. Executing SQL against real data
    3. Returning actual computed results
    """

    def __init__(self):
        self._query_cache: Dict[str, Dict] = {}  # Cache recent query results
        self._cache_keys_by_dataset: Dict[str, set] = {}  # dataset_id -> set of cache keys
        self._max_cache_size = 100
        self._max_result_rows = 1000  # Limit result size for safety
        self._sql_repair_agent = SQLRepairAgent(llm_router)
        self._approximate_mode: bool = False  # Toggle for AQP rewrites
        # Per-dataset DuckDB connections with `data` registered once — avoids
        # paying the Polars->Pandas dict conversion on every execution
        # (~6s per call on 300k rows without pyarrow).
        self._conn_cache: Dict[str, duckdb.DuckDBPyConnection] = {}
        self._conn_cache_order: List[str] = []  # LRU order of conn cache keys
        self._conn_cache_lock = threading.Lock()
        self._max_conn_cache = 3
        # id(df) -> (df ref, precomputed prompt context) so schema/sample/stats
        # are computed once per dataframe instead of 2-3x per generation attempt.
        self._prompt_ctx_cache: Dict[int, Tuple[pl.DataFrame, Dict[str, str]]] = {}
        self._max_prompt_ctx_cache = 8

    @staticmethod
    def _data_cache_key(
        file_path: Optional[str], dataset_id: Optional[str], df: pl.DataFrame
    ) -> str:
        if dataset_id:
            return f"ds:{dataset_id}"
        if file_path:
            try:
                st = os.stat(file_path)
                return f"file:{file_path}:{st.st_mtime_ns}:{st.st_size}"
            except OSError:
                return f"file:{file_path}"
        return f"df:{id(df)}"

    def _get_data_connection(
        self,
        cache_key: str,
        file_path: Optional[str],
        df: pl.DataFrame,
    ) -> duckdb.DuckDBPyConnection:
        """Return a DuckDB connection with ``data`` registered, cached per
        dataset so the expensive DataFrame registration happens once."""
        with self._conn_cache_lock:
            conn = self._conn_cache.get(cache_key)
            if conn is not None:
                # LRU touch
                self._conn_cache_order.remove(cache_key)
                self._conn_cache_order.append(cache_key)
                return conn
        conn = create_duckdb_connection()
        self._register_data_view(conn, file_path, df)
        with self._conn_cache_lock:
            if cache_key in self._conn_cache:
                # Raced with another registration — keep the first, close ours
                conn.close()
                return self._conn_cache[cache_key]
            while len(self._conn_cache_order) >= self._max_conn_cache:
                old_key = self._conn_cache_order.pop(0)
                old_conn = self._conn_cache.pop(old_key, None)
                if old_conn is not None:
                    try:
                        old_conn.close()
                    except Exception:
                        pass
            self._conn_cache[cache_key] = conn
            self._conn_cache_order.append(cache_key)
        return conn

    def _prompt_context(self, df: pl.DataFrame) -> Dict[str, str]:
        """Schema/sample/stats strings for the LLM prompt, computed once per df."""
        entry = self._prompt_ctx_cache.get(id(df))
        if entry is not None and entry[0] is df:
            return entry[1]
        ctx = {
            "schema": self._get_column_schema(df),
            "sample": self._get_sample_data(df),
            "stats": self._get_data_stats(df),
        }
        if len(self._prompt_ctx_cache) >= self._max_prompt_ctx_cache:
            oldest = next(iter(self._prompt_ctx_cache))
            del self._prompt_ctx_cache[oldest]
        self._prompt_ctx_cache[id(df)] = (df, ctx)
        return ctx

    def _get_column_schema(self, df: pl.DataFrame) -> str:
        """Generate column schema string for LLM prompt."""
        schema_lines = []
        for col in df.columns:
            dtype = str(df[col].dtype)
            # Get sample non-null values
            non_null = df[col].drop_nulls()
            sample_val = non_null[0] if len(non_null) > 0 else "NULL"

            # Truncate long sample values
            sample_str = (
                str(sample_val)[:50] + "..." if len(str(sample_val)) > 50 else str(sample_val)
            )

            schema_lines.append(f'  - "{col}" ({dtype}) — Example: {sample_str}')

        return "\n".join(schema_lines)

    def _get_sample_data(self, df: pl.DataFrame, n: int = 5) -> str:
        """Get sample data as formatted string."""
        try:
            sample = df.head(n)
            # Convert to list of dicts for readable format
            rows = sample.to_dicts()
            # Truncate long values
            for row in rows:
                for k, v in row.items():
                    if isinstance(v, str) and len(v) > 50:
                        row[k] = v[:50] + "..."
            return json.dumps(rows, indent=2, default=str)[:2000]  # Limit size
        except Exception as e:
            logger.warning(f"Error getting sample data: {e}")
            return "Sample data unavailable"

    def _get_data_stats(self, df: pl.DataFrame) -> str:
        """Get basic data statistics for context."""
        stats = []
        stats.append(f"Total rows: {len(df):,}")
        stats.append(f"Total columns: {len(df.columns)}")

        # Numeric column stats
        numeric_cols = [
            name for name, dtype in zip(df.columns, df.dtypes) if dtype in pl.NUMERIC_DTYPES
        ]
        if numeric_cols:
            stats.append(f"Numeric columns: {', '.join(numeric_cols[:5])}")

        # Categorical columns with unique counts
        string_cols = [name for name, dtype in zip(df.columns, df.dtypes) if dtype == pl.Utf8]
        if string_cols:
            for col in string_cols[:3]:
                nunique = df[col].n_unique()
                if nunique <= 20:
                    unique_vals = df[col].unique().to_list()[:10]
                    stats.append(f"  {col} values: {unique_vals}")

        # Date range if date columns exist
        for col in df.columns:
            if "date" in col.lower() or "time" in col.lower():
                try:
                    min_date = df[col].min()
                    max_date = df[col].max()
                    stats.append(f"Date range ({col}): {min_date} to {max_date}")
                except Exception as e:
                    logger.debug(f"Could not get date range for {col}: {e}")

        return "\n".join(stats)

    def _generate_cache_key(self, query: str, dataset_id: str) -> str:
        """Generate cache key for query results."""
        content = f"{dataset_id}:{query.lower().strip()}"
        return hashlib.md5(content.encode()).hexdigest()

    @staticmethod
    def _capitalize_first_alpha(text: str) -> str:
        """Uppercase the first alphabetic character in a string."""
        for i, ch in enumerate(text):
            if ch.isalpha():
                return text[:i] + ch.upper() + text[i + 1 :]
        return text

    @classmethod
    def _postprocess_interpretation(cls, text: str) -> str:
        """
        Enforce response-quality guardrails for interpreted SQL answers.

        Fixes:
        - removes filler openings ("Based on...", "The data shows...")
        - softens overconfident absolutes
        - repairs nested-bold artifacts like **text at **1.28****
        - wraps bare numeric values in bold for consistency
        """
        if not text:
            return text

        cleaned = text.strip()

        # Remove filler intros at response start.
        cleaned = re.sub(
            r"(?i)^\s*(based on the (?:data|results|analysis|information)"
            r"|according to (?:the )?(?:data|results)"
            r"|the (?:data|results) show(?:s)?"
            r"|looking at the (?:data|results))[\s,:-]*",
            "",
            cleaned,
        )
        cleaned = re.sub(r"(?i)^that\s+", "", cleaned)
        cleaned = cls._capitalize_first_alpha(cleaned)

        # Reduce overconfident wording.
        confidence_rewrites = [
            (r"(?i)\bwithout (?:a )?doubt\b", "based on available data"),
            (r"(?i)\bdefinitely\b", "likely"),
            (r"(?i)\bcertainly\b", "likely"),
            (r"(?i)\babsolutely\b", "strongly"),
            (r"(?i)\balways true\b", "consistently supported by the observed data"),
            (r"(?i)\balways\b", "consistently"),
            (r"(?i)\bnever fail\b", "rarely fail in this dataset"),
            (
                r"(?i)\bimpossible to evaluate\b",
                "not identifiable from the available variation",
            ),
        ]
        for pattern, replacement in confidence_rewrites:
            cleaned = re.sub(pattern, replacement, cleaned)

        # Repair nested bold around numeric tokens.
        prev = None
        while prev != cleaned:
            prev = cleaned
            cleaned = re.sub(
                r"\*\*([^*]*?)\s+\*\*([0-9][^*]*?)\*\*\*\*",
                r"\1 **\2**",
                cleaned,
            )

        # Bold any remaining bare numeric values (counts, rates, percentages)
        # BUT NOT in markdown tables (between | and |)
        lines = cleaned.split("\n")
        processed_lines = []
        for line in lines:
            # Skip markdown table rows (contain | with numbers)
            if "|" in line and line.strip().startswith("|"):
                processed_lines.append(line)
            else:
                # Only bold numbers outside tables
                line = re.sub(
                    r"(?<![\w*`])(\d[\d,]*(?:\.\d+)?%?)(?![\w*`])",
                    r"**\1**",
                    line,
                )
                processed_lines.append(line)
        cleaned = "\n".join(processed_lines)

        return cleaned

    @staticmethod
    def _make_data_path_safe(file_path: str) -> str:
        """Escape single quotes in a file path for use in DuckDB SQL literals."""
        return file_path.replace("'", "''")

    @staticmethod
    def _register_data_view(
        conn: duckdb.DuckDBPyConnection,
        file_path: Optional[str],
        df: pl.DataFrame,
    ) -> None:
        """
        Register the ``data`` view in a DuckDB connection.

        Strategy (best → fallback):
        1. **Direct file read** (CSV/Parquet) — DuckDB streams from disk, zero Python memory.
        2. **Pandas registration** — existing Polars→Pandas→DuckDB path for Excel/JSON.

        Args:
            conn: An open DuckDB in-memory connection.
            file_path: Optional path to the source file on disk.
            df: Polars DataFrame (fallback when file_path is None or format unsupported).
        """
        if file_path:
            safe_path = QueryExecutor._make_data_path_safe(file_path)
            ext = Path(file_path).suffix.lower()
            if ext == ".csv":
                conn.execute(
                    f"CREATE VIEW data AS SELECT * FROM read_csv_auto('{safe_path}')"
                )
                return
            if ext in (".parquet", ".pq"):
                conn.execute(
                    f"CREATE VIEW data AS SELECT * FROM read_parquet('{safe_path}')"
                )
                return
            # Unsupported format — fall through to DataFrame path

        # Fallback: register Polars DataFrame
        try:
            pandas_df = df.to_pandas()
        except ModuleNotFoundError as exc:
            if exc.name != "pyarrow":
                raise
            logger.warning(
                "pyarrow is not installed; falling back to slower "
                "dict-based Polars->Pandas conversion for SQL execution."
            )
            pandas_df = pd.DataFrame(df.to_dicts())
        conn.register("data", pandas_df)

    @staticmethod
    def _build_schema_sample_from_file(file_path: str, max_rows: int = 200) -> Optional[pl.DataFrame]:
        """
        Build a minimal Polars DataFrame from the file using DuckDB direct reads.

        Reads only ``max_rows`` rows from the file via DuckDB's streaming engine.
        Zero Python memory overhead — DuckDB never materializes the full dataset
        in application memory.

        Args:
            file_path: Path to a CSV or Parquet file on disk.
            max_rows: Maximum number of rows to read (default 200).

        Returns:
            A Polars DataFrame with up to ``max_rows`` rows, or ``None`` if the
            file cannot be read (e.g. unsupported format, file not found).
        """
        ext = Path(file_path).suffix.lower()
        if ext not in (".csv", ".parquet", ".pq"):
            logger.debug("[SchemaSample] Unsupported format '%s' — returning None", ext)
            return None

        try:
            safe_path = QueryExecutor._make_data_path_safe(file_path)
            conn = create_duckdb_connection()
            try:
                if ext == ".csv":
                    conn.execute(
                        f"CREATE VIEW _schema_src AS SELECT * FROM read_csv_auto('{safe_path}') LIMIT {max_rows}"
                    )
                else:
                    conn.execute(
                        f"CREATE VIEW _schema_src AS SELECT * FROM read_parquet('{safe_path}') LIMIT {max_rows}"
                    )

                cursor = conn.execute("SELECT * FROM _schema_src")
                columns = [desc[0] for desc in cursor.description]
                rows = cursor.fetchall()
                records = [dict(zip(columns, row)) for row in rows]
                return (
                    pl.from_dicts(records)
                    if records
                    else pl.DataFrame({c: pl.Series(c, [], dtype=pl.Utf8) for c in columns})
                )
            finally:
                conn.close()
        except Exception as e:
            logger.warning("[SchemaSample] Failed to build schema sample from '%s': %s", file_path, e)
            return None

    @staticmethod
    def _sanitize_sql(sql: str) -> str:
        """
        Post-process LLM-generated SQL to fix common model mistakes before
        handing it to DuckDB.

        Fixes applied
        -------------
        1. Trailing ``?`` on identifiers  (e.g. ``awards_won?``)
        2. ``AGG(col) OVER ()`` window-inside-aggregate → scalar subquery
        3. ``json_object_agg(...)`` → ``json_group_object(...)`` (DuckDB alias)
        4. Multi-row scalar subquery guard: ``(SELECT col FROM data WHERE ...)``
           that would return >1 row is capped with LIMIT 1.
        """
        # --- fix 1: strip stray '?' appended to identifiers -----------------
        sql = re.sub(r"(?<=[A-Za-z0-9_])\?", "", sql)

        # --- fix 2: window-function-inside-aggregate rewrite ----------------
        sql = re.sub(
            r"AVG\(([^()]+)\)\s+OVER\s*\(\s*\)",
            lambda m: f"(SELECT AVG({m.group(1)}) FROM data)",
            sql,
            flags=re.IGNORECASE,
        )
        for agg_fn in ("SUM", "COUNT", "MIN", "MAX"):
            sql = re.sub(
                rf"{agg_fn}\(([^()]+)\)\s+OVER\s*\(\s*\)",
                lambda m, fn=agg_fn: f"(SELECT {fn}({m.group(1)}) FROM data)",
                sql,
                flags=re.IGNORECASE,
            )

        # --- fix 3: PostgreSQL json_object_agg → DuckDB json_group_object ----
        sql = re.sub(r"\bjson_object_agg\b", "json_group_object", sql, flags=re.IGNORECASE)

        # --- fix 4: scalar subquery returning multiple rows ------------------
        # Pattern: a subquery in a scalar position (inside an expression but NOT
        # in FROM/JOIN) that selects a single column with no top-level LIMIT.
        # Append LIMIT 1 so DuckDB doesn't raise "more than one row" error.
        # Only target the simple case: (SELECT <col|expr> FROM data <optional WHERE>)
        def _add_limit1(m: re.Match) -> str:
            inner = m.group(1)
            if re.search(r"\bLIMIT\b", inner, re.IGNORECASE):
                return m.group(0)  # already has LIMIT
            if re.search(r"\bGROUP\s+BY\b", inner, re.IGNORECASE):
                return m.group(0)  # aggregate — let DuckDB handle it
            return f"(SELECT {inner} LIMIT 1)"

        sql = re.sub(
            r"\(SELECT\s+((?:(?!\bFROM\b).)+FROM\s+data(?:\s+WHERE\s+[^)]+)?)\)",
            _add_limit1,
            sql,
            flags=re.IGNORECASE | re.DOTALL,
        )

        if re.search(r"\)\s*UNION\s*\(", sql, re.IGNORECASE):
            order_by_match = re.search(
                r"ORDER\s+BY\s+(.+?)(?=\s*(?:LIMIT|OFFSET|WHERE|GROUP|HAVING|$))",
                sql,
                re.IGNORECASE | re.DOTALL,
            )
            if order_by_match:
                order_by_clause = order_by_match.group(0).strip()
                sql_without_order = re.sub(
                    r"\s*ORDER\s+BY\s+.+?(?=\s*(?:LIMIT|OFFSET|$))",
                    "",
                    sql,
                    flags=re.IGNORECASE | re.DOTALL,
                ).strip()
                sql = f"SELECT * FROM (\n{sql_without_order}\n) AS union_result\n{order_by_clause}"
                logger.info(f"Fixed UNION ORDER BY: wrapped in subquery")

        return sql

    async def generate_sql(
        self,
        query: str,
        df: pl.DataFrame,
        governance_block: Optional[str] = None,
        dataset_id: Optional[str] = None,
    ) -> Tuple[str, str]:
        """
        Generate SQL from natural language query with ReAct-style retry loop.
        Feeds DuckDB errors back into the next generation attempt.

        Args:
            query: Natural language query
            df: DataFrame to query
            governance_block: Optional metric governance block from MetricResolutionService

        Returns:
            (sql_query, error_message)
        """
        max_attempts = 3
        error_history = []
        consecutive_pattern_failures = 0  # Track repeated failures of same pattern

        for attempt in range(1, max_attempts + 1):
            try:
                # Build comprehensive context for caching (computed once per
                # dataframe via _prompt_context, not re-derived per call).
                pctx = self._prompt_context(df)
                context = f"""
## DATASET SCHEMA
Table name: `data`
Columns and types:
{pctx["schema"]}

Sample data (first 5 rows):
{pctx["sample"]}

## DATA STATISTICS
{pctx["stats"]}
"""

                # ESCAPE HATCH: If 2+ consecutive failures, force simple query
                force_simple_query = False
                if len(error_history) >= 2:
                    # Any 2+ errors in a row → likely model hallucinating complex patterns
                    # Force a pivot to simple SELECT GROUP BY
                    force_simple_query = True
                    logger.warning(
                        f"[ESCAPE HATCH] Detected {len(error_history)} consecutive SQL errors. "
                        f"Forcing simple GROUP BY query on attempt {attempt}."
                    )

                allowed_columns = extract_columns_from_df(df)
                prompt = get_sql_generation_prompt(
                    column_schema=pctx["schema"],
                    sample_data=pctx["sample"],
                    data_stats=pctx["stats"],
                    user_query=query,
                    allowed_columns=allowed_columns,
                    include_context=False,
                    error_history=error_history if attempt > 1 else None,
                    force_simple_query=force_simple_query,
                    governance_block=governance_block,
                )

                if attempt > 1 and error_history:
                    logger.info(f"SQL attempt {attempt} with {len(error_history)} previous errors")

                # Call LLM for SQL generation with explicit context for caching
                sql = await llm_router.call(
                    prompt=prompt,
                    model_role="sql_generator",
                    expect_json=False,
                    temperature=0.1,
                    max_tokens=1000,
                    context=context,
                )

                # Clean up the response
                sql = sql.strip()

                # Remove markdown code blocks if present
                if sql.startswith("```"):
                    lines = sql.split("\n")
                    sql = "\n".join(lines[1:-1] if lines[-1].strip() == "```" else lines[1:])

                sql = sql.strip().rstrip(";") + ";"

                # Apply model-output sanitisation before the validator sees the SQL.
                sql = self._sanitize_sql(sql)

                # Validate SQL
                is_valid, error = SQLValidator.validate(sql)
                if not is_valid:
                    logger.warning(f"Generated invalid SQL: {error}")
                    error_history.append(
                        {
                            "attempt": attempt,
                            "sql": sql,
                            "error": f"Invalid SQL: {error}",
                        }
                    )
                    continue

                # Try to execute to catch runtime errors
                result_df, exec_error = self.execute_sql(sql, df, dataset_id=dataset_id)
                if exec_error:
                    logger.warning(f"SQL execution failed: {exec_error}")

                    # Attempt self-healing repair
                    repair_result = await self._sql_repair_agent.repair(
                        sql=sql,
                        error_msg=exec_error,
                        df=df,
                        original_query=query,
                        schema_block=pctx["schema"],
                    )

                    if repair_result.was_repaired:
                        logger.info(
                            f"[SQLRepairAgent] Repair succeeded via {repair_result.repair_method}"
                        )
                        # Re-execute the repaired SQL
                        result_df, exec_error = self.execute_sql(
                            repair_result.sql, df, dataset_id=dataset_id
                        )
                        if not exec_error:
                            sql = repair_result.sql
                            logger.info(f"SQL repaired and executed successfully")
                        else:
                            logger.warning(
                                f"[SQLRepairAgent] Repaired SQL still failed: {exec_error}"
                            )
                            error_history.append(
                                {"attempt": attempt, "sql": sql, "error": exec_error}
                            )
                            if attempt == max_attempts:
                                return (
                                    "",
                                    f"SQL failed after {max_attempts} attempts: {exec_error}",
                                )
                            continue
                    else:
                        error_history.append({"attempt": attempt, "sql": sql, "error": exec_error})
                        # If this was the last attempt, return the error
                        if attempt == max_attempts:
                            return (
                                "",
                                f"SQL failed after {max_attempts} attempts: {exec_error}",
                            )
                        continue

                # Success
                logger.info(f"SQL generated successfully on attempt {attempt}")
                return sql, ""

            except HTTPException as e:
                logger.error(
                    "LLM provider failed during SQL generation (attempt %d, status %s): %s",
                    attempt,
                    e.status_code,
                    e.detail,
                )
                # A provider/API failure is not a SQL syntax failure. Repeating
                # the same prompt against the same unavailable response path
                # only adds latency and cannot repair the generated SQL.
                return "", f"LLM provider request failed: {e.detail}"
            except Exception as e:
                logger.error(f"Error generating SQL (attempt {attempt}): {e}", exc_info=True)
                error_history.append({"attempt": attempt, "sql": "", "error": str(e)})
                if attempt == max_attempts:
                    return "", f"Failed to generate SQL: {str(e)}"

        return "", f"SQL generation exhausted after {max_attempts} attempts"

    def _build_reflection_block(self, error_history: list) -> str:
        """Build the self-correction context for retries."""
        history_text = ""
        for h in error_history:
            history_text += f"""
--- Attempt {h["attempt"]} ---
SQL:
{h["sql"]}

Error:
{h["error"]}
"""

        return f"""

══════════════════════════════════════════════════════════════
SELF-CORRECTION — PREVIOUS ATTEMPT(S) FAILED
══════════════════════════════════════════════════════════════

Your previous SQL failed. Study the errors carefully.
The database error message often contains the CORRECT column names as "Candidate bindings".

{history_text}

CORRECTION RULES:
1. If error says "column X not found" → use ONLY columns from "Candidate bindings" or DATASET SCHEMA.
2. If error says "syntax error near Y" → fix that exact token.
3. If error says "aggregate function cannot contain window function" → use a CTE subquery instead.
4. NEVER repeat a column name from a failed attempt unless you verified it in DATASET SCHEMA.

Now regenerate the SQL query, correcting ALL of the above errors.
Output ONLY the corrected SQL — nothing else.
"""

    @staticmethod
    def _filter_relevant_columns(query: str, df: pl.DataFrame) -> list[str]:
        """Keyword-match user query against column names to select relevant columns.

        Uses word-boundary matching: each word in the query is checked against
        column names. A column is relevant if any query word is a substring of
        the column name or vice versa. Falls back to ALL columns if no match.
        """
        query_lower = query.lower()
        query_words = set(re.findall(r"[A-Za-z]\w{2,}", query_lower))
        relevant = []
        for col in df.columns:
            col_lower = col.lower()
            if any(w in col_lower or col_lower in w for w in query_words):
                relevant.append(col)
        if not relevant:
            relevant = list(df.columns)
        return relevant

    async def generate_sql_direct(
        self,
        query: str,
        df: pl.DataFrame,
        dataset_id: Optional[str] = None,
    ) -> Tuple[str, str]:
        """1-call NLQ→SQL with JSON-mode output, zero separate routing/extraction.

        Merges query understanding + intent extraction + SQL generation into one
        LLM call. Validates with DuckDB EXPLAIN. Max 1 LLM retry on execution error.

        Returns:
            (sql_query, error_message)
        """
        pctx = self._prompt_context(df)
        schema_str = pctx["schema"]
        sample_str = pctx["sample"]
        stats_str = pctx["stats"]
        relevant_columns = self._filter_relevant_columns(query, df)

        prompt = get_direct_sql_prompt(
            user_query=query,
            column_schema=schema_str,
            sample_data=sample_str,
            data_stats=stats_str,
            allowed_columns=relevant_columns,
        )

        raw = await llm_router.call(
            prompt=prompt,
            model_role="sql_generator",
            expect_json=False,
            temperature=0.1,
            max_tokens=1200,
        )

        sql = self._extract_sql_from_response(str(raw), query)
        if not sql:
            return "", "Could not extract SQL from LLM response"

        sql = self._sanitize_sql(sql)

        valid, msg = SQLValidator.validate(sql)
        if not valid:
            logger.warning(
                "[DirectSQL] Validation failed: %s. SQL (first 500): %s",
                msg,
                sql[:500],
            )
            return "", f"SQL validation failed: {msg}"

        result_df, exec_error = self.execute_sql(sql, df, dataset_id=dataset_id)
        if exec_error:
            error_msg = exec_error
            logger.warning(f"[DirectSQL] DuckDB error on first attempt: {error_msg}")

            repair_result = await self._sql_repair_agent.repair(
                sql=sql,
                error_msg=error_msg,
                df=df,
                original_query=query,
                schema_block=schema_str,
            )
            if repair_result.was_repaired:
                sql_2 = repair_result.sql
                sql_2 = self._sanitize_sql(sql_2)
                _, exec_error_2 = self.execute_sql(sql_2, df, dataset_id=dataset_id)
                if not exec_error_2:
                    logger.info("[DirectSQL] Repair succeeded on retry")
                    return sql_2, ""
                return "", f"SQL failed after repair: {exec_error_2}"
            return "", f"SQL execution failed: {error_msg}"

        return sql, ""

    @staticmethod
    def _extract_sql_from_response(raw: str, fallback_query: str = "") -> str:
        """Extract raw SQL from LLM response (Arctic outputs SQL directly).

        Tries multiple strategies in order:
        1. Response starts with SELECT/WITH
        2. Find a line starting with SELECT/WITH
        3. Regex search for ``(SELECT|WITH)\s+`` anywhere in the text
        """
        text = str(raw).strip()
        text = text.replace("```sql", "").replace("```", "").strip()
        if text.upper().startswith("SELECT") or text.upper().startswith("WITH"):
            return text
        if text.upper().startswith("I CANNOT") or text.upper().startswith("I DON'T"):
            return ""
        lines = text.split("\n")
        for i, line in enumerate(lines):
            stripped = line.strip()
            if stripped.upper().startswith("SELECT") or stripped.upper().startswith("WITH"):
                remaining = "\n".join(lines[i:]).strip()
                return remaining
        # Fallback: try to find (SELECT|WITH) ... FROM ... anywhere in the response
        m = re.search(
            r"(SELECT|WITH)\s+.+?\bFROM\b\s+.+",
            text,
            re.IGNORECASE | re.DOTALL,
        )
        if m:
            return m.group(0).strip()
        logger.warning(
            "[DirectSQL] Could not extract SQL from LLM response. "
            "Raw response (first 500 chars): %s",
            text[:500],
        )
        return ""

    def execute_sql(
        self,
        sql: str,
        df: pl.DataFrame,
        file_path: Optional[str] = None,
        dataset_id: Optional[str] = None,
    ) -> Tuple[Optional[pl.DataFrame], str]:
        """
        Execute SQL query against the dataframe using DuckDB.

        When ``file_path`` is provided and the file type is CSV or Parquet,
        DuckDB reads the file **directly** — streaming from disk instead of
        going through Polars→Pandas→DuckDB (which triples memory usage).

        For Excel/JSON files, the existing Polars→Pandas→DuckDB path is used
        as a fallback since DuckDB doesn't natively read those formats.

        Args:
            sql: The SQL query to execute. Uses table name ``data``.
            df: Polars DataFrame (fallback when file_path is not used).
            file_path: Optional path to the source file for direct DuckDB reads.

        Returns:
            (result_df, error_message)
        """
        # Normalize backtick quoting to DuckDB-compatible double-quote quoting.
        # DuckDB does NOT support `` ` `` (backtick) for identifiers — it uses `"`.
        sql = sql.replace("`", '"')

        try:
            # Final validation before execution
            is_valid, error = SQLValidator.validate(sql)
            if not is_valid:
                return None, f"SQL validation failed: {error}"

            # Reuse the per-dataset connection with ``data`` already registered
            # (registering once avoids a multi-second Polars->Pandas conversion
            # per execution). The connection stays open in the LRU cache.
            conn = self._get_data_connection(
                self._data_cache_key(file_path, dataset_id, df), file_path, df
            )

            try:
                # Execute with timeout and row limit
                result_sql = (
                    f"SELECT * FROM ({sql.rstrip(';')}) AS subquery LIMIT {self._max_result_rows}"
                )

                # Avoid pyarrow dependency: use fetchall() + build Polars from dicts.
                # .pl() and .df() both rely on Arrow (pyarrow), but fetchall()
                # returns plain Python tuples which need no extra C-extension.
                cursor = conn.execute(result_sql)
                columns = [desc[0] for desc in cursor.description]
                rows = cursor.fetchall()
                records = [dict(zip(columns, row)) for row in rows]
                result = (
                    pl.from_dicts(records)
                    if records
                    else pl.DataFrame({col: pl.Series(col, [], dtype=pl.Utf8) for col in columns})
                )
            except duckdb.Error:
                raise
            # NOTE: conn is intentionally NOT closed — it is owned by the
            # per-dataset connection cache.

            logger.info(f"✅ SQL executed successfully, returned {len(result)} rows")
            return result, ""

        except duckdb.Error as e:
            error_msg = str(e)
            logger.error(f"DuckDB execution error: {error_msg}")

            # Provide helpful error messages
            if "does not exist" in error_msg.lower():
                return None, f"Column not found. Check column names. Error: {error_msg}"
            elif "syntax error" in error_msg.lower():
                return None, f"SQL syntax error: {error_msg}"
            else:
                return None, f"Query execution failed: {error_msg}"

        except Exception as e:
            logger.error(f"Unexpected execution error: {e}", exc_info=True)
            return None, f"Unexpected error: {str(e)}"

    def _make_row_count_warning(
        self,
        query: str,
        sql: str,
        estimated_rows: int,
        threshold: int,
        start_time,
    ) -> Dict[str, Any]:
        """Build a warning response when query would exceed row threshold."""
        formatted_count = f"{estimated_rows:,}"
        threshold_str = f"{threshold:,}"
        return {
            "success": False,
            "response": (
                f"⚠️ Your query would return **{formatted_count} rows**, "
                f"which exceeds my safety limit of {threshold_str} rows.\n\n"
                "To make this query more efficient, try:\n"
                f"1. **Add filters** — narrow down the results using WHERE\n"
                f"2. **Use LIMIT** — cap the results to a manageable size\n"
                f"3. **Be more specific** — ask for aggregates or a summary instead\n\n"
                "Here's the generated SQL — you can modify and run it manually:\n"
                f"```sql\n{sql}\n```"
            ),
            "sql": sql,
            "data": None,
            "row_count": estimated_rows,
            "error": "row_count_warning",
            "row_count_warning": True,
            "estimated_rows": estimated_rows,
            "threshold": threshold,
            "execution_time_ms": (datetime.now() - start_time).total_seconds() * 1000,
            "render_intent": {
                "show_chart": False,
                "show_table": False,
                "show_sql": True,
                "response_mode": "error",
            },
        }

    def _estimate_row_count(
        self,
        sql: str,
        df: pl.DataFrame,
        file_path: Optional[str] = None,
        dataset_id: Optional[str] = None,
    ) -> Tuple[int, Optional[str]]:
        """
        Estimate the number of rows a SQL query would return using COUNT(*).

        Wraps the original SQL in SELECT COUNT(*) without modifying it, so any
        existing LIMIT in the SQL is respected. Returns (estimated_rows, error_message).
        On error, returns (0, error_msg) — caller should proceed with
        execution rather than block on an estimation failure.

        When ``file_path`` is provided for CSV/Parquet files, DuckDB reads
        directly from disk — zero Python memory overhead, even for billion-row
        datasets.

        Args:
            sql: The SQL query to estimate
            df: Polars DataFrame with the data (fallback when no file_path)
            file_path: Optional path to the source file for direct DuckDB reads

        Returns:
            (estimated_rows, error_message)
        """
        try:
            # Strip trailing semicolon for wrapping
            clean_sql = sql.strip().rstrip(";")

            conn = self._get_data_connection(
                self._data_cache_key(file_path, dataset_id, df), file_path, df
            )
            try:
                count_sql = f"SELECT COUNT(*) AS _cnt FROM ({clean_sql}) AS _subq"
                cursor = conn.execute(count_sql)
                row = cursor.fetchone()
                count = row[0] if row else 0
            except duckdb.Error:
                raise

            return int(count), None
        except duckdb.Error as e:
            logger.warning(f"[RowCount] DuckDB estimation error: {e}")
            return 0, str(e)
        except Exception as e:
            logger.warning(f"[RowCount] Estimation error: {e}")
            return 0, str(e)

    def format_results(self, result_df: pl.DataFrame, max_display_rows: int = 20) -> str:
        """Format query results as a readable markdown table."""
        if result_df is None or len(result_df) == 0:
            return "No results found."

        rows = len(result_df)
        cols = len(result_df.columns)

        # Limit display rows
        display_df = result_df.head(max_display_rows)

        # Build markdown table
        lines = []

        # Header
        headers = " | ".join(str(col) for col in display_df.columns)
        lines.append(f"| {headers} |")
        lines.append("|" + "|".join(["---"] * cols) + "|")

        # Rows
        for row in display_df.iter_rows():
            formatted_values = []
            for val in row:
                if val is None:
                    formatted_values.append("NULL")
                elif isinstance(val, float):
                    # Format numbers nicely
                    if abs(val) >= 1_000_000:
                        formatted_values.append(f"{val:,.0f}")
                    elif abs(val) >= 1:
                        formatted_values.append(f"{val:,.2f}")
                    else:
                        formatted_values.append(f"{val:.4f}")
                else:
                    # Truncate long strings
                    s = str(val)
                    formatted_values.append(s[:50] + "..." if len(s) > 50 else s)

            lines.append(f"| {' | '.join(formatted_values)} |")

        result_str = "\n".join(lines)

        # Add summary if truncated
        if rows > max_display_rows:
            result_str += f"\n\n*Showing {max_display_rows} of {rows:,} total rows*"

        return result_str

    async def interpret_results(self, query: str, sql: str, result_df: pl.DataFrame) -> str:
        """
        Use LLM to interpret query results in natural language.
        """
        try:
            query_complexity = query_classifier.get_query_complexity(query)
            model_role = llm_router.resolve_conversational_role(query_complexity)

            # Format results for LLM
            if len(result_df) == 0:
                results_str = "The query returned no results (empty dataset)."
            elif len(result_df) == 1 and len(result_df.columns) == 1:
                # Single value result
                value = result_df.row(0)[0]
                results_str = f"Single value: {value}"
            else:
                # Format as table (limited)
                results_str = self.format_results(result_df, max_display_rows=15)

            prompt = get_result_interpretation_prompt(
                user_query=query, sql_query=sql, query_results=results_str
            )

            interpretation = await llm_router.call(
                prompt=prompt,
                model_role=model_role,
                expect_json=False,
                temperature=0.3,
                max_tokens=500,
                is_conversational=True,
            )

            return self._postprocess_interpretation(str(interpretation).strip())

        except Exception as e:
            logger.error(f"Error interpreting results: {e}")
            # Fallback to raw results
            return f"Query completed. Results:\n\n{self.format_results(result_df)}"

    async def execute_query(
        self,
        query: str,
        df: pl.DataFrame,
        dataset_id: str,
        return_raw: bool = False,
        user_id: Optional[str] = None,
        workspace_id: Optional[str] = None,
        file_path: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Main entry point: Execute a natural language query against the dataset.

        Args:
            query: Natural language question
            df: Polars DataFrame with the data (used for schema context in SQL generation)
            dataset_id: Dataset identifier for caching
            return_raw: If True, return raw data instead of interpretation
            user_id: Authenticated user ID
            workspace_id: Workspace identifier
            file_path: Optional path to the source file. When provided for CSV/Parquet,
                       DuckDB reads directly from disk instead of going through
                       Polars→Pandas→DuckDB (eliminates triple memory copy).

        Returns:
            {
                "success": bool,
                "response": str,  # Natural language answer
                "sql": str,       # Generated SQL (for transparency)
                "data": list,     # Raw result data (optional)
                "row_count": int,
                "error": str      # Error message if failed
            }
        """
        start_time = datetime.now()

        # Check cache
        cache_key = self._generate_cache_key(query, dataset_id)
        if cache_key in self._query_cache:
            cached = self._query_cache[cache_key]
            logger.info(f"📋 Query cache HIT for: {query[:50]}...")
            cached["cached"] = True
            return cached

        # ── Step 0: Unified intent routing via understand_query() ───────
        # understand_query() is the single source of truth for routing.
        # It has full column context (df.columns) and returns:
        #   routing        : "sql" | "metadata" | "conversational"
        #   enriched_query : better-specified version of the original query
        #   archetype      : explorer | analyst | expert
        understanding = await understand_query(
            user_query=query,
            dataset_context="",  # no summary available at this call site
            available_columns=list(df.columns),
        )
        query_routing = understanding.routing
        logger.info(
            f"[Executor] routing={query_routing}, archetype={understanding.archetype}, "
            f"query='{query[:60]}'"
        )

        if query_routing == "conversational":
            # Off-topic or chitchat — reject without touching the SQL pipeline
            try:
                from services.metrics.data_agent_levels import record_answer_outcome
                record_answer_outcome("conversational_redirect", dataset_id)
            except Exception:
                pass
            guardrail_msg = (
                "I'm a data analytics assistant. I can help you explore your dataset "
                "with questions like:\n"
                '- "What is the total revenue by category?"\n'
                '- "Show me the top 10 customers by profit"\n'
                '- "What are the columns in my data?"'
            )
            return {
                "success": False,
                "response": guardrail_msg,
                "sql": None,
                "data": None,
                "row_count": 0,
                "error": "off_topic",
                "execution_time_ms": (datetime.now() - start_time).total_seconds() * 1000,
                "render_intent": {
                    "show_chart": False,
                    "show_table": False,
                    "show_sql": False,
                    "response_mode": "conversational",
                },
            }

        if query_routing == "metadata":
            # Answer from schema directly — zero LLM calls, zero SQL execution
            try:
                from services.metrics.data_agent_levels import record_answer_outcome
                record_answer_outcome("metadata_fastpath", dataset_id)
            except Exception:
                pass
            columns = df.columns
            n_rows, n_cols = df.shape
            dtypes = {col: str(df[col].dtype) for col in columns}

            col_list = "\n".join(f"- **{c}** ({dtypes[c]})" for c in columns)
            response = (
                f"Your dataset has **{n_rows:,} rows** and **{n_cols} columns**:\n\n"
                f"{col_list}\n\n"
                "You can ask me to analyze, filter, or visualize any of these fields."
            )
            # Chart-capability questions ("do we have any multi-series charts
            # in our data?") get an explicit verdict, not just a column list.
            try:
                from services.ai.query_rewrite import _is_chart_capability_question

                if _is_chart_capability_question(query):
                    numeric_cols = [c for c in columns if df.schema[c].is_numeric()]
                    cat_cols = [c for c in columns if not df.schema[c].is_numeric()]
                    if cat_cols and numeric_cols:
                        series = numeric_cols[:2]
                        chart_note = (
                            "\n\n**Chart capability:** yes — including multi-series charts. "
                            f"Plot {', '.join(series)} as separate series grouped by "
                            f"**{cat_cols[0]}** (or any other categorical column)."
                        )
                    elif numeric_cols:
                        chart_note = (
                            f"\n\n**Chart capability:** yes for single-series charts over "
                            f"{len(numeric_cols)} numeric column(s); multi-series needs a "
                            "categorical column to group by."
                        )
                    else:
                        chart_note = "\n\n**Chart capability:** no numeric columns to plot."
                    response += chart_note
            except Exception as e:
                logger.warning(f"[IntentClassifier] Chart capability note failed: {e}")
            logger.info(
                f"[IntentClassifier] Metadata fast-path: answered schema question "
                f"({n_cols} cols) without SQL in <1ms"
            )
            meta_result = {
                "success": True,
                "response": response,
                "sql": None,
                "data": [{"column_name": c, "data_type": dtypes[c]} for c in columns],
                "row_count": n_cols,
                "columns": ["column_name", "data_type"],
                "error": None,
                "cached": False,
                "execution_time_ms": (datetime.now() - start_time).total_seconds() * 1000,
                "render_intent": {
                    "show_chart": False,
                    "show_table": True,
                    "show_sql": False,
                    "response_mode": "analytical",
                },
            }
            # Cache it so repeated schema questions are instant
            self._query_cache[cache_key] = meta_result
            return meta_result

        # ── Step 1: Resolve metrics against governed definitions ───────
        governance_block = ""
        resolution_result = None
        try:
            # Lazy import to break circular dependency
            from services.semantic.metric_resolution_service import metric_resolution_service
            logger.info(f"📐 Resolving metrics for: {query[:60]}...")
            (
                governance_block,
                resolution_result,
            ) = await metric_resolution_service.enhance_sql_prompt(
                query=query,
                dataset_id=dataset_id,
                user_id=user_id,
                workspace_id=workspace_id,
                available_columns=list(df.columns),
            )
        except Exception as e:
            logger.warning(f"📐 Metric resolution failed, falling back to LLM guess: {e}")
        if resolution_result and resolution_result.has_governed_definitions:
            logger.info(
                f"📐 Resolved {resolution_result.total_resolved} metrics: "
                f"{', '.join(resolution_result.resolved_metrics.keys())}"
            )
        elif resolution_result and resolution_result.unresolved_terms:
            # Surface unresolved terms loudly — proceeding silently is how
            # queries end up aggregating the wrong columns.
            logger.warning(
                f"📐 Unresolved metric terms (no governed definition, proceeding "
                f"with raw columns): {', '.join(resolution_result.unresolved_terms)}"
            )

        # ── Step 2: Generate SQL (with governance context) ────────

        logger.info(f"🔄 Generating SQL for query: {query[:50]}...")
        sql, sql_error = await self.generate_sql(
            query, df, governance_block=governance_block, dataset_id=dataset_id
        )

        try:
            from services.metrics.data_agent_levels import record_answer_outcome
            record_answer_outcome("sql_failed" if sql_error else "sql_ok", dataset_id)
        except Exception:
            pass

        if sql_error:
            return {
                "success": False,
                "response": f"I couldn't generate a valid query for your question. {sql_error}",
                "sql": None,
                "data": None,
                "row_count": 0,
                "error": sql_error,
                "execution_time_ms": (datetime.now() - start_time).total_seconds() * 1000,
            }

        # ── Step 2b: Row-count pre-check ──
        # Before executing the full query, estimate how many rows it would
        # return. If it exceeds MAX_ROWS_WARNING_THRESHOLD, warn the user
        # instead of running a potentially heavy query.
        threshold = settings.MAX_ROWS_WARNING_THRESHOLD
        if threshold > 0:
            estimated_rows, est_error = self._estimate_row_count(
                sql, df, file_path=file_path, dataset_id=dataset_id
            )
            if estimated_rows > threshold:
                logger.warning(
                    "[RowCount] Query would return %d rows (threshold=%d) — returning warning",
                    estimated_rows,
                    threshold,
                )
                return self._make_row_count_warning(
                    query=query,
                    sql=sql,
                    estimated_rows=estimated_rows,
                    threshold=threshold,
                    start_time=start_time,
                )
            elif estimated_rows > 0:
                logger.info(
                    "[RowCount] Query returns %d rows — within threshold (%d), proceeding",
                    estimated_rows,
                    threshold,
                )

        # ── Step 2c: Approximate Query Processing (AQP) ──
        # If approximate mode is enabled, rewrite expensive operations
        # (COUNT DISTINCT, PERCENTILE, MEDIAN) to DuckDB native
        # approximate functions for ~200× faster results.
        aqp_info = None
        sql_for_execution = sql
        if self._approximate_mode and settings.AQP_ENABLED:
            rewritten, aqp_info = approximate_rewriter.rewrite(sql)
            if aqp_info["approximated"]:
                logger.info(
                    "[AQP] Rewrote %d operation(s) (accuracy: %s)",
                    aqp_info["rule_count"],
                    aqp_info["accuracy"],
                )
                sql_for_execution = rewritten

        # Step 3: Execute SQL
        logger.info(f"⚡ Executing SQL: {sql_for_execution[:100]}...")
        result_df, exec_error = self.execute_sql(
            sql_for_execution, df, file_path=file_path, dataset_id=dataset_id
        )

        if exec_error:
            # Try to provide helpful feedback
            return {
                "success": False,
                "response": f"The query couldn't be executed. {exec_error}\n\nGenerated SQL:\n```sql\n{sql}\n```",
                "sql": sql,
                "data": None,
                "row_count": 0,
                "error": exec_error,
                "execution_time_ms": (datetime.now() - start_time).total_seconds() * 1000,
            }

        # Step 3: Interpret results
        if return_raw:
            response = self.format_results(result_df)
        else:
            response = await self.interpret_results(query, sql, result_df)

        # Prepare result
        result = {
            "success": True,
            "response": response,
            "sql": sql,
            "data": result_df.to_dicts()
            if len(result_df) <= 100
            else result_df.head(100).to_dicts(),
            "row_count": len(result_df),
            "columns": result_df.columns,
            "error": None,
            "cached": False,
            "execution_time_ms": (datetime.now() - start_time).total_seconds() * 1000,
        }

        # ── Surface AQP metadata in result ──
        if aqp_info and aqp_info.get("approximated"):
            result["approximate"] = True
            result["approx_accuracy"] = aqp_info["accuracy"]
            result["approx_rule_count"] = aqp_info["rule_count"]
            result["approx_changes"] = aqp_info["changes"]

        # Cache result
        if len(self._query_cache) >= self._max_cache_size:
            # Remove oldest entry
            oldest_key = next(iter(self._query_cache))
            # Clean up the dataset index for the evicted key
            for ds_keys in self._cache_keys_by_dataset.values():
                ds_keys.discard(oldest_key)
            del self._query_cache[oldest_key]

        self._query_cache[cache_key] = result
        # Index this key under its dataset for efficient per-dataset clearing
        if dataset_id not in self._cache_keys_by_dataset:
            self._cache_keys_by_dataset[dataset_id] = set()
        self._cache_keys_by_dataset[dataset_id].add(cache_key)

        # Step 4: Let the AI decide what to render (agentic intent)
        try:
            render_intent = await response_intent_decider.decide(
                query=query,
                sql_result=result,
            )
        except Exception as _ie:
            logger.warning(f"ResponseIntentDecider failed, using defaults: {_ie}")
            render_intent = {
                "show_chart": True,
                "show_table": True,
                "show_sql": False,
                "response_mode": "analytical",
            }

        result["render_intent"] = render_intent

        logger.info(
            f"✅ Query executed successfully in {result['execution_time_ms']:.0f}ms, "
            f"{len(result_df)} rows | intent: chart={render_intent.get('show_chart')} "
            f"table={render_intent.get('show_table')} sql={render_intent.get('show_sql')}"
        )

        return result

    def clear_cache(self, dataset_id: Optional[str] = None):
        """Clear query cache."""
        if dataset_id:
            # Clear only for specific dataset using the dataset index
            keys_to_remove = self._cache_keys_by_dataset.pop(dataset_id, set())
            for k in keys_to_remove:
                self._query_cache.pop(k, None)
        else:
            self._query_cache.clear()
            self._cache_keys_by_dataset.clear()
        logger.info(f"🗑️ Query cache cleared")


# ============================================================
#           RESPONSE INTENT DECIDER  (agentic render control)
# ============================================================
class ResponseIntentDecider:
    """
    After SQL execution, uses the LLM to decide which UI blocks are
    useful for the current query + result — chart, table, and/or SQL.

    This is the *agentic* layer that replaces hardcoded always-show logic.
    """

    _DECISION_PROMPT = """\
You are a UI orchestrator for a data analytics chatbot.

User asked: {query}
SQL returned {row_count} rows with columns: {columns}
Narrative preview: {response_preview}

Decide which UI blocks are genuinely useful. Return JSON only:
{{"show_chart": <bool>, "show_table": <bool>, "show_sql": <bool>, "response_mode": "<mode>"}}

Rules:
- show_chart: true for comparisons, trends, distributions, rankings with >=2 data points
- show_table: true when the user needs to inspect individual rows or values
- show_sql: true only when the user explicitly asked "how", "what query", or "show SQL"
- response_mode: one of "conversational" | "analytical" | "single_value" | "error"
  - conversational: no SQL/table/chart at all (greetings, meta questions)
  - single_value: one KPI number (e.g. "total revenue is £52K") → table=false, chart=false
  - analytical: full analysis with data (most SQL queries)
  - error: query failed or returned no data
- For single-value results (1 row, 1 column), set show_table=false, show_chart=false
- For conversational results (0 rows), set show_chart=false, show_table=false, show_sql=false

Return ONLY the JSON object, no explanation."""

    async def decide(self, query: str, sql_result: dict) -> dict:
        """
        Returns a dict: {show_chart, show_table, show_sql, response_mode}
        Safe defaults are returned on any failure.
        """
        row_count = sql_result.get("row_count", 0)
        columns = sql_result.get("columns") or []
        response = sql_result.get("response") or ""

        # Fast-path: obvious single-value answer → no blocks needed
        data = sql_result.get("data") or []
        if row_count == 1 and len(columns) == 1:
            return {
                "show_chart": False,
                "show_table": False,
                "show_sql": False,
                "response_mode": "single_value",
            }

        # Fast-path: empty result → error mode
        if row_count == 0:
            return {
                "show_chart": False,
                "show_table": False,
                "show_sql": False,
                "response_mode": "error",
            }

        prompt = self._DECISION_PROMPT.format(
            query=query[:300],
            row_count=row_count,
            columns=", ".join(str(c) for c in columns[:12]),
            response_preview=response[:250],
        )

        try:
            decision = await llm_router.call(
                prompt=prompt,
                model_role="intent_engine",
                expect_json=True,
                temperature=0.0,
                max_tokens=100,
            )
            if not isinstance(decision, dict):
                raise ValueError(f"Non-dict response: {decision}")

            return {
                "show_chart": bool(decision.get("show_chart", True)),
                "show_table": bool(decision.get("show_table", True)),
                "show_sql": bool(decision.get("show_sql", False)),
                "response_mode": decision.get("response_mode", "analytical"),
            }
        except Exception as exc:
            logger.warning(f"[ResponseIntentDecider] LLM call failed ({exc}); using safe defaults")
            return {
                "show_chart": True,
                "show_table": row_count > 1,
                "show_sql": False,
                "response_mode": "analytical",
            }


# ============================================================
#              QUERY TYPE CLASSIFIER
# ============================================================
class QueryClassifier:
    """
    Classifies user queries to determine if they need SQL execution
    or can be answered from metadata alone.
    """

    # Patterns that indicate SQL execution is needed
    SQL_NEEDED_PATTERNS = [
        # Aggregations
        r"\b(total|sum|count|average|avg|mean|median|max|min|maximum|minimum)\b",
        r"\b(how many|how much|what is the)\b",
        # Filtering
        r"\b(where|filter|only|just|specific|particular)\b",
        r"\b(greater than|less than|more than|fewer than|between|equals?)\b",
        r"\b(in|not in|contains|starts with|ends with)\b",
        r"\b(first|last|top|bottom|highest|lowest|best|worst)\s+\d+",
        # Grouping
        r"\b(by|per|each|every|group|breakdown|split)\b",
        r"\b(compare|comparison|versus|vs\.?)\b",
        # Time-based
        r"\b(last|this|next|previous)\s+(day|week|month|quarter|year)",
        r"\b(daily|weekly|monthly|quarterly|yearly|annual)\b",
        r"\b(since|before|after|during|between)\b",
        # Specific data requests
        r"\b(show me|list|display|get|find|retrieve)\b",
        r"\b(what are|what is|which)\b.*\b(all|any)\b",
        # Calculations
        r"\b(calculate|compute|difference|change|growth|rate|ratio|percent)\b",
        r"\b(correlation|relationship|trend|pattern)\b",
    ]

    # Patterns that can be answered from metadata (expanded)
    METADATA_PATTERNS = [
        # Metadata questions
        r"^(describe|explain|what is this|tell me about)\s+(the\s+)?(data|dataset|table)",
        r"\b(how many columns|column names|what columns|list columns)\b",
        r"\b(data types|schema|structure)\b",
        r"^(what|how)\s+(can|do)\s+(i|you)",  # Help questions
        # Summary/analysis questions that don't need SQL (can use metadata context)
        r"^(summarize|summary|overview|summary of)\s+(the\s+)?(data|trends|patterns)",
        r"^(what are the|describe the)\s+(main\s+)?(trends|patterns|insights|findings)",
        r"^(tell me about|tell us about)\s+(the\s+)?(trends|patterns|insights)",
        r"\b(brief|quick|overall|general)\s+(summary|overview|idea)",
        r"\b(analysis|insights?|findings?)\s+(from|about|on)\s+(this|the)\s+(data|dataset)",
        # Interpretation questions (don't need SQL)
        r"^(what does|how do i interpret|explain)\s+",
        r"^(what do you think|your thoughts|your opinion)",
        r"\b(mean|tell me more|go on|continue)\b",
        # Clarification requests
        r"^(why|how come|what reason)",
        r"\b(can you|could you)\s+(explain|clarify|elaborate)",
    ]

    @classmethod
    def needs_sql_execution(cls, query: str) -> bool:
        """
        Determine if a query requires SQL execution against real data.

        Returns:
            True if SQL execution is needed, False if metadata is sufficient
        """
        query_lower = query.lower()

        # Check if it's a metadata-only question
        for pattern in cls.METADATA_PATTERNS:
            if re.search(pattern, query_lower):
                logger.debug(f"Query matched metadata pattern: {pattern}")
                return False

        # Check if SQL execution is needed - must be explicit data requests
        for pattern in cls.SQL_NEEDED_PATTERNS:
            if re.search(pattern, query_lower):
                logger.debug(f"Query matched SQL pattern: {pattern}")
                return True

        # Default: conservative approach - don't force SQL execution
        # Only return True if query explicitly asks for data retrieval
        explicit_data_words = ["show", "get", "find", "retrieve", "list", "display"]
        if any(word in query_lower for word in explicit_data_words) and "?" in query_lower:
            return True

        # For other questions, assume LLM can answer from context
        # This is more conservative and avoids unnecessary SQL queries
        logger.debug(f"Query defaulting to False (no SQL): {query[:50]}...")
        return False

    @classmethod
    def get_query_complexity(cls, query: str) -> str:
        """
        Estimate query complexity for logging/monitoring.

        Returns: 'simple' | 'moderate' | 'complex'
        """
        query_lower = query.lower()

        complexity_score = 0

        # Aggregations add complexity
        if re.search(r"\b(sum|count|average|avg|mean)\b", query_lower):
            complexity_score += 1

        # Grouping adds complexity
        if re.search(r"\b(by|per|group|breakdown)\b", query_lower):
            complexity_score += 1

        # Multiple conditions add complexity
        if query_lower.count(" and ") + query_lower.count(" or ") > 0:
            complexity_score += 1

        # Comparisons/rankings add complexity
        if re.search(r"\b(top|bottom|rank|compare)\b", query_lower):
            complexity_score += 1

        # Time-based analysis adds complexity
        if re.search(r"\b(trend|over time|change|growth)\b", query_lower):
            complexity_score += 2

        if complexity_score <= 1:
            return "simple"
        elif complexity_score <= 3:
            return "moderate"
        else:
            return "complex"


# Global instances
query_executor = QueryExecutor()
query_classifier = QueryClassifier()
response_intent_decider = ResponseIntentDecider()
