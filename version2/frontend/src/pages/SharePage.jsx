import React, { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Loader2, BarChart3, Link2Off, ArrowRight } from 'lucide-react';
import { shareAPI } from '@/services/api';
import ChartRenderer from '@/components/features/charts/ChartRenderer';
import Logo from '@/components/common/Logo';

// Shared responses can be JSON-wrapped by the LLM — unwrap to plain text.
const extractText = (content) => {
  if (!content || typeof content !== 'string') return content || '';
  const trimmed = content.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return content;
  try {
    const parsed = JSON.parse(trimmed);
    return parsed.response || parsed.response_text || parsed.text ||
      parsed.content || parsed.answer || parsed.message || content;
  } catch {
    return content;
  }
};

const hasChart = (msg) =>
  !!msg.chart_config && Array.isArray(msg.chart_config.data) && msg.chart_config.data.length > 0;

function SharePage() {
  const { token } = useParams();
  const [state, setState] = useState({ loading: true, data: null, error: null });

  useEffect(() => {
    let cancelled = false;
    setState({ loading: true, data: null, error: null });
    shareAPI.getShared(token)
      .then((res) => {
        if (!cancelled) setState({ loading: false, data: res.data, error: null });
      })
      .catch((err) => {
        if (cancelled) return;
        const notFound = err?.response?.status === 404;
        setState({
          loading: false,
          data: null,
          error: notFound
            ? 'This share link is invalid or has been revoked by its owner.'
            : 'Could not load this shared analysis. Please try again later.',
        });
      });
    return () => { cancelled = true; };
  }, [token]);

  const { loading, data, error } = state;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-200 flex flex-col">
      {/* Header */}
      <header className="border-b border-slate-800/80 sticky top-0 bg-slate-950/90 backdrop-blur z-10">
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center gap-3">
          <Logo size={22} />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-slate-100 truncate">
              {data?.title || 'Shared analysis'}
            </p>
            <p className="text-xs text-slate-500 truncate">
              {data ? `Analysis of ${data.dataset_name}` : 'Signal — shared view'}
            </p>
          </div>
          <span className="text-[10px] uppercase tracking-wider text-slate-500 border border-slate-800 rounded-full px-2 py-1">
            Read-only
          </span>
          <Link
            to="/register"
            className="hidden sm:inline-flex items-center gap-1 text-xs font-medium text-orange-400 hover:text-orange-300 transition-colors"
          >
            Analyze your own data <ArrowRight size={12} />
          </Link>
        </div>
      </header>

      {/* Body */}
      <main className="flex-1 w-full max-w-3xl mx-auto px-4 py-6">
        {loading && (
          <div className="flex flex-col items-center gap-3 py-24 text-slate-500">
            <Loader2 className="w-6 h-6 animate-spin text-orange-400" />
            <p className="text-sm">Loading shared analysis...</p>
          </div>
        )}

        {!loading && error && (
          <div className="flex flex-col items-center gap-3 py-24 text-center">
            <Link2Off className="w-8 h-8 text-slate-600" />
            <p className="text-sm text-slate-400 max-w-sm">{error}</p>
          </div>
        )}

        {!loading && !error && data && (
          <div className="flex flex-col gap-6">
            {(data.messages || []).map((msg, i) => (
              <div key={msg.id || i} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                    msg.role === 'user'
                      ? 'bg-orange-500/15 border border-orange-500/25 text-slate-100 rounded-br-sm'
                      : 'bg-slate-900/80 border border-slate-800 text-slate-300 rounded-bl-sm'
                  }`}
                >
                  <div className="prose prose-invert prose-sm max-w-none [&>*:first-child]:mt-0 [&>*:last-child]:mb-0">
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>
                      {extractText(msg.content)}
                    </ReactMarkdown>
                  </div>
                  {hasChart(msg) && (
                    <div className="mt-3 rounded-lg overflow-hidden border border-slate-800 bg-slate-950/60">
                      <div className="px-3 py-2 text-[11px] font-medium text-slate-400 border-b border-slate-800 flex items-center gap-1.5">
                        <BarChart3 size={12} className="text-orange-400" />
                        {msg.chart_config.layout?.title?.text || msg.chart_config.layout?.title || 'Visualization'}
                      </div>
                      <ChartRenderer
                        data={msg.chart_config.data}
                        layout={{
                          ...msg.chart_config.layout,
                          paper_bgcolor: 'transparent',
                          plot_bgcolor: 'transparent',
                          font: { color: '#94a3b8', size: 11 },
                          margin: { t: 20, b: 50, l: 50, r: 12 },
                          height: 300,
                          xaxis: { ...(msg.chart_config.layout?.xaxis || {}), gridcolor: 'rgba(255,255,255,0.06)' },
                          yaxis: { ...(msg.chart_config.layout?.yaxis || {}), gridcolor: 'rgba(255,255,255,0.06)' },
                        }}
                        config={{ displayModeBar: false, responsive: true }}
                        componentId={`share-chart-${msg.id || i}`}
                        exportName={msg.chart_config.layout?.title?.text || 'chart'}
                      />
                    </div>
                  )}
                </div>
              </div>
            ))}
            {(data.messages || []).length === 0 && (
              <p className="text-center text-sm text-slate-500 py-16">This shared analysis is empty.</p>
            )}
            <p className="text-center text-[11px] text-slate-600 pt-4 border-t border-slate-900">
              Shared with Signal · {data.dataset_name}
              {data.created_at && <> · {new Date(data.created_at).toLocaleDateString()}</>}
            </p>
          </div>
        )}
      </main>
    </div>
  );
}

export default SharePage;
