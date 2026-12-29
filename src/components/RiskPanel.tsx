import React from 'react';
import { Shield, AlertOctagon, RotateCcw } from 'lucide-react';
import { DEFAULT_RISK_SETTINGS } from '../data/markets';
import type { RiskSettings } from '../types/trading';

interface RiskPanelProps {
  settings: RiskSettings;
  onChange: (next: RiskSettings) => void;
  dailyLossPct: number;
  drawdownPct: number;
  openCount: number;
  dailyLimitHit: boolean;
  drawdownLimitHit: boolean;
  onEmergencyStopAll: () => void;
  todayConsecutiveLosses?: number;
  todayLossUsd?: number;
}

export const RiskPanel: React.FC<RiskPanelProps> = ({
  settings,
  onChange,
  dailyLossPct,
  drawdownPct,
  openCount,
  dailyLimitHit,
  drawdownLimitHit,
  onEmergencyStopAll,
  todayConsecutiveLosses = 0,
  todayLossUsd = 0,
}) => {
  const update = <K extends keyof RiskSettings>(key: K, value: RiskSettings[K]) => {
    onChange({ ...settings, [key]: value });
  };

  return (
    <div className="space-y-5">
      {/* Header summary */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-display font-semibold text-slate-100">Account Protection &amp; Risk Rules</h2>
          <p className="mt-1 text-sm text-slate-400 max-w-2xl">
            Hard capital-preservation guards applied to both Automatic and Manual trades. High-confidence setups can still lose; these rules limit exposure strictly on every execution.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => onChange(DEFAULT_RISK_SETTINGS)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800 whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Defaults
          </button>
          <button
            onClick={onEmergencyStopAll}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-rose-600 hover:bg-rose-500 text-white whitespace-nowrap"
          >
            <AlertOctagon className="w-3.5 h-3.5" />
            Emergency Stop All
          </button>
        </div>
      </div>

      {/* Live protection meters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-800 bg-[#111827] p-4">
          <div className="text-xs text-slate-400">Daily Loss Used</div>
          <div className={`mt-1 font-mono tabular-nums text-xl font-semibold ${dailyLimitHit ? 'text-rose-400' : 'text-slate-100'}`}>
            {dailyLossPct.toFixed(2)}% <span className="text-xs font-normal text-slate-500">/ {settings.dailyLossLimitPct.toFixed(1)}%</span>
          </div>
          <div className="mt-2 h-1.5 rounded-full bg-slate-800 overflow-hidden">
            <div
              className={`h-full ${dailyLimitHit ? 'bg-rose-500' : dailyLossPct > settings.dailyLossLimitPct * 0.65 ? 'bg-amber-500' : 'bg-emerald-500'}`}
              style={{ width: `${Math.min(100, (dailyLossPct / Math.max(0.1, settings.dailyLossLimitPct)) * 100)}%` }}
            />
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#111827] p-4">
          <div className="text-xs text-slate-400">Max Drawdown Guard</div>
          <div className={`mt-1 font-mono tabular-nums text-xl font-semibold ${drawdownLimitHit ? 'text-rose-400' : 'text-slate-100'}`}>
            {drawdownPct.toFixed(2)}% <span className="text-xs font-normal text-slate-500">/ {settings.maxDrawdownPct.toFixed(1)}%</span>
          </div>
          <div className="mt-2 h-1.5 rounded-full bg-slate-800 overflow-hidden">
            <div
              className={`h-full ${drawdownLimitHit ? 'bg-rose-500' : 'bg-sky-500'}`}
              style={{ width: `${Math.min(100, (drawdownPct / Math.max(0.1, settings.maxDrawdownPct)) * 100)}%` }}
            />
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#111827] p-4">
          <div className="text-xs text-slate-400">Open Position Slots</div>
          <div className="mt-1 font-mono tabular-nums text-xl font-semibold text-slate-100">
            {openCount} <span className="text-xs font-normal text-slate-500">/ {settings.maxOpenTrades} max</span>
          </div>
          <div className="mt-2 text-[11px] text-slate-400">
            Max ${((settings.accountBalance * settings.riskPerTradePct) / 100).toFixed(2)} risked per trade
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#111827] p-4">
          <div className="text-xs text-slate-400">Paper Account Balance</div>
          <div className="mt-1 font-mono tabular-nums text-xl font-semibold text-slate-100">
            ${settings.accountBalance.toLocaleString(undefined, { maximumFractionDigits: 0 })}
          </div>
          <div className="mt-2 text-[11px] text-slate-400">
            Stop-loss mandatory on every order
          </div>
        </div>
      </div>

      {/* Parameter Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-xl border border-slate-800 bg-[#111827] p-5 space-y-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Shield className="w-4 h-4 text-blue-400" />
            Position Sizing &amp; Limits
          </div>

          <label className="block">
            <div className="flex justify-between text-xs mb-1.5">
              <span className="text-slate-300">Paper Account Capital (USD)</span>
              <span className="font-mono tabular-nums text-slate-100">${settings.accountBalance.toLocaleString()}</span>
            </div>
            <input
              type="number"
              min={1}
              max={1000000}
              step={1}
              value={settings.accountBalance}
              onChange={(e) => update('accountBalance', Math.max(1, Number(e.target.value) || 1))}
              className="w-full rounded-lg border border-slate-700 bg-[#0D1320] px-3 py-2 text-sm font-mono text-slate-100 focus:outline-none focus:border-blue-500"
            />
          </label>

          <label className="block">
            <div className="flex justify-between text-xs mb-1.5">
              <span className="text-slate-300">Risk per Trade (1.0% maximum default)</span>
              <span className="font-mono tabular-nums text-emerald-400">{settings.riskPerTradePct.toFixed(2)}%</span>
            </div>
            <input
              type="range"
              min={0.25}
              max={1.0}
              step={0.05}
              value={settings.riskPerTradePct}
              onChange={(e) => update('riskPerTradePct', Number(e.target.value))}
              className="w-full accent-blue-500"
            />
          </label>

          <label className="block">
            <div className="flex justify-between text-xs mb-1.5">
              <span className="text-slate-300">Daily Loss Limit (auto-halts robot)</span>
              <span className="font-mono tabular-nums text-amber-400">{settings.dailyLossLimitPct.toFixed(1)}%</span>
            </div>
            <input
              type="range"
              min={1.0}
              max={10.0}
              step={0.5}
              value={settings.dailyLossLimitPct}
              onChange={(e) => update('dailyLossLimitPct', Number(e.target.value))}
              className="w-full accent-blue-500"
            />
          </label>

          <label className="block">
            <div className="flex justify-between text-xs mb-1.5">
              <span className="text-slate-300">Maximum Drawdown Protection</span>
              <span className="font-mono tabular-nums text-rose-400">{settings.maxDrawdownPct.toFixed(1)}%</span>
            </div>
            <input
              type="range"
              min={3.0}
              max={25.0}
              step={0.5}
              value={settings.maxDrawdownPct}
              onChange={(e) => update('maxDrawdownPct', Number(e.target.value))}
              className="w-full accent-blue-500"
            />
          </label>

          <div className="grid grid-cols-2 gap-4">
            <label className="block">
              <div className="text-xs text-slate-300 mb-1.5">Max Open Trades</div>
              <input
                type="number"
                min={1}
                max={12}
                value={settings.maxOpenTrades}
                onChange={(e) => update('maxOpenTrades', Math.max(1, Math.min(12, Number(e.target.value) || 4)))}
                className="w-full rounded-lg border border-slate-700 bg-[#0D1320] px-3 py-2 text-sm font-mono text-slate-100 focus:outline-none focus:border-blue-500"
              />
            </label>
            <label className="block">
              <div className="text-xs text-slate-300 mb-1.5">Max Spread Filter (pips)</div>
              <input
                type="number"
                min={0.5}
                max={10}
                step={0.1}
                value={settings.maxSpreadPips}
                onChange={(e) => update('maxSpreadPips', Math.max(0.5, Number(e.target.value) || 3.0))}
                className="w-full rounded-lg border border-slate-700 bg-[#0D1320] px-3 py-2 text-sm font-mono text-slate-100 focus:outline-none focus:border-blue-500"
              />
            </label>
          </div>
        </div>

        {/* Automation & Trade Management Toggles */}
        <div className="rounded-xl border border-slate-800 bg-[#111827] p-5 space-y-4">
          <div className="text-sm font-semibold text-slate-100">Automation, Break-Even &amp; Safety Filters</div>

          <label className="block">
            <div className="flex justify-between text-xs mb-1.5">
              <span className="text-slate-300">Minimum Auto-Trade Confidence</span>
              <span className="font-mono tabular-nums text-sky-400">{settings.minAutoConfidence}%</span>
            </div>
            <input
              type="range"
              min={65}
              max={92}
              step={1}
              value={settings.minAutoConfidence}
              onChange={(e) => update('minAutoConfidence', Number(e.target.value))}
              className="w-full accent-blue-500"
            />
            <div className="mt-1 flex justify-between text-[10px] text-slate-500">
              <span>65% (More trades)</span>
              <span>85%+ (Strong setups only)</span>
            </div>
          </label>

          <label className="block">
            <div className="flex justify-between text-xs mb-1.5">
              <span className="text-slate-300">Trailing Stop ATR Distance</span>
              <span className="font-mono tabular-nums text-slate-200">{settings.trailingAtrMultiplier.toFixed(1)}× ATR</span>
            </div>
            <input
              type="range"
              min={0.8}
              max={2.8}
              step={0.1}
              value={settings.trailingAtrMultiplier}
              onChange={(e) => update('trailingAtrMultiplier', Number(e.target.value))}
              className="w-full accent-blue-500"
            />
          </label>

          <div className="divide-y divide-slate-800 border-t border-slate-800 pt-2">
            {/* Quick Profit Auto-Cycle Mode */}
            <div className="py-3 space-y-3">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="text-xs font-semibold text-emerald-400">
                    Quick Profit &amp; Fast Re-Entry Mode
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    Locks in quick profits automatically, recalculates updated balance &amp; lot size, and scans immediately for the next trade. Stop Loss &amp; daily loss guards remain enforced on every entry.
                  </div>
                </div>
                <button
                  role="switch"
                  aria-checked={settings.quickProfitMode}
                  onClick={() =>
                    onChange({
                      ...settings,
                      quickProfitMode: !settings.quickProfitMode,
                      longHoldModeOnly: !settings.quickProfitMode ? false : settings.longHoldModeOnly,
                    })
                  }
                  className={`relative w-10 h-5 rounded-full transition-colors shrink-0 mt-0.5 ${
                    settings.quickProfitMode ? 'bg-emerald-600' : 'bg-slate-700'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
                      settings.quickProfitMode ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {settings.quickProfitMode && (
                <div className="rounded-lg border border-emerald-500/25 bg-[#0D1320] p-3 space-y-3">
                  <label className="block">
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-slate-300">Auto-Close Profit Target (USD per trade)</span>
                      <span className="font-mono tabular-nums text-emerald-400">
                        ${(settings.quickProfitTargetUsd ?? 35).toFixed(0)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={500}
                      step={5}
                      value={settings.quickProfitTargetUsd ?? 35}
                      onChange={(e) => update('quickProfitTargetUsd', Number(e.target.value))}
                      className="w-full accent-emerald-500"
                    />
                  </label>

                  <label className="block">
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-slate-300">Max Loss per Trade (USD Cut-Off)</span>
                      <span className="font-mono tabular-nums text-rose-400">
                        -${(settings.quickMaxLossPerTradeUsd ?? 25).toFixed(0)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={5}
                      max={300}
                      step={5}
                      value={settings.quickMaxLossPerTradeUsd ?? 25}
                      onChange={(e) => update('quickMaxLossPerTradeUsd', Number(e.target.value))}
                      className="w-full accent-rose-500"
                    />
                  </label>

                  <label className="block">
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-slate-300">Max Session Loss Limit (USD Auto-Stop)</span>
                      <span className="font-mono tabular-nums text-rose-400">
                        -${(settings.quickMaxSessionLossUsd ?? 75).toFixed(0)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={15}
                      max={1000}
                      step={10}
                      value={settings.quickMaxSessionLossUsd ?? 75}
                      onChange={(e) => update('quickMaxSessionLossUsd', Number(e.target.value))}
                      className="w-full accent-rose-500"
                    />
                    <div className="mt-1 flex justify-between text-[10px] text-slate-500">
                      <span>Today loss: ${todayLossUsd.toFixed(2)}</span>
                      <span>Auto-closes all &amp; pauses if reached</span>
                    </div>
                  </label>

                  <label className="block">
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-slate-300">Pause After Consecutive Losses</span>
                      <span className="font-mono tabular-nums text-amber-400">
                        {settings.quickMaxConsecutiveLosses ?? 3} losses ({todayConsecutiveLosses} now)
                      </span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={6}
                      step={1}
                      value={settings.quickMaxConsecutiveLosses ?? 3}
                      onChange={(e) => update('quickMaxConsecutiveLosses', Number(e.target.value))}
                      className="w-full accent-amber-500"
                    />
                  </label>

                  <label className="block">
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-slate-300">Fast Recalculate &amp; Re-Open Cooldown</span>
                      <span className="font-mono tabular-nums text-sky-400">
                        {settings.quickReentrySeconds ?? 3}s
                      </span>
                    </div>
                    <input
                      type="range"
                      min={2}
                      max={15}
                      step={1}
                      value={settings.quickReentrySeconds ?? 3}
                      onChange={(e) => update('quickReentrySeconds', Number(e.target.value))}
                      className="w-full accent-blue-500"
                    />
                  </label>

                  <div className="flex items-center justify-between gap-3 pt-1 border-t border-slate-800/80">
                    <span className="text-[11px] text-slate-300">
                      Close 100% immediately when TP1 is hit
                    </span>
                    <button
                      role="switch"
                      aria-checked={settings.quickAutoCloseAtTp1 ?? true}
                      onClick={() => update('quickAutoCloseAtTp1', !(settings.quickAutoCloseAtTp1 ?? true))}
                      className={`relative w-9 h-5 rounded-full transition-colors shrink-0 ${
                        settings.quickAutoCloseAtTp1 ?? true ? 'bg-emerald-600' : 'bg-slate-700'
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
                          settings.quickAutoCloseAtTp1 ?? true ? 'translate-x-4' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                  <div className="text-[10px] text-slate-400 leading-relaxed">
                    Caps lot sizing so each Stop Loss never intends to risk above -${(settings.quickMaxLossPerTradeUsd ?? 25).toFixed(0)}. Slippage can still occur in volatile markets; no mode guarantees zero losses.
                  </div>
                </div>
              )}
            </div>

            {/* Protected Long-Trade Auto Mode */}
            <div className="py-3 space-y-3">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="text-xs font-semibold text-sky-400">
                    Long-Trade Signal Filter (≥85%)
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    Analyzes all markets on 1H &amp; 4H across all 12 strategies before surfacing setups. Highlights only top-ranked setups when ≥85% confidence, ≥9/12 strategies agree, higher timeframes align, and SMC/OB/FVG/Liquidity confirms — with mandatory SL, ≤1% risk, Break-Even, trailing stop, spread/news blackout, and daily loss guard.
                  </div>
                </div>
                <button
                  role="switch"
                  aria-checked={settings.longHoldModeOnly}
                  onClick={() =>
                    onChange({
                      ...settings,
                      longHoldModeOnly: !settings.longHoldModeOnly,
                      quickProfitMode: !settings.longHoldModeOnly ? false : settings.quickProfitMode,
                    })
                  }
                  className={`relative w-10 h-5 rounded-full transition-colors shrink-0 mt-0.5 ${
                    settings.longHoldModeOnly ? 'bg-sky-600' : 'bg-slate-700'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
                      settings.longHoldModeOnly ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {settings.longHoldModeOnly && (
                <div className="rounded-lg border border-sky-500/25 bg-[#0D1320] p-3 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="text-[11px] font-medium text-slate-200">BUY-Only Long Direction</div>
                      <div className="text-[10px] text-slate-500">
                        When ON, only opens bullish BUY trades. When OFF, takes both BUY and SELL long-hold swings.
                      </div>
                    </div>
                    <button
                      role="switch"
                      aria-checked={settings.longHoldBuyOnly ?? false}
                      onClick={() => update('longHoldBuyOnly', !(settings.longHoldBuyOnly ?? false))}
                      className={`relative w-9 h-5 rounded-full transition-colors shrink-0 ${
                        settings.longHoldBuyOnly ? 'bg-sky-600' : 'bg-slate-700'
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
                          settings.longHoldBuyOnly ? 'translate-x-4' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>
              )}
            </div>

            {[
              {
                key: 'closeAllOnTpOrSl' as const,
                title: 'Close ALL Paper Trades When Any TP or SL Hits',
                desc: 'Immediately closes every open paper trade the moment any position hits TP1, TP2, TP3, Quick Profit target, or Stop Loss.',
              },
              {
                key: 'autoBreakEvenAtTp1' as const,
                title: 'Auto Move Stop Loss to Break-Even at TP1',
                desc: 'Protects capital automatically by shifting SL to entry once Take Profit 1 is reached.',
              },
              {
                key: 'trailingStopEnabled' as const,
                title: 'Dynamic ATR Trailing Stop',
                desc: 'Trails SL behind favorable momentum after TP1 to lock in profit toward TP2 and TP3.',
              },
              {
                key: 'newsRestrictionEnabled' as const,
                title: 'High-Impact News Blackout Filter',
                desc: 'Blocks new entries around CPI, NFP, FOMC, PPI, and central bank rate releases.',
              },
              {
                key: 'preventDuplicateTrades' as const,
                title: 'Prevent Duplicate Trades per Symbol',
                desc: 'Blocks opening multiple simultaneous positions on the same currency pair or asset.',
              },
            ].map((item) => (
              <div key={item.key} className="flex items-start justify-between gap-4 py-3">
                <div>
                  <div className="text-xs font-medium text-slate-200">{item.title}</div>
                  <div className="text-[11px] text-slate-400 mt-0.5">{item.desc}</div>
                </div>
                <button
                  role="switch"
                  aria-checked={settings[item.key]}
                  onClick={() => update(item.key, !settings[item.key])}
                  className={`relative w-10 h-5 rounded-full transition-colors shrink-0 mt-0.5 ${
                    settings[item.key] ? 'bg-blue-600' : 'bg-slate-700'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
                      settings[item.key] ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
