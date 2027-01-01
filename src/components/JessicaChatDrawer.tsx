import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Cpu,
  Loader2,
  MessageSquareText,
  Mic,
  MicOff,
  Radio,
  ScanSearch,
  Send,
  ShieldAlert,
  Square,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import type { JessicaChatMessage, JessicaSuggestedAction, NavTab } from '../types/trading';

interface JessicaChatDrawerProps {
  telemetry: Record<string, unknown>;
  mt5Ready: boolean;
  quickRunEnabled: boolean;
  onNavigate: (tab: NavTab) => void;
  onOpenSettings: () => void;
  onAnalyzeAll: () => Promise<{ summary: string }>;
  onExecuteBestMt5: () => Promise<string>;
  onStartQuickRun: () => void;
  onStopQuickRun: () => void;
  onNotify: (title: string, detail?: string, tone?: 'success' | 'warning' | 'error' | 'info') => void;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionInstance) | null {
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionInstance;
    webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const QUICK_PROMPTS = [
  'Analyze everything now',
  'Execute best trade on MT5',
  'Start Quick MT5 bot',
  'Should I trade now?',
  'Check my risk guards',
  'Open Jessica Vision',
  'Stop Quick bot',
];

export const JessicaChatDrawer: React.FC<JessicaChatDrawerProps> = ({
  telemetry,
  mt5Ready,
  quickRunEnabled,
  onNavigate,
  onOpenSettings,
  onAnalyzeAll,
  onExecuteBestMt5,
  onStartQuickRun,
  onStopQuickRun,
  onNotify,
}) => {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [handsFreeMode, setHandsFreeMode] = useState(false);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [messages, setMessages] = useState<JessicaChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Jessica AI online. I monitor your live 12-Engine Institutional Processor, 1H Entry signals, Market Regime metrics (ER, Z-Score, ATR, wick flow), multi-timeframe bias, live economic calendar prints, and risk/MT5 guards. Ask for a structured trade review, full market scan, or risk check anytime.',
      stance: 'WAIT',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    },
  ]);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const handsFreeRef = useRef(handsFreeMode);
  handsFreeRef.current = handsFreeMode;
  const openRef = useRef(open);
  openRef.current = open;
  const sendMessageRef = useRef<(textOverride?: string) => Promise<void>>(async () => {});

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, open]);

  const stopSpeaking = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeaking(false);
  }, []);

  const startMic = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      onNotify(
        'Voice unavailable',
        'This browser does not support speech recognition. Type your question instead.',
        'warning'
      );
      setHandsFreeMode(false);
      return;
    }
    if (listening) return;
    try {
      stopSpeaking();
      const rec = new Ctor();
      rec.lang = 'en-US';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) {
          void sendMessageRef.current(transcript);
        }
      };
      rec.onerror = () => {
        setListening(false);
      };
      rec.onend = () => {
        setListening(false);
      };
      recognitionRef.current = rec;
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
    }
  }, [listening, onNotify, stopSpeaking]);

  const speak = useCallback(
    (text: string) => {
      if (!voiceEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) {
        if (handsFreeRef.current && openRef.current) {
          setTimeout(() => startMic(), 350);
        }
        return;
      }
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        const voices = window.speechSynthesis.getVoices();
        const preferred =
          voices.find((v) => /en/i.test(v.lang) && /female|samantha|victoria|karen|zira|google us english/i.test(v.name)) ??
          voices.find((v) => /en/i.test(v.lang));
        if (preferred) utter.voice = preferred;
        utter.rate = 1.02;
        utter.pitch = 1.02;
        utter.onstart = () => setSpeaking(true);
        utter.onend = () => {
          setSpeaking(false);
          if (handsFreeRef.current && openRef.current) {
            setTimeout(() => startMic(), 350);
          }
        };
        utter.onerror = () => setSpeaking(false);
        window.speechSynthesis.speak(utter);
      } catch {
        setSpeaking(false);
      }
    },
    [startMic, voiceEnabled]
  );

  const appendAssistantNote = useCallback(
    (text: string, stance: JessicaChatMessage['stance'] = 'WAIT', enginesSummary?: string, suggestedAction?: JessicaSuggestedAction) => {
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role: 'assistant',
          text,
          stance,
          enginesSummary,
          suggestedAction,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
      speak(text);
    },
    [speak]
  );

  const runAnalyzeAllAction = useCallback(async () => {
    if (actionBusy) return;
    setActionBusy(true);
    try {
      const result = await onAnalyzeAll();
      appendAssistantNote(
        result.summary,
        /recommend waiting|no strong|unavailable/i.test(result.summary) ? 'WAIT' : 'ENTER',
        'All 12 strategies + live AI & quant ensemble',
        mt5Ready
          ? { type: 'EXECUTE_BEST_MT5', label: 'Confirm & Execute Best on MT5' }
          : { type: 'OPEN_SETTINGS', label: 'Connect MT5 Bridge' }
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Full market analysis failed.';
      appendAssistantNote(msg, 'WAIT');
    } finally {
      setActionBusy(false);
    }
  }, [actionBusy, appendAssistantNote, mt5Ready, onAnalyzeAll]);

  const runExecuteBestAction = useCallback(async () => {
    if (actionBusy) return;
    setActionBusy(true);
    try {
      const reply = await onExecuteBestMt5();
      const blocked = /blocked|skipped|not connected/i.test(reply);
      appendAssistantNote(
        reply,
        blocked ? 'WAIT' : 'ENTER',
        'Verified across 12 strategies + all active engines',
        !mt5Ready ? { type: 'OPEN_SETTINGS', label: 'Connect MT5 Bridge' } : undefined
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'MT5 execution failed.';
      appendAssistantNote(msg, 'STOP_TRADING');
    } finally {
      setActionBusy(false);
    }
  }, [actionBusy, appendAssistantNote, mt5Ready, onExecuteBestMt5]);

  const runSuggestedAction = useCallback(
    (action: JessicaSuggestedAction) => {
      if (action.type === 'OPEN_SETTINGS') {
        onOpenSettings();
      } else if (action.type === 'NAVIGATE' && action.tab) {
        onNavigate(action.tab);
      } else if (action.type === 'ANALYZE_ALL') {
        void runAnalyzeAllAction();
      } else if (action.type === 'EXECUTE_BEST_MT5') {
        void runExecuteBestAction();
      } else if (action.type === 'RUN_QUICK_MT5') {
        onStartQuickRun();
        appendAssistantNote(
          mt5Ready
            ? 'Quick Money bot started in MT5 Live mode. I will scan all markets, confirm with all active AI and quant engines, and execute qualifying setups with SL and TP1–TP3.'
            : 'Quick Money bot started in Paper Mode because MT5 Bridge is not connected yet. Open Settings anytime to link your live Windows MT5 account.',
          mt5Ready ? 'ENTER' : 'WAIT',
          undefined,
          { type: 'STOP_QUICK', label: 'Stop Quick Bot' }
        );
      } else if (action.type === 'STOP_QUICK') {
        onStopQuickRun();
        appendAssistantNote('Quick Money bot stopped immediately.', 'WAIT');
      }
    },
    [appendAssistantNote, mt5Ready, onNavigate, onOpenSettings, onStartQuickRun, onStopQuickRun, runAnalyzeAllAction, runExecuteBestAction]
  );

  const sendMessage = useCallback(
    async (textOverride?: string) => {
      const content = (textOverride ?? input).trim();
      if (!content || loading) return;

      const userMsg: JessicaChatMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        text: content,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };

      const nextHistory = [...messages, userMsg];
      setMessages(nextHistory);
      setInput('');
      setLoading(true);

      try {
        const res = await fetch('/api/ai/jessica-chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: content,
            history: nextHistory.slice(-20).map((m) => ({ role: m.role, text: m.text })),
            telemetry,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Jessica chat unavailable.');

        const suggestedAction = data.suggestedAction as JessicaSuggestedAction | undefined;
        const assistantMsg: JessicaChatMessage = {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: data.reply,
          stance: data.stance,
          confidence: data.confidence,
          enginesSummary: typeof data.enginesSummary === 'string' ? data.enginesSummary : undefined,
          suggestedAction: suggestedAction && suggestedAction.type !== 'NONE' ? suggestedAction : undefined,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        };
        setMessages((prev) => [...prev, assistantMsg]);
        speak(data.reply);

        // Automatically run read-only navigation or full-market analysis when explicitly requested.
        // Never silently fire real-money MT5 orders from voice/chat — always require tapping the Confirm button!
        if (suggestedAction && suggestedAction.type !== 'NONE') {
          if (
            (suggestedAction.type === 'NAVIGATE' || suggestedAction.type === 'OPEN_SETTINGS') &&
            /\b(open|go to|take me to|show me|switch to)\b/i.test(content)
          ) {
            runSuggestedAction(suggestedAction);
          } else if (
            suggestedAction.type === 'ANALYZE_ALL' &&
            /\b(analy[sz]e|scan|check all|everything|best signal|all engines|all strateg)\b/i.test(content)
          ) {
            void runAnalyzeAllAction();
          } else if (
            suggestedAction.type === 'STOP_QUICK' &&
            /\b(stop|pause|halt|cancel)\b/i.test(content)
          ) {
            onStopQuickRun();
          }
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Unable to reach Jessica AI.';
        setMessages((prev) => [
          ...prev,
          {
            id: `e-${Date.now()}`,
            role: 'assistant',
            text: msg,
            stance: 'WAIT',
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          },
        ]);
        onNotify('Jessica chat error', msg, 'error');
      } finally {
        setLoading(false);
      }
    },
    [input, loading, messages, onNotify, onStopQuickRun, runAnalyzeAllAction, runSuggestedAction, speak, telemetry]
  );

  sendMessageRef.current = sendMessage;

  const toggleMic = () => {
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      setHandsFreeMode(false);
      return;
    }
    startMic();
  };

  const toggleHandsFree = () => {
    const next = !handsFreeMode;
    setHandsFreeMode(next);
    if (next) {
      setVoiceEnabled(true);
      startMic();
      onNotify('Hands-free voice active', 'Speak to Jessica — she will reply and listen again automatically.', 'info');
    } else {
      recognitionRef.current?.stop();
      setListening(false);
      stopSpeaking();
    }
  };

  const stanceBadge = (stance?: JessicaChatMessage['stance']) => {
    if (!stance) return null;
    const style =
      stance === 'ENTER'
        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
        : stance === 'STOP_TRADING'
          ? 'bg-rose-500/20 text-rose-300 border-rose-500/30'
          : 'bg-amber-500/20 text-amber-200 border-amber-500/30';
    return (
      <span className={`inline-block text-[10px] font-semibold px-1.5 py-0.5 rounded border mb-1 ${style}`}>
        {stance.replace('_', ' ')}
      </span>
    );
  };

  const actionButtonClass = (type: JessicaSuggestedAction['type']) => {
    if (type === 'EXECUTE_BEST_MT5') {
      return 'bg-emerald-600 hover:bg-emerald-500 border-emerald-400/50 text-white';
    }
    if (type === 'RUN_QUICK_MT5') {
      return 'bg-violet-600 hover:bg-violet-500 border-violet-400/50 text-white';
    }
    if (type === 'STOP_QUICK') {
      return 'bg-rose-600/90 hover:bg-rose-500 border-rose-400/50 text-white';
    }
    if (type === 'ANALYZE_ALL') {
      return 'bg-sky-600/25 hover:bg-sky-600/40 border-sky-500/50 text-sky-200';
    }
    return 'bg-blue-600/20 hover:bg-blue-600/35 border-blue-500/40 text-blue-200';
  };

  return (
    <>
      {!open && (
        <button
          onClick={() => setOpen(true)}
          aria-label="Talk with Jessica AI"
          className="fixed bottom-20 lg:bottom-6 right-4 lg:right-6 z-40 inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-lg shadow-blue-950/50 transition-colors"
        >
          <MessageSquareText className="w-4 h-4" />
          <span>Talk with Jessica</span>
          {mt5Ready && (
            <span className="h-2 w-2 rounded-full bg-emerald-300" title="MT5 Live Connected" />
          )}
        </button>
      )}

      {open && (
        <div className="fixed bottom-16 lg:bottom-6 right-3 lg:right-6 z-50 w-[calc(100vw-1.5rem)] max-w-sm h-[580px] max-h-[84vh] rounded-2xl border border-slate-700 bg-[#0D1320] shadow-2xl flex flex-col overflow-hidden">
          {/* Header */}
          <div className="px-4 py-3 border-b border-slate-800 bg-[#111827] flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <div className="text-sm font-display font-semibold text-slate-100 truncate">
                  Jessica AI Voice &amp; Chat
                </div>
                <span
                  className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold border ${
                    mt5Ready
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : 'bg-slate-800 border-slate-700 text-slate-400'
                  }`}
                >
                  {mt5Ready ? 'MT5 Live' : 'MT5 Off'}
                </span>
              </div>
              <div className="text-[11px] text-slate-400">
                {actionBusy
                  ? 'Running all strategies & engines...'
                  : listening
                    ? 'Listening to your microphone...'
                    : speaking
                      ? 'Speaking reply...'
                      : handsFreeMode
                        ? 'Hands-free voice mode on'
                        : 'All 12 strategies · Multi-engine MT5 copilot'}
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                onClick={toggleHandsFree}
                title={handsFreeMode ? 'Stop hands-free voice loop' : 'Start hands-free voice conversation'}
                className={`p-1.5 rounded-md border transition-colors ${
                  handsFreeMode
                    ? 'bg-emerald-600/20 border-emerald-500/50 text-emerald-300'
                    : 'border-slate-700 text-slate-300 hover:bg-slate-800'
                }`}
              >
                <Radio className="w-3.5 h-3.5" />
              </button>
              {speaking && (
                <button
                  onClick={stopSpeaking}
                  title="Stop speaking"
                  className="p-1.5 rounded-md border border-amber-500/40 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25"
                >
                  <Square className="w-3 h-3" />
                </button>
              )}
              <button
                onClick={() => {
                  if (voiceEnabled) stopSpeaking();
                  setVoiceEnabled((v) => !v);
                }}
                title={voiceEnabled ? 'Mute voice replies' : 'Enable voice replies'}
                className="p-1.5 rounded-md border border-slate-700 text-slate-300 hover:bg-slate-800"
              >
                {voiceEnabled ? <Volume2 className="w-3.5 h-3.5 text-emerald-400" /> : <VolumeX className="w-3.5 h-3.5" />}
              </button>
              <button
                onClick={() => {
                  setHandsFreeMode(false);
                  recognitionRef.current?.stop();
                  setListening(false);
                  stopSpeaking();
                  setOpen(false);
                }}
                aria-label="Close Jessica AI"
                className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Direct 1-tap Analyze / Quick / MT5 control bar */}
          <div className="px-3 py-2 border-b border-slate-800/80 bg-[#0B111D] flex items-center gap-1.5">
            <button
              onClick={() => { void runAnalyzeAllAction(); }}
              disabled={actionBusy}
              className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-sky-600/20 hover:bg-sky-600/35 disabled:opacity-50 border border-sky-500/40 text-sky-200 text-[10px] font-semibold whitespace-nowrap"
            >
              <ScanSearch className="w-3 h-3" />
              Analyze All
            </button>
            <button
              onClick={() => {
                if (mt5Ready) {
                  void runExecuteBestAction();
                } else {
                  onOpenSettings();
                }
              }}
              disabled={actionBusy}
              title={
                mt5Ready
                  ? 'Analyze everything with all 12 strategies & active engines, then send the best confirmed order to MT5'
                  : 'Connect your Windows MT5 Bridge in Settings first'
              }
              className={`flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg disabled:opacity-50 border text-[10px] font-semibold whitespace-nowrap ${
                mt5Ready
                  ? 'bg-emerald-600/25 hover:bg-emerald-600/40 border-emerald-500/50 text-emerald-200'
                  : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-300'
              }`}
            >
              <Zap className="w-3 h-3" />
              {mt5Ready ? 'Best → MT5' : 'Connect MT5'}
            </button>
            <button
              onClick={() => {
                if (quickRunEnabled) {
                  onStopQuickRun();
                  appendAssistantNote('Quick Money bot stopped.', 'WAIT');
                } else {
                  onStartQuickRun();
                  appendAssistantNote(
                    mt5Ready
                      ? 'Quick Money bot started in MT5 Live mode.'
                      : 'Quick Money bot started in Paper Mode.',
                    mt5Ready ? 'ENTER' : 'WAIT'
                  );
                }
              }}
              className={`px-2.5 py-1.5 rounded-lg border text-[10px] font-semibold whitespace-nowrap ${
                quickRunEnabled
                  ? 'bg-rose-600/25 hover:bg-rose-600/40 border-rose-500/50 text-rose-200'
                  : 'bg-violet-600/20 hover:bg-violet-600/35 border-violet-500/40 text-violet-200'
              }`}
            >
              {quickRunEnabled ? 'Stop Quick' : 'Run Quick'}
            </button>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[92%] rounded-xl px-3 py-2 leading-relaxed ${
                    m.role === 'user'
                      ? 'bg-blue-600 text-white'
                      : 'bg-[#111827] border border-slate-800 text-slate-200'
                  }`}
                >
                  {m.role === 'assistant' && stanceBadge(m.stance)}
                  <p>{m.text}</p>
                  {m.role === 'assistant' && m.enginesSummary && (
                    <div className="mt-1.5 flex items-center gap-1 text-[10px] text-slate-400">
                      <Cpu className="w-3 h-3 shrink-0 text-sky-400" />
                      <span className="truncate">{m.enginesSummary}</span>
                    </div>
                  )}
                  {m.role === 'assistant' && m.suggestedAction && (
                    <div className="mt-2">
                      {m.suggestedAction.type === 'EXECUTE_BEST_MT5' && (
                        <div className="mb-1 flex items-center gap-1 text-[10px] text-amber-300">
                          <ShieldAlert className="w-3 h-3 shrink-0" />
                          <span>Tap to verify all engines &amp; send real MT5 order</span>
                        </div>
                      )}
                      <button
                        disabled={actionBusy}
                        onClick={() => runSuggestedAction(m.suggestedAction!)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-[11px] font-semibold disabled:opacity-50 ${actionButtonClass(
                          m.suggestedAction.type
                        )}`}
                      >
                        <span>{m.suggestedAction.label || 'Open View'}</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                </div>
                <span className="mt-0.5 text-[10px] text-slate-500 px-1">{m.timestamp}</span>
              </div>
            ))}
            {(loading || actionBusy) && (
              <div className="flex items-center gap-2 text-slate-400 text-[11px]">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>
                  {actionBusy
                    ? 'Jessica is analyzing all markets, 12 strategies & active engines...'
                    : 'Jessica is checking all live engines, MT5 status & risk guards...'}
                </span>
              </div>
            )}
            <div ref={endRef} />
          </div>

          {/* Quick prompts */}
          <div className="px-3 py-1.5 border-t border-slate-800/80 flex gap-1.5 overflow-x-auto">
            {QUICK_PROMPTS.map((q) => (
              <button
                key={q}
                onClick={() => { void sendMessage(q); }}
                className="px-2 py-1 rounded bg-[#111827] border border-slate-800 text-[10px] text-slate-300 hover:border-slate-600 whitespace-nowrap shrink-0"
              >
                {q}
              </button>
            ))}
          </div>

          {/* Composer */}
          <div className="p-3 border-t border-slate-800 bg-[#111827] flex items-center gap-2">
            <button
              onClick={toggleMic}
              title={listening ? 'Stop listening' : 'Speak to Jessica'}
              className={`p-2 rounded-lg border transition-colors shrink-0 ${
                listening
                  ? 'bg-rose-600 border-rose-500 text-white animate-pulse'
                  : 'bg-[#0D1320] border-slate-700 text-slate-300 hover:bg-slate-800'
              }`}
            >
              {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void sendMessage();
                }
              }}
              placeholder={listening ? 'Listening...' : 'Ask or speak anything to Jessica...'}
              className="flex-1 min-w-0 rounded-lg border border-slate-700 bg-[#0D1320] px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-blue-500"
            />
            <button
              onClick={() => { void sendMessage(); }}
              disabled={loading || !input.trim()}
              className="p-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:bg-slate-800 text-white shrink-0"
            >
              <Send className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </>
  );
};
