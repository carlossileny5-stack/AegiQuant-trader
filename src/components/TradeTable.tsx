import React, { useState } from 'react';
import { Download, ShieldCheck, XCircle } from 'lucide-react';
import type { ClosedTrade, MarketInstrument, OpenPosition } from '../types/trading';

interface TradeTableProps {
  openPositions: OpenPosition[];
  closedTrades: ClosedTrade[];
  instruments: MarketInstrument[];
  onClosePosition: (id: string) => void;
  onCloseByMode?: (mode: 'AUTO' | 'MANUAL' | 'ALL') => void;
  onMoveToBreakEven: (id: string) => void;
  onClearHistory: () => void;
  compact?: boolean;
}

export const TradeTable: React.FC<TradeTableProps> = ({
  openPositions,
  closedTrades,
  instruments,
  onClosePosition,
  onCloseByMode,
  onMoveToBreakEven,
  onClearHistory,
  compact = false,
}) => {
  const [view, setView] = useState<'open' | 'history'>('open');

  const getDecimals = (symbol: string) =>
    instruments.find((m) => m.symbol === symbol)?.decimals ?? 4;

  const totalOpenPnl = openPositions.reduce((s, p) => s + p.pnlUsd, 0);
  const wins = closedTrades.filter((t) => t.pnlUsd > 0);
  const losses = closedTrades.filter((t) => t.pnlUsd <= 0);
  const winRate = closedTrades.length > 0 ? (wins.length / closedTrades.length) * 100 : 0;
  const grossWin = wins.reduce((s, t) => s + t.pnlUsd, 0);
  const grossLoss = Math.abs(losses.reduce((s, t) => s + t.pnlUsd, 0));
  const profitFactor = grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? 9.9 : 0;
  const netClosedPnl = closedTrades.reduce((s, t) => s + t.pnlUsd, 0);

  const exportCsv = () => {
    const header = [
      'ID',
      'Symbol',
      'Direction',
      'Mode',
      'Lots',
      'Timeframe',
      'Entry',
      'Exit',
      'Exit Reason',
      'PnL USD',
      'PnL Pips',
      'R Multiple',
      'Confidence',
      'Opened At',
      'Closed At',
    ].join(',');
    const rows = closedTrades.map((t) =>
      [
        t.id,
        t.symbol,
        t.direction,
        t.mode,
        t.lots,
        t.timeframe,
        t.entryPrice,
        t.exitPrice,
        `"${t.exitReason}"`,
        t.pnlUsd.toFixed(2),
        t.pnlPips.toFixed(1),
        t.rMultiple.toFixed(2),
        t.confidence,
        new Date(t.openedAt).toISOString(),
        new Date(t.closedAt).toISOString(),
      ].join(',')
    );
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `aegisquant-trade-history-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="rounded-xl border border-slate-800 bg-[#111827] overflow-hidden">
      {/* Header / tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-800">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0D1320] border border-slate-800">
          <button
            onClick={() => setView('open')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              view === 'open' ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Open Positions ({openPositions.length})
          </button>
          <button
            onClick={() => setView('history')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              view === 'history' ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Trade History ({closedTrades.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {view === 'open' ? (
            <>
              <span className="font-mono tabular-nums text-slate-400 mr-1">
                Floating P&amp;L:{' '}
                <span className={`font-semibold ${totalOpenPnl >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {totalOpenPnl >= 0 ? '+' : ''}${totalOpenPnl.toFixed(2)}
                </span>
              </span>
              {onCloseByMode && openPositions.length > 0 && (
                <>
                  {openPositions.some((p) => p.mode === 'AUTO') && (
                    <button
                      onClick={() => onCloseByMode('AUTO')}
                      className="px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-700 text-slate-200 hover:border-rose-500/50 hover:text-rose-300 whitespace-nowrap"
                    >
                      Close Auto ({openPositions.filter((p) => p.mode === 'AUTO').length})
                    </button>
                  )}
                  {openPositions.some((p) => p.mode === 'MANUAL') && (
                    <button
                      onClick={() => onCloseByMode('MANUAL')}
                      className="px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-700 text-slate-200 hover:border-rose-500/50 hover:text-rose-300 whitespace-nowrap"
                    >
                      Close Manual ({openPositions.filter((p) => p.mode === 'MANUAL').length})
                    </button>
                  )}
                  <button
                    onClick={() => onCloseByMode('ALL')}
                    className="px-2.5 py-1 text-[11px] font-semibold rounded-md bg-rose-600/90 hover:bg-rose-500 text-white whitespace-nowrap"
                  >
                    Close All ({openPositions.length})
                  </button>
                </>
              )}
            </>
          ) : (
            <>
              <button
                onClick={exportCsv}
                disabled={closedTrades.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-700 text-slate-200 hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Export CSV
              </button>
              {!compact && closedTrades.length > 0 && (
                <button
                  onClick={onClearHistory}
                  className="text-xs text-slate-400 hover:text-rose-400 whitespace-nowrap shrink-0"
                >
                  Clear Log
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* History Summary Strip */}
      {view === 'history' && !compact && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 px-4 py-3 border-b border-slate-800 bg-[#0D1320]">
          <div>
            <div className="text-[11px] text-slate-400">Net Closed P&amp;L</div>
            <div className={`font-mono tabular-nums text-base font-semibold ${netClosedPnl >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
              {netClosedPnl >= 0 ? '+' : ''}${netClosedPnl.toFixed(2)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Win Rate</div>
            <div className="font-mono tabular-nums text-base font-semibold text-slate-100">
              {winRate.toFixed(1)}% <span className="text-xs font-normal text-slate-500">({wins.length}W / {losses.length}L)</span>
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Profit Factor</div>
            <div className="font-mono tabular-nums text-base font-semibold text-slate-100">
              {profitFactor.toFixed(2)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">Closed Trades</div>
            <div className="font-mono tabular-nums text-base font-semibold text-slate-100">
              {closedTrades.length}
            </div>
          </div>
        </div>
      )}

      {/* Table Body */}
      <div className="overflow-x-auto">
        {view === 'open' ? (
          openPositions.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-400">
              No open positions right now. Enable <span className="text-slate-200 font-medium">Auto-Analyze</span> to scan live setups or approve a manual paper trade with SL and TP1–TP3 protection.
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] text-slate-400 font-medium bg-[#0D1320]/60">
                  <th className="py-2.5 px-3 whitespace-nowrap">Symbol / Mode</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Side / Lots</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Entry</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Current</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Stop Loss</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Targets (TP1–3)</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Floating P&amp;L</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Manage</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {openPositions.map((p) => {
                  const dec = getDecimals(p.symbol);
                  const up = p.pnlUsd >= 0;
                  return (
                    <tr key={p.id} className="hover:bg-slate-800/35 transition-colors">
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="font-semibold text-slate-100">{p.symbol}</div>
                        <div className="text-[11px] text-slate-500">
                          {p.mode} · {p.timeframe} · {p.confidence}%
                        </div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span className={`font-semibold ${p.direction === 'BUY' ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {p.direction}
                        </span>
                        <span className="ml-1.5 font-mono tabular-nums text-slate-300">{p.lots.toFixed(2)}</span>
                        <div className="text-[10px] text-slate-500">{p.holdType}</div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-300 whitespace-nowrap">
                        {p.entryPrice.toFixed(dec)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-100 whitespace-nowrap">
                        {p.currentPrice.toFixed(dec)}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <div className={`font-mono tabular-nums ${p.breakEvenMoved ? 'text-amber-400' : 'text-rose-400'}`}>
                          {p.stopLoss.toFixed(dec)}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {p.trailingActive ? 'Trailing SL' : p.breakEvenMoved ? 'Break-Even' : 'Initial SL'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap font-mono tabular-nums text-[11px]">
                        <span className={p.tp1Hit ? 'text-emerald-400 font-semibold' : 'text-slate-400'}>
                          1:{p.tp1.toFixed(dec)}
                        </span>
                        <span className="mx-1 text-slate-600">/</span>
                        <span className={p.tp2Hit ? 'text-emerald-400 font-semibold' : 'text-slate-400'}>
                          2:{p.tp2.toFixed(dec)}
                        </span>
                        <span className="mx-1 text-slate-600">/</span>
                        <span className="text-slate-500">3:{p.tp3.toFixed(dec)}</span>
                        {(p.quickTargetUsd || p.quickMaxLossUsd) && (
                          <div className="text-[10px] flex items-center gap-1.5">
                            {p.quickTargetUsd && (
                              <span className="text-emerald-400">TP +${p.quickTargetUsd.toFixed(0)}</span>
                            )}
                            {p.quickMaxLossUsd && (
                              <span className="text-rose-400">Max Loss -${p.quickMaxLossUsd.toFixed(0)}</span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap font-mono tabular-nums">
                        <div className={`font-semibold ${up ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {up ? '+' : ''}${p.pnlUsd.toFixed(2)}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {p.pnlPips >= 0 ? '+' : ''}{p.pnlPips.toFixed(1)} pips
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {!p.breakEvenMoved && (
                            <button
                              onClick={() => onMoveToBreakEven(p.id)}
                              title="Move Stop Loss to Break-Even"
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-amber-500/40 text-amber-300 hover:bg-amber-500/10"
                            >
                              <ShieldCheck className="w-3 h-3" />
                              BE
                            </button>
                          )}
                          <button
                            onClick={() => onClosePosition(p.id)}
                            title="Close position"
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded bg-rose-600/90 hover:bg-rose-500 text-white whitespace-nowrap"
                          >
                            <XCircle className="w-3 h-3" />
                            Close Trade
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )
        ) : closedTrades.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-400">
            No closed trades logged yet. Completed auto and manual trades will appear here with exit reason, R-multiple, and CSV export.
          </div>
        ) : (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] text-slate-400 font-medium bg-[#0D1320]/60">
                <th className="py-2.5 px-3 whitespace-nowrap">Symbol / Mode</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Side / Lots</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Entry</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Exit</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Reason</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">R-Mult</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Realized P&amp;L</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {closedTrades.map((t) => {
                const dec = getDecimals(t.symbol);
                const win = t.pnlUsd >= 0;
                return (
                  <tr key={t.id} className="hover:bg-slate-800/35 transition-colors">
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <div className="font-semibold text-slate-100">{t.symbol}</div>
                      <div className="text-[11px] text-slate-500">
                        {t.mode} · {t.timeframe} · {t.confidence}%
                      </div>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span className={`font-semibold ${t.direction === 'BUY' ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {t.direction}
                      </span>
                      <span className="ml-1.5 font-mono tabular-nums text-slate-300">{t.lots.toFixed(2)}</span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-300 whitespace-nowrap">
                      {t.entryPrice.toFixed(dec)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-200 whitespace-nowrap">
                      {t.exitPrice.toFixed(dec)}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap text-slate-300">
                      {t.exitReason}
                    </td>
                    <td className={`py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap ${t.rMultiple >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {t.rMultiple >= 0 ? '+' : ''}{t.rMultiple.toFixed(2)}R
                    </td>
                    <td className={`py-2.5 px-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${win ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {win ? '+' : ''}${t.pnlUsd.toFixed(2)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
