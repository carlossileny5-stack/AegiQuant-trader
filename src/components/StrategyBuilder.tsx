import React, { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Layers,
  Loader2,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { CustomStrategyProfile, RuleGraphNode } from '../types/trading';

interface StrategyBuilderProps {
  savedStrategies: CustomStrategyProfile[];
  activeStrategyId: string | null;
  onSaveStrategy: (strategy: CustomStrategyProfile) => void;
  onActivateStrategy: (id: string | null) => void;
  onDeleteStrategy: (id: string) => void;
  onNotify: (title: string, detail?: string, tone?: 'success' | 'warning' | 'error' | 'info') => void;
}

const INDICATOR_CHIPS = [
  'EMA 50/200',
  'RSI (14)',
  'MACD (12,26,9)',
  'SuperTrend',
  'ATR (14)',
  'Bollinger Bands',
  'VWAP',
  'Ichimoku',
  'Stochastic',
  'ADX',
  'CCI',
  'Parabolic SAR',
  'Pivot Points',
];

const SMC_PATTERN_CHIPS = [
  'Order Block (OB)',
  'Fair Value Gap (FVG)',
  'BOS / CHoCH',
  'Liquidity Sweep',
  'Engulfing Candle',
  'Pin Bar Rejection',
];

const SESSION_CHIPS = ['Asian Session', 'London Session', 'New York Session', 'London/NY Overlap'];

const STAGE_STYLE: Record<RuleGraphNode['stage'], string> = {
  ENTRY: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
  FILTER: 'border-sky-500/40 bg-sky-500/10 text-sky-300',
  SESSION: 'border-violet-500/40 bg-violet-500/10 text-violet-300',
  EXIT: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  RISK: 'border-rose-500/40 bg-rose-500/10 text-rose-300',
};

export const StrategyBuilder: React.FC<StrategyBuilderProps> = ({
  savedStrategies,
  activeStrategyId,
  onSaveStrategy,
  onActivateStrategy,
  onDeleteStrategy,
  onNotify,
}) => {
  const [prompt, setPrompt] = useState(
    'Buy XAU/USD on 15m during London/NY overlap when 1H SuperTrend is bullish, price sweeps liquidity into a Bullish Order Block or FVG, and RSI crosses above 50. SL below swing low + 0.5x ATR, TP2 at 1:2.5 R:R, risk 1% per trade.'
  );
  const [selectedTags, setSelectedTags] = useState<string[]>([
    'SuperTrend',
    'RSI (14)',
    'ATR (14)',
    'Order Block (OB)',
    'Fair Value Gap (FVG)',
    'Liquidity Sweep',
    'London/NY Overlap',
  ]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<CustomStrategyProfile | null>(null);
  const [codeTab, setCodeTab] = useState<'mql5' | 'pine'>('mql5');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  };

  const handleCompile = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/ai/build-strategy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, selectedTags }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Compilation failed.');
      if (!data.strategy) throw new Error('Empty strategy returned.');
      setDraft(data.strategy as CustomStrategyProfile);
      onNotify('Strategy compiled', `${data.strategy.name || 'Custom Strategy'} ready with Rule Graph, MQL5 & Pine Script v5.`, 'success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to compile strategy.';
      setError(msg);
      onNotify('Compiler error', msg, 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleNodeEdit = (nodeId: string, field: 'label' | 'detail', value: string) => {
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            nodes: prev.nodes.map((n) => (n.id === nodeId ? { ...n, [field]: value } : n)),
          }
        : prev
    );
  };

  const copyCode = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      onNotify('Code copied', key === 'mql5' ? 'MQL5 Expert Advisor copied.' : 'Pine Script v5 copied.', 'success');
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      onNotify('Copy failed', 'Select and copy the code manually.', 'warning');
    }
  };

  const viewStrategy = draft ?? savedStrategies.find((s) => s.id === activeStrategyId) ?? savedStrategies[0] ?? null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-display font-semibold text-slate-100 flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-blue-400" />
            <span>Prompt Trading — AI Strategy Builder</span>
          </h2>
          <p className="mt-1 text-sm text-slate-400 max-w-3xl">
            Describe any strategy in plain English to compile an editable Rule Graph, MetaTrader 5 MQL5 EA, and TradingView Pine Script v5 code. Activate saved strategies to drive the Backtester &amp; Jessica AI.
          </p>
        </div>
        <span className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/25">
          <CheckCircle2 className="w-3.5 h-3.5" />
          Engine Complete
        </span>
      </div>

      {/* Prompt & Chips Card */}
      <div className="rounded-xl border border-slate-800 bg-[#111827] p-4 space-y-4">
        <label className="block">
          <span className="text-xs font-semibold text-slate-200">Describe Your Strategy</span>
          <textarea
            rows={3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Describe entry conditions, trend filters, session window, stop loss, take profit, and risk rules..."
            className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#0D1320] px-3 py-2.5 text-xs text-slate-100 focus:outline-none focus:border-blue-500"
          />
        </label>

        <div className="space-y-2.5 text-[11px]">
          <div>
            <span className="text-slate-400 font-medium block mb-1">13 Indicator Families</span>
            <div className="flex flex-wrap gap-1.5">
              {INDICATOR_CHIPS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => toggleTag(c)}
                  className={`px-2 py-1 rounded-md border transition-colors ${
                    selectedTags.includes(c)
                      ? 'bg-blue-600/20 border-blue-500/50 text-blue-200'
                      : 'bg-[#0D1320] border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <span className="text-slate-400 font-medium block mb-1">SMC &amp; Candlestick Patterns</span>
              <div className="flex flex-wrap gap-1.5">
                {SMC_PATTERN_CHIPS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => toggleTag(c)}
                    className={`px-2 py-1 rounded-md border transition-colors ${
                      selectedTags.includes(c)
                        ? 'bg-emerald-600/20 border-emerald-500/50 text-emerald-200'
                        : 'bg-[#0D1320] border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <span className="text-slate-400 font-medium block mb-1">Trading Sessions</span>
              <div className="flex flex-wrap gap-1.5">
                {SESSION_CHIPS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => toggleTag(c)}
                    className={`px-2 py-1 rounded-md border transition-colors ${
                      selectedTags.includes(c)
                        ? 'bg-violet-600/20 border-violet-500/50 text-violet-200'
                        : 'bg-[#0D1320] border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800">
          <span className="text-[11px] text-slate-400">{selectedTags.length} rule chip(s) selected</span>
          <button
            onClick={() => { void handleCompile(); }}
            disabled={loading}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:bg-slate-800 text-white text-xs font-semibold"
          >
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Code2 className="w-3.5 h-3.5" />}
            {loading ? 'Compiling Strategy...' : 'Compile Rule Graph & Code'}
          </button>
        </div>

        {error && (
          <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            {error}
          </div>
        )}
      </div>

      {/* Saved Strategies Bar */}
      {savedStrategies.length > 0 && (
        <div className="rounded-xl border border-slate-800 bg-[#111827] p-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-200">Saved Strategies ({savedStrategies.length})</span>
            {activeStrategyId && (
              <button
                onClick={() => onActivateStrategy(null)}
                className="text-[11px] text-slate-400 hover:text-slate-200 underline"
              >
                Use Default 12-Strategy Engine
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {savedStrategies.map((s) => {
              const isActive = s.id === activeStrategyId;
              return (
                <div
                  key={s.id}
                  className={`rounded-lg border p-3 text-xs flex flex-col justify-between gap-2 ${
                    isActive ? 'border-emerald-500/50 bg-emerald-500/10' : 'border-slate-800 bg-[#0D1320]'
                  }`}
                >
                  <div>
                    <div className="font-semibold text-slate-100 truncate">{s.name}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {s.biasMode} · Min {s.minConfidence}%
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <button
                      onClick={() => {
                        setDraft(s);
                        onActivateStrategy(s.id);
                      }}
                      className={`px-2.5 py-1 rounded text-[11px] font-semibold ${
                        isActive
                          ? 'bg-emerald-600 text-white'
                          : 'bg-blue-600 hover:bg-blue-500 text-white'
                      }`}
                    >
                      {isActive ? 'Active' : 'Activate'}
                    </button>
                    <button
                      onClick={() => onDeleteStrategy(s.id)}
                      className="p-1 text-slate-500 hover:text-rose-400"
                      title="Delete strategy"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Compiled Visual Rule Graph + Code Output */}
      {viewStrategy && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Rule Graph */}
          <div className="xl:col-span-6 rounded-xl border border-slate-800 bg-[#111827] p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-sky-400" />
                  <h3 className="text-sm font-semibold text-slate-100">{viewStrategy.name}</h3>
                </div>
                <p className="text-xs text-slate-400 mt-1">{viewStrategy.summary}</p>
              </div>
              {draft && (
                <button
                  onClick={() => {
                    onSaveStrategy(draft);
                    onActivateStrategy(draft.id);
                    setDraft(null);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold whitespace-nowrap shrink-0"
                >
                  Save &amp; Activate
                </button>
              )}
            </div>

            <div className="space-y-2">
              {(Array.isArray(viewStrategy.nodes) ? viewStrategy.nodes : []).map((node, idx) => (
                <div
                  key={node.id}
                  className="rounded-lg border border-slate-800 bg-[#0D1320] p-3 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${STAGE_STYLE[node.stage]}`}>
                      {idx + 1}. {node.stage}
                    </span>
                    <span className="text-[10px] text-slate-500">Editable Node</span>
                  </div>
                  <input
                    type="text"
                    value={node.label}
                    disabled={!draft}
                    onChange={(e) => handleNodeEdit(node.id, 'label', e.target.value)}
                    className="w-full bg-transparent text-xs font-semibold text-slate-100 focus:outline-none focus:border-b focus:border-blue-500"
                  />
                  <textarea
                    rows={2}
                    value={node.detail}
                    disabled={!draft}
                    onChange={(e) => handleNodeEdit(node.id, 'detail', e.target.value)}
                    className="w-full bg-transparent text-[11px] text-slate-400 focus:outline-none focus:border-b focus:border-blue-500 resize-none"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Code Tabs: MQL5 / Pine Script v5 */}
          <div className="xl:col-span-6 rounded-xl border border-slate-800 bg-[#111827] overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#0D1320] border border-slate-800">
                <button
                  onClick={() => setCodeTab('mql5')}
                  className={`px-3 py-1 rounded text-xs font-semibold ${
                    codeTab === 'mql5' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  MQL5 (MT5 EA)
                </button>
                <button
                  onClick={() => setCodeTab('pine')}
                  className={`px-3 py-1 rounded text-xs font-semibold ${
                    codeTab === 'pine' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Pine Script v5
                </button>
              </div>
              <button
                onClick={() => {
                  const code = codeTab === 'mql5' ? viewStrategy.mql5Code : viewStrategy.pineScriptCode;
                  void copyCode(code, codeTab);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-700 hover:bg-slate-800 text-xs font-medium text-slate-200"
              >
                {copiedKey === codeTab ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedKey === codeTab ? 'Copied' : 'Copy Code'}
              </button>
            </div>
            <pre className="p-4 text-[11px] font-mono text-slate-300 bg-[#0B0F17] overflow-x-auto max-h-[500px] leading-relaxed">
              <code>{codeTab === 'mql5' ? viewStrategy.mql5Code : viewStrategy.pineScriptCode}</code>
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};
