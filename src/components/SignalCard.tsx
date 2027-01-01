import React, { useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Loader2,
  PauseCircle,
  PlugZap,
  ScanSearch,
  Send,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type { AIAnalysisReport, MarketInstrument, OpenPosition, TradingSignal } from '../types/trading';

interface SignalCardProps {
  signal: TradingSignal | null;
  instrument: MarketInstrument;
  aiReport: AIAnalysisReport | null;
  aiLoading: boolean;
  aiError: string | null;
  onRequestAiAnalysis: () => void;
  onExecuteManual: (direction: 'BUY' | 'SELL') => void;
  activePosition?: OpenPosition | null;
  onClosePosition?: (id: string) => void;
  onMoveToBreakEven?: (id: string) => void;
  canExecuteManual: boolean;
  newsBlocked: boolean;
  duplicateBlocked: boolean;
  killSwitchLocked?: boolean;
  minConfidence?: number;
  marketClosed?: boolean;
  marketClosedLabel?: string;
  onCopyOrder?: (side: 'BUY' | 'SELL', entry: number, sl: number, tp1: number, tp2: number, tp3: number, lots: number) => void;
  onSendWebhook?: (side: 'BUY' | 'SELL', entry: number, sl: number, tp1: number, tp2: number, tp3: number, lots: number) => void;
  webhookConfigured?: boolean;
  mt5Connected?: boolean;
  mt5TradeAllowed?: boolean;
  mt5Sending?: boolean;
  onSendToMt5?: (side: 'BUY' | 'SELL', sl: number, tp: number, lots: number) => void;
  h1Signal?: TradingSignal | null;
  h1Loading?: boolean;
  onSwitchTo1h?: () => void;
}

export const SignalCard: React.FC<SignalCardProps> = ({
  signal,
  instrument,
  aiReport,
  aiLoading,
  aiError,
  onRequestAiAnalysis,
  onExecuteManual,
  activePosition,
  onClosePosition,
  onMoveToBreakEven,
  canExecuteManual,
  newsBlocked,
  duplicateBlocked,
  killSwitchLocked = false,
  minConfidence = 80,
  marketClosed = false,
  marketClosedLabel,
  onCopyOrder,
  onSendWebhook,
  webhookConfigured = false,
  mt5Connected = false,
  mt5TradeAllowed = false,
  mt5Sending = false,
  onSendToMt5,
  h1Signal = null,
  h1Loading = false,
  onSwitchTo1h,
}) => {
  const [selectedSide, setSelectedSide] = useState<'BUY' | 'SELL' | null>(null);
  const [showStrategies, setShowStrategies] = useState(true);

  if (!signal) {
    return (
      <div className="rounded-xl border border-slate-800 bg-[#111827] p-5 text-sm text-slate-400">
        Click <span className="text-slate-200 font-medium">Analyze Chart</span> to evaluate all 12 trading strategies and generate Entry, Stop Loss, and TP1–TP3 levels.
      </div>
    );
  }

  const activeSide: 'BUY' | 'SELL' =
    selectedSide ?? (signal.direction === 'SELL' ? 'SELL' : 'BUY');
  const isBuy = activeSide === 'BUY';
  const matchesSignal = activeSide === signal.direction;

  const dec = instrument.decimals;
  const pipSize = instrument.pipSize || 0.0001;
  const dist = Math.abs(signal.entry - signal.stopLoss);
  const displayEntry = signal.entry;
  const displaySL = matchesSignal
    ? signal.stopLoss
    : Number((isBuy ? displayEntry - dist : displayEntry + dist).toFixed(dec));
  const displayTp1 = matchesSignal
    ? signal.tp1
    : Number((isBuy ? displayEntry + dist * signal.riskRewardTp1 : displayEntry - dist * signal.riskRewardTp1).toFixed(dec));
  const displayTp2 = matchesSignal
    ? signal.tp2
    : Number((isBuy ? displayEntry + dist * signal.riskRewardTp2 : displayEntry - dist * signal.riskRewardTp2).toFixed(dec));
  const displayTp3 = matchesSignal
    ? signal.tp3
    : Number((isBuy ? displayEntry + dist * signal.riskRewardTp3 : displayEntry - dist * signal.riskRewardTp3).toFixed(dec));

  const toPips = (priceDelta: number) => Math.round(Math.abs(priceDelta) / pipSize);
  const slPips = toPips(displayEntry - displaySL);
  const tp1Pips = toPips(displayTp1 - displayEntry);
  const tp2Pips = toPips(displayTp2 - displayEntry);
  const tp3Pips = toPips(displayTp3 - displayEntry);

  const buyAgree = signal.strategies.filter((s) => s.signal === 'BUY').length;
  const sellAgree = signal.strategies.filter((s) => s.signal === 'SELL').length;
  const neutralAgree = Math.max(0, signal.strategies.length - buyAgree - sellAgree);
  const agreeCount = signal.direction === 'BUY' ? buyAgree : sellAgree;
  const opposeCount = signal.direction === 'BUY' ? sellAgree : buyAgree;
  const totalStrategies = Math.max(1, signal.strategies.length);
  const isConflicted = agreeCount < 7 || opposeCount >= agreeCount - 1;

  const aiDir = aiReport?.consensus?.direction;
  const aiAligned = aiDir === 'BUY' || aiDir === 'SELL' ? aiDir === signal.direction : null;
  const hardBlocked = killSwitchLocked || marketClosed || newsBlocked;
  const isClearSignal =
    !hardBlocked &&
    !isConflicted &&
    signal.confidence >= minConfidence &&
    aiAligned !== false;

  const verdictLabel = hardBlocked
    ? killSwitchLocked
      ? 'WAIT — KILL SWITCH'
      : marketClosed
        ? 'WAIT — MARKET CLOSED'
        : 'WAIT — NEWS BLACKOUT'
    : isConflicted
      ? 'WAIT — CONFLICTED'
      : signal.confidence < minConfidence
        ? `WAIT — LOW SCORE (${signal.confidence}%)`
        : aiAligned === false
          ? 'WAIT — AI CONFLICT'
          : `STRONG ${signal.direction}`;

  const verdictDetail = hardBlocked
    ? killSwitchLocked
      ? 'Daily loss limit reached. Trading is locked.'
      : marketClosed
        ? marketClosedLabel || 'Market session is currently closed.'
        : 'High-impact news blackout window is active.'
    : isConflicted
      ? `${buyAgree} Buy vs ${sellAgree} Sell strategies conflict — stay flat until consensus clears.`
      : signal.confidence < minConfidence
        ? `Needs ≥ ${minConfidence}% confidence for a clear entry (currently ${signal.confidence}%).`
        : aiAligned === false
          ? `Chart leans ${signal.direction}, but AI Ensemble consensus is ${aiDir}. Wait for alignment.`
          : `${agreeCount}/${totalStrategies} strategies align ${signal.direction}${aiAligned === true ? ' + AI Ensemble confirms' : ''}.`;

  const grade = !isClearSignal
    ? signal.confidence >= 70 && !hardBlocked && !isConflicted
      ? 'B'
      : 'WAIT'
    : signal.confidence >= 90
      ? 'A+'
      : signal.confidence >= 85
        ? 'A'
        : 'A-';

  const bannerClasses = isClearSignal
    ? signal.direction === 'BUY'
      ? 'border-emerald-500/45 bg-emerald-500/12 text-emerald-100'
      : 'border-rose-500/45 bg-rose-500/12 text-rose-100'
    : 'border-amber-500/35 bg-amber-500/10 text-amber-100';

  const tierColor = isClearSignal
    ? signal.direction === 'BUY'
      ? 'text-emerald-400'
      : 'text-rose-400'
    : 'text-amber-400';

  const topDrivers = [...signal.strategies]
    .filter((s) => s.signal === signal.direction)
    .sort((a, b) => b.weight * b.score - a.weight * a.score)
    .slice(0, 3);

  return (
    <div className="rounded-xl border border-slate-800 bg-[#111827] overflow-hidden flex flex-col">
      {/* Crystal-Clear 1-Glance Verdict Banner */}
      <div className={`px-4 py-3 border-b ${bannerClasses}`}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] opacity-80">
              <span className="font-semibold">{signal.symbol}</span>
              <span aria-hidden="true">·</span>
              <span>{signal.timeframe}</span>
              <span aria-hidden="true">·</span>
              <span>{signal.holdType}</span>
            </div>
            <div className="mt-1 flex items-center gap-2">
              {isClearSignal ? (
                signal.direction === 'BUY' ? (
                  <ArrowUpRight className="w-5 h-5 text-emerald-400 shrink-0" />
                ) : (
                  <ArrowDownRight className="w-5 h-5 text-rose-400 shrink-0" />
                )
              ) : (
                <PauseCircle className="w-5 h-5 text-amber-400 shrink-0" />
              )}
              <h3 className="text-lg font-display font-bold tracking-tight leading-none">
                {verdictLabel}
              </h3>
            </div>
            <p className="mt-1.5 text-[11px] leading-snug opacity-90">{verdictDetail}</p>
          </div>

          <div className="text-right shrink-0">
            <div className={`font-mono tabular-nums text-2xl font-bold leading-none ${tierColor}`}>
              {signal.confidence}%
            </div>
            <div className={`mt-1 text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-black/30 inline-block ${tierColor}`}>
              Grade {grade}
            </div>
          </div>
        </div>

        {/* AI Alignment indicator when Deep Analysis has been run */}
        {aiReport?.consensus && (
          <div className="mt-2 pt-2 border-t border-white/10 flex items-center justify-between text-[11px]">
            <span className="opacity-80">AI Ensemble Consensus</span>
            <span
              className={`font-semibold ${
                aiAligned === true
                  ? 'text-emerald-300'
                  : aiAligned === false
                    ? 'text-rose-300'
                    : 'text-amber-200'
              }`}
            >
              {aiReport.consensus.direction} ({aiReport.consensus.scorePct}%)
              {aiAligned === true ? ' · Aligned' : aiAligned === false ? ' · Conflict' : ' · Neutral'}
            </span>
          </div>
        )}
      </div>

      {/* Multi-Segment Buy / Neutral / Sell Confluence Meter */}
      <div className="px-4 pt-3 pb-2 border-b border-slate-800/70">
        <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden flex">
          <div
            className="h-full bg-emerald-500 transition-all duration-300"
            style={{ width: `${(buyAgree / totalStrategies) * 100}%` }}
            title={`${buyAgree} Buy`}
          />
          <div
            className="h-full bg-slate-500/70 transition-all duration-300"
            style={{ width: `${(neutralAgree / totalStrategies) * 100}%` }}
            title={`${neutralAgree} Neutral`}
          />
          <div
            className="h-full bg-rose-500 transition-all duration-300"
            style={{ width: `${(sellAgree / totalStrategies) * 100}%` }}
            title={`${sellAgree} Sell`}
          />
        </div>
        <div className="mt-2 flex items-center justify-between text-[11px] tabular-nums">
          <span className="font-semibold text-emerald-400">{buyAgree} Buy</span>
          <span className="text-slate-400">{neutralAgree} Neutral · Spread {signal.spreadPips}p</span>
          <span className="font-semibold text-rose-400">{sellAgree} Sell</span>
        </div>

        {/* Top 3 Reasons */}
        {topDrivers.length > 0 && (
          <div className="mt-2.5 space-y-1">
            {topDrivers.map((d) => (
              <div key={d.id} className="flex items-start gap-1.5 text-[11px] text-slate-300">
                <CheckCircle2
                  className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                    d.signal === 'BUY' ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                />
                <span className="leading-snug">
                  <span className="font-semibold text-slate-100">{d.name.split(' (')[0]}:</span>{' '}
                  <span className="text-slate-400">{d.detail}</span>
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Trade Levels Table with Exact Pips */}
      <div className="px-4 py-2.5">
        <div className="divide-y divide-slate-800/80 border border-slate-800 rounded-lg bg-[#0D1320]">
          {[
            { label: 'Entry Price', val: displayEntry.toFixed(dec), sub: `${activeSide} market`, color: 'text-slate-100' },
            { label: 'Stop Loss', val: displaySL.toFixed(dec), sub: `-${slPips}p · ${signal.riskPercent.toFixed(2)}% risk`, color: 'text-rose-400' },
            { label: 'TP1 Target', val: displayTp1.toFixed(dec), sub: `+${tp1Pips}p · 1:${signal.riskRewardTp1} · BE`, color: 'text-emerald-300' },
            { label: 'TP2 Target', val: displayTp2.toFixed(dec), sub: `+${tp2Pips}p · 1:${signal.riskRewardTp2} · Trail`, color: 'text-emerald-400' },
            { label: 'TP3 Target', val: displayTp3.toFixed(dec), sub: `+${tp3Pips}p · 1:${signal.riskRewardTp3} · Exit`, color: 'text-emerald-500' },
            { label: 'Lot Size', val: `${signal.suggestedLots.toFixed(2)} lots`, sub: 'Auto-calculated', color: 'text-sky-300' },
          ].map((row) => (
            <div key={row.label} className="flex items-center justify-between px-3 py-2 text-xs">
              <span className="text-slate-400">{row.label}</span>
              <div className="text-right font-mono tabular-nums">
                <span className={`font-semibold ${row.color}`}>{row.val}</span>
                <span className="ml-2 text-[10px] text-slate-500">{row.sub}</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Dedicated 1H Entry Signal Snapshot */}
      {(signal.timeframe !== '1H' || h1Loading) && (
        <div className="px-4 pb-2.5">
          <div className="rounded-lg border border-indigo-500/35 bg-indigo-500/8 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-[11px] font-semibold text-indigo-200">
                  1H Entry Signal
                </span>
                {h1Signal && (() => {
                  const h1BuyAgree = h1Signal.strategies.filter((s) => s.signal === 'BUY').length;
                  const h1SellAgree = h1Signal.strategies.filter((s) => s.signal === 'SELL').length;
                  const h1Agree = h1Signal.direction === 'BUY' ? h1BuyAgree : h1SellAgree;
                  const h1Oppose = h1Signal.direction === 'BUY' ? h1SellAgree : h1BuyAgree;
                  const h1Clear = h1Agree >= 7 && h1Oppose < h1Agree - 1 && h1Signal.confidence >= minConfidence && !hardBlocked;
                  const h1AlignedWithActive = h1Signal.direction === signal.direction;
                  return (
                    <>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                          h1Clear
                            ? h1Signal.direction === 'BUY'
                              ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/35'
                              : 'bg-rose-500/20 text-rose-300 border-rose-500/35'
                            : 'bg-amber-500/15 text-amber-200 border-amber-500/30'
                        }`}
                      >
                        {h1Clear ? `1H ${h1Signal.direction}` : `1H WAIT (${h1Signal.direction})`}
                      </span>
                      <span className="text-[10px] font-mono text-slate-300">
                        {h1Signal.confidence}%
                      </span>
                      <span
                        className={`text-[10px] font-medium ${
                          h1AlignedWithActive ? 'text-emerald-300' : 'text-amber-300'
                        }`}
                      >
                        {h1AlignedWithActive ? '· Aligned' : '· Counter'}
                      </span>
                    </>
                  );
                })()}
              </div>
              {onSwitchTo1h && (
                <button
                  type="button"
                  onClick={onSwitchTo1h}
                  className="text-[10px] font-semibold text-indigo-300 hover:text-indigo-200 whitespace-nowrap shrink-0"
                >
                  Open 1H
                </button>
              )}
            </div>
            {h1Loading && !h1Signal ? (
              <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                <Loader2 className="w-3 h-3 animate-spin" />
                <span>Scanning live 1H candles...</span>
              </div>
            ) : h1Signal ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[10px] font-mono tabular-nums">
                <div className="rounded bg-[#0D1320] border border-slate-800 px-2 py-1">
                  <div className="text-slate-500">Entry</div>
                  <div className="text-slate-100 font-semibold">{h1Signal.entry.toFixed(dec)}</div>
                </div>
                <div className="rounded bg-[#0D1320] border border-slate-800 px-2 py-1">
                  <div className="text-slate-500">SL</div>
                  <div className="text-rose-400 font-semibold">{h1Signal.stopLoss.toFixed(dec)}</div>
                </div>
                <div className="rounded bg-[#0D1320] border border-slate-800 px-2 py-1">
                  <div className="text-slate-500">TP1</div>
                  <div className="text-emerald-300 font-semibold">{h1Signal.tp1.toFixed(dec)}</div>
                </div>
                <div className="rounded bg-[#0D1320] border border-slate-800 px-2 py-1">
                  <div className="text-slate-500">TP2</div>
                  <div className="text-emerald-400 font-semibold">{h1Signal.tp2.toFixed(dec)}</div>
                </div>
              </div>
            ) : (
              <div className="text-[11px] text-slate-400">
                1H entry levels load automatically from live 1H candles.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Active Open Trade Box (AUTO or MANUAL) */}
      {activePosition && (
        <div className="px-4 pb-3 border-b border-slate-800">
          <div className="rounded-lg border border-slate-700 bg-[#0D1320] p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-100">
                Open {activePosition.mode} {activePosition.direction} · {activePosition.lots.toFixed(2)} lots
              </span>
              <span
                className={`font-mono tabular-nums font-semibold ${
                  activePosition.pnlUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {activePosition.pnlUsd >= 0 ? '+' : ''}${activePosition.pnlUsd.toFixed(2)}{' '}
                <span className="text-[10px] text-slate-400 font-normal">
                  ({activePosition.pnlPips >= 0 ? '+' : ''}{activePosition.pnlPips.toFixed(1)}p)
                </span>
              </span>
            </div>
            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-400">
              <span>Entry {activePosition.entryPrice.toFixed(dec)}</span>
              <span className={activePosition.breakEvenMoved ? 'text-amber-400' : 'text-rose-400'}>
                SL {activePosition.stopLoss.toFixed(dec)}
              </span>
              <span className="text-emerald-400">TP1 {activePosition.tp1.toFixed(dec)}</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {!activePosition.breakEvenMoved && onMoveToBreakEven ? (
                <button
                  onClick={() => onMoveToBreakEven(activePosition.id)}
                  className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border border-amber-500/40 text-amber-300 hover:bg-amber-500/10 text-xs font-medium whitespace-nowrap"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Move SL to BE
                </button>
              ) : (
                <div className="flex items-center justify-center py-2 px-3 rounded-lg border border-slate-800 text-[11px] text-amber-400">
                  {activePosition.trailingActive ? 'Trailing SL Active' : 'Break-Even Protected'}
                </div>
              )}
              {onClosePosition && (
                <button
                  onClick={() => onClosePosition(activePosition.id)}
                  className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold whitespace-nowrap"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  Close Trade
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Manual Trade Execution & Real Broker Bridge Controls */}
      <div className="px-4 pt-2 pb-4 border-b border-slate-800">
        {canExecuteManual ? (
          <>
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-[#0D1320] border border-slate-800 mb-2.5">
              <button
                onClick={() => setSelectedSide('BUY')}
                className={`py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  activeSide === 'BUY'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Buy Setup
              </button>
              <button
                onClick={() => setSelectedSide('SELL')}
                className={`py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  activeSide === 'SELL'
                    ? 'bg-rose-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Sell Setup
              </button>
            </div>

            <button
              onClick={() => onExecuteManual(activeSide)}
              disabled={killSwitchLocked || marketClosed || newsBlocked || duplicateBlocked}
              className={`w-full py-2.5 px-4 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap flex items-center justify-center gap-2 ${
                killSwitchLocked || marketClosed || newsBlocked || duplicateBlocked
                  ? 'bg-slate-800 text-slate-400 cursor-not-allowed'
                  : activeSide === 'BUY'
                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                    : 'bg-rose-600 hover:bg-rose-500 text-white'
              }`}
            >
              {killSwitchLocked
                ? 'Locked: Daily Loss Limit Reached'
                : marketClosed
                  ? marketClosedLabel || 'Market Closed'
                  : newsBlocked
                    ? 'Blocked: High-Impact News Window'
                    : duplicateBlocked
                      ? 'Open Trade Exists on Symbol'
                      : `Paper Trade ${activeSide} ${signal.symbol}`}
            </button>

            {/* Real 1-Click Local MT5 Bridge Execution */}
            {onSendToMt5 && (
              <button
                type="button"
                disabled={hardBlocked || mt5Sending || !mt5Connected || !mt5TradeAllowed}
                onClick={() => onSendToMt5(activeSide, displaySL, displayTp1, signal.suggestedLots)}
                title={
                  !mt5Connected
                    ? 'Connect your local Windows MT5 Bridge in Settings first'
                    : !mt5TradeAllowed
                      ? 'Auto-Trading is disabled on this MT5 account or Algo Trading is OFF'
                      : `Send real ${activeSide} order to MT5 via your local bridge`
                }
                className="mt-2 w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border border-emerald-500/40 bg-emerald-600/15 hover:bg-emerald-600/25 disabled:border-slate-800 disabled:bg-slate-900 disabled:text-slate-500 text-emerald-200 text-xs font-semibold whitespace-nowrap"
              >
                {mt5Sending ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <PlugZap className="w-3.5 h-3.5" />
                )}
                {mt5Sending
                  ? 'Sending to MT5...'
                  : mt5Connected && mt5TradeAllowed
                    ? `Send Real ${activeSide} to MT5 (TP1)`
                    : mt5Connected
                      ? 'MT5 Connected (Read-Only / Algo OFF)'
                      : 'Send to MT5 (Link Bridge in Settings)'}
              </button>
            )}

            <div className="mt-2 grid grid-cols-2 gap-2">
              {onCopyOrder && (
                <button
                  type="button"
                  onClick={() => onCopyOrder(activeSide, displayEntry, displaySL, displayTp1, displayTp2, displayTp3, signal.suggestedLots)}
                  className="inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg border border-slate-700 bg-[#0D1320] hover:bg-slate-800 text-slate-200 text-[11px] font-medium whitespace-nowrap"
                >
                  <Copy className="w-3 h-3" />
                  Copy MT5 Order
                </button>
              )}
              {onSendWebhook && (
                <button
                  type="button"
                  disabled={killSwitchLocked || newsBlocked || !webhookConfigured}
                  onClick={() => onSendWebhook(activeSide, displayEntry, displaySL, displayTp1, displayTp2, displayTp3, signal.suggestedLots)}
                  title={!webhookConfigured ? 'Configure HTTPS Webhook URL in Settings first' : 'Send order JSON to your HTTPS webhook'}
                  className="inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg border border-blue-500/40 bg-blue-600/15 hover:bg-blue-600/25 disabled:border-slate-800 disabled:bg-slate-900 disabled:text-slate-500 text-blue-200 text-[11px] font-medium whitespace-nowrap"
                >
                  <Send className="w-3 h-3" />
                  Send Webhook
                </button>
              )}
            </div>

            {!matchesSignal && !killSwitchLocked && !marketClosed && !newsBlocked && !duplicateBlocked && (
              <p className="mt-1.5 text-[11px] text-amber-400">
                Note: Your selected side opposes the scanner lean ({signal.direction}). SL/TP levels have been inverted.
              </p>
            )}
          </>
        ) : (
          <div className="rounded-lg bg-slate-900 border border-slate-800 px-3 py-2 text-xs text-slate-400">
            Manual execution is paused while <span className="text-slate-200">Automatic Only</span> mode is active.
          </div>
        )}
      </div>

      {/* Expandable 12-Strategy Confluence Grid */}
      <div className="px-4 py-3 border-b border-slate-800">
        <button
          type="button"
          onClick={() => setShowStrategies((v) => !v)}
          className="w-full flex items-center justify-between text-xs font-semibold text-slate-200"
        >
          <span>12-Strategy Confluence ({agreeCount}/12 {signal.direction})</span>
          {showStrategies ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
        </button>
        {showStrategies && (
          <div className="mt-2.5 grid grid-cols-2 gap-1.5">
            {signal.strategies.map((s) => (
              <div
                key={s.id}
                title={s.detail}
                className="rounded-md border border-slate-800/90 bg-[#0D1320] px-2 py-1.5 flex items-center justify-between gap-1 text-[10px]"
              >
                <span className="text-slate-300 truncate">{s.name.split(' (')[0]}</span>
                <span
                  className={`font-mono font-semibold shrink-0 ${
                    s.signal === 'BUY'
                      ? 'text-emerald-400'
                      : s.signal === 'SELL'
                        ? 'text-rose-400'
                        : 'text-slate-500'
                  }`}
                >
                  {s.signal === 'NEUTRAL' ? 'WAIT' : s.signal} {s.score}%
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Deep AI Chart Reasoning */}
      <div className="p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-xs font-semibold text-slate-200">Deep Market Reasoning</h4>
          <button
            onClick={onRequestAiAnalysis}
            disabled={aiLoading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium rounded-md bg-blue-600 hover:bg-blue-500 disabled:bg-slate-800 disabled:text-slate-400 text-white transition-colors whitespace-nowrap shrink-0"
          >
            {aiLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ScanSearch className="w-3.5 h-3.5" />}
            {aiLoading ? 'Analyzing...' : 'Run Deep Analysis'}
          </button>
        </div>

        {aiError && (
          <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-300">
            {aiError}
          </div>
        )}

        {aiReport ? (
          <div className="rounded-lg border border-slate-800 bg-[#0D1320] p-3 text-xs space-y-2.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-slate-100">{aiReport.verdict}</span>
              <span className="text-slate-400">{aiReport.holdProfile}</span>
            </div>

            {aiReport.cascade && aiReport.cascade.length > 0 && (
              <div className="space-y-1.5 pt-1 border-t border-slate-800/80">
                <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide">
                  Top-Down Cascade (Bias 1W–4H → Entry 1H–1m)
                </div>
                <div className="grid grid-cols-4 gap-1">
                  {aiReport.cascade.map((step) => (
                    <div
                      key={step.timeframe}
                      className="rounded border border-slate-800 bg-[#111827] px-1.5 py-1 text-center"
                    >
                      <div className="text-[10px] font-mono font-semibold text-slate-200 inline-flex items-center gap-0.5">
                        <CheckCircle2 className="w-2.5 h-2.5 text-emerald-400 shrink-0" />
                        <span>{step.timeframe}</span>
                      </div>
                      <div
                        className={`text-[9px] font-semibold ${
                          step.bias === 'BUY'
                            ? 'text-emerald-400'
                            : step.bias === 'SELL'
                              ? 'text-rose-400'
                              : 'text-slate-400'
                        }`}
                      >
                        {step.bias}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {aiReport.marketRegime && (
              <div className="rounded border border-indigo-500/25 bg-indigo-500/5 px-2.5 py-2 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[10px]">
                  <span className="font-semibold text-indigo-300 uppercase tracking-wide">
                    Live Market Regime
                  </span>
                  <span className="font-semibold text-slate-100">
                    {aiReport.marketRegime.regime}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5 text-[10px] font-mono tabular-nums">
                  <div className="rounded bg-[#111827] border border-slate-800 px-1.5 py-1">
                    <div className="text-slate-500">Kaufman ER</div>
                    <div className="text-slate-100 font-semibold">
                      {aiReport.marketRegime.efficiencyRatio.toFixed(2)}
                    </div>
                  </div>
                  <div className="rounded bg-[#111827] border border-slate-800 px-1.5 py-1">
                    <div className="text-slate-500">Z-Score (20)</div>
                    <div
                      className={`font-semibold ${
                        Math.abs(aiReport.marketRegime.zScore20) >= 2
                          ? 'text-amber-300'
                          : 'text-slate-100'
                      }`}
                    >
                      {aiReport.marketRegime.zScore20 >= 0 ? '+' : ''}
                      {aiReport.marketRegime.zScore20.toFixed(2)}σ
                    </div>
                  </div>
                  <div className="rounded bg-[#111827] border border-slate-800 px-1.5 py-1">
                    <div className="text-slate-500">ATR Ratio</div>
                    <div className="text-slate-100 font-semibold">
                      ×{aiReport.marketRegime.atrRatio.toFixed(2)} ({aiReport.marketRegime.atrPct.toFixed(2)}%)
                    </div>
                  </div>
                  <div className="rounded bg-[#111827] border border-slate-800 px-1.5 py-1">
                    <div className="text-slate-500">Range (20)</div>
                    <div className="text-slate-100 font-semibold">
                      {aiReport.marketRegime.channelPct20.toFixed(0)}%
                    </div>
                  </div>
                  <div className="rounded bg-[#111827] border border-slate-800 px-1.5 py-1">
                    <div className="text-slate-500">Wick Flow</div>
                    <div
                      className={`font-semibold ${
                        aiReport.marketRegime.wickPressure >= 20
                          ? 'text-emerald-300'
                          : aiReport.marketRegime.wickPressure <= -20
                            ? 'text-rose-300'
                            : 'text-slate-200'
                      }`}
                    >
                      {aiReport.marketRegime.wickPressure >= 0 ? '+' : ''}
                      {aiReport.marketRegime.wickPressure}%
                    </div>
                  </div>
                  <div className="rounded bg-[#111827] border border-slate-800 px-1.5 py-1">
                    <div className="text-slate-500">ROC 3 / 10</div>
                    <div className="text-slate-100 font-semibold truncate">
                      {aiReport.marketRegime.rocShortPct >= 0 ? '+' : ''}
                      {aiReport.marketRegime.rocShortPct.toFixed(2)} /{' '}
                      {aiReport.marketRegime.rocMedPct >= 0 ? '+' : ''}
                      {aiReport.marketRegime.rocMedPct.toFixed(2)}%
                    </div>
                  </div>
                </div>
              </div>
            )}

            {aiReport.higherTimeframeBias && (
              <p className="text-[11px] text-sky-200 leading-relaxed">
                <span className="text-slate-400 font-medium">1W–4H Bias:</span> {aiReport.higherTimeframeBias}
              </p>
            )}
            {aiReport.entryTriggerNote && (
              <p className="text-[11px] text-emerald-200 leading-relaxed">
                <span className="text-slate-400 font-medium">1H–1m Entry:</span> {aiReport.entryTriggerNote}
              </p>
            )}

            <p className="text-slate-300 leading-relaxed">{aiReport.executiveSummary}</p>

            {aiReport.consensus && (
              <div className="rounded border border-sky-500/30 bg-sky-500/5 px-2.5 py-2 space-y-1">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-sky-200">
                    Ensemble Consensus: {aiReport.consensus.direction} ({aiReport.consensus.scorePct}%)
                  </span>
                  <span className="font-mono text-[10px] text-slate-300">
                    {aiReport.consensus.buyVotes}B · {aiReport.consensus.sellVotes}S · {aiReport.consensus.neutralVotes}N
                  </span>
                </div>
                <p className="text-[10px] text-slate-400 leading-snug">{aiReport.consensus.summary}</p>
              </div>
            )}

            {aiReport.engines && aiReport.engines.length > 0 && (
              <div className="space-y-1.5 pt-1.5 border-t border-slate-800/80">
                <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] font-semibold text-slate-400 uppercase tracking-wide">
                  <span className="inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                    <span>
                      AI &amp; Quant Engines ({aiReport.engines.filter((e) => e.status === 'completed').length}/{aiReport.engines.length} Active)
                    </span>
                  </span>
                  <span className="normal-case font-normal text-slate-500">
                    {aiReport.engines.filter((e) => e.mode === 'not_configured').length} key optional
                  </span>
                </div>
                <div className="max-h-[28rem] overflow-y-auto space-y-1 pr-0.5">
                  {aiReport.engines.map((eng) => (
                    <div key={eng.id || eng.engine} className="rounded border border-slate-800/80 bg-[#111827]/75 px-2.5 py-1.5 text-[11px]">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {eng.status === 'completed' && (
                            <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                          )}
                          <span className="font-semibold text-slate-200 truncate">{eng.engine}</span>
                          <span
                            className={`text-[9px] font-semibold px-1 py-0.5 rounded shrink-0 ${
                              eng.mode === 'live_api'
                                ? 'bg-emerald-500/15 text-emerald-400'
                                : eng.mode === 'built_in_quant'
                                  ? 'bg-sky-500/15 text-sky-300'
                                  : eng.mode === 'error'
                                    ? 'bg-rose-500/15 text-rose-400'
                                    : 'bg-slate-800 text-slate-400'
                            }`}
                          >
                            {eng.mode === 'live_api'
                              ? 'LIVE'
                              : eng.mode === 'built_in_quant'
                                ? 'MATH'
                                : eng.mode === 'error'
                                  ? 'ERR'
                                  : 'KEY'}
                          </span>
                        </div>
                        <span
                          className={
                            eng.status === 'completed'
                              ? eng.direction === 'BUY'
                                ? 'text-emerald-400 font-semibold whitespace-nowrap'
                                : eng.direction === 'SELL'
                                  ? 'text-rose-400 font-semibold whitespace-nowrap'
                                  : 'text-amber-300 font-medium whitespace-nowrap'
                              : eng.status === 'error'
                                ? 'text-rose-400 font-medium whitespace-nowrap'
                                : 'text-slate-500 whitespace-nowrap'
                          }
                        >
                          {eng.status === 'completed'
                            ? `${eng.direction || 'Reviewed'}${eng.confidence ? ` ${eng.confidence}%` : ''}`
                            : eng.status === 'error'
                              ? 'Error'
                              : 'Key Needed'}
                        </span>
                      </div>
                      <p className="text-[10px] text-slate-400 mt-0.5 leading-snug">{eng.summary}</p>
                    </div>
                  ))}
                </div>
                <p className="text-[10px] text-slate-500 leading-snug">
                  LIVE engines call real provider APIs in parallel. MATH engines run transparent built-in formulas on your live chart, MTF, and indicator readings in Node.js.
                </p>
              </div>
            )}

            <div>
              <div className="text-[11px] font-semibold text-emerald-400 mb-1">Key Confluence Drivers</div>
              <ul className="space-y-1 text-slate-300 list-disc list-inside">
                {(Array.isArray(aiReport.keyDrivers) ? aiReport.keyDrivers : []).map((d, i) => (
                  <li key={i}>{d}</li>
                ))}
              </ul>
            </div>
            <div>
              <div className="text-[11px] font-semibold text-amber-400 mb-1">Risk &amp; Invalidation</div>
              <ul className="space-y-1 text-slate-400 list-disc list-inside">
                {(Array.isArray(aiReport.riskFactors) ? aiReport.riskFactors : []).map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
              <p className="mt-1.5 text-slate-300">
                <span className="text-slate-500">Invalidation:</span> {aiReport.invalidationNote}
              </p>
            </div>
            <p className="text-[11px] text-slate-400 pt-1.5 border-t border-slate-800">
              {aiReport.managementPlan}
            </p>
          </div>
        ) : (
          <p className="text-xs text-slate-400 leading-relaxed">
            {signal.summary} Run deep analysis to evaluate the top-down cascade (1W → 1D → 4H bias, 1H → 30m → 15m → 5m → 1m entry) across all configured AI engines.
          </p>
        )}

        {/* Risk honesty disclaimer */}
        <div className="flex items-start gap-2 pt-2 border-t border-slate-800/70 text-[11px] text-slate-500">
          <ShieldAlert className="w-3.5 h-3.5 text-amber-500/80 shrink-0 mt-0.5" />
          <span>
            No setup or confidence tier guarantees profit. High-confidence signals can still hit Stop Loss. Always enforce strict risk limits.
          </span>
        </div>
      </div>
    </div>
  );
};
