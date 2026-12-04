/**
 * EChartsRenderer
 * ===============
 * Standalone React component for rendering ECharts visualizations.
 *
 * Handles the full echarts lifecycle:
 * - Static import of echarts (always available — declared in package.json)
 * - init(), setOption(), resize(), dispose()
 * - Loading, error, and empty states
 * - ResizeObserver-based responsive resizing
 *
 * Usage:
 *   <EChartsRenderer option={echartsOption} style={{ height: '100%' }} />
 *
 * Integration: renderers/index.js dispatches to this for ECharts-native types.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import * as echarts from 'echarts';

const EChartsRenderer = ({
  option,
  style = {},
  onPointClick,
  chartId,
  ownerId,
  showExport = false,
  exportName = 'chart',
}) => {
  const containerRef = useRef(null);
  const instanceRef = useRef(null);
  const resizeObserverRef = useRef(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [retryCount, setRetryCount] = useState(0);
  const ownerIdRef = useRef(ownerId);
  ownerIdRef.current = ownerId;

  // Strip any legacy brush toolbox so no built-in icons render inside the
  // canvas — brush actions come only from the card header's ⋯ menu.
  const safeOption = useMemo(() => {
    if (!option || !option.brush) return option;
    const brush = { ...option.brush };
    delete brush.toolbox;
    return { ...option, brush };
  }, [option]);

  useEffect(() => {
    let chartInstance = null;
    let isMounted = true;

    const initChart = async () => {
      try {
        setIsLoading(true);
        setError(null);

        if (!isMounted || !containerRef.current) {
          setIsLoading(false);
          return;
        }

        chartInstance = echarts.init(containerRef.current, null, {
          renderer: 'canvas',
        });
        instanceRef.current = chartInstance;

        if (safeOption && Object.keys(safeOption).length > 0) {
          chartInstance.setOption(safeOption, true);
        }

        // ── Click handler with double-click detection for drill-down ──
        if (onPointClick) {
          chartInstance.on('click', (params) => {
            onPointClick({
              x: params.name ?? params.value?.[0] ?? null,
              y: params.value ?? null,
              seriesName: params.seriesName ?? '',
              pointIndex: params.dataIndex,
            });
          });
        }

        // ── Brush-selected event for cross-filtering ──
        chartInstance.on('brushSelected', (params) => {
          const brushedIndices = params.batch?.[0]?.selected?.[0]?.dataIndex || [];
          if (brushedIndices.length > 0 && chartInstance.getOption()?.series?.[0]?.data) {
            const data = chartInstance.getOption().series[0].data;
            const brushedValues = brushedIndices.map(idx => {
              const item = data[idx];
              return Array.isArray(item) ? item[0] : item?.name ?? item;
            });
            // Dispatch custom event for cross-filtering
            window.dispatchEvent(new CustomEvent('chart-brush', {
              detail: { values: brushedValues, chartId, seriesIndex: params.batch[0].selected[0].seriesIndex },
            }));
          }
        });

        // ── Brush-cleared event → clear cross-filter ──
        // Fires when the brush selection is cleared (via the ⋯ menu or Escape)
        chartInstance.on('brushcleared', () => {
          window.dispatchEvent(new CustomEvent('chart-brush-clear', {
            detail: { chartId },
          }));
        });

        setIsLoading(false);
      } catch (err) {
        console.error('ECharts load error:', err);
        if (isMounted) {
          setError(err.message || 'Failed to render ECharts');
          setIsLoading(false);
        }
      }
    };

    initChart();

    if (containerRef.current?.parentElement) {
      resizeObserverRef.current = new ResizeObserver(() => {
        if (instanceRef.current) instanceRef.current.resize();
      });
      resizeObserverRef.current.observe(containerRef.current.parentElement);
    }

    return () => {
      isMounted = false;
      if (resizeObserverRef.current) resizeObserverRef.current.disconnect();
      if (chartInstance) {
        try { chartInstance.dispose(); } catch (e) { /* ignore */ }
        instanceRef.current = null;
      }
    };
  }, [retryCount]);

  /** Update option when props change */
  useEffect(() => {
    if (instanceRef.current && safeOption && Object.keys(safeOption).length > 0) {
      instanceRef.current.setOption(safeOption, true);
      instanceRef.current.resize();
    }
  }, [safeOption]);

  /** Execute brush actions dispatched from the card header's ⋯ menu */
  useEffect(() => {
    const onBrushAction = (e) => {
      const chart = instanceRef.current;
      if (!chart) return;
      const d = e.detail || {};
      if (d.chartId && ownerIdRef.current && d.chartId !== ownerIdRef.current) return;
      if (d.mode === 'clear') {
        chart.dispatchAction({ type: 'brush', areas: [] });
        return;
      }
      chart.dispatchAction({
        type: 'takeGlobalCursor',
        key: 'brush',
        brushOption: {
          brushType: d.mode === 'polygon' ? 'polygon' : 'rect',
          brushMode: d.mode === 'keep' ? 'multiple' : 'single',
        },
      });
    };
    window.addEventListener('chart-brush-action', onBrushAction);
    return () => window.removeEventListener('chart-brush-action', onBrushAction);
  }, []);

  /** Export the current chart as PNG (canvas snapshot) or SVG (vector). */
  const handleExport = (format) => {
    const chart = instanceRef.current;
    if (!chart || !safeOption) return;
    const name = (exportName || 'chart').replace(/[^\w\-]+/g, '_');
    try {
      if (format === 'png') {
        const url = chart.getDataURL({
          type: 'png',
          pixelRatio: 2,
          backgroundColor: '#0d0f14',
        });
        const a = document.createElement('a');
        a.href = url;
        a.download = `${name}.png`;
        document.body.appendChild(a);
        a.click();
        a.remove();
      } else {
        // SVG needs the vector renderer — replay the same option into a
        // throwaway SSR instance and serialize it.
        const w = containerRef.current?.clientWidth || 800;
        const h = containerRef.current?.clientHeight || 400;
        const svgChart = echarts.init(null, null, {
          renderer: 'svg',
          ssr: true,
          width: w,
          height: h,
        });
        svgChart.setOption(safeOption, true);
        const svg = svgChart.renderToSVGString();
        svgChart.dispose();
        const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${name}.svg`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
      }
    } catch (err) {
      console.error('Chart export failed:', err);
    }
  };

  /** Execute export actions dispatched from the chat chart header's ⋯ menu */
  const handleExportRef = useRef(handleExport);
  handleExportRef.current = handleExport;
  useEffect(() => {
    const onExportAction = (e) => {
      const d = e.detail || {};
      if (d.chartId && ownerIdRef.current && d.chartId !== ownerIdRef.current) return;
      if (d.format === 'png' || d.format === 'svg') handleExportRef.current(d.format);
    };
    window.addEventListener('chart-export-action', onExportAction);
    return () => window.removeEventListener('chart-export-action', onExportAction);
  }, []);

  const exportBtnStyle = {
    fontSize: 10,
    fontWeight: 600,
    letterSpacing: 0.4,
    padding: '3px 8px',
    borderRadius: 6,
    cursor: 'pointer',
    border: '1px solid rgba(255,255,255,0.12)',
    background: 'rgba(255,255,255,0.06)',
    color: 'var(--text-secondary, #9ca3af)',
  };

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', minHeight: '200px', ...style }}>
      {showExport && !isLoading && !error && (
        <div style={{ position: 'absolute', top: 6, right: 8, display: 'flex', gap: 4, zIndex: 3 }}>
          <button type="button" style={exportBtnStyle} title="Download as PNG" onClick={() => handleExport('png')}>
            PNG
          </button>
          <button type="button" style={exportBtnStyle} title="Download as SVG" onClick={() => handleExport('svg')}>
            SVG
          </button>
        </div>
      )}
      <div
        ref={containerRef}
        style={{ width: '100%', height: '100%', minHeight: '200px', visibility: isLoading ? 'hidden' : 'visible' }}
      />
      {isLoading && (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'flex-end', justifyContent: 'center', padding: 24, pointerEvents: 'none' }} aria-hidden="true">
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6, width: '70%', height: '55%' }}>
            {[45, 70, 35, 85, 60, 95, 50, 75].map((h, i) => (
              <div key={i} className="chart-skeleton" style={{ height: `${h}%`, width: '100%', borderRadius: '4px 4px 0 0' }} />
            ))}
          </div>
        </div>
      )}
      {error && !isLoading && (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#ef4444' }}>
          <div style={{ textAlign: 'center' }}>
            <AlertTriangle size={24} style={{ marginBottom: '8px', opacity: 0.7, display: 'inline-block' }} />
            <div style={{ fontSize: '14px', marginBottom: '4px' }}>Chart failed to render</div>
            <div style={{ fontSize: '12px', opacity: 0.7, marginBottom: '10px' }}>{error}</div>
            <button
              type="button"
              onClick={() => setRetryCount((c) => c + 1)}
              style={{ fontSize: 12, padding: '4px 12px', borderRadius: 8, border: '1px solid rgba(239,68,68,0.4)', background: 'rgba(239,68,68,0.1)', color: '#f87171', cursor: 'pointer' }}
            >
              Retry
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default EChartsRenderer;
export { EChartsRenderer };
