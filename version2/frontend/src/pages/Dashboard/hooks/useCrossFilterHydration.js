/**
 * useCrossFilterHydration
 * -----------------------
 * Makes the dashboard cross-filter a REAL data filter — not just a dim effect.
 *
 * The filter context (crossFilters: [{ field, value }]) composes like Power BI:
 *   • same field, multiple values → OR  (multi-select: West + North)
 *   • different fields           → AND (multi-field: Region AND Product)
 *
 * Every chart re-aggregates over the filtered rows, regardless of which
 * dimensions it plots — that's what "linked" means: filter Region=West and a
 * chart grouped by Product shows the product mix *within West*. The chart that
 * originated the selection stays unfiltered (so its other marks remain
 * clickable for multi-select) and is only dimmed by the renderer.
 *
 * Implementation:
 *   1. active filter fields are grouped into one context,
 *   2. every renderable chart (except the source and any hierarchy-drilled
 *      chart) is sent in ONE /api/ai/{datasetId}/hydrate-charts request,
 *   3. snapshot baselines once per filter context; restore instantly on clear.
 *
 * Safety:
 * - request sequencing: only the newest filter context may patch the config
 * - per-context dedupe so re-renders don't spam the backend
 * - failures degrade silently: the dim effect still shows, data stays as-is
 */

import { useEffect, useRef } from 'react';
import useDatasetStore from '../../../store/datasetStore';
import useDashboardActionStore from '../../../store/dashboardActionStore';

/** [{ field, value }] → { field: [values...] } grouped (OR per field). */
const groupByField = (filters) => {
  const byField = {};
  (filters || []).forEach((f) => {
    if (!f?.field || !f.value) return;
    const field = f.field;
    if (!byField[field]) byField[field] = [];
    byField[field].push(String(f.value));
  });
  return byField;
};

export const useCrossFilterHydration = (selectedDataset, config) => {
  const { setDashboardConfig } = useDatasetStore();
  const { crossFilters, crossFilterSource, hierarchyDrill } = useDashboardActionStore();
  const datasetId = selectedDataset?.id || selectedDataset?._id;

  // Snapshot of baseline (unfiltered) chart_data keyed by component index.
  const baselineRef = useRef(null);
  const lastAppliedContextRef = useRef(null);
  const seqRef = useRef(0);
  const abortRef = useRef(null);

  // Switching datasets must drop the previous dataset's baseline.
  useEffect(() => {
    baselineRef.current = null;
    lastAppliedContextRef.current = null;
    seqRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
  }, [datasetId]);

  useEffect(() => {
    if (!datasetId || !Array.isArray(config?.components)) return;

    const components = config.components;
    const byField = groupByField(crossFilters);
    const activeFields = Object.keys(byField);

    // ── Filter context cleared → restore the unfiltered baseline instantly ──
    if (activeFields.length === 0) {
      seqRef.current += 1;
      abortRef.current?.abort();
      abortRef.current = null;
      lastAppliedContextRef.current = null;

      if (!baselineRef.current) return;
      const baseline = baselineRef.current;
      baselineRef.current = null;

      const hasChanges = baseline.some(({ index, chartData }) => {
        const comp = components[index];
        return comp && comp.chart_data !== chartData;
      });
      if (!hasChanges) return;

      const patched = components.map((component, index) => {
        const entry = baseline.find((b) => b.index === index);
        if (!entry) return component;
        return { ...component, chart_data: entry.chartData };
      });
      setDashboardConfig(datasetId, { ...config, components: patched });
      return;
    }

    // ── Every chart follows the context, except the chart that owns it ──
    // The source chart keeps its full data so other values stay clickable
    // (Power BI's selection model). The hierarchy-drilled chart owns its own
    // granularity.
    const targets = [];
    components.forEach((component, index) => {
      if (component?.type !== 'chart') return;
      if (crossFilterSource) {
        const isSource =
          component.title === crossFilterSource ||
          component.id === crossFilterSource;
        if (isSource) return;
      }
      if (hierarchyDrill) {
        const isDrilled = hierarchyDrill.componentId
          ? component.id === hierarchyDrill.componentId
          : component.title === hierarchyDrill.chartTitle;
        if (isDrilled) return;
      }
      targets.push({ component, index });
    });

    if (targets.length === 0) return;

    // Per-context dedupe: don't re-hydrate when the filter context is unchanged.
    const contextSignature = activeFields
      .sort()
      .map((f) => `${f}:${byField[f].slice().sort().join(',')}`)
      .join('&');
    if (lastAppliedContextRef.current === contextSignature) return;

    // Snapshot the baseline ONCE per context (before filtered data lands).
    // Charts that had no data yet restore to null so bulk hydration can render
    // them unfiltered once the selection clears.
    if (!baselineRef.current) {
      baselineRef.current = targets.map(({ component, index }) => ({
        index,
        chartData: component.chart_data ?? null,
      }));
    }

    const seq = ++seqRef.current;
    // A newer selection supersedes the in-flight render.
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const run = async () => {
      try {
        const filters = activeFields.map((field) => ({
          field,
          values: byField[field],
        }));
        const res = await fetch(`/api/ai/${datasetId}/hydrate-charts`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-Protection': '1' },
          credentials: 'include',
          signal: controller.signal,
          body: JSON.stringify({
            components: targets.map(({ component }) => component),
            filters,
            max_rows: 10000,
          }),
        });

        if (seq !== seqRef.current) return;

        if (!res.ok) {
          console.error('[useCrossFilterHydration] request failed:', res.status);
          return;
        }

        const result = await res.json();
        if (seq !== seqRef.current) return;

        const results = Array.isArray(result.results) ? result.results : [];
        const accumulated = new Map(); // index → { chart_data, updated_config }
        results.forEach((r) => {
          if (!r?.success || !r?.chart_data) return;
          const originalIndex = targets[r.index]?.index;
          if (originalIndex !== undefined) {
            accumulated.set(originalIndex, {
              chart_data: r.chart_data,
              updated_config: r.updated_config || {},
            });
          }
        });

        if (accumulated.size === 0) return;

        const patched = components.map((component, index) => {
          const patch = accumulated.get(index);
          if (!patch) return component;
          return {
            ...component,
            chart_data: patch.chart_data,
            config: { ...(component.config || {}), ...patch.updated_config },
          };
        });
        setDashboardConfig(datasetId, { ...config, components: patched });
        lastAppliedContextRef.current = contextSignature;
      } catch (e) {
        if (e?.name === 'AbortError') return;
        console.error('[useCrossFilterHydration] network error:', e);
      }
    };

    run();
  }, [datasetId, config, crossFilters, crossFilterSource, hierarchyDrill, setDashboardConfig]);

  return null;
};

export default useCrossFilterHydration;
