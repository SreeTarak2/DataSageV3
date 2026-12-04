import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import {
  FolderKanban, Plus, ArrowRight, Trash2, Loader2,
  Database, BookmarkCheck, AlertTriangle, X
} from "lucide-react";
import { toast } from "react-hot-toast";
import useProjectStore from "../../store/projectStore";
import CreateProjectModal from "../../components/features/projects/CreateProjectModal";
import { cn } from "../../lib/utils";
import { useTheme } from "../../store/themeStore";

function ProjectsPage() {
  const navigate = useNavigate();
  const { projects, loading, fetchProjects, deleteProject } = useProjectStore();
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";
  const [showCreate, setShowCreate] = useState(false);
  const [projectToDelete, setProjectToDelete] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  useEffect(() => {
    fetchProjects(true);
  }, [fetchProjects]);

  useEffect(() => {
    if (!projectToDelete) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape" && !deletingId) {
        setProjectToDelete(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [projectToDelete, deletingId]);

  const handleConfirmDelete = async () => {
    if (!projectToDelete || deletingId) return;
    setDeletingId(projectToDelete.id);
    const res = await deleteProject(projectToDelete.id);
    setDeletingId(null);
    if (res.success) {
      setProjectToDelete(null);
    } else {
      toast.error(res.error || "Failed to delete project");
    }
  };

  return (
    <div
      className={cn(
        "h-full flex flex-col overflow-hidden relative",
        "bg-primary"
      )}
    >
      <main className="flex-1 overflow-y-auto px-4 py-10 md:px-8 relative z-10">
        <div className="mx-auto max-w-[1100px] space-y-10">
          <header className="flex flex-col md:flex-row justify-between items-start md:items-end gap-6">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-accent-primary">
                <span
                  className="w-1.5 h-1.5 rounded-full"
                  style={{ backgroundColor: "var(--accent-primary)" }}
                />
                Project Workspaces
              </div>
              <h1
                className={cn(
                  "text-4xl font-semibold tracking-tight leading-none",
                  "text-header"
                )}
              >
                Projects
              </h1>
              <p
                className={cn(
                  "text-sm max-w-xl leading-relaxed",
                  "text-secondary"
                )}
              >
                Create an isolated workspace for each question or dataset. Upload your data, state what you want to find, and explore tailored KPIs, charts, and AI insights.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-header px-5 py-2.5 rounded-xl text-xs font-semibold uppercase tracking-wider flex items-center gap-2 transition-all active:scale-95 whitespace-nowrap"
            >
              <Plus size={16} /> New project
            </button>
          </header>

          {loading && projects.length === 0 ? (
            <div className="flex items-center justify-center py-24">
              <Loader2 size={22} className="animate-spin text-accent-primary" />
            </div>
          ) : projects.length === 0 ? (
            <div
              className={cn(
                "py-20 px-6 text-center space-y-4 border rounded-2xl",
                "bg-surface border-border"
              )}
            >
              <div
                className={cn(
                  "w-14 h-14 rounded-2xl flex items-center justify-center mx-auto border",
                  isDark
                    ? "bg-surface/[0.03] border-[var(--border-hover)] text-secondary"
                    : "bg-primary border-border text-muted"
                )}
              >
                <FolderKanban size={24} />
              </div>
              <div className="space-y-1">
                <p className={cn("font-semibold text-base", "text-header")}>
                  No projects yet
                </p>
                <p className={cn("text-xs max-w-sm mx-auto leading-relaxed", "text-secondary")}>
                  Create your first project workspace, upload a CSV or Excel file, and tell Signal what you want to discover.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreate(true)}
                className="mt-2 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-header transition-colors"
              >
                <Plus size={14} /> Create your first project
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              <AnimatePresence>
                {projects.map((project) => {
                  const hasSources = (project.source_count || 0) > 0;
                  const hasGoal = Boolean(project.problem_statement?.trim());
                  const statusLabel = !hasSources
                    ? "Step 1 · Add data"
                    : !hasGoal
                      ? "Step 2 · Define goal"
                      : "Active";

                  return (
                    <motion.div
                      key={project.id}
                      initial={{ opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      className={cn(
                        "group rounded-2xl border p-5 cursor-pointer transition-all hover:-translate-y-0.5 flex flex-col justify-between",
                        isDark
                          ? "bg-surface border-[var(--border-hover)] hover:border-orange-500/40"
                          : "bg-surface border-border hover:border-orange-500/40 shadow-sm hover:shadow-md"
                      )}
                      onClick={() => navigate(`/app/projects/${project.id}`)}
                    >
                      <div>
                        <div className="flex items-start justify-between mb-3">
                          <div className="flex items-center gap-2">
                            <div
                              className="w-10 h-10 rounded-xl flex items-center justify-center"
                              style={{ backgroundColor: "var(--accent-primary-light)", color: "var(--accent-primary)" }}
                            >
                              <FolderKanban size={18} />
                            </div>
                            <span
                              className={cn(
                                "px-2 py-0.5 rounded-full text-[10px] font-semibold",
                                hasSources && hasGoal
                                  ? "bg-emerald-500/10 text-emerald-500"
                                  : "bg-orange-500/10 text-accent-primary"
                              )}
                            >
                              {statusLabel}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setProjectToDelete(project);
                            }}
                            disabled={deletingId === project.id}
                            className={cn(
                              "p-1.5 rounded-lg opacity-0 group-hover:opacity-100 transition-all",
                              isDark
                                ? "text-muted hover:text-rose-400 hover:bg-rose-500/10"
                                : "text-secondary hover:text-rose-500 hover:bg-rose-50"
                            )}
                            title="Delete project"
                          >
                            {deletingId === project.id ? (
                              <Loader2 size={14} className="animate-spin" />
                            ) : (
                              <Trash2 size={14} />
                            )}
                          </button>
                        </div>

                        <h3
                          className={cn(
                            "text-[15px] font-semibold mb-1.5 truncate",
                            "text-header"
                          )}
                        >
                          {project.name}
                        </h3>
                        <p
                          className={cn(
                            "text-[12.5px] leading-relaxed line-clamp-2 min-h-[38px]",
                            "text-secondary"
                          )}
                        >
                          {hasGoal
                            ? project.problem_statement
                            : !hasSources
                              ? "Ready for Step 1: upload or attach your dataset."
                              : "Data ready — click to state what you want to find."}
                        </p>
                      </div>

                      <div className="mt-4 pt-3 border-t border-border flex items-center justify-between">
                        <div className="flex items-center gap-3 text-[11px] text-secondary">
                          <span className="flex items-center gap-1 tabular-nums">
                            <Database size={11} /> {project.source_count || 0} data
                          </span>
                          <span className="flex items-center gap-1 tabular-nums">
                            <BookmarkCheck size={11} /> {project.cell_count || 0} findings
                          </span>
                        </div>
                        <ArrowRight
                          size={15}
                          className="text-muted group-hover:text-accent-primary transition-transform group-hover:translate-x-0.5"
                        />
                      </div>
                    </motion.div>
                  );
                })}
              </AnimatePresence>
            </div>
          )}
        </div>
      </main>

      {showCreate && (
        <CreateProjectModal
          onClose={() => setShowCreate(false)}
          onCreated={(project) => navigate(`/app/projects/${project.id}`)}
        />
      )}

      <AnimatePresence>
        {projectToDelete && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg-overlay)] backdrop-blur-sm p-4"
            onClick={() => !deletingId && setProjectToDelete(null)}
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-project-title"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 6 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 6 }}
              transition={{ duration: 0.15, ease: [0.16, 1, 0.3, 1] }}
              className="w-full max-w-md rounded-2xl border border-border bg-surface shadow-2xl p-6"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3 mb-4">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-red-500/10 border border-red-500/20 flex items-center justify-center shrink-0 text-[var(--accent-error)]">
                    <AlertTriangle size={18} />
                  </div>
                  <div>
                    <h3 id="delete-project-title" className="text-base font-semibold text-header">
                      Delete project
                    </h3>
                    <p className="text-xs text-secondary mt-0.5">
                      This action cannot be undone.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => !deletingId && setProjectToDelete(null)}
                  disabled={Boolean(deletingId)}
                  className="p-1.5 rounded-lg text-muted hover:text-header hover:bg-[var(--bg-secondary)] transition-colors disabled:opacity-40"
                  aria-label="Close modal"
                >
                  <X size={16} />
                </button>
              </div>

              <p className="text-[13px] text-primary leading-relaxed">
                Are you sure you want to delete{" "}
                <span className="font-semibold text-header">&ldquo;{projectToDelete.name}&rdquo;</span>?
              </p>

              <div className="mt-4 rounded-xl bg-primary border border-border p-3.5 text-xs space-y-2">
                <div className="flex items-center justify-between text-secondary">
                  <span className="flex items-center gap-1.5">
                    <BookmarkCheck size={13} className="text-[var(--accent-error)]" />
                    Saved findings &amp; workspace rules
                  </span>
                  <span className="font-semibold text-header tabular-nums">
                    {projectToDelete.cell_count || 0} removed
                  </span>
                </div>
                <div className="flex items-center justify-between text-secondary">
                  <span className="flex items-center gap-1.5">
                    <Database size={13} className="text-muted" />
                    Attached data sources
                  </span>
                  <span className="font-medium text-secondary tabular-nums">
                    {projectToDelete.source_count || 0} unlinked (kept in Assets)
                  </span>
                </div>
              </div>

              <div className="mt-6 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setProjectToDelete(null)}
                  disabled={Boolean(deletingId)}
                  className="px-4 py-2 rounded-lg text-xs font-medium text-secondary hover:text-header hover:bg-[var(--bg-secondary)] border border-border transition-colors disabled:opacity-40"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDelete}
                  disabled={Boolean(deletingId)}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-red-600 hover:bg-red-700 text-header transition-colors flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {deletingId === projectToDelete.id ? (
                    <>
                      <Loader2 size={13} className="animate-spin" /> Deleting…
                    </>
                  ) : (
                    <>
                      <Trash2 size={13} /> Delete project
                    </>
                  )}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default ProjectsPage;
