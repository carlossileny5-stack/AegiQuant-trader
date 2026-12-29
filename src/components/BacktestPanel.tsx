import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, Play } from 'lucide-react';
import { runStrategyBacktest } from '../engine/backtester';
import type {
  BacktestResult,
  Candle,
  CandleFeedSource,
  CustomStrategyProfile,
  MarketInstrument,
  RiskSettings,
  Timeframe,
} from '../types/trading';

interface BacktestPanelProps {
  instruments: MarketInstrument[];
  selectedSymbol: string;
  selectedTimeframe: Timeframe;
  riskSettings: RiskSettings;
  activeStrategy?: CustomStrategyProfile | null;
}

export const BacktestPanel: React.FC<BacktestPanelProps> = ({
  instruments,
  selectedSymbol,
  selectedTimeframe,
  riskSettings,
  activeStrategy = null,
}) => {
  const [symbol, setSymbol] = useState(selectedSymbol);
  const [timeframe, setTimeframe] = useState<Timeframe>(selectedTimeframe);
  const [minConfidence, setMinConfidence] = useState(activeStrategy?.minConfidence ?? 75);
  const [barsCount, setBarsCount] = useState(360);
  const [spreadPoints, setSpreadPoints] = useState<number>(() => {
    const inst = instruments.find((i) => i.symbol === selectedSymbol) ?? instruments[0];
    return inst.typicalSpreadPips;
  });
  const [commissionPerLot, setCommissionPerLot] = useState<number>(3.5);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BacktestResult | null>(null);

  const handleRun = useCallback(async (overrideSymbol?: string, overrideTf?: Timeframe) => {
    const targetSym = overrideSymbol ?? symbol;
    const targetTf = overrideTf ?? timeframe;
    setRunning(true);
    setError(null);
    const inst = instruments.find((i) => i.symbol === targetSym) ?? instruments[0];

    try {
      const res = await fetch(
        `/api/market/candles?symbol=${encodeURIComponent(inst.symbol)}&timeframe=${encodeURIComponent(targetTf)}&limit=${barsCount}`
      );
      if (!res.ok) {
        throw new Error(`Market candle request failed (HTTP ${res.status}).`);
      }
      const data = (await res.json()) as { source?: string; candles?: Candle[] };
      const isRealSource =
        data.source === 'live_twelvedata' ||
        data.source === 'live_yahoo' ||
        data.source === 'live_binance';
      if (!isRealSource || !Array.isArray(data.candles) || data.candles.length < 40) {
        setResult(null);
        setError(`Real historical OHLC candles are currently unavailable for ${inst.symbol} (${targetTf}). Try another timeframe or retry.`);
        return;
      }

      const bt = runStrategyBacktest(inst, targetTf, data.candles, riskSettings, {
        minConfidence,
        spreadPoints,
        commissionPerLot,
        dataSource: data.source as CandleFeedSource,
        activeStrategy,
      });
      setResult(bt);
    } catch (err: unknown) {
      setResult(null);
      setError(err instanceof Error ? err.message : 'Unable to fetch real historical candles.');
    } finally {
      setRunning(false);
    }
  }, [activeStrategy, barsCount, commissionPerLot, instruments, minConfidence, riskSettings, spreadPoints, symbol, timeframe]);

  useEffect(() => {
    void handleRun(selectedSymbol, selectedTimeframe);
    // Run initial real backtest once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const equitySvg = useMemo(() => {
    if (!result || result.equityCurve.length < 2) return null;
    const W = 760;
    const H = 200;
    const pad = 20;
    const equities = result.equityCurve.map((p) => p.equity);
    const minE = Math.min(...equities);
    const maxE = Math.max(...equities);
    const span = Math.max(maxE - minE, 50);

    const pts = result.equityCurve
      .map((p, i) => {
        const x = pad + (i / (result.equityCurve.length - 1)) * (W - pad * 2);
        const y = H - pad - ((p.equity - minE) / span) * (H - pad * 2);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
    const baseEq = result.equityCurve[0].equity;
    const baseY = H - pad - ((baseEq - minE) / span) * (H - pad * 2);
    const positive = result.netProfitUsd >= 0;

    return { W, H, pts, baseY, minE, maxE, positive };
  }, [result]);

  const sourceLabel = (src: CandleFeedSource) =>
    src === 'live_twelvedata'
      ? 'Live Twelve Data History'
      : src === 'live_yahoo'
        ? 'Live Yahoo Finance History'
        : src === 'live_binance'
          ? 'Live Binance History'
          : 'Feed Unavailable';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-display font-semibold text-slate-100">
            Deterministic Historical Backtesting Studio
          </h2>
          <p className="mt-1 text-sm text-slate-400 max-w-3xl">
            Tests real historical OHLC bars (up to 500 bars) bar-by-bar with Spread points, Commission ($/lot), Break-Even at TP1, and ATR Trailing Stops — zero synthetic candles.{' '}
            {activeStrategy ? (
              <span className="text-emerald-400 font-medium">Active Strategy: {activeStrategy.name}</span>
            ) : (
              'Using 12-Strategy Confluence Engine.'
            )}
          </p>
        </div>
        <span className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/25">
          <CheckCircle2 className="w-3.5 h-3.5" />
          Real Data Only
        </span>
      </div>

      {/* Controls */}
      <div className="rounded-xl border border-slate-800 bg-[#111827] p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-3 items-end">
        <label className="block">
          <span className="text-[11px] text-slate-400">Market</span>
          <select
            value={symbol}
            onChange={(e) => {
              const nextSym = e.target.value;
              setSymbol(nextSym);
              const found = instruments.find((i) => i.symbol === nextSym);
              if (found) setSpreadPoints(found.typicalSpreadPips);
            }}
            className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0D1320] px-2.5 py-2 text-xs text-slate-100"
          >
            {instruments.map((m) => (
              <option key={m.symbol} value={m.symbol}>{m.symbol}</option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="text-[11px] text-slate-400">Timeframe</span>
          <select
            value={timeframe}
            onChange={(e) => setTimeframe(e.target.value as Timeframe)}
            className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0D1320] px-2.5 py-2 text-xs text-slate-100"
          >
            {(['5m', '15m', '30m', '1H', '4H', '1D'] as Timeframe[]).map((tf) => (
              <option key={tf} value={tf}>{tf}</option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="text-[11px] text-slate-400">Min Conf. ({minConfidence}%)</span>
          <input
            type="range"
            min={60}
            max={92}
            step={1}
            value={minConfidence}
            onChange={(e) => setMinConfidence(Number(e.target.value))}
            className="mt-2.5 w-full accent-blue-500"
          />
        </label>

        <label className="block">
          <span className="text-[11px] text-slate-400">Bars (up to 500)</span>
          <select
            value={barsCount}
            onChange={(e) => setBarsCount(Number(e.target.value))}
            className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0D1320] px-2.5 py-2 text-xs text-slate-100"
          >
            <option value={180}>180 bars</option>
            <option value={300}>300 bars</option>
            <option value={360}>360 bars</option>
            <option value={500}>500 bars</option>
          </select>
        </label>

        <label className="block">
          <span className="text-[11px] text-slate-400">Spread (pts/pips)</span>
          <input
            type="number"
            min={0}
            max={100}
            step={0.1}
            value={spreadPoints}
            onChange={(e) => setSpreadPoints(Math.max(0, Number(e.target.value) || 0))}
            className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0D1320] px-2.5 py-2 text-xs font-mono text-slate-100"
          />
        </label>

        <label className="block">
          <span className="text-[11px] text-slate-400">Comm. ($/lot)</span>
          <input
            type="number"
            min={0}
            max={50}
            step={0.5}
            value={commissionPerLot}
            onChange={(e) => setCommissionPerLot(Math.max(0, Number(e.target.value) || 0))}
            className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0D1320] px-2.5 py-2 text-xs font-mono text-slate-100"
          />
        </label>

        <button
          onClick={() => { void handleRun(); }}
          disabled={running}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-500 disabled:bg-slate-800 text-white whitespace-nowrap h-[34px]"
        >
          {running ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
          {running ? 'Testing...' : 'Run Backtest'}
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs text-rose-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {!result && running && (
        <div className="rounded-xl border border-slate-800 bg-[#111827] py-12 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin text-blue-400" />
          Fetching real historical OHLC candles and running bar-by-bar test...
        </div>
      )}

      {result && (
        <>
          {/* Metrics */}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              { label: 'Net P&L', val: `${result.netProfitUsd >= 0 ? '+' : ''}$${result.netProfitUsd.toFixed(2)}`, col: result.netProfitUsd >= 0 ? 'text-emerald-400' : 'text-rose-400' },
              { label: 'Return', val: `${result.returnPct >= 0 ? '+' : ''}${result.returnPct.toFixed(2)}%`, col: result.returnPct >= 0 ? 'text-emerald-400' : 'text-rose-400' },
              { label: 'Win Rate', val: `${result.winRatePct.toFixed(1)}%`, col: 'text-slate-100' },
              { label: 'Profit Factor', val: result.profitFactor.toFixed(2), col: 'text-slate-100' },
              { label: 'Max Drawdown', val: `${result.maxDrawdownPct.toFixed(2)}%`, col: 'text-amber-400' },
              { label: 'Spread + Comm.', val: `-$${(result.totalCostsUsd ?? 0).toFixed(2)}`, col: 'text-slate-300' },
            ].map((m) => (
              <div key={m.label} className="rounded-xl border border-slate-800 bg-[#111827] p-3.5">
                <div className="text-[11px] text-slate-400">{m.label}</div>
                <div className={`mt-1 font-mono tabular-nums text-base font-semibold ${m.col}`}>{m.val}</div>
              </div>
            ))}
          </div>

          {/* Equity curve */}
          {equitySvg && (
            <div className="rounded-xl border border-slate-800 bg-[#111827] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs mb-2">
                <span className="font-semibold text-slate-200">
                  Equity Curve — {result.symbol} ({result.timeframe}) ·{' '}
                  <span className="text-emerald-400 font-normal">
                    {sourceLabel(result.dataSource ?? 'unavailable')}
                  </span>
                </span>
                <span className="font-mono tabular-nums text-slate-400">
                  {result.totalTrades} trades ({result.wins}W / {result.losses}L) · {result.barsTested} bars
                </span>
              </div>
              <svg viewBox={`0 0 ${equitySvg.W} ${equitySvg.H}`} className="w-full h-48 overflow-visible">
                <line
                  x1={20}
                  x2={equitySvg.W - 20}
                  y1={equitySvg.baseY}
                  y2={equitySvg.baseY}
                  stroke="#334155"
                  strokeDasharray="4 4"
                />
                <polyline
                  fill="none"
                  stroke={equitySvg.positive ? '#16A34A' : '#DC2626'}
                  strokeWidth={2.2}
                  points={equitySvg.pts}
                />
              </svg>
            </div>
          )}

          {/* Trade log */}
          <div className="rounded-xl border border-slate-800 bg-[#111827] overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-800 text-xs font-semibold text-slate-200">
              Trade Breakdown ({result.strategyName})
            </div>
            <div className="overflow-x-auto max-h-72">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-[11px] text-slate-400 bg-[#0D1320]/60">
                    <th className="py-2 px-4">Direction</th>
                    <th className="py-2 px-4 text-right">Entry</th>
                    <th className="py-2 px-4 text-right">Exit</th>
                    <th className="py-2 px-4">Exit Reason</th>
                    <th className="py-2 px-4 text-right">Conf.</th>
                    <th className="py-2 px-4 text-right">R-Mult</th>
                    <th className="py-2 px-4 text-right">Net P&amp;L</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {result.trades.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-slate-400">
                        No setups met the {minConfidence}% confidence threshold in this test window. Try lowering the threshold.
                      </td>
                    </tr>
                  ) : (
                    result.trades.map((t, idx) => (
                      <tr key={idx} className="hover:bg-slate-800/35">
                        <td className={`py-2 px-4 font-semibold ${t.direction === 'BUY' ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {t.direction}
                        </td>
                        <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-300">{t.entry}</td>
                        <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-200">{t.exit}</td>
                        <td className="py-2 px-4 text-slate-300">{t.exitReason}</td>
                        <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-400">{t.confidence}%</td>
                        <td className={`py-2 px-4 text-right font-mono tabular-nums ${t.rMultiple >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {t.rMultiple >= 0 ? '+' : ''}{t.rMultiple.toFixed(2)}R
                        </td>
                        <td className={`py-2 px-4 text-right font-mono tabular-nums font-semibold ${t.pnlUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {t.pnlUsd >= 0 ? '+' : ''}${t.pnlUsd.toFixed(2)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
