import React, { useState, useMemo } from "react";
import {
  Database, RefreshCw, CheckCircle2, AlertCircle, Loader2,
  FileSpreadsheet, FileText, Plus, BookOpen, ShieldCheck,
  Check, X, Layers
} from "lucide-react";
import { cn } from "../../../lib/utils";
import useDatasetStore from "../../../store/datasetStore";
import { datasetAPI } from "../../../services/api";
import { toast } from "react-hot-toast";

/* ═══════════════════════════════════════════════════════════════
   SourceSidebar (ProjectDataRulesPanel)
   Clean SaaS Data, Quality & Business Rules management view for a
   project workspace. Displays real dataset names, row/column counts,
   inline data-cleaning review, and plain-English business rules.
   ═══════════════════════════════════════════════════════════════ */

const SOURCE_ICONS = {
  database: Database,
  dlt: Layers,
  google_sheets: FileSpreadsheet,
  file: FileText,
  document: BookOpen,
};

const SOURCE_LABELS = {
  database: "Database Table",
  dlt: "Connected App",
  google_sheets: "Google Sheet",
  file: "Uploaded File",
  document: "Business Rule",
};

function describeCleaningAction(action) {
  const type = (action.action_type || "rename").toLowerCase();
  const cols = Array.isArray(action.target_columns)
    ? action.target_columns.join(", ")
    : action.target_columns || "";
  if (type === "rename") {
    const from = action.original_name || cols || "column";
    const to = action.new_name || action.target_name || "";
    return to ? `Rename "${from}" → "${to}"` : `Normalize column "${from}"`;
  }
  if (type === "type_coercion") return `Convert ${cols || "column"} to proper date/numeric format`;
  if (type === "merge_values") return `Standardize inconsistent category labels in ${cols || "column"}`;
  if (type === "unpivot_columns") return `Reshape wide columns (${cols}) into clean rows`;
  if (type === "drop_row" || type === "drop") return `Remove summary/duplicate rows`;
  if (type === "remove") return `Drop empty or redundant column (${cols})`;
  return action.reasoning || `${type}${cols ? ` (${cols})` : ""}`;
}

function SourceSidebar({
  sources = [],
  activeDatasetId,
  onSelectDataset,
  onOpenAddData,
  onSync,
  syncingId,
  onAddRule,
}) {
  const { datasets, fetchDatasets } = useDatasetStore();
  const [ruleDraft, setRuleDraft] = useState("");
  const [addingRule, setAddingRule] = useState(false);
  const [cleaningBusy, setCleaningBusy] = useState(false);

  const dataSources = useMemo(() => sources.filter((s) => s.kind === "data"), [sources]);
  const contextSources = useMemo(() => sources.filter((s) => s.kind === "context"), [sources]);

  const datasetMap = useMemo(() => {
    const map = new Map();
    (datasets || []).forEach((d) => {
      const id = d.id || d._id || d.dataset_id;
      if (id) map.set(String(id), d);
    });
    return map;
  }, [datasets]);

  const activeDataset = activeDatasetId ? datasetMap.get(String(activeDatasetId)) : null;

  const cleaningManifest = useMemo(() => {
    const raw = activeDataset?.cleaning_manifest || activeDataset?.metadata?.cleaning_manifest || [];
    return Array.isArray(raw) ? raw : [];
  }, [activeDataset]);

  const pendingCleaningCount = useMemo(
    () => cleaningManifest.filter((a) => a.approved === null || a.approved === undefined).length,
    [cleaningManifest]
  );

  const handleRuleSubmit = async (e) => {
    e?.preventDefault?.();
    if (!ruleDraft.trim() || addingRule || !onAddRule) return;
    setAddingRule(true);
    const res = await onAddRule(ruleDraft.trim());
    setAddingRule(false);
    if (res?.success) {
      setRuleDraft("");
    }
  };

  const handleCleaningSingle = async (idx, approved) => {
    if (!activeDatasetId || cleaningBusy) return;
    setCleaningBusy(true);
    try {
      await datasetAPI.approveCleaningAction(activeDatasetId, idx, approved);
      await fetchDatasets(true);
      toast.success(approved ? "Fix applied to dataset" : "Suggestion dismissed");
    } catch (err) {
      toast.error(err.response?.data?.detail || "Could not update cleaning action");
    } finally {
      setCleaningBusy(false);
    }
  };

  const handleCleaningBulk = async (approved) => {
    if (!activeDatasetId || cleaningBusy) return;
    setCleaningBusy(true);
    try {
      await datasetAPI.applyAllCleaning(activeDatasetId, approved);
      await fetchDatasets(true);
      toast.success(approved ? "All recommended fixes applied" : "Pending suggestions skipped");
    } catch (err) {
      toast.error(err.response?.data?.detail || "Could not apply cleaning actions");
    } finally {
      setCleaningBusy(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 py-6 sm:px-6 lg:px-8 space-y-8">
      {/* ── 1. Project Data Sources ── */}
      <section className="rounded-2xl border border-border bg-surface p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-header">Project Datasets</h3>
            <p className="text-xs text-secondary mt-0.5">
              Files and connected tables attached to this project workspace.
            </p>
          </div>
          {onOpenAddData && (
            <button
              type="button"
              onClick={onOpenAddData}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-header transition-colors self-start sm:self-auto"
            >
              <Plus size={14} /> Add Data
            </button>
          )}
        </div>

        {dataSources.length === 0 ? (
          <div className="py-10 text-center rounded-xl border border-dashed border-border bg-primary">
            <p className="text-sm font-medium text-header">No datasets attached yet</p>
            <p className="text-xs text-muted mt-1">
              Upload a CSV/Excel file or pick an existing dataset to get started.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {dataSources.map((source) => {
              const dsId = source.ref?.dataset_id || source.sync?.dataset_id;
              const ds = dsId ? datasetMap.get(String(dsId)) : null;
              const Icon = SOURCE_ICONS[source.ref?.connection_type] || FileText;
              const isSelected = dsId && String(dsId) === String(activeDatasetId);
              const isSyncing = syncingId === source.id;
              const canSync =
                source.ref?.connection_type === "database" ||
                source.ref?.connection_type === "dlt" ||
                source.ref?.connection_type === "google_sheets";

              const displayName =
                ds?.name ||
                ds?.original_filename ||
                source.ref?.table ||
                source.ref?.source_type ||
                SOURCE_LABELS[source.ref?.connection_type] ||
                "Dataset";

              return (
                <div
                  key={source.id}
                  onClick={() => dsId && onSelectDataset?.(dsId)}
                  className={cn(
                    "p-4 rounded-xl border transition-all flex items-start justify-between gap-3 cursor-pointer",
                    isSelected
                      ? "border-orange-500 bg-orange-500/5"
                      : "border-border bg-primary hover:border-orange-500/40"
                  )}
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 mt-0.5"
                      style={{ backgroundColor: "var(--accent-primary-light)", color: "var(--accent-primary)" }}
                    >
                      <Icon size={16} />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="text-sm font-semibold text-header truncate">{displayName}</p>
                        {isSelected && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-500">
                            Active
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-secondary mt-0.5 tabular-nums">
                        {ds
                          ? `${(ds.row_count ?? 0).toLocaleString()} rows · ${ds.column_count || "—"} columns`
                          : SOURCE_LABELS[source.ref?.connection_type] || "Source"}
                      </p>
                      {source.sync?.error && (
                        <p className="text-[11px] text-rose-500 mt-1 flex items-center gap-1">
                          <AlertCircle size={11} /> {source.sync.error}
                        </p>
                      )}
                    </div>
                  </div>

                  {canSync && onSync && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSync(source);
                      }}
                      disabled={isSyncing}
                      className="p-2 rounded-lg text-secondary hover:text-header hover:bg-elevated border border-border transition-colors shrink-0 disabled:opacity-40"
                      title="Refresh data from source"
                    >
                      {isSyncing ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* ── 2. Data Quality & Cleaning Review ── */}
      {activeDataset && (
        <section className="rounded-2xl border border-border bg-surface p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg flex items-center justify-center bg-emerald-500/10 text-emerald-500 shrink-0">
                <ShieldCheck size={18} />
              </div>
              <div>
                <h3 className="text-base font-semibold text-header">
                  Data Quality &amp; Preparation
                </h3>
                <p className="text-xs text-secondary mt-0.5">
                  {cleaningManifest.length === 0
                    ? `"${activeDataset.name || "Dataset"}" passed automated checks with no structural issues.`
                    : pendingCleaningCount > 0
                      ? `${pendingCleaningCount} recommended data fix${pendingCleaningCount > 1 ? "es" : ""} awaiting your approval.`
                      : `All ${cleaningManifest.length} preparation step${cleaningManifest.length > 1 ? "s" : ""} reviewed.`}
                </p>
              </div>
            </div>

            {pendingCleaningCount > 0 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={cleaningBusy}
                  onClick={() => handleCleaningBulk(false)}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium text-secondary hover:text-header border border-border hover:bg-elevated transition-colors disabled:opacity-50"
                >
                  Skip All
                </button>
                <button
                  type="button"
                  disabled={cleaningBusy}
                  onClick={() => handleCleaningBulk(true)}
                  className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-header transition-colors flex items-center gap-1.5 disabled:opacity-50"
                >
                  {cleaningBusy ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
                  Accept All Fixes
                </button>
              </div>
            )}
          </div>

          {cleaningManifest.length > 0 && (
            <div className="space-y-2 pt-1">
              {cleaningManifest.map((action, idx) => {
                const isPending = action.approved === null || action.approved === undefined;
                const isApproved = action.approved === true;
                return (
                  <div
                    key={idx}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl border border-border bg-primary"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <p className="text-xs font-semibold text-header">
                        {describeCleaningAction(action)}
                      </p>
                      {action.reasoning && (
                        <p className="text-[11px] text-secondary leading-relaxed">
                          {action.reasoning}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {isPending ? (
                        <>
                          <button
                            type="button"
                            disabled={cleaningBusy}
                            onClick={() => handleCleaningSingle(idx, false)}
                            className="p-1.5 rounded-lg text-muted hover:text-rose-500 hover:bg-rose-500/10 border border-border transition-colors"
                            title="Dismiss suggestion"
                          >
                            <X size={13} />
                          </button>
                          <button
                            type="button"
                            disabled={cleaningBusy}
                            onClick={() => handleCleaningSingle(idx, true)}
                            className="px-3 py-1 rounded-lg text-xs font-semibold bg-emerald-500/15 text-emerald-500 hover:bg-emerald-500/25 transition-colors flex items-center gap-1"
                          >
                            <Check size={12} /> Apply
                          </button>
                        </>
                      ) : (
                        <span
                          className={cn(
                            "px-2.5 py-1 rounded-md text-[11px] font-semibold",
                            isApproved
                              ? "bg-emerald-500/10 text-emerald-500"
                              : "bg-secondary text-muted"
                          )}
                        >
                          {isApproved ? "Applied" : "Skipped"}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* ── 3. Business Rules & Domain Definitions ── */}
      <section className="rounded-2xl border border-border bg-surface p-6 space-y-4">
        <div>
          <div className="flex items-center gap-2">
            <BookOpen size={16} className="text-accent-primary" />
            <h3 className="text-base font-semibold text-header">Business Rules &amp; Definitions</h3>
          </div>
          <p className="text-xs text-secondary mt-1">
            Define company-specific formulas or terminology once (for example,{" "}
            <span className="font-mono text-header">"Churn = cancelled + failed renewal"</span>). Signal's AI honors these rules in every chart and answer.
          </p>
        </div>

        <form onSubmit={handleRuleSubmit} className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={ruleDraft}
            onChange={(e) => setRuleDraft(e.target.value)}
            placeholder='e.g. "Net Revenue excludes refunded and test orders"'
            className="flex-1 px-3.5 py-2.5 rounded-xl bg-primary border border-border text-xs text-header placeholder:text-muted focus:outline-none"
          />
          <button
            type="submit"
            disabled={!ruleDraft.trim() || addingRule}
            className="px-4 py-2.5 rounded-xl text-xs font-semibold bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-header transition-colors flex items-center justify-center gap-1.5 shrink-0 disabled:opacity-50"
          >
            {addingRule ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
            Save Rule
          </button>
        </form>

        {contextSources.length > 0 && (
          <div className="space-y-2 pt-2">
            {contextSources.map((rule) => (
              <div
                key={rule.id}
                className="flex items-start gap-2.5 p-3 rounded-xl border border-border bg-primary"
              >
                <CheckCircle2 size={14} className="text-emerald-500 shrink-0 mt-0.5" />
                <p className="text-xs text-header leading-relaxed">
                  {rule.ref?.document_text || "Saved business rule"}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export default SourceSidebar;
