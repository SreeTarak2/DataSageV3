import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Info, Maximize2, X, Download } from 'lucide-react';
import { dashboardAPI } from '../../../services/api';

const cellStyle = (value) => {
  const abs = Math.min(Math.abs(value), 1);
  if (value > 0) return { background: `rgba(59, 130, 246, ${0.08 + abs * 0.82})` };
  if (value < 0) return { background: `rgba(239, 68, 68, ${0.08 + abs * 0.82})` };
  return { background: 'var(--bg-elevated)' };
};

const strengthLabel = (value) => {
  const abs = Math.abs(value);
  if (abs >= 0.7) return 'Strong';
  if (abs >= 0.4) return 'Moderate';
  return 'Weak';
};

const CorrelationMatrix = ({
  datasetId,
  title = 'Variable Correlations',
  data: providedData = null,
}) => {
  const [data, setData] = useState(providedData);
  const [loading, setLoading] = useState(!providedData);
  const [error, setError] = useState(null);
  const [hoveredCell, setHoveredCell] = useState(null);
  const [isMaximized, setIsMaximized] = useState(false);

  useEffect(() => {
    if (providedData) {
      setData(providedData);
      setLoading(false);
      setError(null);
      return;
    }
    if (!datasetId) return;

    let cancelled = false;
    const fetchCorrelation = async () => {
      try {
        setLoading(true);
        setError(null);
        const res = await dashboardAPI.getCorrelation(datasetId);
        if (!cancelled) setData(res.data);
      } catch (err) {
        if (!cancelled) {
          setError(err?.response?.data?.detail || err?.message || 'Failed to fetch correlation data');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    fetchCorrelation();
    return () => {
      cancelled = true;
    };
  }, [datasetId, providedData]);

  const handleDownload = () => {
    if (!data?.columns?.length) return;
    const rows = [['', ...data.columns]];
    data.matrix.forEach((row, i) => rows.push([data.columns[i], ...row]));
    const csv = rows.map((r) => r.map((v) => `"${v}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const a = Object.assign(document.createElement('a'), {
      href: url,
      download: `correlations-${datasetId || 'dataset'}.csv`,
    });
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) {
    return (
      <div
        className="flex items-center justify-center h-64 rounded-xl animate-pulse"
        style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}
      >
        <div className="text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>
          Computing correlation matrix…
        </div>
      </div>
    );
  }

  if (error || !data?.columns?.length) {
    return (
      <div
        className="flex items-center justify-center h-64 rounded-xl border border-dashed"
        style={{ background: 'var(--bg-elevated)', borderColor: 'var(--border)' }}
      >
        <div className="text-sm text-center px-4" style={{ color: 'var(--text-secondary)' }}>
          {error || 'No correlation data available — this dataset needs at least two numeric columns.'}
        </div>
      </div>
    );
  }

  const { columns, matrix } = data;

  return (
    <motion.div
      layout
      className={`relative rounded-xl p-4 sm:p-5 flex flex-col ${
        isMaximized ? 'fixed inset-3 sm:inset-6 z-50' : 'h-full'
      }`}
      style={{
        background: 'var(--bg-surface)',
        border: '1px solid var(--border)',
        boxShadow: isMaximized ? '0 24px 60px rgba(0,0,0,0.35)' : 'none',
      }}
    >
      <div className="flex items-start justify-between gap-3 mb-4">
        <div className="min-w-0">
          <h3
            className="text-sm sm:text-base font-semibold flex items-center gap-2"
            style={{ color: 'var(--text-primary)' }}
          >
            <span className="truncate">{title}</span>
            <span className="group relative shrink-0">
              <Info size={14} style={{ color: 'var(--text-muted)' }} className="cursor-help" />
              <span
                className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 w-52 p-2 rounded-lg text-xs opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none z-20"
                style={{
                  background: 'var(--bg-elevated)',
                  color: 'var(--text-secondary)',
                  border: '1px solid var(--border)',
                }}
              >
                Pearson correlation (-1 to +1) between numeric variables.
              </span>
            </span>
          </h3>
          <p className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>
            {data.sample_size?.toLocaleString?.() ?? data.sample_size} complete observations
          </p>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleDownload}
            className="p-2 rounded-lg transition-colors hover:bg-[var(--bg-active)]"
            style={{ color: 'var(--text-secondary)' }}
            title="Download matrix as CSV"
          >
            <Download size={16} />
          </button>
          <button
            type="button"
            onClick={() => setIsMaximized((v) => !v)}
            className="p-2 rounded-lg transition-colors hover:bg-[var(--bg-active)]"
            style={{ color: 'var(--text-secondary)' }}
            title={isMaximized ? 'Close' : 'Maximize'}
          >
            {isMaximized ? <X size={16} /> : <Maximize2 size={16} />}
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-auto">
        <div
          className="grid"
          style={{
            gridTemplateColumns: `minmax(72px, auto) repeat(${columns.length}, minmax(34px, 1fr))`,
            minWidth: columns.length * 40 + 80,
          }}
        >
          <div className="h-9" />
          {columns.map((col, i) => (
            <div
              key={`header-${i}`}
              className="h-9 text-[10px] font-medium px-0.5 flex items-end justify-center text-center truncate"
              style={{ color: 'var(--text-secondary)' }}
              title={col}
            >
              <span className="truncate max-w-[64px]">{col.replace(/_/g, ' ')}</span>
            </div>
          ))}

          {matrix.map((row, i) => (
            <React.Fragment key={`row-${i}`}>
              <div
                className="pr-2 py-0.5 text-[10px] sm:text-[11px] font-medium flex items-center justify-end text-right border-r truncate"
                style={{ color: 'var(--text-secondary)', borderColor: 'var(--border)' }}
                title={columns[i]}
              >
                <span className="truncate max-w-[96px]">{columns[i].replace(/_/g, ' ')}</span>
              </div>
              {row.map((val, j) => (
                <div
                  key={`cell-${i}-${j}`}
                  onMouseEnter={() => setHoveredCell({ r: i, c: j, val })}
                  onMouseLeave={() => setHoveredCell(null)}
                  className="aspect-square m-[1px] rounded-[3px] relative flex items-center justify-center cursor-pointer"
                  style={cellStyle(val)}
                >
                  {Math.abs(val) > 0.4 && (
                    <span
                      className="text-[9px] font-bold tabular-nums"
                      style={{ color: Math.abs(val) > 0.6 ? '#fff' : 'var(--text-primary)' }}
                    >
                      {val.toFixed(2)}
                    </span>
                  )}

                  {hoveredCell?.r === i && hoveredCell?.c === j && (
                    <div
                      className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 p-2 rounded-md text-[10px] z-30 whitespace-nowrap pointer-events-none"
                      style={{
                        background: 'var(--bg-elevated)',
                        color: 'var(--text-primary)',
                        border: '1px solid var(--border)',
                        boxShadow: '0 8px 24px rgba(0,0,0,0.25)',
                      }}
                    >
                      <div className="font-bold" style={{ color: 'var(--accent-primary)' }}>
                        {columns[i]} × {columns[j]}
                      </div>
                      <div className="mt-1">
                        r ={' '}
                        <span style={{ color: val >= 0 ? '#3b82f6' : '#ef4444' }}>
                          {val.toFixed(3)}
                        </span>
                      </div>
                      <div className="uppercase tracking-tight mt-0.5" style={{ color: 'var(--text-muted)' }}>
                        {strengthLabel(val)} {val >= 0 ? 'positive' : 'negative'}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </React.Fragment>
          ))}
        </div>
      </div>

      <div
        className="mt-4 pt-3 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-[10px] font-medium border-t"
        style={{ color: 'var(--text-muted)', borderColor: 'var(--border)' }}
      >
        <span className="flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-sm" style={{ background: '#ef4444' }} />
          Strong negative (-1.0)
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-sm" style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)' }} />
          No correlation (0.0)
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-sm" style={{ background: '#3b82f6' }} />
          Strong positive (1.0)
        </span>
      </div>
    </motion.div>
  );
};

export default CorrelationMatrix;
