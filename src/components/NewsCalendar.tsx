import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  Newspaper,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type {
  EconomicEvent,
  NewsBriefing,
  NewsEventAnalysis,
  TrustedHeadline,
} from '../types/trading';

interface NewsCalendarProps {
  events: EconomicEvent[];
  headlines?: TrustedHeadline[];
  headlinesSource?: string;
  trustedSources?: string[];
  refreshingHeadlines?: boolean;
  onRefreshHeadlines?: () => Promise<void>;
  restrictionEnabled: boolean;
  onToggleRestriction: () => void;
  activeBlackoutEvent: EconomicEvent | null;
  briefing?: NewsBriefing | null;
  loading?: boolean;
  error?: string | null;
  onAnalyzeNews?: () => Promise<void>;
  calendarSource?: string;
  calendarUpdatedAt?: number | null;
  refreshingCalendar?: boolean;
  onRefreshCalendar?: () => Promise<void>;
  onOpenSymbol?: (symbol: string) => void;
  onNewsAnalysisResult?: (
    title: string,
    currency: string,
    analysis: NewsEventAnalysis
  ) => void;
}

const normalizeSymbolForApp = (sym: string): string => {
  const clean = sym.toUpperCase().replace(/[^A-Z0-9/]/g, '');
  if (clean === 'XAUUSD') return 'XAU/USD';
  if (clean === 'XAGUSD') return 'XAG/USD';
  if (clean === 'EURUSD') return 'EUR/USD';
  if (clean === 'GBPUSD') return 'GBP/USD';
  if (clean === 'USDJPY') return 'USD/JPY';
  if (clean === 'USDCAD') return 'USD/CAD';
  if (clean === 'AUDUSD') return 'AUD/USD';
  if (clean === 'NZDUSD') return 'NZD/USD';
  if (clean === 'EURGBP') return 'EUR/GBP';
  if (clean === 'GBPJPY') return 'GBP/JPY';
  if (clean === 'BTCUSD') return 'BTC/USD';
  if (clean === 'ETHUSD') return 'ETH/USD';
  return sym;
};

export const NewsCalendar: React.FC<NewsCalendarProps> = ({
  events,
  headlines = [],
  headlinesSource = 'trusted_live_rss',
  trustedSources = [],
  refreshingHeadlines = false,
  onRefreshHeadlines,
  restrictionEnabled,
  onToggleRestriction,
  activeBlackoutEvent,
  briefing: extBriefing,
  loading: extLoading,
  error: extError,
  onAnalyzeNews,
  calendarSource = 'forexfactory_live',
  calendarUpdatedAt = null,
  refreshingCalendar = false,
  onRefreshCalendar,
  onOpenSymbol,
  onNewsAnalysisResult,
}) => {
  const [viewMode, setViewMode] = useState<'all' | 'calendar' | 'headlines'>('all');
  const [filter, setFilter] = useState<'All' | 'High' | 'Medium' | 'Low'>('All');
  const [currencyFilter, setCurrencyFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [localBriefing, setLocalBriefing] = useState<NewsBriefing | null>(null);
  const [localLoading, setLocalLoading] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  // Per-event & per-headline live AI consensus analysis state
  const [analyses, setAnalyses] = useState<Record<string, NewsEventAnalysis>>({});
  const [analyzingId, setAnalyzingId] = useState<string | null>(null);
  const [itemErrors, setItemErrors] = useState<Record<string, string>>({});

  const briefing = extBriefing !== undefined ? extBriefing : localBriefing;
  const loading = extLoading !== undefined ? extLoading : localLoading;
  const error = extError !== undefined ? extError : localError;

  const currencies = useMemo(() => {
    const set = new Set<string>();
    events.forEach((e) => e.currency && set.add(e.currency));
    headlines.forEach((h) => (h.currencies ?? []).forEach((c) => set.add(c)));
    return ['ALL', ...Array.from(set).sort()];
  }, [events, headlines]);

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return events.filter((e) => {
      if (filter !== 'All' && e.impact !== filter) return false;
      if (currencyFilter !== 'ALL' && e.currency !== currencyFilter) return false;
      if (q) {
        const hay = `${e.title} ${e.currency} ${(e.affectedSymbols ?? []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [events, filter, currencyFilter, searchQuery]);

  const filteredHeadlines = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return headlines.filter((h) => {
      if (currencyFilter !== 'ALL' && !(h.currencies ?? []).includes(currencyFilter)) return false;
      if (q) {
        const hay = `${h.title} ${h.summary} ${h.source} ${(h.affectedSymbols ?? []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [headlines, currencyFilter, searchQuery]);

  const runBriefing = async () => {
    if (onAnalyzeNews) {
      await onAnalyzeNews();
      return;
    }
    setLocalLoading(true);
    setLocalError(null);
    try {
      const res = await fetch('/api/ai/news-briefing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ events }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'News analysis failed');
      setLocalBriefing({ ...data.briefing, generatedAt: data.generatedAt });
    } catch (err: unknown) {
      setLocalError(err instanceof Error ? err.message : 'Unable to generate news briefing.');
    } finally {
      setLocalLoading(false);
    }
  };

  const analyzeCalendarEvent = async (evt: EconomicEvent) => {
    setAnalyzingId(evt.id);
    setItemErrors((prev) => {
      const next = { ...prev };
      delete next[evt.id];
      return next;
    });
    try {
      const res = await fetch('/api/ai/analyze-news-event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'calendar_event', event: evt }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to analyze this news event.');
      const analysis = data.analysis as NewsEventAnalysis;
      setAnalyses((prev) => ({ ...prev, [evt.id]: analysis }));
      onNewsAnalysisResult?.(evt.title, evt.currency, analysis);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to analyze this event right now.';
      setItemErrors((prev) => ({ ...prev, [evt.id]: msg }));
    } finally {
      setAnalyzingId((cur) => (cur === evt.id ? null : cur));
    }
  };

  const analyzeHeadline = async (hl: TrustedHeadline) => {
    setAnalyzingId(hl.id);
    setItemErrors((prev) => {
      const next = { ...prev };
      delete next[hl.id];
      return next;
    });
    try {
      const res = await fetch('/api/ai/analyze-news-event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'headline', headline: hl }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to analyze this headline.');
      const analysis = data.analysis as NewsEventAnalysis;
      setAnalyses((prev) => ({ ...prev, [hl.id]: analysis }));
      onNewsAnalysisResult?.(hl.title, hl.currencies[0] ?? 'USD', analysis);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to analyze this headline right now.';
      setItemErrors((prev) => ({ ...prev, [hl.id]: msg }));
    } finally {
      setAnalyzingId((cur) => (cur === hl.id ? null : cur));
    }
  };

  const renderAnalysisCard = (id: string, analysis: NewsEventAnalysis) => {
    const isWaitNoData = analysis.status === 'WAIT_NO_DATA';
    const isStale = analysis.status === 'STALE_DATA' || analysis.stale_data;
    const isBuy = analysis.action === 'BUY' && !isWaitNoData;
    const isSell = analysis.action === 'SELL' && !isWaitNoData;
    const execMode = analysis.risk_controls?.execution_mode ?? 'BLOCK_TRADES';
    const pcb = analysis.primary_currency_bias;

    return (
      <div
        className={`rounded-xl border p-4 space-y-3.5 text-xs ${
          isWaitNoData
            ? 'border-slate-700 bg-[#0D1320]'
            : isStale
              ? 'border-amber-500/35 bg-amber-500/5'
              : isBuy
                ? 'border-emerald-500/35 bg-emerald-500/5'
                : isSell
                  ? 'border-rose-500/35 bg-rose-500/5'
                  : 'border-amber-500/30 bg-amber-500/5'
        }`}
      >
        {/* Status / Surprise / Guardrail Badges */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                analysis.status === 'ANALYZED'
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                  : analysis.status === 'STALE_DATA'
                    ? 'bg-amber-500/20 text-amber-200 border-amber-500/40'
                    : 'bg-slate-800 text-slate-300 border-slate-700'
              }`}
            >
              {analysis.status}
            </span>

            {!isWaitNoData && (
              <span className="px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-sky-500/15 text-sky-200 border border-sky-500/30">
                {analysis.surprise_factor}
              </span>
            )}

            {pcb && (
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                  pcb.direction === 'BULLISH'
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                    : pcb.direction === 'BEARISH'
                      ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                      : 'bg-slate-800 text-slate-300 border-slate-700'
                }`}
              >
                {pcb.currency} {pcb.direction} · {pcb.strength_score}%
              </span>
            )}

            {analysis.source_verified && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/10 text-emerald-300 border border-emerald-500/25">
                <ShieldCheck className="w-3 h-3" />
                Verified: {analysis.source_name}
              </span>
            )}
          </div>

          {/* Risk Control Execution Badge */}
          <span
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[10px] font-bold border ${
              execMode === 'EXECUTE_ALLOWED'
                ? 'bg-emerald-600/20 text-emerald-300 border-emerald-500/40'
                : execMode === 'WAIT_FOR_SPREAD_SETTLE'
                  ? 'bg-amber-600/20 text-amber-200 border-amber-500/40'
                  : 'bg-rose-600/20 text-rose-300 border-rose-500/40'
            }`}
          >
            {execMode === 'EXECUTE_ALLOWED' ? (
              <CheckCircle2 className="w-3 h-3" />
            ) : (
              <AlertTriangle className="w-3 h-3" />
            )}
            {execMode}
            {analysis.risk_controls?.recommended_cooldown_minutes > 0
              ? ` · ${analysis.risk_controls.recommended_cooldown_minutes}m cooldown`
              : ''}
          </span>
        </div>

        {/* Whipsaw / Stale Warnings */}
        {(analysis.risk_controls?.whipsaw_warning || isStale) && (
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            {analysis.risk_controls?.whipsaw_warning && (
              <span className="px-2 py-1 rounded border border-rose-500/35 bg-rose-500/10 text-rose-200 font-semibold">
                Whipsaw Warning — Conflicting revision/release signals detected
              </span>
            )}
            {isStale && (
              <span className="px-2 py-1 rounded border border-amber-500/35 bg-amber-500/10 text-amber-200 font-semibold">
                Stale Data (&gt;60m old) — Confidence strictly capped below 40%
              </span>
            )}
          </div>
        )}

        {/* Primary Verdict & Live Price */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-bold ${
                isBuy
                  ? 'bg-emerald-600 text-white'
                  : isSell
                    ? 'bg-rose-600 text-white'
                    : 'bg-slate-700 text-slate-100'
              }`}
            >
              {isBuy ? (
                <ArrowUpRight className="w-3.5 h-3.5" />
              ) : isSell ? (
                <ArrowDownRight className="w-3.5 h-3.5" />
              ) : null}
              {isWaitNoData ? 'WAIT_NO_DATA' : `${analysis.action} ${analysis.primarySymbol}`}
            </span>
            {analysis.livePriceContext && (
              <span className="text-[11px] font-mono text-sky-300">
                {analysis.livePriceContext}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 min-w-[150px]">
            <span className="text-[11px] text-slate-400">Confidence</span>
            <div className="flex-1 h-2 rounded-full bg-slate-800 overflow-hidden">
              <div
                className={`h-full rounded-full ${
                  isBuy ? 'bg-emerald-400' : isSell ? 'bg-rose-400' : 'bg-slate-400'
                }`}
                style={{ width: `${Math.min(100, Math.max(0, analysis.confidence))}%` }}
              />
            </div>
            <span className="font-mono font-bold text-slate-100">{analysis.confidence}%</span>
          </div>
        </div>

        {/* Institutional Rationale */}
        <div className="space-y-1">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            Institutional Reason
          </div>
          <p className="text-xs text-slate-200 leading-relaxed">{analysis.reason}</p>
        </div>

        {/* Asset Impacts Grid */}
        {Array.isArray(analysis.asset_impacts) && analysis.asset_impacts.length > 0 && (
          <div className="space-y-1.5 pt-2 border-t border-slate-800/80">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              Asset Impacts
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {analysis.asset_impacts.map((imp) => {
                const appSym = normalizeSymbolForApp(imp.symbol);
                return (
                  <div
                    key={`${id}-imp-${imp.symbol}`}
                    className="rounded-lg border border-slate-800 bg-[#0D1320] p-2.5 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-mono font-semibold text-[11px] text-slate-100 truncate">
                          {appSym}
                        </span>
                        <span
                          className={`text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0 ${
                            imp.bias === 'BUY'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : imp.bias === 'SELL'
                                ? 'bg-rose-500/20 text-rose-300'
                                : 'bg-slate-800 text-slate-300'
                          }`}
                        >
                          {imp.bias}
                        </span>
                      </div>
                      <span className="font-mono text-[11px] font-semibold text-slate-200 shrink-0">
                        {imp.confidence}%
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-400 leading-snug">{imp.rationale}</p>
                    {onOpenSymbol && (
                      <button
                        onClick={() => onOpenSymbol(appSym)}
                        className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-sky-400 hover:text-sky-300 pt-0.5"
                      >
                        Open {appSym} Chart
                        <ExternalLink className="w-2.5 h-2.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Bullish / Bearish Scenarios */}
        {!isWaitNoData && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px]">
            <div className="rounded-lg border border-emerald-500/20 bg-[#0D1320] p-2.5">
              <div className="font-semibold text-emerald-400 mb-0.5">Bullish Scenario</div>
              <p className="text-slate-300 leading-snug">{analysis.bullishCase}</p>
            </div>
            <div className="rounded-lg border border-rose-500/20 bg-[#0D1320] p-2.5">
              <div className="font-semibold text-rose-400 mb-0.5">Bearish Scenario</div>
              <p className="text-slate-300 leading-snug">{analysis.bearishCase}</p>
            </div>
          </div>
        )}

        {/* Multi-Engine Consensus Votes */}
        {Array.isArray(analysis.engines) && analysis.engines.length > 0 && (
          <div className="pt-2 border-t border-slate-800/80 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              <span>
                Multi-Engine News Consensus (
                {analysis.engines.filter((e) => e.status === 'completed').length}/
                {analysis.engines.length} Active)
              </span>
              {analysis.consensus && (
                <span className="normal-case font-normal text-sky-300">
                  {analysis.consensus.summary}
                </span>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
              {analysis.engines.map((eng) => (
                <div
                  key={`${id}-${eng.id || eng.engine}`}
                  className="rounded-lg border border-slate-800/80 bg-[#0D1320] px-2.5 py-2 text-[10px]"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="font-semibold text-slate-200 truncate">{eng.engine}</span>
                    <span
                      className={`text-[9px] font-semibold px-1.5 py-0.5 rounded shrink-0 ${
                        eng.mode === 'live_api'
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : eng.mode === 'built_in_quant'
                            ? 'bg-sky-500/15 text-sky-300'
                            : eng.mode === 'error'
                              ? 'bg-rose-500/15 text-rose-300'
                              : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {eng.mode === 'live_api'
                        ? eng.verdict || 'LIVE'
                        : eng.mode === 'built_in_quant'
                          ? eng.verdict || 'MATH'
                          : eng.mode === 'error'
                            ? 'ERROR'
                            : 'KEY NEEDED'}
                    </span>
                  </div>
                  <p className="text-slate-400 mt-1 leading-snug">{eng.summary}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  };

  const handleRefreshAll = async () => {
    await Promise.all([
      onRefreshCalendar?.(),
      onRefreshHeadlines?.(),
    ]);
  };

  const isRefreshingAny = refreshingCalendar || refreshingHeadlines;

  const sourceBadge =
    calendarSource === 'forexfactory_live'
      ? { label: 'Live Calendar', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35' }
      : calendarSource === 'forexfactory_cached'
        ? { label: 'Cached Calendar', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/35' }
        : { label: 'Calendar Unavailable', cls: 'bg-slate-800 text-slate-400 border-slate-700' };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-display font-semibold text-slate-100">
              Institutional Live News &amp; Macro Consensus
            </h2>
            <span className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${sourceBadge.cls}`}>
              {sourceBadge.label}
            </span>
            {headlines.length > 0 && (
              <span className="px-2 py-0.5 rounded text-[10px] font-semibold border bg-sky-500/15 text-sky-300 border-sky-500/35">
                {headlines.length} Trusted Headlines
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-slate-400 max-w-2xl">
            Zero-hallucination macro engine powered by official central bank feeds, Forex Factory releases, live quotes, and every configured AI engine. Missing Actual prints strictly return <strong className="text-slate-200">WAIT_NO_DATA</strong>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(onRefreshCalendar || onRefreshHeadlines) && (
            <button
              onClick={() => { void handleRefreshAll(); }}
              disabled={isRefreshingAny}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-700 bg-[#111827] hover:bg-slate-800 disabled:opacity-60 text-slate-200 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingAny ? 'animate-spin' : ''}`} />
              {isRefreshingAny ? 'Refreshing...' : 'Refresh Live Feeds'}
            </button>
          )}
          <button
            onClick={onToggleRestriction}
            className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
              restrictionEnabled
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                : 'border-slate-700 text-slate-300 hover:bg-slate-800'
            }`}
          >
            {restrictionEnabled ? 'News Filter: Active' : 'News Filter: Off'}
          </button>
          <button
            onClick={() => { void runBriefing(); }}
            disabled={loading || events.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-500 disabled:bg-slate-800 disabled:text-slate-500 text-white whitespace-nowrap"
          >
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CalendarClock className="w-3.5 h-3.5" />}
            {loading ? 'Analyzing All News...' : 'Analyze All News'}
          </button>
        </div>
      </div>

      {/* Trusted Sources Strip */}
      {trustedSources.length > 0 && (
        <div className="rounded-lg border border-slate-800 bg-[#0D1320] px-3.5 py-2 text-[11px] text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
            <ShieldCheck className="w-3.5 h-3.5" />
            Trusted Sources:
          </span>
          <span>{trustedSources.join(' · ')}</span>
        </div>
      )}

      {activeBlackoutEvent && restrictionEnabled && (
        <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 flex items-center gap-3 text-xs text-amber-200">
          <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
          <span>
            Active Volatility Window: <span className="font-semibold">{activeBlackoutEvent.title}</span> ({activeBlackoutEvent.currency}, {activeBlackoutEvent.timeLabel}). New auto entries are temporarily restricted on affected pairs ({activeBlackoutEvent.affectedSymbols.join(', ')}).
          </span>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">
          {error}
        </div>
      )}

      {/* Macro Desk Briefing Summary */}
      {briefing && (
        <div className="rounded-xl border border-slate-800 bg-[#111827] p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-100">{briefing.headline}</h3>
            <span className={`text-xs font-medium ${briefing.riskRegime === 'Elevated Volatility' ? 'text-rose-400' : briefing.riskRegime === 'Moderate Event Risk' ? 'text-amber-400' : 'text-emerald-400'}`}>
              {briefing.riskRegime}
            </span>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">{briefing.recommendedAction}</p>
          <div className="flex flex-wrap gap-6 pt-2 border-t border-slate-800 text-xs">
            <div>
              <span className="text-slate-500">Affected Markets:</span>{' '}
              <span className="text-slate-200">{(Array.isArray(briefing.affectedMarkets) ? briefing.affectedMarkets : []).join(' · ') || '—'}</span>
            </div>
            <div>
              <span className="text-slate-500">Caution Windows:</span>{' '}
              <span className="text-amber-300">{(Array.isArray(briefing.cautionWindows) ? briefing.cautionWindows : []).join(' · ') || '—'}</span>
            </div>
          </div>
          {briefing.consensus && (
            <div className="rounded-lg border border-sky-500/25 bg-sky-500/5 px-3 py-2 text-[11px] text-sky-200">
              {briefing.consensus.summary}
            </div>
          )}
        </div>
      )}

      {/* Unified View Switcher + Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#111827] px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0D1320] border border-slate-800">
            {[
              { id: 'all', label: `All (${events.length + headlines.length})` },
              { id: 'calendar', label: `Calendar (${events.length})` },
              { id: 'headlines', label: `Live Headlines (${headlines.length})` },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setViewMode(t.id as 'all' | 'calendar' | 'headlines')}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  viewMode === t.id ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {viewMode !== 'headlines' && (
            <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0D1320] border border-slate-800">
              {(['All', 'High', 'Medium', 'Low'] as const).map((lvl) => (
                <button
                  key={lvl}
                  onClick={() => setFilter(lvl)}
                  className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                    filter === lvl ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {lvl}
                </button>
              ))}
            </div>
          )}

          <select
            aria-label="Filter news by currency"
            value={currencyFilter}
            onChange={(e) => setCurrencyFilter(e.target.value)}
            className="rounded-lg border border-slate-700 bg-[#0D1320] px-2.5 py-1.5 text-xs font-mono text-slate-200 focus:outline-none focus:border-blue-500"
          >
            {currencies.map((ccy) => (
              <option key={ccy} value={ccy}>
                {ccy === 'ALL' ? 'All Currencies' : ccy}
              </option>
            ))}
          </select>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Fed, CPI, Gold..."
              className="pl-8 pr-3 py-1.5 w-44 sm:w-52 rounded-lg border border-slate-700 bg-[#0D1320] text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        <span className="text-[11px] text-slate-500">
          {calendarUpdatedAt
            ? `Synced ${new Date(calendarUpdatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
            : headlinesSource}
        </span>
      </div>

      {/* SECTION 1: LIVE BREAKING HEADLINES (Every Headline Has Analyze Live Button) */}
      {(viewMode === 'all' || viewMode === 'headlines') && (
        <div className="rounded-xl border border-slate-800 bg-[#111827] overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <Newspaper className="w-4 h-4 text-sky-400" />
              <span>Real-Time Trusted Financial News Headlines ({filteredHeadlines.length})</span>
            </div>
            <span className="text-[11px] text-slate-500">Official central banks &amp; verified wires</span>
          </div>

          <div className="divide-y divide-slate-800/80">
            {filteredHeadlines.length === 0 ? (
              <div className="py-8 px-4 text-center text-xs text-slate-400">
                No matching live headlines loaded right now. Click Refresh Live Feeds to check again.
              </div>
            ) : (
              filteredHeadlines.map((hl) => {
                const analysis = analyses[hl.id];
                const isAnalyzing = analyzingId === hl.id;
                const itemErr = itemErrors[hl.id];
                return (
                  <div key={hl.id} className="p-4 hover:bg-slate-800/20 transition-colors space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 text-[10px] font-bold">
                            {hl.source}
                          </span>
                          {(hl.currencies ?? []).map((ccy) => (
                            <span key={`${hl.id}-${ccy}`} className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-200 font-mono text-[10px] font-semibold">
                              {ccy}
                            </span>
                          ))}
                          <span className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-400">
                            <Clock className="w-3 h-3" />
                            {hl.minutes_ago < 60 ? `${hl.minutes_ago}m ago` : `${Math.round(hl.minutes_ago / 60)}h ago`}
                          </span>
                          {hl.stale_data && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                              Stale (&gt;60m)
                            </span>
                          )}
                        </div>

                        <div className="text-sm font-semibold text-slate-100 leading-snug">
                          {hl.title}
                        </div>
                        {hl.summary && (
                          <p className="text-xs text-slate-400 leading-relaxed line-clamp-2">
                            {hl.summary}
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 pt-0.5">
                          <span>Affects: {(hl.affectedSymbols ?? []).join(', ') || 'Macro'}</span>
                          {hl.link && (
                            <a
                              href={hl.link}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300"
                            >
                              Read Source
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                      </div>

                      <button
                        onClick={() => { void analyzeHeadline(hl); }}
                        disabled={isAnalyzing}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#26a69a] hover:bg-[#2bbbad] disabled:opacity-60 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                      >
                        {isAnalyzing ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" />
                        )}
                        {isAnalyzing ? 'Analyzing...' : analysis ? 'Re-Analyze Live' : 'Analyze Live'}
                      </button>
                    </div>

                    {itemErr && (
                      <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-300">
                        {itemErr}
                      </div>
                    )}

                    {analysis && renderAnalysisCard(hl.id, analysis)}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* SECTION 2: ECONOMIC CALENDAR RELEASES (Every Event Has Analyze Live Button) */}
      {(viewMode === 'all' || viewMode === 'calendar') && (
        <div className="rounded-xl border border-slate-800 bg-[#111827] overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <CalendarClock className="w-4 h-4 text-amber-400" />
              <span>Economic Calendar Releases ({filteredEvents.length})</span>
            </div>
            <span className="text-[11px] text-slate-500">Forex Factory weekly live feed</span>
          </div>

          <div className="divide-y divide-slate-800/80">
            {filteredEvents.length === 0 ? (
              <div className="py-10 px-4 text-center text-xs text-slate-400">
                No matching economic releases loaded from the live calendar feed right now.
              </div>
            ) : (
              filteredEvents.map((evt) => {
                const analysis = analyses[evt.id];
                const isAnalyzing = analyzingId === evt.id;
                const itemErr = itemErrors[evt.id];
                const hasActual = Boolean(evt.actual && evt.actual !== '—' && evt.actual !== 'N/A');

                return (
                  <div key={evt.id} className="p-4 hover:bg-slate-800/20 transition-colors space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-100 font-mono text-[11px] font-bold">
                            {evt.currency}
                          </span>
                          <span
                            className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                              evt.impact === 'High'
                                ? 'bg-rose-500/15 text-rose-300 border-rose-500/35'
                                : evt.impact === 'Medium'
                                  ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                                  : 'bg-slate-800 text-slate-400 border-slate-700'
                            }`}
                          >
                            {evt.impact} Impact
                          </span>
                          <span className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-400">
                            <Clock className="w-3 h-3" />
                            {evt.timeLabel}
                          </span>
                          {!hasActual && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                              Awaiting Actual
                            </span>
                          )}
                          {evt.stale_data && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                              Stale (&gt;60m)
                            </span>
                          )}
                        </div>

                        <div className="text-sm font-semibold text-slate-100">{evt.title}</div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono text-slate-400">
                          <span>
                            Actual:{' '}
                            <strong className={hasActual ? 'text-sky-300' : 'text-slate-500'}>
                              {hasActual ? evt.actual : 'N/A'}
                            </strong>
                          </span>
                          <span>
                            Forecast: <strong className="text-slate-200">{evt.forecast}</strong>
                          </span>
                          <span>
                            Previous: <strong className="text-slate-300">{evt.previous}</strong>
                          </span>
                          <span className="font-sans text-slate-500">
                            Affects: {(evt.affectedSymbols ?? []).join(', ') || evt.currency}
                          </span>
                        </div>
                      </div>

                      <button
                        onClick={() => { void analyzeCalendarEvent(evt); }}
                        disabled={isAnalyzing}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#26a69a] hover:bg-[#2bbbad] disabled:opacity-60 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                      >
                        {isAnalyzing ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" />
                        )}
                        {isAnalyzing ? 'Analyzing...' : analysis ? 'Re-Analyze Live' : 'Analyze Live'}
                      </button>
                    </div>

                    {itemErr && (
                      <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-300">
                        {itemErr}
                      </div>
                    )}

                    {analysis && renderAnalysisCard(evt.id, analysis)}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
