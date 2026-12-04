import React, { useState, useEffect } from 'react';
import { AlertCircle, Clock, Wifi, WifiOff, RefreshCw, Zap, Info, XCircle, ChevronRight, CheckCircle2, Loader2 } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { cn } from '@/lib/utils';
import { HybridSmartLoader } from './ProfessionalLoadingStates';

/**
 * ChatErrorDisplay - Beautiful error messages for chat failures
 * 
 * Handles:
 * - Rate limit errors (429)
 * - Network errors
 * - Timeout errors
 * - Generic errors
 */

const ERROR_CONFIGS = {
  rate_limit: {
    icon: Clock,
    title: "High Demand",
    color: "amber",
    background: "bg-amber-50",
    border: "border-amber-200",
    iconColor: "text-amber-700",
    suggestions: [
      "Check the Dashboard for pre-computed insights",
      "Try Chart Studio for custom visualizations",
      "Wait 1-2 minutes and retry"
    ]
  },
  network: {
    icon: WifiOff,
    title: "Connection Issue",
    color: "red",
    background: "bg-red-50",
    border: "border-red-200",
    iconColor: "text-red-700",
    suggestions: [
      "Check your internet connection",
      "Try refreshing the page",
      "The server might be temporarily unavailable"
    ]
  },
  timeout: {
    icon: Clock,
    title: "Request Timed Out",
    color: "blue",
    background: "bg-blue-50",
    border: "border-blue-200",
    iconColor: "text-blue-700",
    suggestions: [
      "Try a simpler question",
      "Break complex queries into smaller parts",
      "Check if the dataset is very large"
    ]
  },
  unavailable: {
    icon: XCircle,
    title: "Service Unavailable",
    color: "red",
    background: "bg-red-50",
    border: "border-red-200",
    iconColor: "text-red-700",
    suggestions: [
      "The AI service is temporarily down",
      "Use Dashboard for available insights",
      "Try again in a few minutes"
    ]
  },
  generic: {
    icon: AlertCircle,
    title: "Something Went Wrong",
    color: "slate",
    background: "bg-primary",
    border: "border-border",
    iconColor: "text-gray-700",
    suggestions: [
      "Try rephrasing your question",
      "Refresh and try again",
      "Contact support if the issue persists"
    ]
  }
};

/**
 * Detect error type from error message
 */
const detectErrorType = (error) => {
  const errorStr = typeof error === 'string' ? error : error?.message || error?.detail || '';
  const errorLower = errorStr.toLowerCase();

  if (errorLower.includes('429') || errorLower.includes('rate') || errorLower.includes('limit') || errorLower.includes('high demand')) {
    return 'rate_limit';
  }
  if (errorLower.includes('network') || errorLower.includes('connection') || errorLower.includes('offline')) {
    return 'network';
  }
  if (errorLower.includes('timeout') || errorLower.includes('timed out')) {
    return 'timeout';
  }
  if (errorLower.includes('unavailable') || errorLower.includes('502') || errorLower.includes('503')) {
    return 'unavailable';
  }
  return 'generic';
};

/**
 * ChatErrorDisplay Component
 */
export const ChatErrorDisplay = ({
  error,
  onRetry,
  onDismiss,
  className
}) => {
  const errorType = detectErrorType(error);
  const config = ERROR_CONFIGS[errorType];
  const Icon = config.icon;

  const errorMessage = typeof error === 'string'
    ? error
    : error?.message || error?.detail || 'An unexpected error occurred';

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10 }}
      className={cn(
        "mx-4 my-3 rounded-xl overflow-hidden",
        className
      )}
    >
      <div className={cn(
        "p-4 border",
        config.background,
        config.border
      )}>
        {/* Header */}
        <div className="flex items-start gap-3">
          <div className={cn(
            "w-10 h-10 rounded-lg flex items-center justify-center",
            "bg-surface/40"
          )}>
            <Icon className={cn("w-5 h-5", config.iconColor)} />
          </div>

          <div className="flex-1 min-w-0">
            <h4 className="font-semibold text-header text-sm mb-1">
              {config.title}
            </h4>
            <p className="text-secondary text-sm leading-relaxed">
              {errorMessage}
            </p>
          </div>

          {onDismiss && (
            <button
              onClick={onDismiss}
              aria-label="Dismiss error"
              className="p-1 hover:bg-elevated/40 rounded-lg transition-colors"
            >
              <XCircle className="w-4 h-4 text-muted" />
            </button>
          )}
        </div>

        {/* Suggestions */}
        <div className="mt-4 pt-3 border-t border-border/10">
          <p className="text-xs text-muted mb-2 flex items-center gap-1.5">
            <Info className="w-3 h-3" />
            What you can do:
          </p>
          <ul className="space-y-1.5">
            {config.suggestions.map((suggestion, i) => (
              <li key={i} className="text-sm text-secondary flex items-start gap-2">
                <span className="text-muted mt-0.5">•</span>
                {suggestion}
              </li>
            ))}
          </ul>
        </div>

        {/* Action buttons */}
        {onRetry && (
          <div className="mt-4 flex gap-2">
            <button
              onClick={onRetry}
              className={cn(
                "flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium",
                "bg-elevated/40 hover:bg-elevated/60 text-header transition-colors border border-border"
              )}
            >
              <RefreshCw className="w-4 h-4" />
              Try Again
            </button>
          </div>
        )}
      </div>
    </motion.div>
  );
};

/**
 * RateLimitBanner - Shows when approaching rate limit
 */
export const RateLimitBanner = ({
  remaining,
  total = 30,
  onClose
}) => {
  if (!total) return null; // Avoid division by zero
  const percentage = (remaining / total) * 100;
  const isLow = percentage <= 20;
  const isCritical = percentage <= 10;

  if (percentage > 50) return null; // Don't show if plenty remaining

  return (
    <motion.div
      initial={{ opacity: 0, y: -10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10 }}
      className={cn(
        "mx-4 mb-2 px-4 py-2.5 rounded-lg flex items-center justify-between",
        "border",
        isCritical
          ? "bg-red-50 border-red-200"
          : isLow
            ? "bg-amber-50 border-amber-200"
            : "bg-blue-50 border-blue-200"
      )}
    >
      <div className="flex items-center gap-2">
        <Zap className={cn(
          "w-4 h-4",
          isCritical ? "text-red-700" : isLow ? "text-amber-700" : "text-blue-700"
        )} />
        <span className="text-sm text-secondary">
          {isCritical
            ? `Only ${remaining} requests left! AI may become unavailable.`
            : isLow
              ? `${remaining} requests remaining. Consider spacing out queries.`
              : `${remaining}/${total} requests remaining`
          }
        </span>
      </div>

      {onClose && (
        <button
          onClick={onClose}
          aria-label="Close"
          className="p-1 hover:bg-elevated/10 rounded transition-colors"
        >
          <XCircle className="w-4 h-4 text-muted" />
        </button>
      )}
    </motion.div>
  );
};

/**
 * ConnectionStatus - Shows WebSocket connection state
 */
export const ConnectionStatus = ({
  isConnected,
  isReconnecting,
  className
}) => {
  return (
    <div className={cn(
      "flex items-center gap-1.5 text-xs",
      className
    )}>
      {isReconnecting ? (
        <>
          <RefreshCw className="w-3 h-3 text-yellow-700 animate-spin" />
          <span className="text-yellow-700">Reconnecting...</span>
        </>
      ) : isConnected ? (
        <>
          <Wifi className="w-3 h-3 text-green-700" />
          <span className="text-green-700">Live</span>
        </>
      ) : (
        <>
          <WifiOff className="w-3 h-3 text-red-700" />
          <span className="text-red-700">Offline</span>
        </>
      )}
    </div>
  );
};

/**
 * Professional ThinkingDots - GitHub Copilot-style smooth animation
 * Replaces TypingIndicator for a more professional look
 */
export const ThinkingDots = ({
  stage = 'analyzing', // 'analyzing' | 'processing' | 'generating' | 'reanalyzing'
  className
}) => {
  const stageMap = {
    thinking: 'analyzing',
    generating: 'generating',
    chart: 'processing',
    analyzing: 'analyzing',
    processing: 'processing',
    reanalyzing: 'reanalyzing'
  };

  return <HybridSmartLoader stage={stageMap[stage] || 'analyzing'} className={className} />;
};

/**
 * TypingIndicator - Legacy component, now uses ThinkingDots internally
 */
export const TypingIndicator = ({
  stage = 'thinking', // 'thinking' | 'generating' | 'chart'
  className
}) => {
  // Map old stages to new stages
  const stageMap = {
    thinking: 'analyzing',
    generating: 'generating',
    chart: 'processing'
  };

  return <ThinkingDots stage={stageMap[stage] || 'analyzing'} className={className} />;
};

/**
 * ThinkingSteps - GitHub Copilot-style collapsible step transparency
 * Shows the AI pipeline steps in real-time before and during response generation.
 */
export const ThinkingSteps = ({ steps, isStreaming = false, className }) => {
  const [isOpen, setIsOpen] = useState(true);

  // Auto-collapse when streaming content starts arriving
  useEffect(() => {
    if (isStreaming) setIsOpen(false);
  }, [isStreaming]);

  if (!steps || steps.length === 0) return null;

  return (
    <div className={cn('select-none', className)}>
      <button
        type="button"
        onClick={() => setIsOpen(v => !v)}
        className="flex items-center gap-1 text-muted hover:text-secondary transition-colors group"
      >
        <ChevronRight
          size={13}
          className={cn(
            'transition-transform duration-200 text-muted group-hover:text-secondary',
            isOpen && 'rotate-90'
          )}
        />
        <span className="text-xs text-muted font-medium">
          {isStreaming ? `Used ${steps.length} steps` : 'Thinking...'}
        </span>
      </button>

      <AnimatePresence initial={false}>
        {isOpen && (
          <motion.div
            key="steps"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.15 }}
            className="overflow-hidden"
          >
            <div className="mt-1.5 ml-4 flex flex-col gap-1.5 pb-1">
              {steps.map((step, i) => {
                const isActive = i === steps.length - 1 && !isStreaming;
                return (
                  <div key={i} className="flex items-center gap-2">
                    {isActive ? (
                      <Loader2 size={11} className="text-accent-primary animate-spin shrink-0" />
                    ) : (
                      <CheckCircle2 size={11} className="text-muted shrink-0" />
                    )}
                    <span className={cn(
                      'text-xs',
                      isActive ? 'text-secondary' : 'text-muted'
                    )}>
                      {step}
                    </span>
                  </div>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default ChatErrorDisplay;
