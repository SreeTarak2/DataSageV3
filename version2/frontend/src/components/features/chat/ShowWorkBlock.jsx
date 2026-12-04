/**
 * ShowWorkBlock — verifiable answer provenance ("show your work")
 *
 * Renders the SQL the agent actually ran, with row count and execution
 * time, in a collapsed-by-default expander. If the query failed, the
 * attempted SQL + error are shown honestly instead.
 */
import React, { useState, memo } from 'react';
import { ChevronDown, Check, Copy, Database } from 'lucide-react';
import './ShowWorkBlock.css';

const formatMs = (ms) => {
  const v = Number(ms);
  if (!Number.isFinite(v) || v <= 0) return null;
  if (v >= 1000) return `${(v / 1000).toFixed(1)}s`;
  return `${Math.round(v)}ms`;
};

const ShowWorkBlock = memo(({ showWork }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!showWork || !showWork.sql) return null;

  const { sql, row_count, execution_time_ms, error } = showWork;
  const dur = formatMs(execution_time_ms);
  const meta = [
    error ? 'failed' : `${Number(row_count) || 0} rows`,
    dur,
  ].filter(Boolean).join(' · ');

  const copySql = async () => {
    try {
      await navigator.clipboard.writeText(sql);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable */
    }
  };

  return (
    <div className={`swb ${error ? 'swb--error' : ''}`}>
      <button
        type="button"
        className="swb__header"
        onClick={() => setIsOpen((v) => !v)}
        aria-expanded={isOpen}
        aria-label={isOpen ? 'Hide the SQL behind this answer' : 'Show the SQL behind this answer'}
      >
        <Database size={12} className="swb__icon shrink-0" />
        <span className="swb__title">Show work</span>
        {meta && <span className="swb__meta">{meta}</span>}
        <ChevronDown
          size={12}
          className={`swb__chevron transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`}
        />
      </button>

      {isOpen && (
        <div className="swb__body">
          <div className="swb__toolbar">
            <span className="swb__lang">SQL</span>
            <button type="button" className="swb__copy" onClick={copySql}>
              {copied ? <Check size={11} /> : <Copy size={11} />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <pre className="swb__code"><code>{sql}</code></pre>
          {error && <div className="swb__error">{String(error)}</div>}
        </div>
      )}
    </div>
  );
});

ShowWorkBlock.displayName = 'ShowWorkBlock';

export default ShowWorkBlock;
