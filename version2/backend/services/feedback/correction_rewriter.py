import re
import logging
from typing import Optional, Dict, List
from services.feedback.context_store import context_store
from db.schemas_context import CorrectionScope

logger = logging.getLogger(__name__)

# Common English stopwords — excluded when judging whether a rewrite kept
# the original question's topic.
_TOPIC_STOPWORDS: frozenset = frozenset(
    {
        "the", "and", "for", "are", "but", "not", "you", "your", "yours", "our", "ours",
        "we", "i", "me", "my", "do", "does", "did", "have", "has", "had", "any", "all",
        "can", "could", "will", "would", "shall", "should", "what", "which", "who", "whom",
        "how", "when", "where", "why", "with", "from", "by", "in", "on", "at", "to", "of",
        "is", "it", "its", "this", "that", "these", "those", "there", "here", "show", "tell",
        "please", "thanks", "thank", "want", "need", "get", "give", "about", "into", "over",
        "under", "again", "just", "some", "if", "then", "than", "so", "as", "be", "been",
        "am", "was", "were", "being", "too", "very", "also", "or", "an", "a", "no", "yes",
        "us", "them", "they", "their", "he", "she", "his", "her", "him",
    }
)


def _content_words(text: str) -> set:
    """Lowercased alphanumeric tokens of length >= 3 that are not stopwords."""
    return {
        w
        for w in re.findall(r"[a-z0-9]+", (text or "").lower())
        if len(w) >= 3 and w not in _TOPIC_STOPWORDS
    }


def _shares_topic(original: str, rewritten: str) -> bool:
    """True if the rewrite preserves the original question's topic.

    A correction rule may swap a term ("revenue" -> "recognized revenue"),
    but it must never replace the whole question with an unrelated one
    (e.g. a stored rule turning a brand-new question into a previous query).
    """
    orig_words = _content_words(original)
    if len(orig_words) < 3:
        # Too little signal to judge — allow the rewrite through.
        return True
    return bool(orig_words & _content_words(rewritten))


class CorrectionRewriter:
    def __init__(self):
        pass

    async def apply_corrections(
        self,
        query: str,
        workspace_id: str,
    ) -> tuple[str, List[Dict]]:
        """
        Apply stored correction rules to the query.

        Only **workspace-scoped** rules are applied. Conversation-scoped
        rules captured from one-off phrasing are skipped so they can't leak
        into unrelated sessions.

        Returns:
            - rewritten query with corrections applied
            - list of corrections applied [{"original", "corrected", "rule_id"}]
        """
        rules = await context_store.get_correction_rules(workspace_id)

        if not rules:
            return query, []

        corrections_applied = []
        rewritten = query

        for rule in rules:
            if rule.scope != CorrectionScope.WORKSPACE:
                continue
            # Confidence floor: implicit captures start at 0.8; anything below
            # 0.7 (or legacy defaults of 1.0) is too speculative to rewrite
            # every future query in the workspace.
            if (rule.confidence or 0) < 0.7:
                continue

            original_term = (rule.original_term or "").lower()
            corrected_term = rule.corrected_term
            if not original_term or not corrected_term:
                continue

            pattern = r"\b" + re.escape(original_term) + r"\b"

            if re.search(pattern, rewritten, re.IGNORECASE):
                # Escape backslashes so the replacement can't be parsed as a
                # regex group reference (\g<1>, \1, ...) by re.sub.
                replacement = corrected_term.replace("\\", "\\\\")
                candidate = re.sub(
                    pattern, replacement, rewritten, flags=re.IGNORECASE
                )
                # Topic guard: a rule must not replace the user's question with
                # an unrelated one (e.g. a stale rule swapping in a previous
                # query). If the candidate shares no content words with the
                # original message, skip the rule and keep the query intact.
                if not _shares_topic(query, candidate):
                    logger.warning(
                        "[CorrectionRewriter] Skipped rule %s: rewrite would change "
                        "the question's topic ('%s' -> '%s')",
                        rule.id,
                        query[:80],
                        candidate[:80],
                    )
                    continue
                rewritten = candidate
                corrections_applied.append(
                    {
                        "original": rule.original_term,
                        "corrected": corrected_term,
                        "interpretation": rule.interpretation,
                        "rule_id": rule.id,
                    }
                )
                logger.info(f"Applied correction: {original_term} -> {corrected_term}")
                try:
                    await context_store.update_correction_rule_usage(rule.id)
                except Exception as e:
                    logger.debug(f"Failed to bump rule usage (non-critical): {e}")

        return rewritten, corrections_applied

    async def check_metric_mappings(
        self,
        query: str,
        workspace_id: str,
    ) -> tuple[str, List[Dict]]:
        """
        Check for metric term mappings in the query.

        Returns:
            - query with metric mappings documented in context
            - list of mappings found [{"term", "definition"}]
        """
        mappings = await context_store.get_metric_mappings(workspace_id)

        if not mappings:
            return query, []

        mappings_found = []
        context_parts = []

        for mapping in mappings:
            term = mapping.term.lower()
            if term in query.lower():
                mappings_found.append(
                    {
                        "term": mapping.term,
                        "definition": mapping.definition,
                        "source_column": mapping.source_column,
                    }
                )
                if mapping.source_column:
                    context_parts.append(
                        f"{mapping.term}: uses column '{mapping.source_column}'"
                    )

        return query, mappings_found


correction_rewriter = CorrectionRewriter()
