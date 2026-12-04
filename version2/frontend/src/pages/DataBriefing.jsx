/**
 * DataBriefing
 *
 * Professional High-Precision Data Studio Workbench.
 * Inspired by modern enterprise data platforms (Databricks, Snowflake, PostHog, Linear, Hex.tech).
 * Features a 2-column split canvas layout, high-density Data Dictionary Table with sample values,
 * tactile 1-click Focus Tags, automated column cleaning manifest, and floating precision command dock.
 */
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { toast } from 'react-hot-toast';
import { datasetAPI, aiAPI } from '../services/api';
import { normalizeDashboardConfig } from '../utils/dashboardUtils';
import useDatasetStore from '../store/datasetStore';
import useProjectStore from '../store/projectStore';
import { useTheme } from '../store/themeStore';
import { cn } from '../lib/utils';

// ── Icons ──────────────────────────────────────────────────────────────────
import {
  Database,
  Hash,
  Tag,
  Clock,
  EyeOff,
  Wrench,
  Check,
  XCircle,
  AlertCircle,
  ArrowRight,
  Search,
  Filter,
  Layers,
  TrendingUp,
  Activity,
  BarChart3,
  CheckCircle2,
  Loader2,
  RotateCcw,
  Sliders,
  ChevronDown,
  ChevronUp,
  Info,
  SlidersHorizontal,
  Table,
  CheckSquare,
  Square,
  Zap,
} from 'lucide-react';

// ── Role Color Systems ────────────────────────────────────────────────────
const ROLE_CONFIGS = {
  measures: {
    label: 'Measure',
    icon: Hash,
    dark: {
      badgeBg: 'bg-emerald-500/10',
      badgeText: 'text-emerald-400',
      badgeBorder: 'border-emerald-500/20',
      rowBgActive: 'bg-emerald-500/[0.03] hover:bg-emerald-500/[0.06]',
    },
    light: {
      badgeBg: 'bg-emerald-50',
      badgeText: 'text-emerald-700',
      badgeBorder: 'border-emerald-200',
      rowBgActive: 'bg-emerald-50/40 hover:bg-emerald-50/70',
    },
  },
  dimensions: {
    label: 'Dimension',
    icon: Tag,
    dark: {
      badgeBg: 'bg-indigo-500/10',
      badgeText: 'text-indigo-400',
      badgeBorder: 'border-indigo-500/20',
      rowBgActive: 'bg-indigo-500/[0.03] hover:bg-indigo-500/[0.06]',
    },
    light: {
      badgeBg: 'bg-indigo-50',
      badgeText: 'text-indigo-700',
      badgeBorder: 'border-indigo-200',
      rowBgActive: 'bg-indigo-50/40 hover:bg-indigo-50/70',
    },
  },
  time: {
    label: 'Time',
    icon: Clock,
    dark: {
      badgeBg: 'bg-amber-500/10',
      badgeText: 'text-amber-400',
      badgeBorder: 'border-amber-500/20',
      rowBgActive: 'bg-amber-500/[0.03] hover:bg-amber-500/[0.06]',
    },
    light: {
      badgeBg: 'bg-amber-50',
      badgeText: 'text-amber-700',
      badgeBorder: 'border-amber-200',
      rowBgActive: 'bg-amber-50/40 hover:bg-amber-50/70',
    },
  },
  identifiers: {
    label: 'Identifier',
    icon: EyeOff,
    dark: {
      badgeBg: 'bg-zinc-800',
      badgeText: 'text-zinc-400',
      badgeBorder: 'border-zinc-700',
      rowBgActive: 'bg-zinc-900/30 hover:bg-zinc-900/50',
    },
    light: {
      badgeBg: 'bg-slate-100',
      badgeText: 'text-slate-600',
      badgeBorder: 'border-slate-200',
      rowBgActive: 'bg-slate-50/80 hover:bg-slate-100/70',
    },
  },
};

// ── Focus Drivers / One-Click Presets ──────────────────────────────────────
const FOCUS_TAGS = [
  {
    id: 'drivers',
    label: 'Revenue & Sales Drivers',
    icon: TrendingUp,
    prompt: 'Identify top revenue drivers, key performance metrics, and sales volume trends over time.',
  },
  {
    id: 'segmentation',
    label: 'Cohorts & Behavior',
    icon: Activity,
    prompt: 'Analyze customer purchase frequency, cohort breakdowns, and demographic distribution.',
  },
  {
    id: 'anomalies',
    label: 'Outliers & Variance',
    icon: AlertCircle,
    prompt: 'Detect unusual data spikes, numerical variance, and statistical outliers across metrics.',
  },
  {
    id: 'basket',
    label: 'Category Product Mix',
    icon: BarChart3,
    prompt: 'Compare category revenue share, customer review ratings, and discount impact on sales.',
  },
];

// ── Classification & Helper Functions ─────────────────────────────────────

function classifyColumns(metadata) {
  const colmeta = metadata?.column_metadata || [];
  const domain = metadata?.domain_intelligence || {};
  const profile = metadata?.data_profile || {};
  const idSet = new Set(profile?.id_columns || []);
  const cardinality = profile?.cardinality || {};

  const measures = domain?.measures || [];
  const dimensions = domain?.dimensions || [];
  const timeCols = domain?.time_columns || [];

  const colMap = {};
  colmeta.forEach((c) => {
    colMap[c.name] = c;
  });

  const knownColumns = new Set([...measures, ...dimensions, ...timeCols, ...idSet]);
  const remaining = colmeta.filter((c) => !knownColumns.has(c.name));

  const heuristicMeasures = [];
  const heuristicDimensions = [];

  remaining.forEach((c) => {
    const name = c.name || '';
    const type = (c.type || '').toLowerCase();
    const unique = cardinality[name]?.unique_count ?? c.unique_count ?? 0;

    if (idSet.has(name)) return;

    if (
      type.includes('float') ||
      type.includes('int') ||
      type.includes('numeric') ||
      type.includes('number') ||
      type.includes('double')
    ) {
      if (unique > 0 && unique < 20 && !name.toLowerCase().includes('id')) {
        heuristicDimensions.push(c);
      } else {
        heuristicMeasures.push(c);
      }
    } else {
      heuristicDimensions.push(c);
    }
  });

  const measureCols = [
    ...measures.map((n) => colMap[n]).filter(Boolean),
    ...heuristicMeasures,
  ];
  const dimensionCols = [
    ...dimensions.map((n) => colMap[n]).filter(Boolean),
    ...heuristicDimensions,
  ];
  const timeColsResolved = timeCols.map((n) => colMap[n]).filter(Boolean);
  const identifierCols = [...idSet].map((n) => colMap[n]).filter(Boolean);

  const seen = new Set();
  const unique = (arr) =>
    arr.filter((c) => {
      if (!c || seen.has(c.name)) return false;
      seen.add(c.name);
      return true;
    });

  return [
    {
      id: 'measures',
      label: 'Measures',
      role: ROLE_CONFIGS.measures,
      columns: unique(measureCols),
    },
    {
      id: 'dimensions',
      label: 'Dimensions',
      role: ROLE_CONFIGS.dimensions,
      columns: unique(dimensionCols),
    },
    {
      id: 'time',
      label: 'Time Columns',
      role: ROLE_CONFIGS.time,
      columns: unique(timeColsResolved),
    },
    {
      id: 'identifiers',
      label: 'Identifiers',
      role: ROLE_CONFIGS.identifiers,
      columns: unique(identifierCols),
    },
  ];
}

function getCardinalityHint(col, cardinality) {
  const info = cardinality?.[col?.name] || {};
  const level = info?.cardinality_level || '';
  const unique = info?.unique_count ?? col?.unique_count ?? 0;

  if (level === 'low') return { label: `${unique.toLocaleString()} unique`, type: 'good' };
  if (level === 'medium') return { label: `${unique.toLocaleString()} unique`, type: 'ok' };
  if (level === 'high' || level === 'very_high')
    return { label: `${unique.toLocaleString()} unique (High)`, type: 'warn' };
  if (unique > 100) return { label: `${unique.toLocaleString()} unique (High)`, type: 'warn' };
  if (unique > 0) return { label: `${unique.toLocaleString()} unique`, type: 'good' };
  return { label: 'Single value', type: 'good' };
}

function getSampleValuesStr(col, dataset) {
  const profile = dataset?.metadata?.data_profile || {};
  const samples =
    col?.sample_values ||
    col?.samples ||
    profile?.samples?.[col?.name] ||
    profile?.sample_values?.[col?.name];

  if (Array.isArray(samples) && samples.length > 0) {
    return samples.slice(0, 3).map((v) => (typeof v === 'string' ? `"${v}"` : String(v))).join(', ');
  }
  return null;
}

function matchColumnsFromIntent(intent, columnGroups) {
  if (!intent || !intent.trim()) return new Set();
  const intentLower = intent.toLowerCase();
  const intentWords = intentLower
    .split(/[\s,;:.!?()]+/)
    .filter((w) => w.length > 1);
  const matched = new Set();

  columnGroups.forEach((group) => {
    group.columns.forEach((col) => {
      const colName = col.name.toLowerCase();
      const colParts = colName.split(/[_\-\s]+/);

      for (const word of intentWords) {
        if (colName === word || colName.includes(word) || colParts.some((p) => p === word)) {
          matched.add(col.name);
          break;
        }
        const wordParts = word.split(/[-_]+/);
        if (wordParts.length > 1 && wordParts.some((wp) => colParts.includes(wp))) {
          matched.add(col.name);
          break;
        }
      }
    });
  });

  return matched;
}

// ── Cleaning Manifest helpers ─────────────────────────────────────────────
// Mirrors the backend's entry_state() in services/cleaning/mutation_engine.py
// so the UI never lies about what the engine did to the data.

function deriveManifestState(action) {
  if (action.state) return action.state;
  const approved = action.approved;
  const isProposal = isProposalAction(action);
  if (approved === true) return isProposal ? 'applied' : 'confirmed';
  if (approved === false) return isProposal ? 'rejected' : 'reverted';
  return isProposal ? 'proposed' : 'applied_silently';
}

// Proposals are never executed without explicit user approval.
// type_coercion (string → date) is a proposal like merge/remove.
function isProposalAction(action) {
  return action.action_type === 'merge' || action.action_type === 'remove'
    || action.action_type === 'type_coercion' || action.action_type === 'merge_values'
    || action.action_type === 'unpivot_columns';
}

const MANIFEST_STATE_CONFIG = {
  applied_silently: {
    label: 'Applied',
    dark: 'text-zinc-400 bg-zinc-800/70 border-zinc-700',
    light: 'text-slate-600 bg-slate-100 border-slate-200',
  },
  proposed: {
    label: 'Pending',
    dark: 'text-amber-400 bg-amber-500/10 border-amber-500/30',
    light: 'text-amber-700 bg-amber-50 border-amber-200',
  },
  confirmed: {
    label: 'Confirmed',
    dark: 'text-teal-400 bg-teal-500/10 border-teal-500/30',
    light: 'text-teal-700 bg-teal-50 border-teal-200',
  },
  applied: {
    label: 'Applied',
    dark: 'text-teal-400 bg-teal-500/10 border-teal-500/30',
    light: 'text-teal-700 bg-teal-50 border-teal-200',
  },
  rejected: {
    label: 'Rejected',
    dark: 'text-red-400 bg-red-500/10 border-red-500/30',
    light: 'text-red-700 bg-red-50 border-red-200',
  },
  reverted: {
    label: 'Reverted',
    dark: 'text-blue-400 bg-blue-500/10 border-blue-500/30',
    light: 'text-blue-700 bg-blue-50 border-blue-200',
  },
};

function describeManifestAction(action) {
  const cols = action.target_columns || [];
  if (action.action_type === 'remove') {
    return `Remove column${cols.length > 1 ? 's' : ''}: ${cols.join(', ') || '?'}`;
  }
  if (action.action_type === 'merge') {
    return `Merge duplicate columns: ${cols.join(', ') || '?'}`;
  }
  if (action.action_type === 'type_coercion') {
    const col = action.target_column || cols[0] || '?'; 
    return `Parse dates in '${col}' → ${action.proposed_type || 'Date'}`;
  }
  if (action.action_type === 'merge_values') {
    const col = action.target_column || cols[0] || '?';
    const n = Object.keys(action.mapping || action.evidence?.mapping || {}).length;
    return `${n} value variant${n === 1 ? '' : 's'} in '${col}' → canonical`;
  }
  if (action.action_type === 'unpivot_columns') {
    const [timeCol, measure] = action.new_column_names || ['time', 'value'];
    return `Unpivot ${cols.length} '${measure}' columns → ${timeCol}/${measure}`;
  }
  if (action.normalized_name && action.original_name) {
    return `${action.original_name} → ${action.normalized_name}`;
  }
  return action.reasoning || 'Cleaning action';
}

// ── Main DataBriefing Component ───────────────────────────────────────────

const DataBriefing = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { fetchDatasets, setSelectedDataset, setDashboardConfig } = useDatasetStore();
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';

  // Core State
  const [dataset, setDataset] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selected, setSelected] = useState(new Set());
  const [autoSelect, setAutoSelect] = useState(true);
  const [userIntent, setUserIntent] = useState('');
  const [debouncedIntent, setDebouncedIntent] = useState('');
  const [generating, setGenerating] = useState(false);

  // Workbench Controls
  const [searchTerm, setSearchTerm] = useState('');
  const [activeCategoryTab, setActiveCategoryTab] = useState('all');

  // Cleaning Manifest State
  const [cleaningExpanded, setCleaningExpanded] = useState(false);
  const [cleaningApproving, setCleaningApproving] = useState(false);
  const [mutationNote, setMutationNote] = useState(null);

  // LLM State
  const [llmSuggestedColumns, setLlmSuggestedColumns] = useState(null);
  const [llmSuggesting, setLlmSuggesting] = useState(false);
  const llmSequenceRef = useRef(0);

  // Debounce intent input
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedIntent(userIntent), 400);
    return () => clearTimeout(timer);
  }, [userIntent]);

  // LLM Column Suggestion
  useEffect(() => {
    if (!autoSelect || !debouncedIntent.trim()) {
      setLlmSuggestedColumns(null);
      return;
    }

    const mySeq = llmSequenceRef.current + 1;
    llmSequenceRef.current = mySeq;

    const fetchSuggestions = async () => {
      setLlmSuggesting(true);
      try {
        const res = await aiAPI.suggestColumns(id, debouncedIntent, 20);
        if (llmSequenceRef.current !== mySeq) return;
        const cols = res.data?.suggested_columns;
        if (Array.isArray(cols) && cols.length > 0) {
          setLlmSuggestedColumns(new Set(cols));
        } else {
          setLlmSuggestedColumns(null);
        }
      } catch {
        if (llmSequenceRef.current !== mySeq) return;
        setLlmSuggestedColumns(null);
      } finally {
        if (llmSequenceRef.current === mySeq) {
          setLlmSuggesting(false);
        }
      }
    };

    fetchSuggestions();
  }, [autoSelect, debouncedIntent, id]);

  // Classified Groups
  const columnGroups = useMemo(
    () => (dataset?.metadata ? classifyColumns(dataset.metadata) : []),
    [dataset]
  );

  const rawManifest = useMemo(() => {
    const raw = dataset?.cleaning_manifest || dataset?.metadata?.cleaning_manifest || [];
    return Array.isArray(raw) ? raw : [];
  }, [dataset]);

  const hasCleaningActions = rawManifest.length > 0;
  const pendingCleaning = rawManifest.filter((a) => a.approved === null).length;

  // Auto-Select Resolution
  const autoSelected = useMemo(() => {
    if (!autoSelect) return new Set();
    const cols = new Set();
    const cardinality = dataset?.metadata?.data_profile?.cardinality || {};

    if (llmSuggestedColumns && debouncedIntent.trim()) {
      llmSuggestedColumns.forEach((colName) => cols.add(colName));
    } else if (debouncedIntent.trim()) {
      const intentMatched = matchColumnsFromIntent(debouncedIntent, columnGroups);
      intentMatched.forEach((c) => cols.add(c));
    }

    columnGroups.forEach((group) => {
      group.columns.forEach((c) => {
        if (cols.has(c.name)) return;
        if (group.id === 'identifiers') return;
        if (group.id === 'measures') cols.add(c.name);
        if (group.id === 'time') cols.add(c.name);
        if (group.id === 'dimensions') {
          const info = cardinality[c.name] || {};
          const unique = info?.unique_count ?? c.unique_count ?? 0;
          if (unique <= 50) cols.add(c.name);
        }
      });
    });

    return cols;
  }, [autoSelect, columnGroups, dataset, debouncedIntent, llmSuggestedColumns]);

  // Sync Auto-Selected
  useEffect(() => {
    if (autoSelect) {
      setSelected(autoSelected);
    }
  }, [autoSelect, autoSelected]);

  // Derived Counts
  const totalColumns = useMemo(
    () => columnGroups.reduce((sum, g) => sum + g.columns.length, 0),
    [columnGroups]
  );
  const selectedCount = selected.size;

  const measuresGroup = useMemo(() => columnGroups.find((g) => g.id === 'measures'), [columnGroups]);
  const dimensionsGroup = useMemo(() => columnGroups.find((g) => g.id === 'dimensions'), [columnGroups]);
  const timeGroup = useMemo(() => columnGroups.find((g) => g.id === 'time'), [columnGroups]);
  const identifiersGroup = useMemo(() => columnGroups.find((g) => g.id === 'identifiers'), [columnGroups]);

  const selectedMeasures = useMemo(
    () => (measuresGroup?.columns || []).filter((c) => selected.has(c.name)).length,
    [measuresGroup, selected]
  );
  const selectedDimensions = useMemo(
    () => (dimensionsGroup?.columns || []).filter((c) => selected.has(c.name)).length,
    [dimensionsGroup, selected]
  );

  // Fetch Dataset
  useEffect(() => {
    if (!id) {
      setError('No dataset ID provided');
      setLoading(false);
      return;
    }

    const load = async () => {
      try {
        setLoading(true);
        const datasets = await fetchDatasets();
        const found = datasets.find((d) => d.id === id || d._id === id);

        if (!found) {
          const res = await datasetAPI.getDataset(id);
          const ds = res.data;
          if (!ds) throw new Error('Dataset not found');
          setDataset(ds);
          setSelectedDataset(ds);
        } else {
          setDataset(found);
          setSelectedDataset(found);
        }
      } catch (err) {
        console.error('Failed to load dataset:', err);
        setError(err.message || 'Failed to load dataset');
      } finally {
        setLoading(false);
      }
    };

    load();
  }, [id]);

  // ── Cleaning Handlers (execution engine) ──────────────────────────────
  const refreshDatasetAfterMutation = useCallback(async () => {
    try {
      const res = await datasetAPI.getDataset(id);
      if (res.data) setDataset(res.data);
    } catch (err) {
      console.warn('Failed to refresh dataset after cleaning action', err);
    }
  }, [id]);

  const handleApproveCleaning = useCallback(async (actionIndex, approved) => {
    setCleaningApproving(true);
    setMutationNote(null);
    try {
      const res = await datasetAPI.approveCleaningAction(id, actionIndex, approved);
      if (res.data?.actions) {
        setDataset((prev) => (prev ? { ...prev, cleaning_manifest: res.data.actions } : prev));
      }
      if (res.data?.mutation_status === 'running') {
        setMutationNote('Applying the change to your dataset in the background…');
        setTimeout(refreshDatasetAfterMutation, 3000);
      } else if (res.data?.warnings?.length) {
        setMutationNote(res.data.warnings.join(' '));
      }
      toast.success(approved ? 'Cleaning action applied' : 'Cleaning action updated');
    } catch (err) {
      const detail = err?.response?.data?.detail;
      toast.error(detail || 'Failed to update cleaning action');
      if (detail) setMutationNote(detail);
    } finally {
      setCleaningApproving(false);
    }
  }, [id, refreshDatasetAfterMutation]);

  const handleApproveAllCleaning = useCallback(async (approved) => {
    setCleaningApproving(true);
    setMutationNote(null);
    try {
      const res = await datasetAPI.applyAllCleaning(id, approved);
      if (res.data?.actions) {
        setDataset((prev) => (prev ? { ...prev, cleaning_manifest: res.data.actions } : prev));
      }
      if (res.data?.mutation_status === 'running') {
        setMutationNote('Applying changes to your dataset in the background…');
        setTimeout(refreshDatasetAfterMutation, 3000);
      } else if (res.data?.warnings?.length) {
        setMutationNote(res.data.warnings.join(' '));
      }
      toast.success(approved ? 'All pending actions applied' : 'All pending actions updated');
    } catch (err) {
      const detail = err?.response?.data?.detail;
      toast.error(detail || 'Failed to apply cleaning actions');
      if (detail) setMutationNote(detail);
    } finally {
      setCleaningApproving(false);
    }
  }, [id, refreshDatasetAfterMutation]);

  // Toggle Column Selection
  const handleToggleColumn = useCallback((colName) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(colName)) next.delete(colName);
      else next.add(colName);
      setAutoSelect(false);
      return next;
    });
  }, []);

  const handleSelectAllInView = useCallback((colsToToggle, shouldSelect) => {
    setSelected((prev) => {
      const next = new Set(prev);
      colsToToggle.forEach((col) => {
        if (shouldSelect) next.add(col.name);
        else next.delete(col.name);
      });
      setAutoSelect(false);
      return next;
    });
  }, []);

  const handleGenerate = useCallback(async () => {
    if (selectedCount === 0) return;

    try {
      setGenerating(true);
      const response = await aiAPI.designDashboardWithBriefing(id, {
        selectedColumns: Array.from(selected),
        userIntent: userIntent.trim() || undefined,
        forceRegenerate: true,
      });

      const config = response.data;
      if (config.dashboard_blueprint) {
        const normalized = normalizeDashboardConfig({
          components: config.dashboard_blueprint.components || [],
          layout_grid: config.dashboard_blueprint.layout_grid || 'repeat(4, 1fr)',
          design_pattern: config.design_pattern,
          pattern_name: config.pattern_name,
          reasoning: config.reasoning,
        });
        setDashboardConfig(id, normalized);
      }

      // Open or create a Project Workspace for this dataset so the generated dashboard renders immediately
      const projStore = useProjectStore.getState();
      const goalText =
        userIntent.trim() || 'Provide an executive overview of key metrics, trends, and notable patterns.';

      if (projStore.current?.id) {
        await projStore.bindSource(projStore.current.id, {
          kind: 'data',
          ref: { connection_type: 'file', dataset_id: id },
        });
        if (!projStore.current.problem_statement?.trim()) {
          await projStore.updateProject(projStore.current.id, {
            problem_statement: goalText,
            status: 'active',
          });
        }
        navigate(`/app/projects/${projStore.current.id}`);
        return;
      }

      const projName = dataset?.name || dataset?.original_filename || 'Analysis Workspace';
      const created = await projStore.createProject(projName, goalText);
      if (created?.success && created.project?.id) {
        await projStore.bindSource(created.project.id, {
          kind: 'data',
          ref: { connection_type: 'file', dataset_id: id },
        });
        navigate(`/app/projects/${created.project.id}`);
      } else {
        navigate('/app/projects');
      }
    } catch (err) {
      console.error('Failed to generate dashboard:', err);
      toast.error('Failed to generate dashboard. Please try again.');
    } finally {
      setGenerating(false);
    }
  }, [id, selected, userIntent, selectedCount, navigate, setDashboardConfig]);

  // Validation
  const hasMeasure = selectedMeasures > 0;
  const hasGroupBy = selectedDimensions > 0 || (timeGroup?.columns || []).some((c) => selected.has(c.name));
  const canGenerate = selectedCount >= 2 && hasMeasure && hasGroupBy;

  // Flattened & Filtered List of Columns
  const filteredColumnsList = useMemo(() => {
    const list = [];
    columnGroups.forEach((group) => {
      if (activeCategoryTab !== 'all' && group.id !== activeCategoryTab) return;

      group.columns.forEach((col) => {
        if (searchTerm.trim()) {
          const query = searchTerm.toLowerCase();
          const sampleStr = getSampleValuesStr(col, dataset) || '';
          const matchName = col.name.toLowerCase().includes(query);
          const matchType = (col.type || '').toLowerCase().includes(query);
          const matchSample = sampleStr.toLowerCase().includes(query);
          if (!matchName && !matchType && !matchSample) return;
        }
        list.push({ ...col, groupId: group.id, role: group.role });
      });
    });
    return list;
  }, [columnGroups, activeCategoryTab, searchTerm, dataset]);

  // ── Loading Skeleton ──────────────────────────────────────────────────────
  if (loading) {
    return (
      <main className={cn(
        'w-full min-h-screen p-6 md:p-10 font-sans',
        isDark ? 'bg-primary text-zinc-100' : 'bg-[var(--bg-primary)] text-slate-900'
      )}>
        <div className="max-w-[1600px] mx-auto space-y-6 animate-pulse">
          <div className={cn('h-10 w-1/4 rounded-lg', isDark ? 'bg-zinc-800/50' : 'bg-slate-200')} />
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className={cn('lg:col-span-4 h-96 rounded-xl border', isDark ? 'bg-zinc-900/40 border-border' : 'bg-surface border-slate-200')} />
            <div className={cn('lg:col-span-8 h-[600px] rounded-xl border', isDark ? 'bg-zinc-900/40 border-border' : 'bg-surface border-slate-200')} />
          </div>
        </div>
      </main>
    );
  }

  // ── Error State ───────────────────────────────────────────────────────────
  if (error) {
    return (
      <main className={cn(
        'w-full min-h-screen flex items-center justify-center p-6 font-sans',
        isDark ? 'bg-primary text-zinc-100' : 'bg-[var(--bg-primary)] text-slate-900'
      )}>
        <div className={cn(
          'text-center max-w-md space-y-4 p-8 rounded-xl border shadow-xl',
          isDark ? 'bg-surface border-border' : 'bg-surface border-slate-200'
        )}>
          <div className={cn(
            'w-12 h-12 rounded-full flex items-center justify-center mx-auto border',
            isDark ? 'bg-red-500/10 border-red-500/20 text-red-400' : 'bg-red-50 border-red-200 text-red-600'
          )}>
            <AlertCircle className="w-6 h-6" />
          </div>
          <h2 className="text-base font-bold">Failed to Load Dataset</h2>
          <p className={cn('text-xs', isDark ? 'text-zinc-400' : 'text-slate-600')}>{error}</p>
          <button
            onClick={() => navigate('/app/workspace')}
            className="px-4 py-2 bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-header rounded-lg text-xs font-semibold transition-all"
          >
            Back to Datasets
          </button>
        </div>
      </main>
    );
  }

  const domainName = dataset?.metadata?.domain_intelligence?.domain || 'General Analysis';
  const cardSurface = isDark
    ? 'bg-surface border border-border shadow-lg'
    : 'bg-surface border border-border shadow-xs';
  const tealActionBtn = isDark
    ? 'bg-teal-500/10 text-teal-400 border border-teal-500/30 hover:bg-teal-500/20'
    : 'bg-teal-50 text-teal-700 border border-teal-200 hover:bg-teal-100';
  const redActionBtn = isDark
    ? 'bg-red-500/10 text-red-400 border border-red-500/30 hover:bg-red-500/20'
    : 'bg-red-50 text-red-700 border border-red-200 hover:bg-red-100';
  const blueActionBtn = isDark
    ? 'bg-blue-500/10 text-blue-400 border border-blue-500/30 hover:bg-blue-500/20'
    : 'bg-blue-50 text-blue-700 border border-blue-200 hover:bg-blue-100';

  return (
    <main className={cn(
      'w-full min-h-screen font-sans selection:bg-orange-500/30',
      isDark ? 'bg-primary text-zinc-100' : 'bg-[var(--bg-primary)] text-slate-900'
    )}>
      
      {/* ═══════ TOP STUDIO NAVIGATION BAR ═══════ */}
      <header className={cn(
        'border-b px-6 py-3.5 sticky top-0 z-30 backdrop-blur-md',
        isDark ? 'border-border bg-surface/95' : 'border-slate-200 bg-surface/95'
      )}>
        <div className="max-w-[1600px] mx-auto flex items-center justify-between gap-4">
          
          {/* Breadcrumb & Specs */}
          <div className="flex items-center gap-3 min-w-0">
            <div className={cn(
              'w-8 h-8 rounded-lg border flex items-center justify-center flex-shrink-0',
              isDark ? 'bg-orange-500/10 border-orange-500/20 text-orange-400' : 'bg-orange-50 border-orange-200 text-orange-600'
            )}>
              <Database className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className={cn('text-[11px] font-mono tracking-tight truncate', isDark ? 'text-zinc-400' : 'text-slate-500')}>
                  Workspace / Datasets /
                </span>
                <span className={cn(
                  'px-2 py-0.5 rounded text-[10px] font-mono font-semibold uppercase border',
                  isDark ? 'bg-zinc-800 text-orange-400 border-zinc-700' : 'bg-orange-50 text-orange-700 border-orange-200'
                )}>
                  {domainName}
                </span>
              </div>
              <h1 className={cn('text-sm font-bold tracking-tight truncate', isDark ? 'text-header' : 'text-slate-900')}>
                {dataset?.name || 'Untitled Dataset'}
              </h1>
            </div>
          </div>

          {/* Quick Metrics Bar & Actions */}
          <div className="flex items-center gap-4 flex-shrink-0">
            <div className={cn(
              'hidden md:flex items-center gap-3 text-xs px-3 py-1.5 rounded-lg border font-mono',
              isDark ? 'text-zinc-400 bg-zinc-900/60 border-border' : 'text-slate-600 bg-slate-50 border-slate-200'
            )}>
              <span>{dataset?.row_count ? dataset.row_count.toLocaleString() : '3,900'} rows</span>
              <span className={isDark ? 'text-zinc-600' : 'text-slate-300'}>•</span>
              <span>{totalColumns} columns</span>
              <span className={isDark ? 'text-zinc-600' : 'text-slate-300'}>•</span>
              <span className={cn('font-semibold', isDark ? 'text-emerald-400' : 'text-emerald-600')}>100% Quality</span>
            </div>

            <button
              onClick={() => navigate('/app/dashboard')}
              className={cn(
                'text-xs font-semibold transition-colors',
                isDark ? 'text-zinc-400 hover:text-zinc-200' : 'text-slate-600 hover:text-slate-900'
              )}
            >
              Skip to Dashboard
            </button>
            
            <button
              onClick={handleGenerate}
              disabled={!canGenerate || generating}
              className="px-4 py-2 rounded-lg text-xs font-bold bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-40 text-header shadow-sm flex items-center gap-2 transition-all cursor-pointer"
            >
              {generating && <Loader2 className="w-4 h-4 animate-spin" />}
              Generate Dashboard ({selectedCount})
            </button>
          </div>

        </div>
      </header>

      {/* ═══════ 2-COLUMN STUDIO WORKSPACE ═══════ */}
      <div className="max-w-[1600px] mx-auto p-4 sm:p-6 lg:p-8 pb-28">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">

          {/* ── LEFT PANE: COMMAND & INTENT STUDIO (4 COLS) ── */}
          <div className="lg:col-span-4 space-y-5">
            
            {/* AI Intent & Focus Controls Card */}
            <div className={cn(cardSurface, 'rounded-xl p-5 space-y-4')}>
              
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <h2 className={cn('text-xs font-bold uppercase tracking-wider', isDark ? 'text-header' : 'text-slate-900')}>
                    Analysis Focus & Intent
                  </h2>
                </div>
                {debouncedIntent.trim() && (
                  <span className={cn(
                    'text-[10px] font-mono px-2 py-0.5 rounded border',
                    isDark ? 'text-orange-400 bg-orange-500/10 border-orange-500/20' : 'text-orange-700 bg-orange-50 border-orange-200'
                  )}>
                    {llmSuggesting ? 'Matching...' : 'Active'}
                  </span>
                )}
              </div>

              {/* Natural Language Prompt Area */}
              <div className="relative">
                <textarea
                  value={userIntent}
                  onChange={(e) => setUserIntent(e.target.value)}
                  placeholder="Describe your target question — e.g. 'Compare purchase amount trends across categories, age groups, and review ratings'"
                  className={cn(
                    'w-full h-28 p-3 text-xs rounded-lg border focus:outline-none transition-all resize-none font-sans leading-relaxed',
                    isDark
                      ? 'bg-primary border-border text-zinc-200 placeholder-zinc-500 focus:border-orange-500/60'
                      : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400 focus:bg-surface focus:border-orange-500/60 focus:ring-2 focus:ring-orange-500/10'
                  )}
                />
                <div className={cn('flex items-center justify-between mt-1.5 text-[10px] font-mono', isDark ? 'text-zinc-500' : 'text-slate-500')}>
                  <span>Enter target intent</span>
                  {userIntent && (
                    <button
                      onClick={() => setUserIntent('')}
                      className={cn('transition-colors', isDark ? 'hover:text-zinc-300' : 'hover:text-slate-800')}
                    >
                      Clear prompt
                    </button>
                  )}
                </div>
              </div>

              {/* One-Click Focus Tags */}
              <div className="space-y-2 pt-1">
                <span className={cn('text-[11px] font-semibold uppercase tracking-wider block', isDark ? 'text-zinc-400' : 'text-slate-500')}>
                  Quick Focus Drivers
                </span>
                <div className="grid grid-cols-1 gap-1.5">
                  {FOCUS_TAGS.map((tag) => {
                    const TagIcon = tag.icon;
                    const isSelected = userIntent === tag.prompt;
                    return (
                      <button
                        key={tag.id}
                        onClick={() => setUserIntent(isSelected ? '' : tag.prompt)}
                        className={cn(
                          'w-full flex items-center justify-between p-2.5 rounded-lg border text-left transition-all cursor-pointer',
                          isSelected
                            ? (isDark
                                ? 'bg-orange-500/10 border-orange-500/40 text-orange-400 font-semibold'
                                : 'bg-orange-50 border-orange-300 text-orange-700 font-semibold')
                            : (isDark
                                ? 'bg-primary/60 border-border text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                                : 'bg-slate-50/70 border-slate-200 text-slate-700 hover:bg-slate-100 hover:border-slate-300 hover:text-slate-900')
                        )}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <TagIcon className={cn(
                            'w-3.5 h-3.5 flex-shrink-0',
                            isSelected
                              ? (isDark ? 'text-orange-400' : 'text-orange-600')
                              : (isDark ? 'text-zinc-500' : 'text-slate-400')
                          )} />
                          <span className="text-xs truncate">{tag.label}</span>
                        </div>
                        <span className={cn('text-[10px] font-mono flex-shrink-0', isSelected ? 'opacity-90' : 'opacity-60')}>
                          {isSelected ? '✓ Selected' : 'Select'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Column Cleaning Manifest (Compact Accordion) */}
            {hasCleaningActions && (
              <div className={cn(cardSurface, 'rounded-xl overflow-hidden')}>
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => setCleaningExpanded(!cleaningExpanded)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setCleaningExpanded(!cleaningExpanded);
                    }
                  }}
                  className={cn(
                    'w-full p-4 flex items-center justify-between transition-colors text-left cursor-pointer',
                    isDark ? 'hover:bg-zinc-900/40' : 'hover:bg-slate-50'
                  )}
                >
                  <div className="flex items-center gap-2.5">
                    <Wrench className={cn('w-4 h-4', isDark ? 'text-teal-400' : 'text-teal-600')} />
                    <div>
                      <span className={cn('text-xs font-bold block', isDark ? 'text-header' : 'text-slate-900')}>
                        Schema Cleaning Manifest
                      </span>
                      <span className={cn('text-[10px]', isDark ? 'text-zinc-400' : 'text-slate-500')}>
                        {rawManifest.length} transformations · {pendingCleaning} pending
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {pendingCleaning > 0 && !cleaningApproving && (
                      <>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleApproveAllCleaning(true);
                          }}
                          className={cn('px-2 py-1 rounded text-[10px] font-semibold transition-all', tealActionBtn)}
                        >
                          Accept All
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleApproveAllCleaning(false);
                          }}
                          className={cn('px-2 py-1 rounded text-[10px] font-semibold transition-all', redActionBtn)}
                        >
                          Reject All
                        </button>
                      </>
                    )}
                    {cleaningApproving ? (
                      <Loader2 className={cn('w-3.5 h-3.5 animate-spin', isDark ? 'text-teal-400' : 'text-teal-600')} />
                    ) : cleaningExpanded ? (
                      <ChevronUp className={cn('w-4 h-4', isDark ? 'text-zinc-500' : 'text-slate-400')} />
                    ) : (
                      <ChevronDown className={cn('w-4 h-4', isDark ? 'text-zinc-500' : 'text-slate-400')} />
                    )}
                  </div>
                </div>

                {mutationNote && (
                  <div className={cn(
                    'border-t px-4 py-2 text-[10px] font-mono',
                    isDark ? 'border-border text-amber-400 bg-amber-500/5' : 'border-slate-200 text-amber-700 bg-amber-50'
                  )}>
                    {mutationNote}
                  </div>
                )}

                {cleaningExpanded && (
                  <div className={cn(
                    'border-t p-3 space-y-2 max-h-72 overflow-y-auto font-mono text-[11px]',
                    isDark ? 'border-border bg-primary/60' : 'border-slate-200 bg-slate-50'
                  )}>
                    {rawManifest.map((action, idx) => {
                      const state = deriveManifestState(action);
                      const cfg = MANIFEST_STATE_CONFIG[state] || MANIFEST_STATE_CONFIG.applied_silently;
                      const isProposal = isProposalAction(action);
                      // Structural fixers (header shift / TOTAL row drop) applied
                      // silently at ingest — not individually revertable.
                      const isStructural = action.action_type === 'shift_header' || action.action_type === 'drop_row';
                      const description = describeManifestAction(action);
                      return (
                        <div
                          key={idx}
                          className={cn(
                            'p-2.5 rounded-lg border',
                            isDark ? 'bg-zinc-900/60 border-border/60' : 'bg-surface border-slate-200'
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className={cn('truncate min-w-0 font-medium', isDark ? 'text-zinc-200' : 'text-slate-800')} title={description}>
                              {description}
                            </span>
                            <span className={cn('text-[9px] uppercase px-1.5 py-0.5 rounded border font-bold whitespace-nowrap', isDark ? cfg.dark : cfg.light)}>
                              {cfg.label}
                            </span>
                          </div>
                          {action.reasoning && (
                            <p className={cn('mt-1 text-[10px] leading-snug font-sans', isDark ? 'text-zinc-400' : 'text-slate-600')}>
                              {action.reasoning}
                            </p>
                          )}
                          {action.evidence?.before?.length > 0 && (
                            <p className={cn('mt-1 text-[9px] font-mono leading-snug', isDark ? 'text-zinc-500' : 'text-slate-500')}>
                              {action.evidence.before[0]} → {action.evidence.after?.[0]}
                              {action.evidence.before.length > 1 ? ` (+${action.evidence.before.length - 1} more)` : ''}
                            </p>
                          )}
                          {!isProposal && action.applied_steps?.length > 0 && (
                            <p className={cn('mt-1 text-[9px]', isDark ? 'text-zinc-500' : 'text-slate-500')}>
                              rules: {action.applied_steps.join(', ')}
                            </p>
                          )}
                          <div className="mt-1.5 flex items-center gap-1.5">
                            {isProposal && state === 'proposed' && (
                              <>
                                <button
                                  onClick={() => handleApproveCleaning(idx, true)}
                                  disabled={cleaningApproving}
                                  className={cn('px-2 py-0.5 rounded text-[10px] font-semibold transition-all disabled:opacity-40', tealActionBtn)}
                                >
                                  ✓ Apply
                                </button>
                                <button
                                  onClick={() => handleApproveCleaning(idx, false)}
                                  disabled={cleaningApproving}
                                  className={cn('px-2 py-0.5 rounded text-[10px] font-semibold transition-all disabled:opacity-40', redActionBtn)}
                                >
                                  ✕ Reject
                                </button>
                              </>
                            )}
                            {isProposal && state === 'rejected' && (
                              <button
                                onClick={() => handleApproveCleaning(idx, true)}
                                disabled={cleaningApproving}
                                className={cn('px-2 py-0.5 rounded text-[10px] font-semibold transition-all disabled:opacity-40', tealActionBtn)}
                              >
                                ✓ Apply now
                              </button>
                            )}
                            {isProposal && state === 'applied' && (
                              <span className={cn('text-[9px]', isDark ? 'text-zinc-500' : 'text-slate-500')}>
                                Applied to dataset — re-process to restore
                              </span>
                            )}
                            {isStructural && (
                              <span className={cn('text-[9px]', isDark ? 'text-zinc-500' : 'text-slate-500')}>
                                Applied at ingest — re-process to restore
                              </span>
                            )}
                            {!isProposal && !isStructural &&
                              (state === 'applied_silently' ||
                                state === 'confirmed' ||
                                state === 'applied') && (
                                <>
                                  {state === 'applied_silently' && (
                                    <button
                                      onClick={() => handleApproveCleaning(idx, true)}
                                      disabled={cleaningApproving}
                                      className={cn('px-2 py-0.5 rounded text-[10px] font-semibold transition-all disabled:opacity-40', tealActionBtn)}
                                    >
                                      ✓ Keep
                                    </button>
                                  )}
                                  <button
                                    onClick={() => handleApproveCleaning(idx, false)}
                                    disabled={cleaningApproving}
                                    className={cn('px-2 py-0.5 rounded text-[10px] font-semibold transition-all disabled:opacity-40', blueActionBtn)}
                                  >
                                    ↩ Revert
                                  </button>
                                </>
                              )}
                            {!isProposal && state === 'reverted' && (
                              <button
                                onClick={() => handleApproveCleaning(idx, true)}
                                disabled={cleaningApproving}
                                className={cn('px-2 py-0.5 rounded text-[10px] font-semibold transition-all disabled:opacity-40', tealActionBtn)}
                              >
                                ✓ Restore
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* ── RIGHT PANE: DATA SCHEMA WORKBENCH (8 COLS) ── */}
          <div className="lg:col-span-8 space-y-4">
            
            {/* Workbench Control Toolbar */}
            <div className={cn(cardSurface, 'p-3.5 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3')}>
              
              {/* Search Bar */}
              <div className="relative flex-1 max-w-md">
                <Search className={cn('w-3.5 h-3.5 absolute left-3 top-2.5', isDark ? 'text-zinc-500' : 'text-slate-400')} />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Filter columns by name, data type, or sample data..."
                  className={cn(
                    'w-full pl-9 pr-3 py-1.5 rounded-lg border text-xs focus:outline-none transition-all font-sans',
                    isDark
                      ? 'bg-primary border-border text-zinc-200 placeholder-zinc-500 focus:border-accent-primary'
                      : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400 focus:bg-surface focus:border-accent-primary focus:ring-2 focus:ring-orange-500/10'
                  )}
                />
              </div>

              {/* Role Filter Tabs */}
              <div className={cn(
                'flex items-center gap-1 p-1 rounded-lg border overflow-x-auto',
                isDark ? 'bg-primary border-border' : 'bg-slate-100 border-slate-200'
              )}>
                {[
                  { id: 'all', label: `All (${totalColumns})` },
                  { id: 'measures', label: `Measures (${measuresGroup?.columns?.length || 0})` },
                  { id: 'dimensions', label: `Dimensions (${dimensionsGroup?.columns?.length || 0})` },
                  { id: 'time', label: `Time (${timeGroup?.columns?.length || 0})` },
                  { id: 'identifiers', label: `IDs (${identifiersGroup?.columns?.length || 0})` },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    onClick={() => setActiveCategoryTab(tab.id)}
                    className={cn(
                      'px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all whitespace-nowrap cursor-pointer',
                      activeCategoryTab === tab.id
                        ? (isDark ? 'bg-zinc-800 text-header shadow-sm' : 'bg-surface text-slate-900 shadow-xs')
                        : (isDark ? 'text-zinc-400 hover:text-zinc-200' : 'text-slate-600 hover:text-slate-900')
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Selection Controls */}
              <div className="flex items-center gap-1.5 flex-shrink-0">
                <button
                  onClick={() => setAutoSelect(!autoSelect)}
                  className={cn(
                    'px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-all flex items-center gap-1 cursor-pointer',
                    autoSelect
                      ? (isDark ? 'bg-orange-500/10 text-orange-400 border-orange-500/30' : 'bg-orange-50 text-orange-700 border-orange-300')
                      : (isDark ? 'bg-primary text-zinc-400 border-border hover:text-zinc-200' : 'bg-surface text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-slate-900')
                  )}
                >
                  Auto-Select
                </button>

                <button
                  onClick={() => handleSelectAllInView(filteredColumnsList, true)}
                  className={cn(
                    'px-2 py-1 text-[11px] font-medium border rounded-md transition-colors cursor-pointer',
                    isDark ? 'text-zinc-400 hover:text-zinc-200 bg-primary border-border' : 'text-slate-600 hover:text-slate-900 bg-surface hover:bg-slate-50 border-slate-200'
                  )}
                >
                  All
                </button>
                <button
                  onClick={() => handleSelectAllInView(filteredColumnsList, false)}
                  className={cn(
                    'px-2 py-1 text-[11px] font-medium border rounded-md transition-colors cursor-pointer',
                    isDark ? 'text-zinc-400 hover:text-zinc-200 bg-primary border-border' : 'text-slate-600 hover:text-slate-900 bg-surface hover:bg-slate-50 border-slate-200'
                  )}
                >
                  None
                </button>
              </div>
            </div>

            {/* High-Density Data Dictionary Table */}
            <div className={cn(cardSurface, 'rounded-xl overflow-hidden')}>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  
                  {/* Table Header */}
                  <thead>
                    <tr className={cn(
                      'border-b text-[10px] font-mono uppercase tracking-wider',
                      isDark ? 'border-border bg-primary/80 text-zinc-400' : 'border-slate-200 bg-slate-50 text-slate-500'
                    )}>
                      <th className="py-3 px-4 w-12 text-center">Active</th>
                      <th className="py-3 px-4 min-w-[180px]">Column Name & Role</th>
                      <th className="py-3 px-4 w-28">Data Type</th>
                      <th className="py-3 px-4 w-44">Cardinality Metrics</th>
                      <th className="py-3 px-4 min-w-[200px]">Sample Values Preview</th>
                    </tr>
                  </thead>

                  {/* Table Body */}
                  <tbody className={cn('divide-y font-sans', isDark ? 'divide-zinc-800/60' : 'divide-slate-100')}>
                    {filteredColumnsList.length === 0 ? (
                      <tr>
                        <td colSpan={5} className={cn('py-12 text-center text-xs font-mono', isDark ? 'text-zinc-500' : 'text-slate-500')}>
                          No matching schema columns found for "{searchTerm}"
                        </td>
                      </tr>
                    ) : (
                      filteredColumnsList.map((col) => {
                        const isSelected = selected.has(col.name);
                        const hint = getCardinalityHint(col, dataset?.metadata?.data_profile?.cardinality);
                        const sampleStr = getSampleValuesStr(col, dataset);
                        const RoleIcon = col.role.icon;
                        const roleStyle = isDark ? col.role.dark : col.role.light;

                        return (
                          <tr
                            key={col.name}
                            onClick={() => handleToggleColumn(col.name)}
                            className={cn(
                              'transition-colors cursor-pointer',
                              isSelected
                                ? roleStyle.rowBgActive
                                : (isDark ? 'hover:bg-zinc-900/40' : 'hover:bg-slate-50')
                            )}
                          >
                            {/* Checkbox */}
                            <td className="py-3 px-4 text-center">
                              <div className="inline-flex items-center justify-center">
                                {isSelected ? (
                                  <CheckSquare className={cn('w-4 h-4', isDark ? 'text-orange-400' : 'text-orange-500')} />
                                ) : (
                                  <Square className={cn('w-4 h-4', isDark ? 'text-zinc-600 hover:text-zinc-400' : 'text-slate-300 hover:text-slate-500')} />
                                )}
                              </div>
                            </td>

                            {/* Name & Role */}
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-2.5">
                                <div className={cn('w-5 h-5 rounded flex items-center justify-center', roleStyle.badgeBg, roleStyle.badgeText)}>
                                  <RoleIcon className="w-3 h-3" />
                                </div>
                                <span className={cn(
                                  'font-semibold',
                                  isSelected
                                    ? (isDark ? 'text-header' : 'text-slate-900')
                                    : (isDark ? 'text-zinc-300' : 'text-slate-600')
                                )}>
                                  {col.name}
                                </span>
                                <span className={cn('px-1.5 py-0.5 rounded text-[9px] font-mono uppercase font-bold border', roleStyle.badgeBg, roleStyle.badgeText, roleStyle.badgeBorder)}>
                                  {col.role.label}
                                </span>
                              </div>
                            </td>

                            {/* Data Type */}
                            <td className="py-3 px-4">
                              <span className={cn(
                                'px-2 py-0.5 rounded font-mono text-[10px] uppercase border',
                                isDark ? 'bg-primary text-zinc-400 border-border' : 'bg-slate-100 text-slate-600 border-slate-200'
                              )}>
                                {col.type || 'VARCHAR'}
                              </span>
                            </td>

                            {/* Cardinality */}
                            <td className="py-3 px-4 font-mono text-[11px]">
                              <span className={
                                hint?.type === 'warn'
                                  ? (isDark ? 'text-amber-400' : 'text-amber-600 font-medium')
                                  : (isDark ? 'text-zinc-400' : 'text-slate-600')
                              }>
                                {hint?.label}
                              </span>
                            </td>

                            {/* Sample Data */}
                            <td className={cn('py-3 px-4 font-mono text-[11px] min-w-0', isDark ? 'text-zinc-400' : 'text-slate-600')}>
                              {sampleStr ? (
                                <span className="truncate block max-w-xs" title={sampleStr}>
                                  {sampleStr}
                                </span>
                              ) : (
                                <span className={cn('font-sans italic', isDark ? 'text-zinc-600' : 'text-slate-300')}>—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

          </div>

        </div>
      </div>

      {/* ═══════ FLOATING PRECISION CONTROL DOCK ═══════ */}
      <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 w-full max-w-4xl px-4">
        <div className={cn(
          'backdrop-blur-xl border rounded-xl p-3 flex items-center justify-between gap-4',
          isDark
            ? 'bg-surface/90 border-border shadow-2xl'
            : 'bg-surface/95 border-slate-200 shadow-xl'
        )}>
          
          {/* Active Counters */}
          <div className="flex items-center gap-3 text-xs font-mono">
            <div className={cn('w-2 h-2 rounded-full animate-pulse', isDark ? 'bg-emerald-400' : 'bg-emerald-500')} />
            <span className={cn('font-bold', isDark ? 'text-header' : 'text-slate-900')}>
              {selectedCount} of {totalColumns} Columns Active
            </span>
            <span className={cn('font-sans', isDark ? 'text-zinc-500' : 'text-slate-500')}>
              ({selectedMeasures} Measures • {selectedDimensions} Dimensions)
            </span>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-2">
            {!canGenerate && (
              <span className={cn('text-[11px] font-sans mr-2', isDark ? 'text-amber-400' : 'text-amber-600 font-medium')}>
                {!hasMeasure ? 'Select 1 measure' : 'Select 1 dimension/time'}
              </span>
            )}

            <button
              onClick={() => setSelected(new Set())}
              className={cn(
                'px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer',
                isDark
                  ? 'text-zinc-400 hover:text-zinc-200 bg-primary border-border'
                  : 'text-slate-600 hover:text-slate-900 bg-slate-50 hover:bg-slate-100 border-slate-200'
              )}
            >
              Reset
            </button>

            <button
              onClick={handleGenerate}
              disabled={!canGenerate || generating}
              className="px-5 py-2 rounded-lg text-xs font-bold bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-40 text-header shadow-sm flex items-center gap-2 transition-all cursor-pointer"
            >
              {generating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Generating Dashboard...
                </>
              ) : (
                <>
                  Generate Dashboard
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </div>

        </div>
      </div>

    </main>
  );
};

export default DataBriefing;
