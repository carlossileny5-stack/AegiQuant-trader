import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Camera,
  CheckCircle2,
  Clock,
  Info,
  PauseCircle,
  Timer,
} from 'lucide-react';
import { evaluateBinarySignal } from '../engine/binaryScanner';
import type {
  BinaryBrokerOption,
  Candle,
  CandleFeedSource,
  MarketInstrument,
  Timeframe,
} from '../types/trading';

interface BinaryScannerProps {
  instruments: MarketInstrument[];
  selectedSymbol: string;
  onSelectSymbol: (symbol: string) => void;
  timeframe: Timeframe;
  onSelectTimeframe: (tf: Timeframe) => void;
  candles: Candle[];
  candleSource: CandleFeedSource;
  minConfidence: number;
  onJumpToVision: (brokerHint: BinaryBrokerOption) => void;
}

const BROKERS: BinaryBrokerOption[] = [
  'Exnova',
  'Olymp Trade',
  'Pocket Option',
  'General OTC',
];

const BINARY_TIMEFRAMES: Timeframe[] = ['1s', '5s', '15s', '1m', '5m', '15m', '30m', '1H'];

export const BinaryScanner: React.FC<BinaryScannerProps> = ({
  instruments,
  selectedSymbol,
  onSelectSymbol,
  timeframe,
  onSelectTimeframe,
  candles,
  candleSource,
  minConfidence,
  onJumpToVision,
}) => {
  const [broker, setBroker] = useState<BinaryBrokerOption>('Exnova');

  const result = useMemo(
    () =>
      evaluateBinarySignal(
        selectedSymbol,
        broker,
        timeframe,
        candles,
        candleSource,
        minConfidence
      ),
    [selectedSymbol, broker, timeframe, candles, candleSource, minConfidence]
  );

  const actionStyle =
    result.action === 'BUY'
      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
      : result.action === 'SELL'
        ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
        : 'border-amber-500/40 bg-amber-500/10 text-amber-200';

  const sourceLabel =
    candleSource === 'live_twelvedata'
      ? 'Live Twelve Data Feed'
      : candleSource === 'live_yahoo'
        ? 'Live Yahoo Finance Feed'
        : candleSource === 'live_binance'
          ? 'Live Binance Feed'
          : 'Live Feed Unavailable';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-display font-semibold text-slate-100 flex items-center gap-2">
            <Timer className="w-5 h-5 text-blue-400" />
            <span>Binary Options Scanner</span>
          </h2>
          <p className="mt-1 text-sm text-slate-400 max-w-2xl">
            Deterministic analysis on real OHLC candles using EMA (9/21/50), SuperTrend, RSI, MACD, and wick rejection. Outputs WAIT whenever signals conflict or confidence is below {minConfidence}%.
          </p>
        </div>
        <span className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/25">
          <CheckCircle2 className="w-3.5 h-3.5" />
          Real Candles
        </span>
      </div>

      <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-200">
        <div className="flex items-start gap-2 max-w-3xl">
          <Info className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
          <span>
            Exnova, Olymp Trade, and Pocket Option OTC charts use closed broker prices. For exact OTC screenshots, scan directly in <strong>Jessica Vision</strong>.
          </span>
        </div>
        <button
          onClick={() => onJumpToVision(broker)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold whitespace-nowrap shrink-0"
        >
          <Camera className="w-3.5 h-3.5" />
          Scan {broker} Screenshot
        </button>
      </div>

      <div className="rounded-xl border border-slate-800 bg-[#111827] p-4 grid grid-cols-1 lg:grid-cols-3 gap-4">
        <label className="block">
          <span className="text-[11px] text-slate-400">Broker / Platform</span>
          <div className="mt-1.5 grid grid-cols-2 gap-1.5">
            {BROKERS.map((b) => (
              <button
                key={b}
                onClick={() => setBroker(b)}
                className={`px-2 py-1.5 rounded-md text-[11px] font-medium border transition-colors ${
                  broker === b
                    ? 'bg-blue-600 border-blue-500 text-white'
                    : 'bg-[#0D1320] border-slate-800 text-slate-300 hover:border-slate-600'
                }`}
              >
                {b}
              </button>
            ))}
          </div>
        </label>

        <label className="block">
          <span className="text-[11px] text-slate-400">Asset / Pair</span>
          <select
            value={selectedSymbol}
            onChange={(e) => onSelectSymbol(e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#0D1320] px-3 py-2 text-xs font-semibold text-slate-100"
          >
            {instruments.map((m) => (
              <option key={m.symbol} value={m.symbol}>
                {m.symbol} — {m.name}
              </option>
            ))}
          </select>
        </label>

        <div>
          <span className="text-[11px] text-slate-400 block">Timeframe</span>
          <div className="mt-1.5 grid grid-cols-4 gap-1.5">
            {BINARY_TIMEFRAMES.map((tf) => (
              <button
                key={tf}
                onClick={() => onSelectTimeframe(tf)}
                className={`py-1.5 rounded-md text-xs font-mono font-semibold border transition-colors ${
                  timeframe === tf
                    ? 'bg-emerald-600 border-emerald-500 text-white'
                    : 'bg-[#0D1320] border-slate-800 text-slate-300 hover:border-slate-600'
                }`}
              >
                {tf}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className={`rounded-xl border p-6 ${actionStyle}`}>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="text-xs opacity-80">
              {broker} · {result.symbol} · {result.timeframe} · {sourceLabel}
            </div>
            <div className="flex items-center gap-3">
              {result.action === 'BUY' ? (
                <ArrowUpRight className="w-9 h-9" />
              ) : result.action === 'SELL' ? (
                <ArrowDownRight className="w-9 h-9" />
              ) : (
                <PauseCircle className="w-9 h-9" />
              )}
              <div>
                <div className="text-3xl font-display font-bold tracking-tight">
                  {result.action === 'BUY'
                    ? 'CALL / UP'
                    : result.action === 'SELL'
                      ? 'PUT / DOWN'
                      : 'WAIT — NO EDGE'}
                </div>
                <div className="text-xs opacity-90 mt-0.5">{result.reason}</div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <div className="rounded-lg bg-[#0B0F17]/60 border border-white/10 px-4 py-3 text-center min-w-[110px]">
              <div className="text-[11px] text-slate-400">Confidence</div>
              <div className="mt-1 font-mono tabular-nums text-2xl font-semibold text-slate-100">
                {result.confidence}%
              </div>
            </div>
            <div className="rounded-lg bg-[#0B0F17]/60 border border-white/10 px-4 py-3 text-center min-w-[125px]">
              <div className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                <Clock className="w-3 h-3" />
                Suggested Expiry
              </div>
              <div className="mt-1 font-mono text-xl font-semibold text-sky-300">
                {result.suggestedExpiry}
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {[
          {
            label: 'EMA Stack (9/21/50)',
            val: result.trendBias,
            col: result.trendBias === 'BUY' ? 'text-emerald-400' : result.trendBias === 'SELL' ? 'text-rose-400' : 'text-amber-300',
          },
          {
            label: 'SuperTrend (10,3)',
            val: result.superTrend,
            col: result.superTrend === 'BUY' ? 'text-emerald-400' : 'text-rose-400',
          },
          {
            label: 'RSI (14)',
            val: result.rsi.toFixed(1),
            col: result.rsi > 70 ? 'text-rose-300' : result.rsi < 30 ? 'text-emerald-300' : 'text-slate-100',
          },
          {
            label: 'MACD Histogram',
            val: result.macdHistogram >= 0 ? `+${result.macdHistogram.toFixed(5)}` : result.macdHistogram.toFixed(5),
            col: result.macdHistogram >= 0 ? 'text-emerald-400' : 'text-rose-400',
          },
          {
            label: 'Candle Structure',
            val: result.wickRejection,
            col: 'text-slate-100',
          },
        ].map((item) => (
          <div key={item.label} className="rounded-xl border border-slate-800 bg-[#111827] p-3.5">
            <div className="text-[11px] text-slate-400 flex items-center gap-1">
              <Activity className="w-3 h-3 text-slate-500 shrink-0" />
              <span className="truncate">{item.label}</span>
            </div>
            <div className={`mt-1 text-xs font-semibold truncate ${item.col}`}>{item.val}</div>
          </div>
        ))}
      </div>
    </div>
  );
};
