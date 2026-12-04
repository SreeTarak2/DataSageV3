/**
 * ModernReasoningBlock — Live analysis status (Gemini-style)
 *
 * Shows real server-reported work stages with server timestamps:
 * - shimmer "Thinking" header + live elapsed timer while streaming
 * - expandable step list with check / pulse indicators and per-step durations
 * - no vertical rail; persisted messages show "Thought for Xs" with checks
 */
import React, { useState, useEffect, useMemo, useRef, memo } from 'react';
import { Loader2, ChevronDown, Check } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import './ModernReasoningBlock.css';

const stepTs = (step) => (typeof step === 'object' && step ? Number(step.ts) : NaN);
const stepElapsedMs = (step) =>
  typeof step === 'object' && step ? Number(step.elapsed_ms) : NaN;
const stepLabel = (step) =>
  typeof step === 'string' ? step : step?.label || 'Processing step';

const formatElapsed = (secs) => {
  const s = Math.max(0, Number(secs) || 0);
  if (s >= 60) {
    const m = Math.floor(s / 60);
    return `${m}m ${(s % 60).toFixed(1)}s`;
  }
  return `${s.toFixed(1)}s`;
};

const ModernReasoningBlock = memo(({ thinkingSteps = [], isStreaming = true }) => {
  const [isExpanded, setIsExpanded] = useState(true);
  const [now, setNow] = useState(() => Date.now() / 1000);
  // Fixed fallback start: without it, `now - now` pins the timer at 0.0s
  // until the first server-timestamped step arrives.
  const mountTsRef = useRef(Date.now() / 1000);

  const steps = useMemo(
    () => (Array.isArray(thinkingSteps) ? thinkingSteps : []),
    [thinkingSteps]
  );
  const firstTs = steps.map(stepTs).find((t) => Number.isFinite(t) && t > 0);

  // Live timer: prefer the first server timestamp so the clock reflects the
  // real request start, not this component's mount time.
  useEffect(() => {
    if (!isStreaming) return;
    const interval = setInterval(() => setNow(Date.now() / 1000), 100);
    return () => clearInterval(interval);
  }, [isStreaming]);

  const startTs = firstTs || mountTsRef.current;

  // Auto-collapse once the answer has finished streaming.
  useEffect(() => {
    if (!isStreaming) setIsExpanded(false);
  }, [isStreaming]);

  if (steps.length === 0 && !isStreaming) return null;

  const currentStep = steps[steps.length - 1];
  const currentLabel = currentStep ? stepLabel(currentStep) : null;
  const elapsed = isStreaming
    ? now - startTs
    : (() => {
        const tsList = steps.map(stepTs).filter((t) => Number.isFinite(t) && t > 0);
        return tsList.length >= 2 ? tsList[tsList.length - 1] - tsList[0] : 0;
      })();

  const headerLabel = isStreaming
    ? currentLabel || 'Thinking'
    : steps.length > 0
      ? `Thought for ${formatElapsed(elapsed)}`
      : 'Analysis steps';

  return (
    <div className="mrb mb-2 text-xs font-sans">
      {/* Header trigger — Gemini-style shimmer while thinking */}
      <div className="mrb__header inline-flex items-center gap-1.5 py-0.5 text-secondary">
        {isStreaming && (
          <Loader2 size={13} className="animate-spin text-secondary shrink-0" />
        )}
        <span
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className={`mrb__label text-[12px] font-medium tracking-tight ${isStreaming ? 'mrb__shimmer' : ''}`}
        >
          {isStreaming ? 'Thinking' : headerLabel}
        </span>
        {isStreaming && currentLabel && (
          <span className="text-[12px] text-muted">· {currentLabel}</span>
        )}
        {isStreaming && (
          <span aria-live="off" className="text-[12px] font-medium tracking-tight text-muted tabular-nums">
            ({formatElapsed(elapsed)})
          </span>
        )}
        {steps.length > 0 && (
          <button
            type="button"
            onClick={() => setIsExpanded(!isExpanded)}
            aria-expanded={isExpanded}
            aria-label={isExpanded ? 'Hide analysis stages' : 'Show analysis stages'}
            className="inline-flex items-center rounded p-0.5 text-muted hover:text-primary transition-colors"
          >
            <ChevronDown
              size={12}
              className={`transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''}`}
            />
          </button>
        )}
      </div>

      {/* Step list — no vertical rail, icon-led rows with real durations */}
      <AnimatePresence initial={false}>
        {isExpanded && steps.length > 0 && (
          <motion.div
            key="steps"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: 'easeInOut' }}
            className="overflow-hidden"
          >
            <ul className="mrb__steps mt-1.5 space-y-1.5 font-sans">
              {steps.map((step, idx) => {
                const isCurrent = isStreaming && idx === steps.length - 1;
                const isDone = !isStreaming || idx < steps.length - 1;
                const ts = stepTs(step);
                const prevTs = stepTs(steps[idx - 1]);
                const em = stepElapsedMs(step);
                const prevEm = stepElapsedMs(steps[idx - 1]);
                let duration = null;
                if (Number.isFinite(ts) && Number.isFinite(prevTs) && ts > prevTs) {
                  duration = ts - prevTs;
                } else if (Number.isFinite(em) && Number.isFinite(prevEm) && em > prevEm) {
                  duration = (em - prevEm) / 1000; // server cumulative elapsed -> per-step
                }
                return (
                  <li key={idx} className="mrb__step flex items-center gap-2">
                    {isDone ? (
                      <Check size={12} className="mrb__check shrink-0" strokeWidth={2.5} />
                    ) : (
                      <span className="mrb__pulse w-1.5 h-1.5 rounded-full shrink-0" />
                    )}
                    <span
                      aria-current={isCurrent ? 'step' : undefined}
                      className={`text-[11.5px] leading-none ${
                        isCurrent ? 'text-primary font-medium' : 'text-secondary'
                      }`}
                    >
                      {stepLabel(step)}
                    </span>
                    {duration !== null && (
                      <span className="mrb__dur ml-auto text-[10.5px] text-muted tabular-nums">
                        {formatElapsed(duration)}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
});

ModernReasoningBlock.displayName = 'ModernReasoningBlock';

export default ModernReasoningBlock;
