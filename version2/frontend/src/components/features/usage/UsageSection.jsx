import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Coins,
  KeyRound,
  Loader2,
  RefreshCw,
  Zap,
} from "lucide-react";
import { usageAPI } from "../../../services/api";
import { cn } from "../../../lib/utils";

const RANGES = [
  { days: 7, label: "7D" },
  { days: 30, label: "30D" },
  { days: 90, label: "90D" },
];

/* Friendly labels for the internal OpenRouter model keys recorded by the
   cost tracker. Unknown keys fall back to the raw key. */
const MODEL_LABELS = {
  gemini_flash_lite: "Gemini 2.5 Flash Lite",
  mistral_small_32: "Mistral Small 3.2 24B",
  deepseek_v32: "DeepSeek V3.2",
  deepseek_v4_flash: "DeepSeek V4 Flash",
  tngtech_deepseek_r1t2_chimera: "DeepSeek R1T2 Chimera",
  minimax_m25: "MiniMax M2.5",
  "qwen_2.5_72b": "Qwen 2.5 72B Instruct",
  mistral_nemo: "Mistral Nemo 12B",
  gemini_flash_lite_intent: "Gemini Flash Intent",
};

const nf = new Intl.NumberFormat("en-US");

const formatNumber = (value) => nf.format(Number(value) || 0);

const formatTokens = (value) => {
  const n = Number(value) || 0;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return nf.format(n);
};

const formatCost = (cents) => {
  const dollars = (Number(cents) || 0) / 100;
  if (dollars === 0) return "$0.00";
  if (dollars < 0.01) return `$${dollars.toFixed(4)}`;
  return `$${dollars.toFixed(2)}`;
};

const formatDate = (iso) => {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
};

const modelLabel = (model) => MODEL_LABELS[model] || model;

const PROVIDER_LABELS = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  deepseek: "DeepSeek",
  google: "Google",
  mistral: "Mistral",
  glm: "GLM (Z.ai)",
};

const readSelectedProvider = () => {
  try {
    const selection = JSON.parse(localStorage.getItem("signal-chat-model") || "null");
    return typeof selection?.provider === "string" ? selection.provider : null;
  } catch {
    return null;
  }
};

const formatProviderMoney = (amount, currency) => {
  if (amount == null) return "—";
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: currency || "USD",
      maximumFractionDigits: 2,
    }).format(Number(amount));
  } catch {
    return `${currency || ""} ${Number(amount).toFixed(2)}`.trim();
  }
};

const SourceBadge = ({ source, provider }) => {
  const isByok = source === "byok";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide",
        isByok
          ? "bg-[var(--accent-primary)]/15 text-[var(--accent-primary)]"
          : "bg-[var(--bg-secondary)] text-[var(--text-muted)] border border-[var(--border)]/60"
      )}
    >
      {isByok ? <KeyRound className="w-2.5 h-2.5" /> : null}
      {isByok ? provider || "BYOK" : "Platform"}
    </span>
  );
};

const StatCard = ({ icon, label, value, sub, accent }) => {
  const Icon = icon;
  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)]/40 p-4">
      <div className="flex items-center gap-2 text-[12px] font-medium text-[var(--text-secondary)]">
        <span
          className={cn(
            "flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)]",
            accent
          )}
        >
          <Icon className="h-3.5 w-3.5" />
        </span>
        {label}
      </div>
      <p className="mt-3 text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
        {value}
      </p>
      {sub ? (
        <p className="mt-1 text-[12px] text-[var(--text-muted)]">{sub}</p>
      ) : null}
    </div>
  );
};

const Skeleton = () => (
  <div className="space-y-6">
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {[0, 1, 2, 3].map((i) => (
        <div
          key={i}
          className="h-[104px] animate-pulse rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)]/30"
        />
      ))}
    </div>
    <div className="h-24 animate-pulse rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)]/30" />
    <div className="h-56 animate-pulse rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)]/30" />
  </div>
);

const UsageSection = () => {
  const [days, setDays] = useState(30);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selectedProvider] = useState(readSelectedProvider);

  const load = useCallback(async (range) => {
    setLoading(true);
    setError(null);
    try {
      const res = await usageAPI.getSummary(range, selectedProvider);
      setData(res.data);
    } catch (err) {
      setError(
        err?.response?.data?.detail ||
          "Could not load usage data. Please try again."
      );
    } finally {
      setLoading(false);
    }
  }, [selectedProvider]);

  useEffect(() => {
    load(days);
  }, [days, load]);

  const maxDailyCost = useMemo(() => {
    if (!data?.daily?.length) return 0;
    return Math.max(...data.daily.map((d) => Number(d.cost_cents) || 0), 0);
  }, [data]);

  const models = data?.models || [];
  const totals = data?.totals;
  const today = data?.today;
  const providerLimit = data?.provider_limit;

  const budgetPct = Math.min(Math.max(today?.budget_used_pct || 0, 0), 100);
  const budgetColor =
    budgetPct >= 90
      ? "bg-rose-500"
      : budgetPct >= 70
        ? "bg-amber-500"
        : "bg-emerald-500";
  const budgetRemaining = Math.max(
    0,
    (today?.budget_cents || 0) - (today?.cost_cents || 0)
  );
  const providerLabel = PROVIDER_LABELS[selectedProvider] || selectedProvider;
  const providerLimitLabel = selectedProvider
    ? `${providerLabel} ${providerLimit?.kind === "balance" ? "balance" : "limit"}`
    : "Platform budget remaining";
  const providerLimitValue = !selectedProvider
    ? formatCost(budgetRemaining)
    : providerLimit?.status === "available"
      ? formatProviderMoney(providerLimit.amount, providerLimit.currency)
      : providerLimit?.status === "no_limit"
        ? "No cap set"
        : providerLimit?.status === "not_configured"
          ? "No saved key"
          : "Unavailable";
  const providerLimitSub = !selectedProvider
    ? `${budgetPct.toFixed(1)}% of DataSage daily cap used`
    : providerLimit?.status === "available"
      ? providerLimit.kind === "balance"
        ? "Available provider account balance"
        : `${providerLimit.period || "Provider-reported"} spend cap${providerLimit.used != null ? ` · ${formatProviderMoney(providerLimit.used, providerLimit.currency)} used` : ""}`
      : providerLimit?.message || "Provider account limit is not available for this key";

  /* ── Header + range controls ───────────────────────────────────────────── */
  const header = (
    <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
      <div>
        <h3 className="text-xl font-semibold text-[var(--text-primary)]">
          API Usage
        </h3>
        <p className="mt-1 text-[15px] text-[var(--text-secondary)]">
          Provider-reported usage where available; local estimates otherwise.
          Platform cost is separate from charges billed to your own API key.
        </p>
      </div>

      <div className="flex items-center gap-2">
        <div className="flex rounded-lg border border-[var(--border)] bg-[var(--bg-elevated)]/40 p-0.5">
          {RANGES.map((range) => (
            <button
              key={range.days}
              type="button"
              onClick={() => setDays(range.days)}
              className={cn(
                "rounded-md px-3 py-1.5 text-[12px] font-medium transition-colors",
                days === range.days
                  ? "bg-[var(--accent-primary)] text-header"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-active)] hover:text-[var(--text-primary)]"
              )}
            >
              {range.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => load(days)}
          disabled={loading}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-active)] hover:text-[var(--text-primary)] disabled:opacity-50"
          title="Refresh usage"
        >
          <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
        </button>
      </div>
    </div>
  );

  if (error) {
    return (
      <div>
        {header}
        <div className="flex items-start gap-3 rounded-lg border border-amber-500/25 bg-amber-500/5 p-4">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
          <div className="flex-1">
            <p className="text-[13px] font-medium text-[var(--text-primary)]">
              Usage data unavailable
            </p>
            <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">
              {error}
            </p>
          </div>
          <button
            type="button"
            onClick={() => load(days)}
            className="rounded-lg border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-1.5 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-active)]"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (loading && !data) {
    return (
      <div>
        {header}
        <Skeleton />
      </div>
    );
  }

  if (!data) return null;

  return (
    <div>
      {header}

      {!data.cost_tracking_enabled ? (
        <div className="mb-6 flex items-start gap-3 rounded-lg border border-amber-500/25 bg-amber-500/5 p-4">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
          <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">
            LLM cost tracking is currently disabled on this deployment, so usage
            numbers may be empty. Ask an administrator to enable
            <code className="mx-1 rounded bg-[var(--bg-secondary)] px-1.5 py-0.5 text-[11px] text-[var(--text-primary)]">
              LLM_COST_TRACKING_ENABLED
            </code>
            to start collecting data.
          </p>
        </div>
      ) : null}

      {/* Today's stats */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          icon={Coins}
          label="Spend today"
          value={formatCost(today?.cost_cents)}
          sub="DataSage platform-billed usage"
          accent="text-emerald-500"
        />
        <StatCard
          icon={Zap}
          label="Tokens today"
          value={formatTokens(today?.total_tokens)}
          sub={`${formatTokens(today?.byok_tokens)} via BYOK`}
          accent="text-[var(--accent-primary)]"
        />
        <StatCard
          icon={Activity}
          label="API calls today"
          value={formatNumber(today?.call_count)}
          sub={`${formatNumber(today?.byok_call_count)} BYOK calls`}
          accent="text-sky-500"
        />
        <StatCard
          icon={BarChart3}
          label={providerLimitLabel}
          value={providerLimitValue}
          sub={providerLimitSub}
          accent={
            selectedProvider
              ? "text-[var(--accent-primary)]"
              : budgetPct >= 90
                ? "text-rose-500"
                : budgetPct >= 70
                  ? "text-amber-500"
                  : "text-emerald-500"
          }
        />
      </div>

      {/* Budget bar */}
      <div className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)]/40 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--text-primary)]">
            <span
              className={cn("h-2 w-2 rounded-full", budgetColor)}
              aria-hidden="true"
            />
            DataSage platform budget
            {today?.blocked ? (
              <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-rose-400">
                Blocked
              </span>
            ) : null}
          </div>
          <span className="text-[12px] text-[var(--text-secondary)]">
            {formatCost(today?.cost_cents)} used ·{" "}
            {formatCost(budgetRemaining)} left
          </span>
        </div>
        <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[var(--bg-secondary)]">
          <div
            className={cn("h-full rounded-full transition-all", budgetColor)}
            style={{ width: `${budgetPct}%` }}
            role="progressbar"
            aria-valuenow={budgetPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="DataSage platform daily budget used"
          />
        </div>
        <p className="mt-2 text-[11px] text-[var(--text-muted)]">
          This cap applies only to requests billed through DataSage. BYOK usage
          is billed by your provider and does not count against it.
        </p>
      </div>

      {/* Daily spend chart */}
      <div className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)]/40 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-[14px] font-semibold text-[var(--text-primary)]">
              Daily spend
            </h4>
            <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
              {formatCost(totals?.cost_cents)} across{" "}
              {formatNumber(totals?.call_count)} calls in the last{" "}
              {data.days} days
            </p>
          </div>
          <span className="text-[12px] text-[var(--text-muted)]">
            {formatTokens(totals?.total_tokens)} tokens
          </span>
        </div>

        {maxDailyCost > 0 ? (
          <>
            <div className="mt-5 flex h-36 w-full items-end gap-px">
              {data.daily.map((day) => {
                const pct = (Number(day.cost_cents) / maxDailyCost) * 100;
                return (
                  <div
                    key={day.date}
                    role="img"
                    aria-label={`${formatDate(day.date)}: ${formatCost(
                      day.cost_cents
                    )}`}
                    className="group relative flex-1 min-w-[2px] rounded-t-[2px] bg-[var(--accent-primary)]/60 transition-colors hover:bg-[var(--accent-primary)]"
                    style={{ height: `${Math.max(pct, 1.5)}%` }}
                    title={`${formatDate(day.date)}: ${formatCost(
                      day.cost_cents
                    )} · ${formatTokens(day.total_tokens)} tokens · ${
                      day.call_count
                    } calls`}
                  />
                );
              })}
            </div>
            <div className="mt-2 flex justify-between text-[11px] text-[var(--text-muted)]">
              <span>{formatDate(data.start_date)}</span>
              <span>{formatDate(data.end_date)}</span>
            </div>
          </>
        ) : (
          <div className="flex flex-col items-center justify-center py-10 text-center">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)]">
              <BarChart3 className="h-4 w-4 text-[var(--text-muted)]" />
            </div>
            <p className="mt-3 text-[13px] font-medium text-[var(--text-secondary)]">
              No spend recorded in this window
            </p>
            <p className="mt-1 max-w-xs text-[12px] text-[var(--text-muted)]">
              Usage appears here after you make LLM calls through chat, analysis,
              or dashboards.
            </p>
          </div>
        )}
      </div>

      {/* Per-model breakdown */}
      <div className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)]/40 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-[14px] font-semibold text-[var(--text-primary)]">
              Usage by model
            </h4>
            <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
              {models.length} model{models.length === 1 ? "" : "s"} used in this
              window
            </p>
          </div>
          <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
            <span className="inline-flex items-center gap-1 rounded border border-[var(--border)]/60 bg-[var(--bg-secondary)] px-1.5 py-0.5">
              Platform
            </span>
            <span className="inline-flex items-center gap-1 rounded bg-[var(--accent-primary)]/15 px-1.5 py-0.5 text-[var(--accent-primary)]">
              <KeyRound className="h-2.5 w-2.5" /> BYOK
            </span>
          </div>
        </div>

        {models.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-10 text-center">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)]">
              <Zap className="h-4 w-4 text-[var(--text-muted)]" />
            </div>
            <p className="mt-3 text-[13px] font-medium text-[var(--text-secondary)]">
              No model usage yet
            </p>
            <p className="mt-1 max-w-xs text-[12px] text-[var(--text-muted)]">
              Model-level breakdowns will show up after your first call.
            </p>
          </div>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-[13px]">
              <thead>
                <tr className="border-b border-[var(--border)]/60 text-[11px] uppercase tracking-wide text-[var(--text-muted)]">
                  <th className="pb-2 pr-3 font-medium">Model</th>
                  <th className="pb-2 pr-3 font-medium">Source</th>
                  <th className="pb-2 pr-3 text-right font-medium">Calls</th>
                  <th className="pb-2 pr-3 text-right font-medium">Tokens</th>
                  <th className="pb-2 text-right font-medium">Cost</th>
                </tr>
              </thead>
              <tbody>
                {models.map((model) => (
                  <tr
                    key={model.model_key}
                    className="border-b border-[var(--border)]/30 last:border-0"
                  >
                    <td className="max-w-[240px] py-2.5 pr-3">
                      <span className="block truncate font-medium text-[var(--text-primary)]">
                        {modelLabel(model.model)}
                      </span>
                      {model.source === "byok" && model.provider ? (
                        <span className="text-[11px] text-[var(--text-muted)]">
                          {model.provider}
                        </span>
                      ) : null}
                    </td>
                    <td className="py-2.5 pr-3">
                      <SourceBadge
                        source={model.source}
                        provider={model.provider}
                      />
                    </td>
                    <td className="py-2.5 pr-3 text-right tabular-nums text-[var(--text-secondary)]">
                      {formatNumber(model.calls)}
                    </td>
                    <td className="py-2.5 pr-3 text-right tabular-nums text-[var(--text-secondary)]">
                      {formatTokens(model.total_tokens)}
                    </td>
                    <td className="py-2.5 text-right tabular-nums text-[var(--text-primary)]">
                      {model.source === "byok"
                        ? model.external_cost_reported_calls > 0
                          ? formatCost(model.external_cost_reported_cents)
                          : "Not reported"
                        : formatCost(model.cost_cents)}
                      <span className="block text-[10px] text-[var(--text-muted)]">
                        {model.source === "byok"
                          ? model.external_cost_reported_calls > 0
                            ? "Provider reported"
                            : "External invoice unavailable"
                          : model.cost_basis === "provider_reported"
                            ? "Provider reported"
                            : model.cost_basis === "unknown"
                              ? "Rate unavailable"
                              : model.cost_basis === "mixed"
                                ? "Reported + rate estimate"
                                : "Rate estimate"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Estimate caveat */}
      <div className="mt-6 flex items-start gap-3 rounded-lg border border-[var(--border)] border-l-2 border-l-amber-500/80 bg-[var(--bg-elevated)]/40 p-4">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
        <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">
          Usage is provider-reported when the provider returns it; otherwise it
          is estimated from the prompt and response. Platform cost uses the
          provider-reported charge when available, or configured model rates.
          BYOK spend is billed by your provider and is shown only when the
          provider includes a charge amount; it is never added to platform cost
          or the platform budget.
        </p>
      </div>
    </div>
  );
};

export default UsageSection;
