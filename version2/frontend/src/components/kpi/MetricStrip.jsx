import React from 'react';
import { motion } from 'framer-motion';
import { RefreshCw, Target } from 'lucide-react';
import MetricCard from './MetricCard';

/**
 * MetricStrip — responsive grid of MetricCard components.
 *
 * Handles the collective states:
 *  - loading with skeleton fallback
 *  - empty (no metrics)
 *  - error banner
 *  - healthy metric grid
 *
 * Props:
 *  - metrics : Array<MetricCardProps>
 *  - loading : boolean
 *  - error   : string | null
 *  - onRefresh : function — called when user clicks Refresh
 *  - onMetricClick : function(metric, index) — drill-down handler
 *  - maxCards : number (default 6)
 *  - title   : string (default "Key Metrics")
 *  - trailing : optional node rendered next to the refresh control
 */
const MetricStrip = ({
  metrics = [],
  loading = false,
  error = null,
  onRefresh,
  onMetricClick,
  maxCards = 6,
  title = 'Key Metrics',
  trailing = null,
}) => {
  // Loading state — show skeleton grid
  if (loading && metrics.length === 0) {
    return (
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border)]">
              <Target className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
            </div>
            <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{title}</span>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {Array.from({ length: Math.min(maxCards, 4) }).map((_, i) => (
            <MetricCard key={`skel-${i}`} title="" value={null} loading />
          ))}
        </div>
      </section>
    );
  }

  // Error state with no data
  if (error && metrics.length === 0) {
    return (
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border)]">
              <Target className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
            </div>
            <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{title}</span>
          </div>
        </div>
        <div className="p-6 rounded-2xl bg-[var(--bg-surface)] border border-red-500/20 text-center">
          <p className="text-sm text-red-400/70">{error}</p>
          {onRefresh && (
            <button onClick={onRefresh} className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-red-400/70 border border-red-500/20 hover:bg-red-500/10 transition-colors">
              <RefreshCw className="w-3 h-3" />
              Retry
            </button>
          )}
        </div>
      </section>
    );
  }

  // Empty state
  if (!loading && metrics.length === 0) {
    return (
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border)]">
              <Target className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
            </div>
            <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{title}</span>
          </div>
        </div>
        <div className="p-8 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border)] text-center">
          <Target className="w-8 h-8 mx-auto mb-3" style={{ color: 'var(--text-muted)', opacity: 0.4 }} />
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>No metrics available</p>
          <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>KPIs will appear here once generated</p>
        </div>
      </section>
    );
  }

  // Live data
  const visibleMetrics = metrics.slice(0, maxCards);

  return (
    <section className="space-y-3">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <div className="p-1.5 rounded-lg bg-[var(--accent-secondary-light)] border border-[var(--border)]">
            <Target className="w-3.5 h-3.5" style={{ color: 'var(--accent-secondary)' }} />
          </div>
          <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{title}</span>
          <span className="px-1.5 py-0.5 rounded-md text-xs font-medium tabular-nums bg-[var(--bg-elevated)] border border-[var(--border)]" style={{ color: 'var(--text-secondary)' }}>
            {visibleMetrics.length}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {trailing}
          {onRefresh && (
            <button
              onClick={onRefresh}
              disabled={loading}
              className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-[var(--border)] hover:bg-[var(--bg-elevated)] transition-all disabled:opacity-30"
              style={{ color: 'var(--text-muted)' }}
              title="Refresh metrics"
              aria-label="Refresh metrics"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          )}
        </div>
      </div>

      {/* Card grid — four across on wide screens keeps the strip scannable */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {visibleMetrics.map((metric, index) => (
          <motion.div
            key={metric.id || metric.title || index}
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: index * 0.04, duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
          >
            <MetricCard
              {...metric}
              emphasis={index === 0}
              onClick={onMetricClick ? () => onMetricClick(metric, index) : undefined}
            />
          </motion.div>
        ))}
      </div>
    </section>
  );
};

export default MetricStrip;
