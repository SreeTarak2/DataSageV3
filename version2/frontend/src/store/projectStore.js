import { create } from "zustand";
import { datasetAPI, projectAPI } from "../services/api";
import useDatasetStore from "./datasetStore";
import { toast } from "react-hot-toast";

let projectsFetchPromise = null;
let projectsFetchGeneration = 0;

const extractSourceDatasetId = (source) =>
  source?.ref?.dataset_id || source?.sync?.dataset_id || null;

const resolveAndSyncDataset = async (datasetId) => {
  if (!datasetId) return null;
  const dsStore = useDatasetStore.getState();
  let matched = (dsStore.datasets || []).find(
    (d) => String(d.id || d._id || d.dataset_id) === String(datasetId)
  );
  if (!matched) {
    try {
      const res = await datasetAPI.getDataset(datasetId);
      if (res?.data) {
        matched = res.data;
        useDatasetStore.setState((s) => ({
          datasets: [
            matched,
            ...(s.datasets || []).filter(
              (d) => String(d.id || d._id) !== String(matched.id || matched._id)
            ),
          ],
        }));
      }
    } catch {
      // Dataset may still be initializing or deleted — fail gracefully
    }
  }
  if (matched) {
    dsStore.setSelectedDataset(matched);
  }
  return matched || null;
};

/**
 * Project Store — the analysis container (one problem / one journey).
 *
 * Server-backed. Synchronizes the open project's active data source with
 * datasetStore.selectedDataset so Dashboard, SideChatPanel, Processing, and
 * SQL Editor automatically operate on the project's data.
 */
const useProjectStore = create((set, get) => ({
  // ── State ──
  projects: [],
  current: null,           // Project
  sources: [],             // ProjectSource[]
  cells: [],               // ProjectCell[] (ordered)
  activeDatasetId: null,   // Currently selected dataset_id inside the open project
  loading: false,
  loadingProject: false,
  error: null,
  nextQuestion: null,      // { question, rationale, component, priority, confidence }
  decomposition: [],
  journeyLoading: false,

  // ── Active dataset switcher (within open project) ──
  setActiveDataset: async (datasetId) => {
    set({ activeDatasetId: datasetId || null });
    if (datasetId) {
      await resolveAndSyncDataset(datasetId);
    }
  },

  // ── Project CRUD ──
  fetchProjects: async (force = false) => {
    const { projects } = get();
    if (projects.length > 0 && !force) return projects;
    if (projectsFetchPromise) return projectsFetchPromise;
    const requestGeneration = projectsFetchGeneration;
    set({ loading: true, error: null });
    const request = (async () => {
      try {
        const res = await projectAPI.list();
        const list = res.data || [];
        if (requestGeneration === projectsFetchGeneration) {
          set({ projects: list, loading: false });
        }
        return list;
      } catch (err) {
        const msg = err.response?.data?.detail || "Failed to load projects";
        if (requestGeneration === projectsFetchGeneration) {
          set({ loading: false, error: msg });
        }
        return [];
      }
    })();
    projectsFetchPromise = request;
    try {
      return await request;
    } finally {
      if (projectsFetchPromise === request) projectsFetchPromise = null;
    }
  },

  createProject: async (name, problemStatement = "") => {
    try {
      const res = await projectAPI.create({
        name,
        problem_statement: problemStatement,
      });
      const project = res.data;
      set((s) => ({
        projects: [project, ...s.projects.filter((p) => p.id !== project.id)],
        current: project,
        sources: [],
        cells: [],
        activeDatasetId: null,
        nextQuestion: null,
        decomposition: [],
      }));
      toast.success(`Project "${name}" created`);
      return { success: true, project };
    } catch (err) {
      const msg = err.response?.data?.detail || "Failed to create project";
      toast.error(msg);
      return { success: false, error: msg };
    }
  },

  openProject: async (projectId) => {
    const prev = get().current;
    const isSameProject = prev?.id === projectId;
    set({
      loadingProject: true,
      error: null,
      ...(isSameProject ? {} : { current: null, sources: [], cells: [], nextQuestion: null, decomposition: [] }),
    });
    try {
      const dsStore = useDatasetStore.getState();
      const [res, loadedSources] = await Promise.all([
        projectAPI.get(projectId),
        get().fetchSources(projectId),
        get().fetchCells(projectId),
        dsStore.datasets.length === 0 ? dsStore.fetchDatasets() : Promise.resolve(dsStore.datasets),
      ]);
      const project = res.data;

      const dataSources = (loadedSources || []).filter((s) => s.kind === "data");
      const currentActiveId = get().activeDatasetId;
      const validExisting = dataSources.some(
        (s) => String(extractSourceDatasetId(s)) === String(currentActiveId)
      );
      const nextActiveDatasetId = validExisting
        ? currentActiveId
        : extractSourceDatasetId(dataSources[0]) || null;

      set({
        current: project,
        activeDatasetId: nextActiveDatasetId,
        loadingProject: false,
      });

      if (nextActiveDatasetId) {
        await resolveAndSyncDataset(nextActiveDatasetId);
      }

      return { success: true, project };
    } catch (err) {
      const msg = err.response?.data?.detail || "Failed to open project";
      set({ loadingProject: false, error: msg });
      toast.error(msg);
      return { success: false, error: msg };
    }
  },

  updateProject: async (projectId, patch) => {
    try {
      const res = await projectAPI.update(projectId, patch);
      const updated = res.data;
      set((s) => ({
        current: s.current && s.current.id === projectId ? updated : s.current,
        projects: s.projects.map((p) => (p.id === projectId ? { ...p, ...updated } : p)),
      }));
      return { success: true, project: updated };
    } catch (err) {
      const msg = err.response?.data?.detail || "Failed to update project";
      toast.error(msg);
      return { success: false, error: msg };
    }
  },

  deleteProject: async (projectId) => {
    try {
      await projectAPI.remove(projectId);
      set((s) => ({
        projects: s.projects.filter((p) => p.id !== projectId),
        current: s.current && s.current.id === projectId ? null : s.current,
        ...(s.current && s.current.id === projectId
          ? { sources: [], cells: [], activeDatasetId: null, nextQuestion: null }
          : {}),
      }));
      toast.success("Project deleted");
      return { success: true };
    } catch (err) {
      const msg = err.response?.data?.detail || "Failed to delete project";
      toast.error(msg);
      return { success: false, error: msg };
    }
  },

  // ── Sources ──
  fetchSources: async (projectId) => {
    try {
      const res = await projectAPI.listSources(projectId);
      const list = res.data || [];
      set((s) => ({
        sources: list,
        current: s.current?.id === projectId ? { ...s.current, source_count: list.length } : s.current,
        projects: s.projects.map((p) =>
          p.id === projectId ? { ...p, source_count: list.length } : p
        ),
      }));
      return list;
    } catch (err) {
      const msg = err.response?.data?.detail || "Failed to load sources";
      toast.error(msg);
      return [];
    }
  },

  bindSource: async (projectId, payload) => {
    try {
      // Prevent duplicate dataset attachments in the same project
      const incomingDatasetId = payload?.ref?.dataset_id;
      if (incomingDatasetId) {
        const already = get().sources.find(
          (s) => s.kind === "data" && String(extractSourceDatasetId(s)) === String(incomingDatasetId)
        );
        if (already) {
          await get().setActiveDataset(incomingDatasetId);
          toast.success("Dataset is already in this project");
          return { success: true, source: already, duplicate: true };
        }
      }

      const res = await projectAPI.bindSource(projectId, payload);
      let newSource = res.data;

      set((s) => {
        const nextSources = [...s.sources, newSource];
        return {
          sources: nextSources,
          current:
            s.current?.id === projectId
              ? { ...s.current, source_count: nextSources.length }
              : s.current,
          projects: s.projects.map((p) =>
            p.id === projectId ? { ...p, source_count: nextSources.length } : p
          ),
        };
      });

      // If this is a database / SaaS connection without a dataset_id yet, run sync immediately
      if (
        payload.kind === "data" &&
        !extractSourceDatasetId(newSource) &&
        (payload.ref?.connection_type === "database" || payload.ref?.connection_type === "dlt")
      ) {
        const syncRes = await get().syncSource(projectId, newSource.id);
        if (syncRes.success && syncRes.source) {
          newSource = syncRes.source;
        }
      }

      const dsId = extractSourceDatasetId(newSource);
      if (dsId) {
        set({ activeDatasetId: dsId });
        await resolveAndSyncDataset(dsId);
      }

      toast.success("Data added to project");
      return { success: true, source: newSource };
    } catch (err) {
      const msg = err.response?.data?.detail || "Failed to add data source";
      toast.error(msg);
      return { success: false, error: msg };
    }
  },

  syncSource: async (projectId, sourceId) => {
    try {
      const res = await projectAPI.syncSource(projectId, sourceId);
      const synced = res.data;
      set((s) => ({
        sources: s.sources.map((src) =>
          src.id === sourceId ? { ...src, sync: synced.sync } : src
        ),
      }));
      const dsId = extractSourceDatasetId(synced);
      if (dsId) {
        await useDatasetStore.getState().fetchDatasets(true);
        if (!get().activeDatasetId || String(get().activeDatasetId) === String(dsId)) {
          set({ activeDatasetId: dsId });
          await resolveAndSyncDataset(dsId);
        }
      }
      toast.success("Data synced");
      return { success: true, source: synced };
    } catch (err) {
      const msg = err.response?.data?.detail || "Sync failed";
      toast.error(msg);
      return { success: false, error: msg };
    }
  },

  /**
   * Upload a file directly into the project and bind it in one seamless step.
   */
  uploadToProject: async (projectId, file, name = "", onProgress = null) => {
    try {
      const formData = new FormData();
      formData.append("file", file);
      if (name) formData.append("name", name);

      const res = await datasetAPI.uploadDataset(formData, onProgress);
      const data = res.data || {};

      let datasetId = data.dataset_id;
      let isDup = false;

      if (data.is_duplicate) {
        isDup = true;
        datasetId =
          data.existing_dataset?.id ||
          data.existing_dataset?._id ||
          data.existing_dataset?.dataset_id;
        if (!datasetId) {
          throw new Error("File was already uploaded, but no dataset ID was returned");
        }
      }

      if (!datasetId) throw new Error("Upload did not return a dataset ID");

      // Check if already attached to this project
      const existingBound = get().sources.find(
        (s) => s.kind === "data" && String(extractSourceDatasetId(s)) === String(datasetId)
      );

      let boundSource = existingBound;
      if (!boundSource) {
        const bindRes = await projectAPI.bindSource(projectId, {
          kind: "data",
          ref: { connection_type: "file", dataset_id: datasetId },
        });
        boundSource = bindRes.data;
        set((s) => {
          const nextSources = [...s.sources, boundSource];
          return {
            sources: nextSources,
            activeDatasetId: datasetId,
            current:
              s.current?.id === projectId
                ? { ...s.current, source_count: nextSources.length }
                : s.current,
            projects: s.projects.map((p) =>
              p.id === projectId ? { ...p, source_count: nextSources.length } : p
            ),
          };
        });
      } else {
        set({ activeDatasetId: datasetId });
      }

      // Sync datasetStore so real filename, metadata, and processing state are live
      await useDatasetStore.getState().fetchDatasets(true);
      const dsObj = await resolveAndSyncDataset(datasetId);

      toast.success(
        isDup ? "Existing dataset attached to project" : "File uploaded to project"
      );
      return { success: true, source: boundSource, datasetId, dataset: dsObj, duplicate: isDup };
    } catch (err) {
      // Handle 409/400 duplicate payload from backend if returned via error response
      const errData = err.response?.data;
      if (errData?.is_duplicate && errData?.existing_dataset) {
        const existingId =
          errData.existing_dataset.id ||
          errData.existing_dataset._id ||
          errData.existing_dataset.dataset_id;
        if (existingId) {
          return get().bindSource(projectId, {
            kind: "data",
            ref: { connection_type: "file", dataset_id: existingId },
          });
        }
      }
      const msg = errData?.detail || err.message || "Upload failed";
      toast.error(msg);
      return { success: false, error: msg };
    }
  },

  // ── Cells (saved findings & investigation steps) ──
  fetchCells: async (projectId) => {
    try {
      const res = await projectAPI.listCells(projectId);
      const list = res.data || [];
      set((s) => ({
        cells: list,
        current: s.current?.id === projectId ? { ...s.current, cell_count: list.length } : s.current,
        projects: s.projects.map((p) =>
          p.id === projectId ? { ...p, cell_count: list.length } : p
        ),
      }));
      return list;
    } catch (err) {
      const msg = err.response?.data?.detail || "Failed to load findings";
      toast.error(msg);
      return [];
    }
  },

  addCell: async (projectId, payload) => {
    try {
      const res = await projectAPI.addCell(projectId, payload);
      set((s) => {
        const nextCells = [...s.cells, res.data];
        return {
          cells: nextCells,
          current:
            s.current?.id === projectId
              ? { ...s.current, cell_count: nextCells.length }
              : s.current,
          projects: s.projects.map((p) =>
            p.id === projectId ? { ...p, cell_count: nextCells.length } : p
          ),
        };
      });
      return { success: true, cell: res.data };
    } catch (err) {
      const msg = err.response?.data?.detail || "Failed to save finding";
      toast.error(msg);
      return { success: false, error: msg };
    }
  },

  updateCell: async (projectId, cellId, patch) => {
    try {
      const res = await projectAPI.updateCell(projectId, cellId, patch);
      set((s) => ({
        cells: s.cells.map((c) => (c.id === cellId ? res.data : c)),
      }));
      return { success: true, cell: res.data };
    } catch (err) {
      const msg = err.response?.data?.detail || "Failed to update finding";
      toast.error(msg);
      return { success: false, error: msg };
    }
  },

  // ── Journey — next pivotal question ──
  fetchNextQuestion: async (projectId, problemStatement = null) => {
    set({ journeyLoading: true });
    try {
      const res = await projectAPI.nextQuestion(projectId, problemStatement);
      set({
        nextQuestion: res.data?.next_question || null,
        decomposition: res.data?.decomposition || [],
        journeyLoading: false,
      });
      return { success: true, data: res.data };
    } catch (err) {
      const msg = err.response?.data?.detail || "Could not derive next question";
      set({ nextQuestion: null, journeyLoading: false });
      return { success: false, error: msg };
    }
  },

  // ── Context rules ──
  addContextRule: async (projectId, ruleText) => {
    try {
      const res = await projectAPI.addContextRule(projectId, ruleText);
      await get().fetchSources(projectId);
      toast.success("Business rule saved — AI will honor this in future answers");
      return { success: true, beliefId: res.data?.belief_id };
    } catch (err) {
      const msg = err.response?.data?.detail || "Failed to add rule";
      toast.error(msg);
      return { success: false, error: msg };
    }
  },

  reset: () => {
    projectsFetchGeneration += 1;
    projectsFetchPromise = null;
    set({
      projects: [],
      current: null,
      sources: [],
      cells: [],
      activeDatasetId: null,
      loading: false,
      loadingProject: false,
      error: null,
      nextQuestion: null,
      decomposition: [],
      journeyLoading: false,
    });
  },
}));

export default useProjectStore;
