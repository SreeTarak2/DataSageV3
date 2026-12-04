import React, { useState } from "react";
import { X, Loader2, ArrowRight, FolderKanban } from "lucide-react";
import useProjectStore from "../../../store/projectStore";

/* ═══════════════════════════════════════════════════════════════
   CreateProjectModal — Clean SaaS "New project" entry point.
   Step 0: Give the project workspace a name, then jump straight
   into Step 1 (Upload / Add Data) -> Step 2 (What to Find).
   ═══════════════════════════════════════════════════════════════ */
const CreateProjectModal = ({ onClose, onCreated }) => {
  const { createProject } = useProjectStore();
  const [name, setName] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e?.preventDefault?.();
    if (!name.trim() || submitting) return;
    setSubmitting(true);
    const res = await createProject(name.trim(), "");
    setSubmitting(false);
    if (res.success) {
      onCreated?.(res.project);
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg-overlay)] backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-2xl border border-border bg-surface shadow-2xl p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-2.5">
            <div
              className="w-8 h-8 rounded-lg flex items-center justify-center"
              style={{ backgroundColor: "var(--accent-primary-light)", color: "var(--accent-primary)" }}
            >
              <FolderKanban size={16} />
            </div>
            <h3 className="text-base font-semibold text-header">Create project workspace</h3>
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

        <div className="space-y-4">
          <div>
            <label className="text-xs font-semibold text-header mb-1.5 block">
              Project name
            </label>
            <input
              autoFocus
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder='e.g. "Q3 Churn Analysis" or "Blinkit Sales"'
              className="w-full px-3.5 py-2.5 rounded-xl bg-primary border border-border text-sm text-header placeholder:text-muted focus:outline-none"
            />
          </div>

          <div className="rounded-xl bg-primary border border-border p-3 text-xs text-secondary space-y-1">
            <p className="font-semibold text-header">How project workspaces work:</p>
            <p>1. Upload your dataset (or select an existing source)</p>
            <p>2. Tell Signal what you want to find, and get tailored KPIs, charts &amp; AI answers</p>
          </div>
        </div>

        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-xs font-medium text-secondary hover:bg-elevated border border-border transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!name.trim() || submitting}
            className="px-5 py-2 rounded-lg text-xs font-semibold bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-header transition-colors flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {submitting ? <Loader2 size={13} className="animate-spin" /> : null}
            Continue <ArrowRight size={13} />
          </button>
        </div>
      </form>
    </div>
  );
};

export default CreateProjectModal;
