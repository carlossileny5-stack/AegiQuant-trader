import React, { useEffect, useMemo, useState } from 'react';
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

interface NewsPreReleaseOutlook {
  eventId: string;
  title: string;
  currency: string;
  impact: 'High' | 'Medium' | 'Low';
  forecast: string;
  previous: string;
  event_time_utc?: string;
  status: 'PRE_RELEASE_OUTLOOK';
  headline_summary: string;
  bias_if_beat: string;
  bias_if_miss: string;
  in_line_bias: string;
  volatility_expectation: 'High' | 'Moderate' | 'Low';
  affected_symbols: string[];
  risk_warning: string;
  generatedAt: string;
}

function isEventReleasedNow(evt: EconomicEvent): boolean {
  if (evt.actual && evt.actual.trim() !== '' && evt.actual.trim() !== '—' && evt.actual.trim().toLowerCase() !== 'pending') {
    return true;
  }
  if (evt.event_time_utc) {
    const ts = Date.parse(evt.event_time_utc);
    if (Number.isFinite(ts) && Date.now() >= ts) return true;
  }
  return Boolean(evt.released);
}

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

function getLocalDayKey(iso?: string): string {
  if (!iso) return 'TBD';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'TBD';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatDayChip(dayKey: string, todayKey: string): string {
  if (dayKey === 'TBD') return 'TBD';
  const [y, m, d] = dayKey.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const short = dt.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  return dayKey === todayKey ? `${short} (Today)` : short;
}

function formatDayHeading(dayKey: string, todayKey: string): string {
  if (dayKey === 'TBD') return 'Time To Be Announced';
  const [y, m, d] = dayKey.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const label = dt.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' });
  return dayKey === todayKey ? `${label} — Today` : label;
}

function formatExactDayTime(iso?: string): { dayLabel: string; localTime: string; utcTime: string } {
  if (!iso) return { dayLabel: 'TBD', localTime: 'TBD', utcTime: '' };
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return { dayLabel: 'TBD', localTime: 'TBD', utcTime: '' };
  return {
    dayLabel: dt.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }),
    localTime: dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    utcTime: dt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) + ' UTC',
  };
}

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
  const [dayFilter, setDayFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [localBriefing, setLocalBriefing] = useState<NewsBriefing | null>(null);
  const [localLoading, setLocalLoading] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  // Per-event & per-headline live AI consensus analysis state
  const [analyses, setAnalyses] = useState<Record<string, NewsEventAnalysis>>({});
  const [analyzingId, setAnalyzingId] = useState<string | null>(null);
  const [itemErrors, setItemErrors] = useState<Record<string, string>>({});

  // Pre-release conditional scenario outlooks ("News Predict") — automatically cleared once event releases!
  const [preReleaseOutlooks, setPreReleaseOutlooks] = useState<Record<string, NewsPreReleaseOutlook>>({});
  const [predictingId, setPredictingId] = useState<string | null>(null);

  useEffect(() => {
    setPreReleaseOutlooks((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const evtId of Object.keys(next)) {
        const matched = events.find((e) => e.id === evtId);
        const outlookTs = next[evtId].event_time_utc ? Date.parse(next[evtId].event_time_utc!) : NaN;
        const expiredByClock = Number.isFinite(outlookTs) && Date.now() >= outlookTs;
        if ((matched && isEventReleasedNow(matched)) || expiredByClock) {
          delete next[evtId];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [events]);

  const newsIqUsdEvents = useMemo(() => {
    return events.filter(
      (e) =>
        e.currency === 'USD' &&
        (e.impact === 'High' || e.impact === 'Medium') &&
        !/bank holiday/i.test(e.title)
    );
  }, [events]);

  const publishedNewsIqOutlooks = useMemo(() => {
    return headlines
      .filter((h) => (h.currencies ?? []).includes('USD') || /fed|fomc|cpi|nfp|payroll|gdp|rate|usd|dollar|gold|inflation/i.test(h.title))
      .slice(0, 6);
  }, [headlines]);

  const activePreReleaseList = useMemo(() => {
    return Object.values(preReleaseOutlooks).sort((a, b) => b.generatedAt.localeCompare(a.generatedAt));
  }, [preReleaseOutlooks]);

  const predictCalendarEvent = async (evt: EconomicEvent) => {
    if (isEventReleasedNow(evt)) {
      setPreReleaseOutlooks((prev) => {
        if (!(evt.id in prev)) return prev;
        const next = { ...prev };
        delete next[evt.id];
        return next;
      });
      setItemErrors((prev) => ({
        ...prev,
        [evt.id]: 'Event already released — pre-release outlook cleared automatically. Use Enter Actual or Analyze Live.',
      }));
      return;
    }
    setPredictingId(evt.id);
    setItemErrors((prev) => {
      const next = { ...prev };
      delete next[evt.id];
      return next;
    });
    try {
      const res = await fetch('/api/ai/predict-news-outlook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event: evt }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to generate pre-release outlook.');
      if (data.cleared) {
        setPreReleaseOutlooks((prev) => {
          const next = { ...prev };
          delete next[evt.id];
          return next;
        });
        setItemErrors((prev) => ({
          ...prev,
          [evt.id]: data.reason || 'Event already released — pre-release outlook cleared.',
        }));
      } else if (data.outlook) {
        setPreReleaseOutlooks((prev) => ({
          ...prev,
          [evt.id]: data.outlook as NewsPreReleaseOutlook,
        }));
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to generate pre-release outlook right now.';
      setItemErrors((prev) => ({ ...prev, [evt.id]: msg }));
    } finally {
      setPredictingId((cur) => (cur === evt.id ? null : cur));
    }
  };

  const renderPreReleaseCard = (outlook: NewsPreReleaseOutlook) => (
    <div className="rounded-xl border border-indigo-500/35 bg-indigo-500/5 p-3.5 space-y-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-indigo-500/20 border border-indigo-400/35 text-indigo-200 text-[10px] font-bold">
          <Sparkles className="w-3 h-3" />
          PRE-RELEASE SCENARIO OUTLOOK — AUTO-CLEARS ON RELEASE
        </span>
        <span className="text-[10px] font-mono text-slate-400">
          Vol: {outlook.volatility_expectation} · NOT AN ACTUAL PRINT
        </span>
      </div>
      <p className="text-slate-200 leading-relaxed">{outlook.headline_summary}</p>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-[11px]">
        <div className="rounded-lg bg-[#0D1320] border border-emerald-500/25 p-2.5">
          <div className="font-semibold text-emerald-300 mb-0.5">IF Actual Beats Forecast</div>
          <div className="text-slate-300">{outlook.bias_if_beat}</div>
        </div>
        <div className="rounded-lg bg-[#0D1320] border border-rose-500/25 p-2.5">
          <div className="font-semibold text-rose-300 mb-0.5">IF Actual Misses Forecast</div>
          <div className="text-slate-300">{outlook.bias_if_miss}</div>
        </div>
        <div className="rounded-lg bg-[#0D1320] border border-slate-700 p-2.5">
          <div className="font-semibold text-slate-200 mb-0.5">IF In-Line</div>
          <div className="text-slate-300">{outlook.in_line_bias}</div>
        </div>
      </div>
      <div className="text-[11px] text-amber-200/90">
        <strong>Risk Note:</strong> {outlook.risk_warning}
      </div>
    </div>
  );

  // Manual live release analyzer state (zero fake live data)
  const [showManualAnalyzer, setShowManualAnalyzer] = useState(false);
  const [manualTitle, setManualTitle] = useState('');
  const [manualCurrency, setManualCurrency] = useState('USD');
  const [manualActual, setManualActual] = useState('');
  const [manualForecast, setManualForecast] = useState('');
  const [manualPrevious, setManualPrevious] = useState('');
  const [manualRevision, setManualRevision] = useState('');
  const [manualSecondary, setManualSecondary] = useState('');
  const [manualAsset, setManualAsset] = useState('XAU/USD');
  const [manualPrice, setManualPrice] = useState('');
  const [manualSeconds, setManualSeconds] = useState('');
  const [manualAnalysis, setManualAnalysis] = useState<NewsEventAnalysis | null>(null);
  const [manualBusy, setManualBusy] = useState(false);
  const [manualError, setManualError] = useState<string | null>(null);

  const loadUserProvidedNfpTemplate = () => {
    setManualTitle('US Non-Farm Payrolls (NFP)');
    setManualCurrency('USD');
    setManualActual('256K');
    setManualForecast('164K');
    setManualPrevious('212K');
    setManualRevision('Revised from 227K');
    setManualSecondary('Unemployment Rate: Actual 4.1% vs Forecast 4.2% | Average Hourly Earnings m/m: Actual 0.3% vs Forecast 0.3%');
    setManualAsset('XAU/USD');
    setManualPrice('2645.50');
    setManualSeconds('45');
    setManualError(null);
  };

  const prefillManualFromEvent = (evt: EconomicEvent) => {
    setManualTitle(evt.title);
    setManualCurrency(evt.currency || 'USD');
    setManualActual(evt.actual && evt.actual !== '—' ? evt.actual : '');
    setManualForecast(evt.forecast && evt.forecast !== '—' ? evt.forecast : '');
    setManualPrevious(evt.previous && evt.previous !== '—' ? evt.previous : '');
    setManualRevision(evt.revisionNote || '');
    setManualSecondary('');
    setManualAsset(evt.affectedSymbols?.[0] || (evt.currency === 'USD' ? 'XAU/USD' : `${evt.currency}/USD`));
    setManualPrice('');
    setManualSeconds(
      typeof evt.seconds_since_release === 'number' && evt.seconds_since_release >= 0
        ? String(evt.seconds_since_release)
        : ''
    );
    setManualError(null);
    setShowManualAnalyzer(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const analyzeManualRelease = async () => {
    if (!manualTitle.trim()) {
      setManualError('Enter an event name (e.g. US Non-Farm Payrolls, CPI, FOMC).');
      return;
    }
    setManualBusy(true);
    setManualError(null);
    try {
      const res = await fetch('/api/ai/analyze-news-event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'manual_release',
          event: {
            id: `manual-${Date.now()}`,
            title: manualTitle.trim(),
            currency: manualCurrency.trim().toUpperCase() || 'USD',
            impact: 'High',
            actual: manualActual.trim(),
            forecast: manualForecast.trim(),
            previous: manualPrevious.trim(),
            revisionNote: manualRevision.trim(),
            secondaryMetrics: manualSecondary.trim(),
            targetAsset: manualAsset.trim(),
            currentPrice: manualPrice.trim(),
            manualSecondsSinceRelease: manualSeconds.trim(),
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to analyze manual release.');
      const analysis = data.analysis as NewsEventAnalysis;
      setManualAnalysis(analysis);
      onNewsAnalysisResult?.(manualTitle.trim(), manualCurrency.trim().toUpperCase() || 'USD', analysis);
    } catch (err: unknown) {
      setManualError(err instanceof Error ? err.message : 'Unable to analyze release right now.');
    } finally {
      setManualBusy(false);
    }
  };

  const briefing = extBriefing !== undefined ? extBriefing : localBriefing;
  const loading = extLoading !== undefined ? extLoading : localLoading;
  const error = extError !== undefined ? extError : localError;

  const currencies = useMemo(() => {
    const set = new Set<string>();
    events.forEach((e) => e.currency && set.add(e.currency));
    headlines.forEach((h) => (h.currencies ?? []).forEach((c) => set.add(c)));
    return ['ALL', ...Array.from(set).sort()];
  }, [events, headlines]);

  const todayKey = useMemo(() => getLocalDayKey(new Date().toISOString()), []);

  const availableDays = useMemo(() => {
    const keys = new Set<string>();
    events.forEach((e) => keys.add(getLocalDayKey(e.event_time_utc)));
    return Array.from(keys).sort();
  }, [events]);

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return events.filter((e) => {
      if (filter !== 'All' && e.impact !== filter) return false;
      if (currencyFilter !== 'ALL' && e.currency !== currencyFilter) return false;
      if (dayFilter !== 'ALL' && getLocalDayKey(e.event_time_utc) !== dayFilter) return false;
      if (q) {
        const hay = `${e.title} ${e.currency} ${(e.affectedSymbols ?? []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [events, filter, currencyFilter, dayFilter, searchQuery]);

  const groupedEventsByDay = useMemo(() => {
    const map = new Map<string, EconomicEvent[]>();
    for (const evt of filteredEvents) {
      const k = getLocalDayKey(evt.event_time_utc);
      const list = map.get(k);
      if (list) list.push(evt);
      else map.set(k, [evt]);
    }
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [filteredEvents]);

  const filteredHeadlines = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return headlines.filter((h) => {
      if (currencyFilter !== 'ALL' && !(h.currencies ?? []).includes(currencyFilter)) return false;
      if (dayFilter !== 'ALL' && getLocalDayKey(h.published_utc) !== dayFilter) return false;
      if (q) {
        const hay = `${h.title} ${h.summary} ${h.source} ${(h.affectedSymbols ?? []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [headlines, currencyFilter, dayFilter, searchQuery]);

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
    const execMode =
      analysis.risk_controls?.execution_mode ??
      (isWaitNoData ? 'WAIT_FOR_SPREAD_SETTLE' : 'BLOCK_TRADES');
    const cooldownMin = analysis.risk_controls?.recommended_cooldown_minutes ?? 0;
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
          {(() => {
            let badgeLabel = 'EXECUTE ALLOWED';
            let badgeClass = 'bg-emerald-600/20 text-emerald-300 border-emerald-500/40';
            let isOk = false;

            if (isWaitNoData && cooldownMin <= 0) {
              badgeLabel = 'NO PRINT YET — WAIT';
              badgeClass = 'bg-slate-700/60 text-slate-200 border-slate-500/40';
            } else if (isWaitNoData && cooldownMin > 0) {
              badgeLabel = `AWAITING PRINT · ${cooldownMin}m cooldown`;
              badgeClass = 'bg-amber-600/20 text-amber-200 border-amber-500/40';
            } else if (isStale && cooldownMin <= 0) {
              badgeLabel = 'PAST EVENT — NO COOLDOWN';
              badgeClass = 'bg-slate-700/60 text-slate-200 border-slate-500/40';
            } else if (execMode === 'EXECUTE_ALLOWED') {
              badgeLabel = 'EXECUTE ALLOWED';
              badgeClass = 'bg-emerald-600/20 text-emerald-300 border-emerald-500/40';
              isOk = true;
            } else if (execMode === 'WAIT_FOR_SPREAD_SETTLE') {
              badgeLabel =
                cooldownMin > 0 ? `WAIT FOR SPREAD · ${cooldownMin}m` : 'WAIT FOR CONFIRMATION';
              badgeClass = 'bg-amber-600/20 text-amber-200 border-amber-500/40';
            } else {
              badgeLabel =
                cooldownMin > 0 ? `BLOCKED · ${cooldownMin}m cooldown` : 'NO TRADE — WHIPSAW RISK';
              badgeClass = 'bg-rose-600/20 text-rose-300 border-rose-500/40';
            }

            return (
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[10px] font-bold border ${badgeClass}`}
              >
                {isOk ? (
                  <CheckCircle2 className="w-3 h-3" />
                ) : (
                  <AlertTriangle className="w-3 h-3" />
                )}
                {badgeLabel}
              </span>
            );
          })()}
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

        {/* Strict Quantitative Macro Output Format */}
        {analysis.strict_report && (
          <div className="rounded-lg border border-sky-500/25 bg-[#090E18] p-3 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-wide text-sky-400">
                Institutional Macro Signal Report
              </span>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(analysis.strict_report || '').catch(() => {});
                }}
                className="text-[10px] font-semibold text-slate-400 hover:text-sky-300"
              >
                Copy Report
              </button>
            </div>
            <pre className="whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-slate-200">
              {analysis.strict_report}
            </pre>
          </div>
        )}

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
    calendarSource === 'biquote_live'
      ? { label: 'Live Calendar (Actuals)', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35' }
      : calendarSource === 'biquote_cached'
        ? { label: 'Cached Calendar (Actuals)', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/35' }
        : calendarSource === 'forexfactory_live'
          ? { label: 'Live Calendar (Schedule)', cls: 'bg-sky-500/15 text-sky-300 border-sky-500/35' }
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
            Zero-hallucination macro engine powered by live economic releases with real Actual prints, official central bank feeds, live quotes, and every configured AI engine. Unreleased future events strictly return <strong className="text-slate-200">WAIT_NO_DATA</strong>.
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

      {/* Manual Live Release Analyzer (User-Entered Real-Time Releases) */}
      <div className="rounded-xl border border-slate-800 bg-[#111827] overflow-hidden">
        <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 bg-[#0D1320]">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
            <Sparkles className="w-4 h-4 text-[#26a69a]" />
            <span>Quantitative Macro &amp; Live Release Analyzer</span>
            <span className="text-[10px] font-normal text-slate-400">
              (NFP · FOMC · CPI · PPI · GDP · Rates · Retail Sales)
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setShowManualAnalyzer(true);
                loadUserProvidedNfpTemplate();
              }}
              className="px-2.5 py-1 rounded-md border border-amber-500/35 bg-amber-500/10 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/20"
            >
              Load NFP Sample
            </button>
            <button
              type="button"
              onClick={() => setShowManualAnalyzer((v) => !v)}
              className="px-2.5 py-1 rounded-md border border-slate-700 bg-[#111827] text-[11px] font-semibold text-slate-200 hover:border-slate-500"
            >
              {showManualAnalyzer ? 'Hide Form' : 'Paste Live Release'}
            </button>
          </div>
        </div>

        {showManualAnalyzer && (
          <div className="p-4 space-y-3 border-t border-slate-800">
            <p className="text-[11px] text-slate-400">
              Paste exact live release figures below. If <strong>Actual</strong> is empty or marked <code>Pending</code>, the engine strictly returns <strong>WAIT / NO TRADE (0% confidence)</strong>. Note: the <em>Load NFP Sample</em> button fills a static user-provided example — it is <strong>not</strong> a live release.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
              <input
                type="text"
                value={manualTitle}
                onChange={(e) => setManualTitle(e.target.value)}
                placeholder="Event (e.g. US Non-Farm Payrolls)"
                className="rounded-lg border border-slate-700 bg-[#0D1320] px-3 py-2 text-slate-100 placeholder:text-slate-500"
              />
              <input
                type="text"
                value={manualCurrency}
                onChange={(e) => setManualCurrency(e.target.value.toUpperCase())}
                placeholder="Currency (e.g. USD)"
                className="rounded-lg border border-slate-700 bg-[#0D1320] px-3 py-2 text-slate-100 font-mono placeholder:text-slate-500"
              />
              <input
                type="text"
                value={manualActual}
                onChange={(e) => setManualActual(e.target.value)}
                placeholder="Actual (leave blank if Pending)"
                className="rounded-lg border border-slate-700 bg-[#0D1320] px-3 py-2 text-slate-100 font-mono placeholder:text-slate-500"
              />
              <input
                type="text"
                value={manualForecast}
                onChange={(e) => setManualForecast(e.target.value)}
                placeholder="Forecast (e.g. 164K)"
                className="rounded-lg border border-slate-700 bg-[#0D1320] px-3 py-2 text-slate-100 font-mono placeholder:text-slate-500"
              />
              <input
                type="text"
                value={manualPrevious}
                onChange={(e) => setManualPrevious(e.target.value)}
                placeholder="Previous (e.g. 212K)"
                className="rounded-lg border border-slate-700 bg-[#0D1320] px-3 py-2 text-slate-100 font-mono placeholder:text-slate-500"
              />
              <input
                type="text"
                value={manualRevision}
                onChange={(e) => setManualRevision(e.target.value)}
                placeholder="Revision (e.g. Revised from 227K)"
                className="rounded-lg border border-slate-700 bg-[#0D1320] px-3 py-2 text-slate-100 placeholder:text-slate-500"
              />
              <input
                type="text"
                value={manualAsset}
                onChange={(e) => setManualAsset(e.target.value)}
                placeholder="Target Asset (e.g. XAU/USD)"
                className="rounded-lg border border-slate-700 bg-[#0D1320] px-3 py-2 text-slate-100 font-mono placeholder:text-slate-500"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={manualPrice}
                  onChange={(e) => setManualPrice(e.target.value)}
                  placeholder="Price (2645.50)"
                  className="rounded-lg border border-slate-700 bg-[#0D1320] px-2.5 py-2 text-slate-100 font-mono placeholder:text-slate-500"
                />
                <input
                  type="text"
                  value={manualSeconds}
                  onChange={(e) => setManualSeconds(e.target.value)}
                  placeholder="Sec ago (45)"
                  className="rounded-lg border border-slate-700 bg-[#0D1320] px-2.5 py-2 text-slate-100 font-mono placeholder:text-slate-500"
                />
              </div>
              <input
                type="text"
                value={manualSecondary}
                onChange={(e) => setManualSecondary(e.target.value)}
                placeholder="Secondary Metrics (e.g. Unemployment 4.1% vs 4.2% | AHE 0.3% vs 0.3%)"
                className="sm:col-span-2 lg:col-span-3 rounded-lg border border-slate-700 bg-[#0D1320] px-3 py-2 text-slate-100 placeholder:text-slate-500"
              />
              <button
                type="button"
                onClick={() => { void analyzeManualRelease(); }}
                disabled={manualBusy}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#26a69a] hover:bg-[#2bbbad] disabled:opacity-60 px-4 py-2 text-xs font-semibold text-white"
              >
                {manualBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                {manualBusy ? 'Analyzing...' : 'Analyze Release'}
              </button>
            </div>

            {manualError && (
              <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-300">
                {manualError}
              </div>
            )}

            {manualAnalysis && renderAnalysisCard('manual-release', manualAnalysis)}
          </div>
        )}
      </div>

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

      {/* Day of Week Filter Bar */}
      {availableDays.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => setDayFilter('ALL')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
              dayFilter === 'ALL'
                ? 'bg-amber-600 border-amber-400 text-white'
                : 'bg-[#111827] border-slate-800 text-slate-300 hover:border-slate-600'
            }`}
          >
            All Week ({events.length})
          </button>
          {availableDays.map((dKey) => {
            const count = events.filter((e) => getLocalDayKey(e.event_time_utc) === dKey).length;
            return (
              <button
                key={dKey}
                onClick={() => setDayFilter(dKey)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
                  dayFilter === dKey
                    ? 'bg-blue-600 border-blue-400 text-white'
                    : dKey === todayKey
                      ? 'bg-sky-500/10 border-sky-500/35 text-sky-300 hover:border-sky-400'
                      : 'bg-[#111827] border-slate-800 text-slate-300 hover:border-slate-600'
                }`}
              >
                {formatDayChip(dKey, todayKey)} ({count})
              </button>
            );
          })}
        </div>
      )}

      {/* NewsIQ Calendar: Scheduled High- & Medium-Impact USD + Published NewsIQ Outlooks */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-indigo-500/30 bg-[#111827] overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800 bg-[#0D1320] flex items-center justify-between gap-2">
            <div className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-indigo-400" />
              <span>NewsIQ Calendar — High &amp; Medium USD ({newsIqUsdEvents.length})</span>
            </div>
            <span className="text-[10px] font-semibold text-indigo-300">Auto-clears predict on release</span>
          </div>
          <div className="divide-y divide-slate-800/80 max-h-96 overflow-y-auto">
            {newsIqUsdEvents.length === 0 ? (
              <div className="p-5 text-xs text-slate-400 text-center">
                No High- or Medium-impact USD releases remain on this week&apos;s live calendar.
              </div>
            ) : (
              newsIqUsdEvents.map((evt) => {
                const released = isEventReleasedNow(evt);
                const hasActual = Boolean(evt.actual && evt.actual.trim() !== '' && evt.actual.trim() !== '—');
                const dtInfo = formatExactDayTime(evt.event_time_utc);
                const outlook = preReleaseOutlooks[evt.id];
                const analysis = analyses[evt.id];
                const isAnalyzing = analyzingId === evt.id;
                const isPredicting = predictingId === evt.id;
                return (
                  <div key={`iq-${evt.id}`} className="p-3.5 space-y-2.5 text-xs">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                              evt.impact === 'High'
                                ? 'bg-rose-500/15 text-rose-300 border-rose-500/35'
                                : 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                            }`}
                          >
                            {evt.impact} USD
                          </span>
                          <span className="text-[11px] font-mono text-sky-300">
                            {dtInfo.dayLabel} · {dtInfo.localTime}
                          </span>
                          {hasActual && (
                            <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-200 border border-sky-500/30 text-[10px] font-semibold">
                              Actual Published
                            </span>
                          )}
                          {released && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px] font-semibold">
                              Released (Predict Cleared)
                            </span>
                          )}
                        </div>
                        <div className="font-semibold text-slate-100">{evt.title}</div>
                        <div className="text-[11px] font-mono text-slate-400">
                          Actual: <strong className={hasActual ? 'text-sky-300' : 'text-slate-500'}>{hasActual ? evt.actual : 'N/A'}</strong> · Forecast: <strong className="text-slate-200">{evt.forecast}</strong> · Previous: <strong className="text-slate-300">{evt.previous}</strong>
                          {evt.revisionNote && (
                            <span className="text-amber-300"> ({evt.revisionNote})</span>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {!released && (
                          <button
                            onClick={() => void predictCalendarEvent(evt)}
                            disabled={isPredicting}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-[11px] font-semibold whitespace-nowrap"
                          >
                            {isPredicting ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                            {outlook ? 'Re-Predict' : 'Predict'}
                          </button>
                        )}
                        {!hasActual && (
                          <button
                            onClick={() => prefillManualFromEvent(evt)}
                            className="px-2 py-1 rounded-lg border border-sky-500/40 bg-sky-500/10 hover:bg-sky-500/20 text-sky-300 text-[11px] font-semibold whitespace-nowrap"
                          >
                            Enter Actual
                          </button>
                        )}
                        <button
                          onClick={() => void analyzeCalendarEvent(evt)}
                          disabled={isAnalyzing}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#26a69a] hover:bg-[#2bbbad] disabled:opacity-60 text-white text-[11px] font-semibold whitespace-nowrap"
                        >
                          {isAnalyzing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                          {isAnalyzing ? 'Analyzing...' : analysis ? 'Re-Analyze' : 'Analyze Live'}
                        </button>
                      </div>
                    </div>
                    {itemErrors[evt.id] && (
                      <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-300">
                        {itemErrors[evt.id]}
                      </div>
                    )}
                    {outlook && !released && renderPreReleaseCard(outlook)}
                    {analysis && renderAnalysisCard(`iq-${evt.id}`, analysis)}
                  </div>
                );
              })
            )}
          </div>
        </div>

        <div className="rounded-xl border border-sky-500/30 bg-[#111827] overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800 bg-[#0D1320] flex items-center justify-between gap-2">
            <div className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Newspaper className="w-4 h-4 text-sky-400" />
              <span>Published NewsIQ Outlooks</span>
            </div>
            <span className="text-[10px] font-mono text-slate-400">
              {activePreReleaseList.length} active · {publishedNewsIqOutlooks.length} live
            </span>
          </div>
          <div className="divide-y divide-slate-800/80 max-h-96 overflow-y-auto text-xs">
            {activePreReleaseList.map((ol) => (
              <div key={`active-ol-${ol.eventId}`} className="p-3.5 space-y-2 bg-indigo-500/5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-indigo-200">{ol.title} ({ol.currency})</span>
                  <span className="text-[10px] font-mono text-indigo-300">Active Pre-Release</span>
                </div>
                <p className="text-[11px] text-slate-300">{ol.headline_summary}</p>
              </div>
            ))}
            {publishedNewsIqOutlooks.length === 0 && activePreReleaseList.length === 0 ? (
              <div className="p-5 text-slate-400 text-center">
                No published USD macro outlooks loaded yet. Tap Refresh Live Feeds or Predict on an upcoming USD event.
              </div>
            ) : (
              publishedNewsIqOutlooks.map((hl) => {
                const dtInfo = formatExactDayTime(hl.published_utc);
                return (
                  <div key={`iq-hl-${hl.id}`} className="p-3.5 flex items-start justify-between gap-3 hover:bg-slate-800/20">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                        <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 font-bold">
                          {hl.source}
                        </span>
                        <span className="text-slate-400 font-mono">
                          {dtInfo.dayLabel} · {dtInfo.localTime}
                        </span>
                      </div>
                      <div className="font-semibold text-slate-100 leading-snug">{hl.title}</div>
                    </div>
                    <button
                      onClick={() => void analyzeHeadline(hl)}
                      disabled={analyzingId === hl.id}
                      className="px-2.5 py-1 rounded-lg bg-[#26a69a] hover:bg-[#2bbbad] disabled:opacity-60 text-white text-[11px] font-semibold whitespace-nowrap shrink-0"
                    >
                      {analyzingId === hl.id ? '...' : 'Analyze'}
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* SECTION 1: FULL WEEK ECONOMIC CALENDAR (Grouped by Day, Exact Day & Time + Analyze Button on EVERY Event) */}
      {(viewMode === 'all' || viewMode === 'calendar') && (
        <div className="rounded-xl border border-slate-800 bg-[#111827] overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <CalendarClock className="w-4 h-4 text-amber-400" />
              <span>Full Week Economic News Calendar ({filteredEvents.length})</span>
            </div>
            <span className="text-[11px] text-slate-500">All days · Local time + UTC · Predict &amp; Analyze on every release</span>
          </div>

          {groupedEventsByDay.length === 0 ? (
            <div className="py-10 px-4 text-center text-xs text-slate-400">
              No matching economic releases loaded from the live weekly calendar right now.
            </div>
          ) : (
            groupedEventsByDay.map(([dayKey, dayEvents]) => (
              <div key={dayKey} className="border-b border-slate-800 last:border-b-0">
                <div
                  className={`px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold ${
                    dayKey === todayKey
                      ? 'bg-sky-500/10 text-sky-200 border-y border-sky-500/20'
                      : 'bg-[#0D1320] text-slate-300 border-b border-slate-800/80'
                  }`}
                >
                  <span>{formatDayHeading(dayKey, todayKey)}</span>
                  <span className="text-[11px] font-mono text-slate-400">
                    {dayEvents.length} event{dayEvents.length === 1 ? '' : 's'}
                  </span>
                </div>

                <div className="divide-y divide-slate-800/70">
                  {dayEvents.map((evt) => {
                    const analysis = analyses[evt.id];
                    const isAnalyzing = analyzingId === evt.id;
                    const itemErr = itemErrors[evt.id];
                    const hasActual = Boolean(evt.actual && evt.actual !== '—' && evt.actual !== 'N/A');
                    const dtInfo = formatExactDayTime(evt.event_time_utc);

                    return (
                      <div key={evt.id} className="p-4 hover:bg-slate-800/20 transition-colors space-y-3">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="space-y-1.5 min-w-0 flex-1">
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
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#0D1320] border border-slate-700 text-[11px] font-mono text-sky-300">
                                <Clock className="w-3 h-3" />
                                {dtInfo.dayLabel} · {dtInfo.localTime}
                                {dtInfo.utcTime ? ` (${dtInfo.utcTime})` : ''}
                              </span>
                              <span className="text-[11px] font-mono text-slate-400">
                                {evt.timeLabel}
                              </span>
                              {!hasActual && (
                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                                  Awaiting Actual
                                </span>
                              )}
                              {evt.stale_data && (
                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                                  Released &gt;60m ago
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
                                {evt.revisionNote && (
                                  <span className="text-amber-300"> ({evt.revisionNote})</span>
                                )}
                              </span>
                              <span className="font-sans text-slate-500">
                                Affects: {(evt.affectedSymbols ?? []).join(', ') || evt.currency}
                              </span>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            {!isEventReleasedNow(evt) && !/bank holiday/i.test(evt.title) && (
                              <button
                                onClick={() => { void predictCalendarEvent(evt); }}
                                disabled={predictingId === evt.id}
                                title="Generate a conditional pre-release IF-Beat / IF-Miss scenario outlook. Automatically cleared once released."
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                              >
                                {predictingId === evt.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Sparkles className="w-3.5 h-3.5" />
                                )}
                                {preReleaseOutlooks[evt.id] ? 'Re-Predict' : 'Predict'}
                              </button>
                            )}
                            {(!evt.actual || evt.actual === '—') && !/bank holiday/i.test(evt.title) && (
                              <button
                                onClick={() => prefillManualFromEvent(evt)}
                                title="If an official Actual figure hasn't synced yet, click to enter it manually and run a full analysis."
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 hover:bg-sky-500/20 text-sky-300 text-xs font-semibold transition-colors whitespace-nowrap"
                              >
                                Enter Actual
                              </button>
                            )}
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
                              {isAnalyzing ? 'Analyzing...' : analysis ? 'Re-Analyze' : 'Analyze Live'}
                            </button>
                          </div>
                        </div>

                        {itemErr && (
                          <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-300">
                            {itemErr}
                          </div>
                        )}

                        {preReleaseOutlooks[evt.id] && !isEventReleasedNow(evt) && renderPreReleaseCard(preReleaseOutlooks[evt.id])}

                        {analysis && renderAnalysisCard(evt.id, analysis)}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* SECTION 2: LIVE BREAKING HEADLINES (Every Headline Has Exact Day/Time + Analyze Button) */}
      {(viewMode === 'all' || viewMode === 'headlines') && (
        <div className="rounded-xl border border-slate-800 bg-[#111827] overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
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
                const dtInfo = formatExactDayTime(hl.published_utc);
                return (
                  <div key={hl.id} className="p-4 hover:bg-slate-800/20 transition-colors space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1.5 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 text-[10px] font-bold">
                            {hl.source}
                          </span>
                          {(hl.currencies ?? []).map((ccy) => (
                            <span key={`${hl.id}-${ccy}`} className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-200 font-mono text-[10px] font-semibold">
                              {ccy}
                            </span>
                          ))}
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#0D1320] border border-slate-700 text-[11px] font-mono text-sky-300">
                            <Clock className="w-3 h-3" />
                            {dtInfo.dayLabel} · {dtInfo.localTime}
                            {dtInfo.utcTime ? ` (${dtInfo.utcTime})` : ''}
                          </span>
                          <span className="text-[11px] font-mono text-slate-400">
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
                        {isAnalyzing ? 'Analyzing...' : analysis ? 'Re-Analyze' : 'Analyze Live'}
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
    </div>
  );
};
