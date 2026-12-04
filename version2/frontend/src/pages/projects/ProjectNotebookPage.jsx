import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import {
  Loader2, FolderKanban, UploadCloud, Database, ArrowRight,
  CheckCircle2, MessageSquare, BarChart3, BookmarkCheck, Settings2,
  Plus, RefreshCw, Pencil, Check, ChevronDown, AlertTriangle, Code2,
  Compass, BookOpen, FileText
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { toast } from "react-hot-toast";
import { cn } from "../../lib/utils";
import useProjectStore from "../../store/projectStore";
import useDatasetStore from "../../store/datasetStore";
import { aiAPI, datasetAPI } from "../../services/api";
import { normalizeDashboardConfig } from "../../utils/dashboardUtils";
import Dashboard from "../Dashboard/Dashboard";
import SourceSidebar from "../../components/features/projects/SourceSidebar";
import UploadToProjectModal from "../../components/features/projects/UploadToProjectModal";

/* ═══════════════════════════════════════════════════════════════
   ProjectNotebookPage — 3-Stage SaaS Investigation Workspace
     Stage 1: Add & Ready Data (Upload file or pick existing dataset)
     Stage 2: State What You Want to Find (Goal + optional rules)
     Stage 3: Active Workspace (Overview Dashboard · Findings · Data & Rules + Docked AI Chat)
   ═══════════════════════════════════════════════════════════════ */

const CRITICAL_CLEANING_TYPES = new Set([
  "drop", "remove", "merge", "type_coercion", "merge_values", "unpivot_columns",
]);

const STAGE_LABELS = {
  loading: "Reading uploaded file",
  cleaning: "Checking data structure & quality",
  domain_detection: "Understanding business domain",
  profiling: "Profiling columns & distributions",
  analysis: "Computing baseline statistics",
  quis_analysis: "Scanning for statistical patterns",
  charts: "Preparing visual candidates",
  quality: "Verifying data readiness",
  consolidating: "Consolidating dataset metadata",
  saving: "Saving processed tables",
  artifact_generation: "Building analytics artifacts",
  vector_indexing: "Indexing semantic context",
};

function extractColumnsSummary(dataset) {
  const meta = dataset?.metadata || {};
  const colMeta = dataset?.column_metadata || meta.column_metadata || [];
  const rawNames = dataset?.column_names || dataset?.columns || colMeta.map((c) => c.name) || [];
  const domain = meta.domain_intelligence || {};

  let measures = Array.isArray(domain.measures) ? [...domain.measures] : [];
  let dimensions = Array.isArray(domain.dimensions) ? [...domain.dimensions] : [];
  let timeCols = Array.isArray(domain.time_columns) ? [...domain.time_columns] : [];

  if (measures.length === 0 && colMeta.length > 0) {
    colMeta.forEach((c) => {
      const dt = (c.dtype || c.type || "").toLowerCase();
      if (/int|float|double|decimal|num/.test(dt)) measures.push(c.name);
      else if (/date|time|timestamp/.test(dt)) timeCols.push(c.name);
      else dimensions.push(c.name);
    });
  }

  return {
    allColumns: rawNames,
    measures: measures.slice(0, 8),
    dimensions: dimensions.slice(0, 8),
    timeCols: timeCols.slice(0, 4),
  };
}

function buildSmartGoalSuggestions(dataset) {
  const { measures, dimensions, timeCols } = extractColumnsSummary(dataset);
  const humanize = (s) =>
    (s || "")
      .replace(/_/g, " ")
      .replace(/\b\w/g, (c) => c.toUpperCase())
      .trim();

  const m1 = measures[0] ? humanize(measures[0]) : null;
  const m2 = measures[1] ? humanize(measures[1]) : null;
  const d1 = dimensions[0] ? humanize(dimensions[0]) : null;
  const t1 = timeCols[0] ? humanize(timeCols[0]) : null;

  const list = [];
  if (m1 && d1) {
    list.push(`Compare ${m1} across ${d1} and show the highest and lowest groups.`);
  }
  if (m1 && t1) {
    list.push(`See how ${m1} changed over ${t1} and highlight notable shifts.`);
  }
  if (m1 && m2) {
    list.push(`Explore the relationship between ${m1} and ${m2}, including unusual values.`);
  }
  list.push("Summarize the main patterns in this dataset.");
  return list.slice(0, 4);
}

function StepPill({ step, currentStep, label, done }) {
  const active = step === currentStep;
  return (
    <div className="flex items-center gap-2">
      <div
        className={cn(
          "w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold transition-colors",
          done
            ? "bg-emerald-500 text-white"
            : active
              ? "bg-[var(--accent-primary)] text-white"
              : "bg-secondary text-muted border border-border"
        )}
      >
        {done ? <Check size={13} /> : step}
      </div>
      <span
        className={cn(
          "text-xs font-semibold",
          active || done ? "text-header" : "text-muted"
        )}
      >
        {label}
      </span>
    </div>
  );
}

function ProjectPage() {
  const { projectId } = useParams();
  const navigate = useNavigate();
  const fileInputRef = useRef(null);

  const {
    current,
    sources,
    cells,
    activeDatasetId,
    loadingProject,
    nextQuestion,
    journeyLoading,
    openProject,
    updateProject,
    bindSource,
    syncSource,
    uploadToProject,
    setActiveDataset,
    addCell,
    addContextRule,
    fetchNextQuestion,
  } = useProjectStore();

  const { datasets, fetchDatasets, setDashboardConfig, reprocessDataset } = useDatasetStore();

  // Local UI state
  const [activeTab, setActiveTab] = useState("overview"); // overview | findings | data
  const [showAddDataModal, setShowAddDataModal] = useState(false);
  const [addDataInitialTab, setAddDataInitialTab] = useState("upload");
  const [showDatasetMenu, setShowDatasetMenu] = useState(false);
  const [syncingId, setSyncingId] = useState(null);
  const [isChatOpen, setIsChatOpen] = useState(false);

  // Stage 1 inline upload state
  const [dragOver, setDragOver] = useState(false);
  const [uploadingInline, setUploadingInline] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [attachingInlineId, setAttachingInlineId] = useState(null);
  const [currentStageName, setCurrentStageName] = useState("");

  // Stage 2 exploration state
  const [editingGoal, setEditingGoal] = useState(false);
  const [goalDraft, setGoalDraft] = useState("");
  const [showGoalEntry, setShowGoalEntry] = useState(false);
  const [showCleaningDetails, setShowCleaningDetails] = useState(false);
  const [showRuleBox, setShowRuleBox] = useState(false);
  const [initialRuleDraft, setInitialRuleDraft] = useState("");
  const [submittingGoal, setSubmittingGoal] = useState(false);
  const [applyingFixes, setApplyingFixes] = useState(false);

  // Inline title rename state
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");

  // Findings note composer
  const [noteDraft, setNoteDraft] = useState("");
  const [savingNote, setSavingNote] = useState(false);
  const [expandedSqlCellIds, setExpandedSqlCellIds] = useState({});

  const datasetMenuRef = useRef(null);
  const fetchedJourneyForRef = useRef(null);

  // Open project on route change
  useEffect(() => {
    if (projectId) {
      setEditingGoal(false);
      setShowGoalEntry(false);
      setShowCleaningDetails(false);
      setActiveTab("overview");
      openProject(projectId);
    }
  }, [projectId, openProject]);

  // Listen for chat panel open/close & cleaning-guard tab redirects
  useEffect(() => {
    const onChatState = (e) => setIsChatOpen(Boolean(e.detail?.isOpen));
    const onOpenTab = (e) => {
      if (e.detail?.tab) {
        setActiveTab(e.detail.tab);
        toast("Review pending data fixes below before running AI queries.");
      }
    };
    window.addEventListener("chat-panel-state", onChatState);
    window.addEventListener("project-open-tab", onOpenTab);
    return () => {
      window.removeEventListener("chat-panel-state", onChatState);
      window.removeEventListener("project-open-tab", onOpenTab);
    };
  }, []);

  // ⌘K / Ctrl+K toggles the AI Analyst chat panel
  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        toggleChat();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Close dataset dropdown on outside click
  useEffect(() => {
    if (!showDatasetMenu) return;
    const onPointerDown = (e) => {
      if (!datasetMenuRef.current?.contains(e.target)) setShowDatasetMenu(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [showDatasetMenu]);

  const dataSources = useMemo(() => sources.filter((s) => s.kind === "data"), [sources]);

  const datasetMap = useMemo(() => {
    const map = new Map();
    (datasets || []).forEach((d) => {
      const id = d.id || d._id || d.dataset_id;
      if (id) map.set(String(id), d);
    });
    return map;
  }, [datasets]);

  const attachedDatasetIds = useMemo(
    () =>
      dataSources
        .map((s) => s.ref?.dataset_id || s.sync?.dataset_id)
        .filter(Boolean)
        .map(String),
    [dataSources]
  );

  const activeDataset = useMemo(
    () => (activeDatasetId ? datasetMap.get(String(activeDatasetId)) || null : null),
    [activeDatasetId, datasetMap]
  );

  // Poll pipeline progress inline when the project's active dataset is still processing
  const isDatasetProcessing = Boolean(
    activeDatasetId && (!activeDataset || activeDataset.is_processed === false)
  );
  const isDatasetFailed = Boolean(
    activeDataset &&
      activeDataset.is_processed === false &&
      ["failed", "error"].includes((activeDataset.processing_status || activeDataset.status || "").toLowerCase())
  );

  useEffect(() => {
    if (!isDatasetProcessing || isDatasetFailed || !activeDatasetId) return;
    let cancelled = false;

    const poll = async () => {
      try {
        await fetchDatasets(true);
        const stageRes = await datasetAPI.getDatasetStages(activeDatasetId).catch(() => null);
        if (cancelled) return;
        const stages = stageRes?.data?.stages || stageRes?.data || [];
        if (Array.isArray(stages)) {
          const running = stages.find((st) => st.status === "running" || st.status === "in_progress");
          if (running?.stage || running?.name) {
            const key = running.stage || running.name;
            setCurrentStageName(STAGE_LABELS[key] || key.replace(/_/g, " "));
          }
        }
      } catch {
        // Ignore transient poll errors
      }
    };

    poll();
    const timer = setInterval(poll, 3000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [isDatasetProcessing, isDatasetFailed, activeDatasetId, fetchDatasets]);

  // Cleaning manifest summary for Stage 2 & Tab badge
  const cleaningManifest = useMemo(() => {
    const raw = activeDataset?.cleaning_manifest || activeDataset?.metadata?.cleaning_manifest || [];
    return Array.isArray(raw) ? raw : [];
  }, [activeDataset]);

  const pendingCriticalFixes = useMemo(
    () =>
      cleaningManifest.filter(
        (a) =>
          (a.approved === null || a.approved === undefined) &&
          CRITICAL_CLEANING_TYPES.has((a.action_type || "").toLowerCase())
      ),
    [cleaningManifest]
  );

  const hasData = dataSources.length > 0;
  const isDataReady = hasData && Boolean(activeDataset?.is_processed);
  const hasGoal = Boolean(current?.problem_statement?.trim());

  // Determine active progressive stage
  const stage = !hasData || !isDataReady ? 1 : !hasGoal || editingGoal ? 2 : 3;

  // Auto-fetch next pivotal question once when entering Stage 3
  useEffect(() => {
    if (stage === 3 && projectId && current?.problem_statement && !nextQuestion && !journeyLoading) {
      const key = `${projectId}:${current.problem_statement}`;
      if (fetchedJourneyForRef.current !== key) {
        fetchedJourneyForRef.current = key;
        fetchNextQuestion(projectId, current.problem_statement);
      }
    }
  }, [stage, projectId, current?.problem_statement, nextQuestion, journeyLoading, fetchNextQuestion]);

  // Handlers
  const handleInlineFileUpload = useCallback(
    async (file) => {
      if (!file || !projectId || uploadingInline) return;
      setUploadingInline(true);
      setUploadPct(8);
      await uploadToProject(projectId, file, file.name, (pct) => setUploadPct(pct));
      setUploadingInline(false);
    },
    [projectId, uploadingInline, uploadToProject]
  );

  const handleModalUpload = useCallback(
    (file, name, onProgress) => uploadToProject(projectId, file, name, onProgress),
    [projectId, uploadToProject]
  );

  const handleAttachExistingDataset = useCallback(
    async (datasetId, connectionType = "file") => {
      setAttachingInlineId(datasetId);
      const res = await bindSource(projectId, {
        kind: "data",
        ref: { connection_type: connectionType, dataset_id: datasetId },
      });
      setAttachingInlineId(null);
      return res;
    },
    [projectId, bindSource]
  );

  const handleAttachConnection = useCallback(
    (connId, table) =>
      bindSource(projectId, {
        kind: "data",
        ref: { connection_type: "database", conn_id: connId, table },
      }),
    [projectId, bindSource]
  );

  const handleSync = useCallback(
    async (source) => {
      setSyncingId(source.id);
      await syncSource(projectId, source.id);
      setSyncingId(null);
    },
    [projectId, syncSource]
  );

  const handleCleaningAction = async (index, approve) => {
    if (!activeDatasetId || applyingFixes) return;
    setApplyingFixes(true);
    try {
      await datasetAPI.approveCleaningAction(activeDatasetId, index, approve);
      await fetchDatasets(true);
      toast.success(approve ? "Fix applied to analysis data" : "Kept original values");
    } catch (err) {
      toast.error(err.response?.data?.detail || "Could not update this data fix");
    } finally {
      setApplyingFixes(false);
    }
  };

  const handleSubmitGoal = async (overrideStatement = null) => {
    const statement = (overrideStatement ?? goalDraft).trim();
    if (!statement || !projectId || submittingGoal) return;

    setSubmittingGoal(true);
    try {
      const upd = await updateProject(projectId, {
        problem_statement: statement,
        status: "active",
      });
      if (!upd.success) {
        setSubmittingGoal(false);
        return;
      }

      if (initialRuleDraft.trim()) {
        await addContextRule(projectId, initialRuleDraft.trim());
        setInitialRuleDraft("");
      }

      if (activeDatasetId && activeDataset) {
        const { allColumns } = extractColumnsSummary(activeDataset);
        try {
          const designRes = await aiAPI.designDashboardWithBriefing(activeDatasetId, {
            selectedColumns: allColumns.slice(0, 20),
            userIntent: statement,
            forceRegenerate: true,
          });
          const cfg = designRes?.data;
          if (cfg?.dashboard_blueprint) {
            const normalized = normalizeDashboardConfig({
              components: cfg.dashboard_blueprint.components || [],
              layout_grid: cfg.dashboard_blueprint.layout_grid || "repeat(4, 1fr)",
              design_pattern: cfg.design_pattern,
              pattern_name: cfg.pattern_name,
              reasoning: cfg.reasoning,
            });
            setDashboardConfig(activeDatasetId, normalized);
          }
        } catch {
          // Non-fatal: Dashboard.jsx renders default KPIs + auto-blueprint
        }
      }

      fetchedJourneyForRef.current = `${projectId}:${statement}`;
      fetchNextQuestion(projectId, statement);

      setEditingGoal(false);
      setActiveTab("overview");
    } finally {
      setSubmittingGoal(false);
    }
  };

  const handleTitleSave = async () => {
    const trimmed = titleDraft.trim();
    setEditingTitle(false);
    if (!trimmed || trimmed === current?.name) return;
    await updateProject(projectId, { name: trimmed });
  };

  const openChatWithPrompt = (query = null) => {
    window.dispatchEvent(
      new CustomEvent("open-chat-with-query", { detail: { query } })
    );
  };

  const toggleChat = () => {
    window.dispatchEvent(new CustomEvent("toggle-chat-panel", { detail: {} }));
  };

  const handleAddNote = async (e) => {
    e.preventDefault();
    if (!noteDraft.trim() || savingNote) return;
    setSavingNote(true);
    const res = await addCell(projectId, {
      kind: "note",
      question: "Analyst Note",
      answer_md: noteDraft.trim(),
      status: "answered",
      provenance: { dataset_ids: activeDatasetId ? [String(activeDatasetId)] : [] },
    });
    setSavingNote(false);
    if (res?.success) {
      setNoteDraft("");
      toast.success("Note added to findings");
    }
  };

  const schemaSummary = useMemo(
    () => (activeDataset ? extractColumnsSummary(activeDataset) : { allColumns: [], measures: [], dimensions: [], timeCols: [] }),
    [activeDataset]
  );

  const smartGoalSuggestions = useMemo(
    () => (activeDataset ? buildSmartGoalSuggestions(activeDataset) : []),
    [activeDataset]
  );

  if (loadingProject && !current) {
    return (
      <div className="h-full flex items-center justify-center">
        <Loader2 size={24} className="animate-spin text-accent-primary" />
      </div>
    );
  }

  if (!current) {
    return (
      <div className="h-full flex flex-col items-center justify-center gap-4 text-center px-6">
        <p className="text-sm text-secondary">Project not found.</p>
        <button
          type="button"
          onClick={() => navigate("/app/projects")}
          className="px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white transition-colors"
        >
          Back to projects
        </button>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col overflow-hidden bg-primary">
      {/* ═══ SaaS Project Workspace Subheader ═══ */}
      <header className="sticky top-0 z-40 shrink-0 border-b border-border px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 backdrop-blur-md bg-[color-mix(in_srgb,var(--bg-surface)_88%,transparent)]">
        <div className="flex items-center gap-3 min-w-0 flex-wrap">
          <div
            className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
            style={{ backgroundColor: "var(--accent-primary-light)", color: "var(--accent-primary)" }}
          >
            <FolderKanban size={14} />
          </div>

          {stage < 3 ? (
            <span className="text-sm font-semibold text-header truncate">
              Set up your workspace
            </span>
          ) : editingTitle ? (
            <input
              autoFocus
              type="text"
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={handleTitleSave}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleTitleSave();
                if (e.key === "Escape") setEditingTitle(false);
              }}
              style={{ width: "220px", padding: "4px 8px" }}
              className="text-sm font-semibold text-header bg-primary border border-border rounded-md"
            />
          ) : (
            <button
              type="button"
              onClick={() => {
                setTitleDraft(current.name || "");
                setEditingTitle(true);
              }}
              className="group flex items-center gap-1.5 text-sm font-semibold text-header hover:text-accent-primary transition-colors truncate max-w-[240px]"
              title="Click to rename project"
            >
              <span className="truncate">{current.name}</span>
              <Pencil size={12} className="opacity-0 group-hover:opacity-60 shrink-0" />
            </button>
          )}

          {hasData && (
            <div className="relative" ref={datasetMenuRef}>
              <button
                type="button"
                onClick={() => setShowDatasetMenu((v) => !v)}
                className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg border border-border bg-primary hover:bg-elevated text-xs font-medium text-header transition-colors"
              >
                <Database size={12} className="text-accent-primary shrink-0" />
                <span className="truncate max-w-[180px]">
                  {activeDataset?.name || activeDataset?.original_filename || "Loading dataset…"}
                </span>
                {activeDataset?.row_count != null && (
                  <span className="text-[11px] text-muted tabular-nums hidden sm:inline">
                    · {activeDataset.row_count.toLocaleString()} rows
                  </span>
                )}
                <ChevronDown size={12} className="text-muted shrink-0" />
              </button>

              {showDatasetMenu && (
                <div className="absolute left-0 top-full mt-1.5 z-50 w-72 rounded-xl border border-border bg-surface shadow-xl p-1.5 space-y-1">
                  <div className="px-2.5 py-1 text-[11px] font-semibold text-muted">
                    Project datasets
                  </div>
                  {dataSources.map((src) => {
                    const dsId = src.ref?.dataset_id || src.sync?.dataset_id;
                    const ds = dsId ? datasetMap.get(String(dsId)) : null;
                    const selected = dsId && String(dsId) === String(activeDatasetId);
                    return (
                      <button
                        key={src.id}
                        type="button"
                        onClick={() => {
                          if (dsId) setActiveDataset(dsId);
                          setShowDatasetMenu(false);
                        }}
                        className={cn(
                          "w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left text-xs transition-colors",
                          selected ? "bg-orange-500/10 text-header font-semibold" : "text-secondary hover:bg-elevated hover:text-header"
                        )}
                      >
                        <span className="truncate">
                          {ds?.name || ds?.original_filename || src.ref?.table || "Dataset"}
                        </span>
                        {selected && <Check size={13} className="text-accent-primary shrink-0" />}
                      </button>
                    );
                  })}
                  <div className="pt-1 mt-1 border-t border-border">
                    <button
                      type="button"
                      onClick={() => {
                        setShowDatasetMenu(false);
                        setAddDataInitialTab("upload");
                        setShowAddDataModal(true);
                      }}
                      className="w-full flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-semibold text-accent-primary hover:bg-elevated transition-colors"
                    >
                      <Plus size={13} /> Add another dataset
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {stage === 3 ? (
          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="inline-flex items-center p-0.5 rounded-lg border border-border bg-secondary">
              <button
                type="button"
                onClick={() => setActiveTab("overview")}
                className={cn(
                  "px-2.5 py-1.5 rounded-md text-xs font-medium transition-all flex items-center gap-1.5",
                  activeTab === "overview"
                    ? "bg-elevated text-header"
                    : "text-muted hover:text-header"
                )}
              >
                <BarChart3 size={12} /> Overview
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("findings")}
                className={cn(
                  "px-2.5 py-1.5 rounded-md text-xs font-medium transition-all flex items-center gap-1.5",
                  activeTab === "findings"
                    ? "bg-elevated text-header"
                    : "text-muted hover:text-header"
                )}
              >
                <BookmarkCheck size={13} /> Findings
                {cells.length > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-orange-500/15 text-accent-primary tabular-nums">
                    {cells.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("data")}
                className={cn(
                  "px-2.5 py-1.5 rounded-md text-xs font-medium transition-all flex items-center gap-1.5",
                  activeTab === "data"
                    ? "bg-elevated text-header"
                    : "text-muted hover:text-header"
                )}
              >
                <Settings2 size={12} /> Data &amp; Rules
                {pendingCriticalFixes.length > 0 && (
                  <span className="w-2 h-2 rounded-full bg-amber-500" title="Pending data fixes" />
                )}
              </button>
            </div>

            <button
              type="button"
              onClick={toggleChat}
              className={cn(
                "px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 border",
                isChatOpen
                  ? "bg-orange-500/15 text-accent-primary border-orange-500/30"
                  : "bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white border-transparent"
              )}
            >
              <MessageSquare size={13} />
              {isChatOpen ? "Hide AI Analyst" : "Ask AI Analyst"}
              <kbd className="hidden sm:inline-flex items-center rounded border border-white/25 px-1 py-px text-[9px] font-semibold text-white/70">
                ⌘K
              </kbd>
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-3">
            <StepPill step={1} currentStep={stage} done={stage > 1} label="Add Data" />
            <div className="w-6 h-px bg-border" />
            <StepPill step={2} currentStep={stage} done={false} label="Explore" />
          </div>
        )}
      </header>

      {/* ═══ Main Progressive Workspace Body ═══ */}
      <div className="flex-1 overflow-y-auto">
        {stage === 1 && (
          <div className="max-w-2xl mx-auto px-4 py-12 sm:py-16 space-y-6">
            {!hasData ? (
              <div className="rounded-2xl border border-border bg-surface p-6 sm:p-8 space-y-6 shadow-sm">
                <div className="space-y-1.5 text-center">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-orange-500/10 text-accent-primary">
                    Step 1 of 2 · Project Setup
                  </span>
                  <h1 className="text-2xl font-semibold text-header tracking-tight">
                    Add your dataset to "{current.name}"
                  </h1>
                  <p className="text-sm text-secondary max-w-md mx-auto">
                    Upload a file from your computer or select an existing dataset. Next, you'll tell Signal what you want to find.
                  </p>
                </div>

                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => !uploadingInline && fileInputRef.current?.click()}
                  onKeyDown={(e) => e.key === "Enter" && !uploadingInline && fileInputRef.current?.click()}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOver(true);
                  }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOver(false);
                    handleInlineFileUpload(e.dataTransfer?.files?.[0]);
                  }}
                  className={cn(
                    "rounded-2xl border-2 border-dashed p-10 text-center transition-all cursor-pointer",
                    dragOver
                      ? "border-orange-500 bg-orange-500/10"
                      : "border-border hover:border-orange-500/50 hover:bg-elevated"
                  )}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".csv,.tsv,.xlsx,.xls,.json"
                    className="hidden"
                    onChange={(e) => handleInlineFileUpload(e.target.files?.[0])}
                  />
                  <div
                    className="w-14 h-14 rounded-2xl flex items-center justify-center mx-auto mb-4"
                    style={{ backgroundColor: "var(--accent-primary-light)", color: "var(--accent-primary)" }}
                  >
                    {uploadingInline ? (
                      <Loader2 size={24} className="animate-spin" />
                    ) : (
                      <UploadCloud size={24} />
                    )}
                  </div>

                  {uploadingInline ? (
                    <div className="max-w-xs mx-auto space-y-2">
                      <p className="text-sm font-semibold text-header">Uploading your file… {uploadPct}%</p>
                      <div className="h-1.5 w-full rounded-full bg-secondary overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-200"
                          style={{ width: `${Math.max(uploadPct, 10)}%`, backgroundColor: "var(--accent-primary)" }}
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <p className="text-sm font-semibold text-header">
                        Click to upload a file, or drag &amp; drop here
                      </p>
                      <p className="text-xs text-muted">
                        CSV, TSV, Excel (.xlsx, .xls), or JSON
                      </p>
                    </div>
                  )}
                </div>

                {(datasets || []).length > 0 ? (
                  <div className="space-y-3 pt-2">
                    <div className="flex items-center gap-3">
                      <div className="h-px flex-1 bg-border" />
                      <span className="text-[11px] font-semibold text-muted">
                        Or use an existing dataset
                      </span>
                      <div className="h-px flex-1 bg-border" />
                    </div>

                    <div className="space-y-2">
                      {datasets.slice(0, 3).map((ds) => {
                        const dsId = ds.id || ds._id || ds.dataset_id;
                        const isBusy = attachingInlineId === dsId;
                        return (
                          <div
                            key={dsId}
                            className="flex items-center justify-between gap-3 p-3 rounded-xl border border-border bg-primary hover:border-orange-500/40 transition-colors"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <FileText size={15} className="text-accent-primary shrink-0" />
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-header truncate">
                                  {ds.name || ds.original_filename || "Dataset"}
                                </p>
                                <p className="text-[11px] text-secondary tabular-nums">
                                  {(ds.row_count ?? 0).toLocaleString()} rows · {ds.column_count || "—"} columns
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                handleAttachExistingDataset(
                                  dsId,
                                  ds.source_type === "google_sheets" ? "google_sheets" : "file"
                                )
                              }
                              className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-border bg-surface hover:bg-elevated text-header transition-colors shrink-0 flex items-center gap-1.5"
                            >
                              {isBusy ? <Loader2 size={12} className="animate-spin" /> : "Select"}
                            </button>
                          </div>
                        );
                      })}
                    </div>

                    <div className="text-center pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setAddDataInitialTab("existing");
                          setShowAddDataModal(true);
                        }}
                        className="text-xs font-semibold text-accent-primary hover:underline"
                      >
                        Browse all datasets &amp; database connectors →
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="text-center pt-1">
                    <button
                      type="button"
                      onClick={() => navigate("/app/connectors")}
                      className="text-xs font-semibold text-accent-primary hover:underline"
                    >
                      Or connect a live database / Google Sheet →
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-2xl border border-border bg-surface p-8 text-center space-y-5 shadow-sm">
                {isDatasetFailed ? (
                  <>
                    <div className="w-12 h-12 rounded-2xl bg-rose-500/10 text-rose-500 flex items-center justify-center mx-auto">
                      <AlertTriangle size={22} />
                    </div>
                    <div className="space-y-1">
                      <h2 className="text-lg font-semibold text-header">
                        Processing failed for "{activeDataset?.name || "dataset"}"
                      </h2>
                      <p className="text-xs text-secondary max-w-md mx-auto">
                        Signal hit an issue reading this file. You can retry processing or upload a different file.
                      </p>
                    </div>
                    <div className="flex items-center justify-center gap-3">
                      <button
                        type="button"
                        onClick={() => activeDatasetId && reprocessDataset(activeDatasetId)}
                        className="px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white transition-colors flex items-center gap-1.5"
                      >
                        <RefreshCw size={13} /> Retry Processing
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAddDataInitialTab("upload");
                          setShowAddDataModal(true);
                        }}
                        className="px-4 py-2 rounded-lg text-xs font-medium border border-border text-header hover:bg-elevated transition-colors"
                      >
                        Upload Another File
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div
                      className="w-12 h-12 rounded-2xl flex items-center justify-center mx-auto"
                      style={{ backgroundColor: "var(--accent-primary-light)", color: "var(--accent-primary)" }}
                    >
                      <Loader2 size={22} className="animate-spin" />
                    </div>
                    <div className="space-y-1.5">
                      <h2 className="text-lg font-semibold text-header">
                        Preparing "{activeDataset?.name || activeDataset?.original_filename || "your dataset"}"…
                      </h2>
                      <p className="text-xs text-secondary capitalize">
                        {currentStageName || "Profiling columns, types, and data quality"}
                      </p>
                    </div>
                    <p className="text-[11px] text-muted max-w-sm mx-auto">
                      This usually takes a few seconds. You'll automatically move to Step 2 once profiling finishes.
                    </p>
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {stage === 2 && (
          <div className="max-w-2xl mx-auto px-4 py-10 sm:py-14 space-y-5">
            <div className="rounded-xl border border-border bg-surface px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <CheckCircle2 size={18} className="text-emerald-500 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-header truncate">
                    {activeDataset?.name || activeDataset?.original_filename || "Dataset ready"}
                  </p>
                  <p className="text-[11px] text-secondary tabular-nums">
                    {(activeDataset?.row_count ?? 0).toLocaleString()} rows ·{" "}
                    {activeDataset?.column_count || schemaSummary.allColumns.length || "—"} columns profiled
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setAddDataInitialTab("upload");
                  setShowAddDataModal(true);
                }}
                className="text-xs font-semibold text-accent-primary hover:underline shrink-0"
              >
                + Add / Change Data
              </button>
            </div>

            {pendingCriticalFixes.length > 0 && (
              <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 sm:p-5 space-y-3">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-header flex items-center gap-2">
                      <AlertTriangle size={15} className="text-amber-500" />
                      {pendingCriticalFixes.length} possible data cleanup{pendingCriticalFixes.length === 1 ? "" : "s"}
                    </p>
                    <p className="text-xs text-secondary leading-relaxed">
                      Review what would change before applying anything. You can explore the data without making these changes.
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-expanded={showCleaningDetails}
                    onClick={() => setShowCleaningDetails((shown) => !shown)}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-surface border border-border text-header hover:bg-elevated transition-colors"
                  >
                    {showCleaningDetails ? "Hide details" : "Review changes"}
                  </button>
                </div>
                {showCleaningDetails && (
                  <div className="space-y-2 pt-1">
                    {cleaningManifest.map((action, index) => {
                      const isPending = action.approved === null || action.approved === undefined;
                      const type = (action.action_type || "data cleanup").toLowerCase();
                      const columns = Array.isArray(action.target_columns)
                        ? action.target_columns.join(", ")
                        : action.target_columns;
                      const fallback = type === "type_coercion"
                        ? `Standardize the format of ${columns || "a column"}`
                        : type === "merge_values"
                          ? `Standardize category labels in ${columns || "a column"}`
                          : type === "drop" || type === "drop_row"
                            ? "Remove rows Signal marked as duplicates or summaries"
                            : type === "remove"
                              ? `Remove ${columns || "a column"}`
                              : type === "unpivot_columns"
                                ? `Reshape ${columns || "selected columns"}`
                                : `Rename or normalize ${columns || "a column"}`;
                      if (!isPending || !CRITICAL_CLEANING_TYPES.has(type)) return null;
                      return (
                        <div key={`fix-${index}`} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-xl border border-border bg-primary">
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-xs font-medium text-header">{action.reasoning || fallback}</p>
                            <p className="text-[11px] text-muted">Suggested change · review before applying</p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button type="button" disabled={applyingFixes} onClick={() => handleCleaningAction(index, false)} className="px-2.5 py-1.5 rounded-lg text-xs font-medium border border-border text-secondary hover:text-header transition-colors disabled:opacity-50">
                              Keep as is
                            </button>
                            <button type="button" disabled={applyingFixes} onClick={() => handleCleaningAction(index, true)} className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-[var(--accent-primary)] text-white hover:bg-[var(--accent-primary-hover)] transition-colors disabled:opacity-50">
                              Apply fix
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            <div className="rounded-2xl border border-border bg-surface p-6 sm:p-8 space-y-6 shadow-sm">
              <div className="space-y-1.5">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-orange-500/10 text-accent-primary">
                  {editingGoal ? "Update your question" : "Ready to explore"}
                </span>
                <h1 className="text-2xl font-semibold text-header tracking-tight">
                  {editingGoal ? "What should this workspace focus on?" : "Your data is ready to explore"}
                </h1>
                <p className="text-sm text-secondary">
                  {editingGoal
                    ? "Change the question that guides this workspace."
                    : "Start with a general overview, or add a question to focus the results. You can explore either way."}
                </p>
              </div>

              {(schemaSummary.measures.length > 0 || schemaSummary.dimensions.length > 0) && (
                <div className="rounded-xl bg-primary border border-border p-3.5 space-y-2">
                  <p className="text-[11px] font-semibold text-muted">
                    Detected columns in your file
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {schemaSummary.measures.map((col) => (
                      <span
                        key={`m-${col}`}
                        className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-emerald-500/10 text-emerald-500"
                        title="Numeric Measure"
                      >
                        # {col}
                      </span>
                    ))}
                    {schemaSummary.timeCols.map((col) => (
                      <span
                        key={`t-${col}`}
                        className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-blue-500/10 text-blue-400"
                        title="Date / Time Column"
                      >
                        ◷ {col}
                      </span>
                    ))}
                    {schemaSummary.dimensions.slice(0, 6).map((col) => (
                      <span
                        key={`d-${col}`}
                        className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-secondary text-secondary border border-border"
                        title="Category / Dimension"
                      >
                        Aa {col}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {(editingGoal || showGoalEntry) ? (
                <div className="space-y-3">
                  <label htmlFor="project-investigation-question" className="text-xs font-semibold text-header">
                    Your question <span className="font-normal text-muted">(optional)</span>
                  </label>
                  <textarea
                    id="project-investigation-question"
                    autoFocus
                    rows={3}
                    value={goalDraft}
                    onChange={(e) => setGoalDraft(e.target.value)}
                    placeholder='For example: "How do stress scores vary by sleep hours and work hours?"'
                    className="w-full px-4 py-3 rounded-xl bg-primary border border-border text-sm text-header placeholder:text-muted focus:outline-none resize-y"
                  />

                  {smartGoalSuggestions.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-semibold text-muted">Choose a starting question, or write your own</p>
                      <div className="flex flex-wrap gap-1.5">
                        {smartGoalSuggestions.map((s, idx) => (
                          <button key={idx} type="button" onClick={() => setGoalDraft(s)} className="text-left px-3 py-1.5 rounded-lg text-xs bg-primary hover:bg-elevated border border-border hover:border-orange-500/40 text-secondary hover:text-header transition-colors">
                            {s}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  <button
                    type="button"
                    disabled={submittingGoal}
                    onClick={() => handleSubmitGoal("Give me a plain-language overview of this dataset, including key patterns and notable changes where the data supports them.")}
                    className="min-h-24 rounded-xl border border-orange-500/30 bg-orange-500/5 p-4 text-left hover:bg-orange-500/10 transition-colors disabled:opacity-50"
                  >
                    <span className="flex items-center gap-2 text-sm font-semibold text-header"><Compass size={16} className="text-accent-primary" /> Explore this data</span>
                    <span className="mt-1 block text-xs text-secondary">Build a general overview. No question needed.</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowGoalEntry(true)}
                    className="min-h-24 rounded-xl border border-border bg-primary p-4 text-left hover:bg-elevated transition-colors"
                  >
                    <span className="flex items-center gap-2 text-sm font-semibold text-header"><MessageSquare size={16} /> I have a question</span>
                    <span className="mt-1 block text-xs text-secondary">Focus the overview on something specific.</span>
                  </button>
                </div>
              )}

              {!editingGoal && (
                <div className="border-t border-border pt-4">
                  {!showRuleBox ? (
                    <button
                      type="button"
                      onClick={() => setShowRuleBox(true)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-secondary hover:text-header transition-colors"
                    >
                      <BookOpen size={13} className="text-accent-primary" />
                      + Add an optional business rule or metric formula (e.g., how you define Churn or Revenue)
                    </button>
                  ) : (
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-header block">
                        Business rule / definition <span className="font-normal text-muted">(optional)</span>
                      </label>
                      <input
                        type="text"
                        value={initialRuleDraft}
                        onChange={(e) => setInitialRuleDraft(e.target.value)}
                        placeholder='e.g. "Churn = cancelled + failed renewal, excluding free trials"'
                        className="w-full px-3.5 py-2 rounded-xl bg-primary border border-border text-xs text-header placeholder:text-muted focus:outline-none"
                      />
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3 pt-2">
                {editingGoal ? (
                  <button
                    type="button"
                    disabled={submittingGoal}
                    onClick={() => setEditingGoal(false)}
                    className="px-4 py-2.5 rounded-xl text-xs font-medium text-secondary hover:bg-elevated border border-border transition-colors"
                  >
                    Cancel
                  </button>
                ) : showGoalEntry ? (
                  <button type="button" onClick={() => { setShowGoalEntry(false); setGoalDraft(""); }} className="px-4 py-2.5 rounded-xl text-xs font-medium text-secondary hover:bg-elevated border border-border transition-colors">Back to start options</button>
                ) : <span className="text-xs text-muted">You can add a question later.</span>}

                {(editingGoal || showGoalEntry) && (
                  <button
                    type="button"
                    disabled={!goalDraft.trim() || submittingGoal}
                    onClick={() => handleSubmitGoal()}
                    className="px-5 py-2.5 rounded-xl text-xs font-semibold bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white transition-colors flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {submittingGoal ? <><Loader2 size={14} className="animate-spin" /> Preparing your workspace…</> : <>Build my overview <ArrowRight size={14} /></>}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {stage === 3 && (
          <div>
            {(activeTab === "overview" || activeTab === "findings") && (
              <div className="px-4 pt-4 sm:px-6 lg:px-8">
                <div className="rounded-xl bg-surface border border-border px-4 py-3 sm:px-5">
                  {/* Investigation goal */}
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-semibold text-accent-primary">
                          Investigation goal
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setGoalDraft(current.problem_statement || "");
                            setEditingGoal(true);
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-muted hover:text-header transition-colors"
                        >
                          <Pencil size={10} /> Edit
                        </button>
                      </div>
                      <p className="text-[13px] font-medium text-header leading-snug mt-0.5">
                        {current.problem_statement}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => openChatWithPrompt(current.problem_statement)}
                      className="px-2.5 py-1.5 rounded-lg text-[11px] font-medium border border-[var(--border-hover)] bg-primary hover:bg-elevated text-secondary hover:text-header transition-colors flex items-center gap-1.5 shrink-0"
                    >
                      Deep-dive in chat
                    </button>
                  </div>

                  {/* Next question — same card, separated by a hairline */}
                  {(nextQuestion?.question || journeyLoading) && (
                    <div className="mt-2.5 pt-2.5 border-t border-border flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-start gap-2 min-w-0">
                        <div
                          className="w-6 h-6 rounded-md flex items-center justify-center shrink-0 mt-0.5"
                          style={{ backgroundColor: "var(--accent-primary-light)", color: "var(--accent-primary)" }}
                        >
                          {journeyLoading ? (
                            <Loader2 size={12} className="animate-spin" />
                          ) : (
                            <Compass size={12} />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[11px] font-semibold text-muted">
                              Suggested next question
                            </span>
                            {nextQuestion?.component && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-secondary text-secondary">
                                {nextQuestion.component}
                              </span>
                            )}
                          </div>
                          <p
                            className="text-xs sm:text-[13px] font-semibold text-header mt-0.5 cursor-pointer hover:text-accent-primary transition-colors"
                            onClick={() => !journeyLoading && nextQuestion?.question && openChatWithPrompt(nextQuestion.question)}
                            title="Send this question to the AI Analyst"
                          >
                            {journeyLoading
                              ? "Deriving the next high-impact question from your goal…"
                              : nextQuestion?.question}
                          </p>
                          {!journeyLoading && nextQuestion?.rationale && (
                            <p className="text-[11px] text-muted mt-0.5 line-clamp-1">
                              {nextQuestion.rationale}
                            </p>
                          )}
                        </div>
                      </div>

                      {!journeyLoading && nextQuestion?.question && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => fetchNextQuestion(projectId, current.problem_statement)}
                            className="p-1.5 rounded-md border border-border text-muted hover:text-header hover:bg-elevated transition-colors"
                            title="Suggest another question"
                            aria-label="Suggest another question"
                          >
                            <RefreshCw size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => openChatWithPrompt(nextQuestion.question)}
                            className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white transition-colors flex items-center gap-1"
                          >
                            Investigate <ArrowRight size={12} />
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeTab === "overview" && <Dashboard embedded />}

            {activeTab === "findings" && (
              <div className="max-w-4xl mx-auto px-4 py-6 sm:px-6 lg:px-8 space-y-6">
                <form
                  onSubmit={handleAddNote}
                  className="rounded-2xl border border-border bg-surface p-4 space-y-3"
                >
                  <label className="text-xs font-semibold text-header block">
                    Record a finding or hypothesis
                  </label>
                  <textarea
                    rows={2}
                    value={noteDraft}
                    onChange={(e) => setNoteDraft(e.target.value)}
                    placeholder="Write a key takeaway, or pin answers directly from the AI Analyst chat…"
                    className="w-full px-3.5 py-2 rounded-xl bg-primary border border-border text-xs text-header placeholder:text-muted focus:outline-none resize-y"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-muted">
                      Tip: Click the Pin icon on any AI Analyst response to save it here with SQL provenance.
                    </span>
                    <button
                      type="submit"
                      disabled={!noteDraft.trim() || savingNote}
                      className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white transition-colors flex items-center gap-1.5 disabled:opacity-50"
                    >
                      {savingNote ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />}
                      Save Note
                    </button>
                  </div>
                </form>

                {cells.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-border bg-surface py-14 px-6 text-center space-y-3">
                    <BookmarkCheck size={24} className="mx-auto text-muted" />
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-header">No saved findings yet</p>
                      <p className="text-xs text-secondary max-w-sm mx-auto">
                        Open the AI Analyst to ask questions about your goal, then pin key answers, charts, or tables here to build a durable report.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => openChatWithPrompt(current.problem_statement)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white transition-colors"
                    >
                      <MessageSquare size={13} /> Ask AI About Your Goal
                    </button>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {cells.map((cell) => {
                      const sqlOpen = Boolean(expandedSqlCellIds[cell.id]);
                      return (
                        <article
                          key={cell.id}
                          className="rounded-2xl border border-border bg-surface p-5 space-y-3"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-orange-500/10 text-accent-primary">
                              {cell.kind}
                            </span>
                            <span className="text-[11px] text-muted tabular-nums">
                              {cell.created_at ? new Date(cell.created_at).toLocaleString() : ""}
                            </span>
                          </div>

                          {cell.question && (
                            <h4 className="text-sm font-semibold text-header">{cell.question}</h4>
                          )}

                          {cell.answer_md && (
                            <div className="text-xs sm:text-sm text-primary leading-relaxed prose prose-sm max-w-none">
                              <ReactMarkdown remarkPlugins={[remarkGfm]}>
                                {cell.answer_md}
                              </ReactMarkdown>
                            </div>
                          )}

                          {(cell.provenance?.sql || cell.provenance?.row_count != null) && (
                            <div className="pt-2 border-t border-border space-y-2">
                              <div className="flex items-center gap-3 text-[11px] text-secondary">
                                {cell.provenance?.row_count != null && (
                                  <span className="tabular-nums">
                                    Verified over {cell.provenance.row_count.toLocaleString()} rows
                                  </span>
                                )}
                                {cell.provenance?.sql && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedSqlCellIds((prev) => ({
                                        ...prev,
                                        [cell.id]: !prev[cell.id],
                                      }))
                                    }
                                    className="inline-flex items-center gap-1 font-semibold text-accent-primary hover:underline"
                                  >
                                    <Code2 size={12} /> {sqlOpen ? "Hide SQL" : "Show SQL"}
                                  </button>
                                )}
                              </div>
                              {sqlOpen && cell.provenance?.sql && (
                                <pre className="p-3 rounded-xl bg-primary border border-border text-[11px] font-mono text-header overflow-x-auto">
                                  {cell.provenance.sql}
                                </pre>
                              )}
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {activeTab === "data" && (
              <SourceSidebar
                sources={sources}
                activeDatasetId={activeDatasetId}
                onSelectDataset={setActiveDataset}
                onOpenAddData={() => {
                  setAddDataInitialTab("upload");
                  setShowAddDataModal(true);
                }}
                onSync={handleSync}
                syncingId={syncingId}
                onAddRule={(text) => addContextRule(projectId, text)}
              />
            )}
          </div>
        )}
      </div>

      {showAddDataModal && (
        <UploadToProjectModal
          onClose={() => setShowAddDataModal(false)}
          onUpload={handleModalUpload}
          onAttachDataset={handleAttachExistingDataset}
          onAttachConnection={handleAttachConnection}
          existingDatasetIds={attachedDatasetIds}
          initialTab={addDataInitialTab}
        />
      )}
    </div>
  );
}

export default ProjectPage;
