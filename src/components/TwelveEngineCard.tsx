import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import {
  computeAtr14,
  isTwelveEngineAbort,
  runTwelveEngineProcessor,
} from '../engine/twelveEngineProcessor';
import type {
  Candle,
  EconomicEvent,
  MarketInstrument,
  MtfReading,
  Timeframe,
} from '../types/trading';

interface TwelveEngineCardProps {
  instrument: MarketInstrument;
  timeframe: Timeframe;
  candles: Candle[];
  mtfReadings: MtfReading[];
  economicEvents: EconomicEvent[];
}

const ENGINE_LABELS: Array<{ key: keyof import('../engine/twelveEngineProcessor').TwelveEngineReportMap; label: string }> = [
  { key: 'E01_macro_trend', label: 'E01 Macro Trend (EMA 200)' },
  { key: 'E02_market_structure', label: 'E02 Market Structure (SMC)' },
  { key: 'E03_liquidity_sweep', label: 'E03 Liquidity Sweep' },
  { key: 'E04_fair_value_gap', label: 'E04 Fair Value Gap (FVG)' },
  { key: 'E05_order_block', label: 'E05 Order Block' },
  { key: 'E06_ema_stack', label: 'E06 EMA 9/21/50 Stack' },
  { key: 'E07_macd_momentum', label: 'E07 MACD Momentum' },
  { key: 'E08_rsi_strength', label: 'E08 RSI Strength (52–72 / 28–48)' },
  { key: 'E09_volume_vwap', label: 'E09 Volume & VWAP' },
  { key: 'E10_mtf_alignment', label: 'E10 MTF Alignment' },
  { key: 'E11_volatility_spread', label: 'E11 Volatility & Spread' },
  { key: 'E12_news_shield', label: 'E12 Economic News Shield' },
];

export const TwelveEngineCard: React.FC<TwelveEngineCardProps> = ({
  instrument,
  timeframe,
  candles,
  mtfReadings,
  economicEvents,
}) => {
  const [expanded, setExpanded] = useState(true);
  const [showJson, setShowJson] = useState(false);
  const [copied, setCopied] = useState(false);

  const result = useMemo(() => {
    const lastBar = candles.length > 0 ? candles[candles.length - 1] : null;
    const currentPrice = lastBar && Number.isFinite(lastBar.close) ? lastBar.close : null;
    const atr14 = computeAtr14(candles);
    const spreadAbs =
      Number.isFinite(instrument.typicalSpreadPips) && Number.isFinite(instrument.pipSize)
        ? instrument.typicalSpreadPips * instrument.pipSize
        : null;
    const htf4h = mtfReadings.find((r) => r.timeframe === '4H');
    const htf1d = mtfReadings.find((r) => r.timeframe === '1D');
    const htfTrend = htf4h?.bias ?? htf1d?.bias ?? null;
    const timestamp =
      lastBar && Number.isFinite(lastBar.time) ? new Date(lastBar.time).toISOString() : null;

    return runTwelveEngineProcessor({
      asset: instrument.symbol,
      timeframe,
      timestamp,
      current_price: currentPrice,
      atr_14: atr14,
      spread: spreadAbs,
      htf_trend: htfTrend,
      candles,
      mtfReadings,
      economicEvents,
      decimals: instrument.decimals,
    });
  }, [candles, economicEvents, instrument, mtfReadings, timeframe]);

  const jsonString = useMemo(() => JSON.stringify(result, null, 2), [result]);

  const handleCopyJson = () => {
    void navigator.clipboard?.writeText(jsonString).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }).catch(() => undefined);
  };

  if (isTwelveEngineAbort(result)) {
    return (
      <div className="rounded-xl border border-amber-500/35 bg-[#111827] p-4 space-y-2.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-semibold text-amber-200">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>12-Engine Institutional Processor</span>
          </div>
          <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/35 text-[10px] font-mono font-bold">
            MISSING_DATA_ABORT
          </span>
        </div>
        <p className="text-[11px] text-slate-400 leading-relaxed">
          Strict anti-fake guard paused scoring because live field(s) are not available yet:{' '}
          <strong className="font-mono text-amber-200">{result.missing_fields.join(', ')}</strong>.
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowJson((v) => !v)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-700 bg-[#0D1320] text-[10px] font-semibold text-slate-300 hover:border-slate-500"
          >
            <Code2 className="w-3 h-3" />
            {showJson ? 'Hide JSON' : 'View JSON'}
          </button>
          <button
            type="button"
            onClick={handleCopyJson}
            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-700 bg-[#0D1320] text-[10px] font-semibold text-slate-300 hover:border-slate-500"
          >
            <Copy className="w-3 h-3" />
            {copied ? 'Copied' : 'Copy JSON'}
          </button>
        </div>
        {showJson && (
          <pre className="rounded-lg bg-[#090E18] border border-slate-800 p-2.5 text-[10px] font-mono text-slate-200 overflow-x-auto">
            {jsonString}
          </pre>
        )}
      </div>
    );
  }

  const hdr = result.signal_header;
  const lvl = result.clear_levels;
  const dec = instrument.decimals;
  const isStrongBuy = hdr.action === 'STRONG BUY' || hdr.action === 'GOOD BUY';
  const isStrongSell = hdr.action === 'STRONG SELL' || hdr.action === 'GOOD SELL';

  const badgeCls = isStrongBuy
    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
    : isStrongSell
      ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
      : 'bg-amber-500/15 text-amber-200 border-amber-500/35';

  return (
    <div className="rounded-xl border border-slate-800 bg-[#111827] overflow-hidden text-xs">
      <div className="px-4 py-3 border-b border-slate-800 bg-[#0D1320] flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[11px] font-semibold text-slate-100">
            12-Engine Signal Processor
          </div>
          <div className="text-[10px] font-mono text-slate-400">
            {hdr.engines_passed} passed · {hdr.confidence_score}% · {hdr.trade_mode_allowed}
          </div>
        </div>
        <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${badgeCls}`}>
          {hdr.action}
        </span>
      </div>

      <div className="p-4 space-y-3">
        {result.news_alert !== 'None' && (
          <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-2 flex items-start gap-2 text-[11px] text-rose-200">
            <ShieldAlert className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
            <span>
              <strong>News Shield:</strong> {result.news_alert}
            </span>
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 text-[10px] font-mono tabular-nums">
          <div className="rounded bg-[#0D1320] border border-slate-800 px-2 py-1.5">
            <div className="text-slate-500">Entry</div>
            <div className="text-slate-100 font-semibold">{lvl.entry_price.toFixed(dec)}</div>
          </div>
          <div className="rounded bg-[#0D1320] border border-slate-800 px-2 py-1.5">
            <div className="text-slate-500">SL (Swing+1ATR)</div>
            <div className="text-rose-400 font-semibold">{lvl.stop_loss.toFixed(dec)}</div>
          </div>
          <div className="rounded bg-[#0D1320] border border-slate-800 px-2 py-1.5">
            <div className="text-slate-500">Risk / R:R</div>
            <div className="text-sky-300 font-semibold">
              {lvl.suggested_risk_percent}% · {lvl.risk_reward_ratio}
            </div>
          </div>
          <div className="rounded bg-[#0D1320] border border-slate-800 px-2 py-1.5">
            <div className="text-slate-500">TP1 (1.5R·40% BE)</div>
            <div className="text-emerald-300 font-semibold">{lvl.tp1.toFixed(dec)}</div>
          </div>
          <div className="rounded bg-[#0D1320] border border-slate-800 px-2 py-1.5">
            <div className="text-slate-500">TP2 (2.5R·40% Trail)</div>
            <div className="text-emerald-400 font-semibold">{lvl.tp2.toFixed(dec)}</div>
          </div>
          <div className="rounded bg-[#0D1320] border border-slate-800 px-2 py-1.5">
            <div className="text-slate-500">TP3 (4.0R·20%)</div>
            <div className="text-emerald-500 font-semibold">{lvl.tp3.toFixed(dec)}</div>
          </div>
        </div>

        <p className="text-[11px] text-slate-300 leading-relaxed">{result.clear_summary}</p>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-800/80">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-200 hover:text-sky-300"
          >
            {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            {expanded ? 'Hide 12 Engines' : 'Show 12 Engines'}
          </button>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowJson((v) => !v)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-700 bg-[#0D1320] text-[10px] font-semibold text-slate-300 hover:border-slate-500"
            >
              <Code2 className="w-3 h-3" />
              {showJson ? 'Hide JSON' : 'JSON Output'}
            </button>
            <button
              type="button"
              onClick={handleCopyJson}
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-700 bg-[#0D1320] text-[10px] font-semibold text-slate-300 hover:border-slate-500"
            >
              <Copy className="w-3 h-3" />
              {copied ? 'Copied' : 'Copy JSON'}
            </button>
          </div>
        </div>

        {expanded && (
          <div className="space-y-1 max-h-72 overflow-y-auto pr-0.5">
            {ENGINE_LABELS.map(({ key, label }) => {
              const line = result.twelve_engine_report[key];
              const isPass = line.startsWith('PASS');
              return (
                <div
                  key={key}
                  className="rounded border border-slate-800/80 bg-[#0D1320] px-2.5 py-1.5 flex items-start gap-2 text-[10px]"
                >
                  {isPass ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-200">{label}</div>
                    <div className="text-slate-400 leading-snug">{line}</div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {showJson && (
          <pre className="rounded-lg bg-[#090E18] border border-slate-800 p-2.5 text-[10px] font-mono text-slate-200 overflow-x-auto max-h-64">
            {jsonString}
          </pre>
        )}
      </div>
    </div>
  );
};
