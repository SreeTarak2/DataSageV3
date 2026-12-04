import React, { useRef, useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
  UploadCloud, X, Loader2, FileSpreadsheet, CheckCircle2,
  Database, Search, Check, ExternalLink, FileText
} from "lucide-react";
import { cn } from "../../../lib/utils";
import useDatasetStore from "../../../store/datasetStore";
import useConnectorStore from "../../../store/connectorStore";
import { databaseAPI } from "../../../services/api";

/* ═══════════════════════════════════════════════════════════════
   UploadToProjectModal — Unified "Add Data to Project" dialog.
   Replaces both the old file-only modal and the raw-ID "Bind" form:
     Tab 1: Upload a new file (CSV, TSV, XLSX, JSON)
     Tab 2: Pick an existing dataset or connected database table by name
   ═══════════════════════════════════════════════════════════════ */

const ACCEPT = ".csv,.tsv,.xlsx,.xls,.json";

function UploadToProjectModal({
  onClose,
  onUpload,
  onAttachDataset,
  onAttachConnection,
  existingDatasetIds = [],
  initialTab = "upload",
}) {
  const navigate = useNavigate();
  const inputRef = useRef(null);
  const [tab, setTab] = useState(initialTab);

  // Upload state
  const [dragActive, setDragActive] = useState(false);
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [done, setDone] = useState(false);

  // Existing datasets & connectors state
  const { datasets, fetchDatasets } = useDatasetStore();
  const { connections, fetchConnections } = useConnectorStore();
  const [search, setSearch] = useState("");
  const [attachingId, setAttachingId] = useState(null);
  const [expandedConnId, setExpandedConnId] = useState(null);
  const [connTables, setConnTables] = useState({});
  const [loadingTablesId, setLoadingTablesId] = useState(null);

  useEffect(() => {
    fetchDatasets();
    fetchConnections();
  }, [fetchDatasets, fetchConnections]);

  const attachedSet = useMemo(
    () => new Set((existingDatasetIds || []).map((id) => String(id))),
    [existingDatasetIds]
  );

  const filteredDatasets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (datasets || []).filter((d) => {
      const label = (d.name || d.original_filename || "").toLowerCase();
      return !q || label.includes(q);
    });
  }, [datasets, search]);

  const filteredConnections = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (connections || []).filter((c) => {
      const label = `${c.name || ""} ${c.database || ""} ${c.db_type || ""}`.toLowerCase();
      return !q || label.includes(q);
    });
  }, [connections, search]);

  const pickFile = (f) => {
    if (!f) return;
    setFile(f);
    setDone(false);
    setProgress(0);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragActive(false);
    pickFile(e.dataTransfer?.files?.[0]);
  };

  const handleSubmitUpload = async () => {
    if (!file || uploading || !onUpload) return;
    setUploading(true);
    setProgress(5);
    const res = await onUpload(file, file.name, (pct) => setProgress(pct));
    setUploading(false);
    if (res?.success) {
      setDone(true);
      setTimeout(onClose, 450);
    }
  };

  const handleSelectExistingDataset = async (ds) => {
    const dsId = ds.id || ds._id || ds.dataset_id;
    if (!dsId || !onAttachDataset) return;
    setAttachingId(dsId);
    const sourceType = ds.source_type === "google_sheets" ? "google_sheets" : "file";
    const res = await onAttachDataset(dsId, sourceType);
    setAttachingId(null);
    if (res?.success) {
      onClose();
    }
  };

  const handleExpandConnection = async (conn) => {
    const connId = conn.connection_id || conn.id || conn._id;
    if (!connId) return;
    if (expandedConnId === connId) {
      setExpandedConnId(null);
      return;
    }
    setExpandedConnId(connId);
    if (!connTables[connId]) {
      setLoadingTablesId(connId);
      try {
        const res = await databaseAPI.getTables(connId);
        const raw = res.data?.tables || res.data || [];
        setConnTables((prev) => ({ ...prev, [connId]: Array.isArray(raw) ? raw : [] }));
      } catch {
        setConnTables((prev) => ({ ...prev, [connId]: [] }));
      } finally {
        setLoadingTablesId(null);
      }
    }
  };

  const handleAttachDbTable = async (conn, tableName) => {
    const connId = conn.connection_id || conn.id || conn._id;
    if (!connId || !onAttachConnection) return;
    const key = `${connId}:${tableName || ""}`;
    setAttachingId(key);
    const res = await onAttachConnection(connId, tableName || null);
    setAttachingId(null);
    if (res?.success) {
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg-overlay)] backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-border bg-surface shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 pt-5 pb-4 border-b border-border flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold text-header">Add data to project</h3>
            <p className="text-xs text-secondary mt-0.5">
              Upload a new file or select an existing dataset or connector.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-muted hover:text-header hover:bg-elevated transition-colors"
            aria-label="Close modal"
          >
            <X size={16} />
          </button>
        </div>

        {/* Clean 2-Tab Switcher */}
        {onAttachDataset && (
          <div className="px-6 pt-4">
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-secondary border border-border">
              <button
                type="button"
                onClick={() => setTab("upload")}
                className={cn(
                  "py-2 px-3 rounded-lg text-xs font-semibold transition-all flex items-center justify-center gap-1.5",
                  tab === "upload"
                    ? "bg-[var(--accent-primary)] text-header shadow-sm"
                    : "text-secondary hover:text-header"
                )}
              >
                <UploadCloud size={14} />
                Upload New File
              </button>
              <button
                type="button"
                onClick={() => setTab("existing")}
                className={cn(
                  "py-2 px-3 rounded-lg text-xs font-semibold transition-all flex items-center justify-center gap-1.5",
                  tab === "existing"
                    ? "bg-[var(--accent-primary)] text-header shadow-sm"
                    : "text-secondary hover:text-header"
                )}
              >
                <Database size={14} />
                Choose Existing ({(datasets?.length || 0) + (connections?.length || 0)})
              </button>
            </div>
          </div>
        )}

        {/* Body */}
        <div className="p-6 overflow-y-auto flex-1">
          {tab === "upload" ? (
            <div>
              <div
                role="button"
                tabIndex={0}
                onClick={() => inputRef.current?.click()}
                onKeyDown={(e) => e.key === "Enter" && inputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={handleDrop}
                className={cn(
                  "rounded-xl border-2 border-dashed p-8 text-center cursor-pointer transition-all",
                  dragActive
                    ? "border-orange-500 bg-orange-500/10"
                    : "border-border hover:border-orange-500/50 hover:bg-elevated"
                )}
              >
                <input
                  ref={inputRef}
                  type="file"
                  accept={ACCEPT}
                  className="hidden"
                  onChange={(e) => pickFile(e.target.files?.[0])}
                />
                <div
                  className="w-12 h-12 rounded-2xl flex items-center justify-center mx-auto mb-3"
                  style={{ backgroundColor: "var(--accent-primary-light)", color: "var(--accent-primary)" }}
                >
                  {done ? <CheckCircle2 size={22} /> : <UploadCloud size={22} />}
                </div>
                {file ? (
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-header truncate px-4">{file.name}</p>
                    <p className="text-xs text-secondary">
                      {(file.size / 1024).toFixed(1)} KB · Ready to upload
                    </p>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-header">
                      {dragActive ? "Drop your file here" : "Click to choose a file or drag & drop"}
                    </p>
                    <p className="text-xs text-muted">Supports CSV, TSV, Excel (.xlsx, .xls), and JSON</p>
                  </div>
                )}
              </div>

              {uploading && (
                <div className="mt-4 space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-secondary">
                    <span>Uploading &amp; profiling dataset…</span>
                    <span className="tabular-nums font-medium">{progress}%</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-secondary overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-200"
                      style={{ width: `${Math.max(progress, 8)}%`, backgroundColor: "var(--accent-primary)" }}
                    />
                  </div>
                </div>
              )}

              <p className="mt-3 text-xs text-muted leading-relaxed">
                Signal automatically profiles columns, checks data quality, and attaches this dataset to your project.
              </p>

              <div className="mt-6 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={uploading}
                  className="px-4 py-2 rounded-lg text-xs font-medium text-secondary hover:bg-elevated border border-border transition-colors disabled:opacity-40"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSubmitUpload}
                  disabled={!file || uploading}
                  className="px-5 py-2 rounded-lg text-xs font-semibold bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-header transition-colors flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {uploading ? (
                    <>
                      <Loader2 size={13} className="animate-spin" /> Uploading…
                    </>
                  ) : done ? (
                    <>
                      <CheckCircle2 size={13} /> Added
                    </>
                  ) : (
                    <>
                      <FileSpreadsheet size={13} /> Upload &amp; Continue
                    </>
                  )}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Search input */}
              <div className="relative">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search uploaded datasets or connected databases…"
                  style={{ paddingLeft: "34px" }}
                  className="w-full py-2 pr-3 rounded-lg bg-primary border border-border text-xs text-header placeholder:text-muted focus:outline-none"
                />
              </div>

              {/* Existing uploaded datasets */}
              <div className="space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                  Workspace Datasets ({filteredDatasets.length})
                </div>
                {filteredDatasets.length === 0 ? (
                  <p className="text-xs text-muted py-3 text-center border border-dashed border-border rounded-lg">
                    No matching datasets found. Switch to "Upload New File" to upload one.
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                    {filteredDatasets.map((ds) => {
                      const dsId = ds.id || ds._id || ds.dataset_id;
                      const isAttached = attachedSet.has(String(dsId));
                      const isBusy = attachingId === dsId;
                      return (
                        <div
                          key={dsId}
                          className="flex items-center justify-between gap-3 p-3 rounded-xl border border-border bg-primary hover:border-orange-500/40 transition-colors"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                              style={{ backgroundColor: "var(--accent-primary-light)", color: "var(--accent-primary)" }}
                            >
                              {ds.source_type === "database" ? <Database size={14} /> : <FileText size={14} />}
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-header truncate">
                                {ds.name || ds.original_filename || "Untitled Dataset"}
                              </p>
                              <p className="text-[11px] text-secondary tabular-nums">
                                {(ds.row_count ?? 0).toLocaleString()} rows · {ds.column_count || "—"} columns
                                {ds.is_processed === false ? " · Processing…" : ""}
                              </p>
                            </div>
                          </div>

                          {isAttached ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-emerald-500/10 text-emerald-500 shrink-0">
                              <Check size={12} /> In project
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleSelectExistingDataset(ds)}
                              disabled={isBusy}
                              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-header transition-colors shrink-0 flex items-center gap-1 disabled:opacity-50"
                            >
                              {isBusy ? <Loader2 size={12} className="animate-spin" /> : "Add"}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Saved Database Connections */}
              {onAttachConnection && (
                <div className="space-y-2 pt-2 border-t border-border">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                      Database Connections ({filteredConnections.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        navigate("/app/connectors");
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-accent-primary hover:underline"
                    >
                      Connect new source <ExternalLink size={11} />
                    </button>
                  </div>

                  {filteredConnections.length === 0 ? (
                    <p className="text-xs text-muted py-2">
                      No saved database connections yet. Use "Connect new source" to link Postgres, MySQL, MongoDB, or Google Sheets.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {filteredConnections.map((conn) => {
                        const connId = conn.connection_id || conn.id || conn._id;
                        const isExpanded = expandedConnId === connId;
                        const tables = connTables[connId] || [];
                        return (
                          <div key={connId} className="rounded-xl border border-border bg-primary overflow-hidden">
                            <button
                              type="button"
                              onClick={() => handleExpandConnection(conn)}
                              className="w-full flex items-center justify-between p-3 text-left hover:bg-elevated transition-colors"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <Database size={14} className="text-accent-primary shrink-0" />
                                <div className="min-w-0">
                                  <p className="text-xs font-semibold text-header truncate">
                                    {conn.name || conn.database || "Database Connection"}
                                  </p>
                                  <p className="text-[11px] text-secondary capitalize">
                                    {conn.db_type || "Database"} · Click to choose table
                                  </p>
                                </div>
                              </div>
                              <span className="text-[11px] font-semibold text-accent-primary">
                                {isExpanded ? "Hide tables" : "Select table"}
                              </span>
                            </button>

                            {isExpanded && (
                              <div className="px-3 pb-3 pt-1 border-t border-border space-y-1.5 max-h-40 overflow-y-auto">
                                {loadingTablesId === connId ? (
                                  <div className="flex items-center gap-2 py-2 text-xs text-muted">
                                    <Loader2 size={12} className="animate-spin" /> Loading tables…
                                  </div>
                                ) : tables.length === 0 ? (
                                  <p className="text-xs text-muted py-1">No tables found in this connection.</p>
                                ) : (
                                  tables.map((t) => {
                                    const tableName = typeof t === "string" ? t : t.name || t.table_name;
                                    const busyKey = `${connId}:${tableName}`;
                                    return (
                                      <div
                                        key={tableName}
                                        className="flex items-center justify-between py-1.5 px-2 rounded-lg hover:bg-elevated"
                                      >
                                        <span className="text-xs font-mono text-header truncate">{tableName}</span>
                                        <button
                                          type="button"
                                          onClick={() => handleAttachDbTable(conn, tableName)}
                                          disabled={attachingId === busyKey}
                                          className="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-header transition-colors disabled:opacity-50"
                                        >
                                          {attachingId === busyKey ? (
                                            <Loader2 size={11} className="animate-spin" />
                                          ) : (
                                            "Import & Add"
                                          )}
                                        </button>
                                      </div>
                                    );
                                  })
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default UploadToProjectModal;
