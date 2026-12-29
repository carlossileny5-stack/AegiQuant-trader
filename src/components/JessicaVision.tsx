import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Camera,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Clock,
  Copy,
  History,
  Loader2,
  PauseCircle,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { MarketInstrument, Timeframe, VisionTradePlan } from '../types/trading';

interface JessicaVisionProps {
  instruments: MarketInstrument[];
  selectedSymbol: string;
  selectedTimeframe: Timeframe;
  minConfidence: number;
  initialBrokerHint?: string;
  onNotify: (title: string, detail?: string, tone?: 'success' | 'warning' | 'error' | 'info') => void;
}

const BROKER_PLATFORMS = [
  'Auto-detect',
  'TradingView',
  'MT4 / MT5',
  'Exnova',
  'Olymp Trade',
  'Pocket Option',
  'General OTC',
];

const HISTORY_STORAGE_KEY = 'aegisquant_vision_history_v1';

interface NormalizedImage {
  dataUrl: string;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  width: number;
  height: number;
  kb: number;
}

/**
 * Normalizes and compresses any image (including large phone photos / 4K screenshots)
 * to <= 1600px max side so uploads are crisp, readable, and fast.
 */
async function normalizeImageFile(file: Blob): Promise<NormalizedImage> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode this image file. Try PNG, JPEG, or WebP.'));
      el.src = objectUrl;
    });

    const maxDim = 1600;
    let width = img.naturalWidth || img.width;
    let height = img.naturalHeight || img.height;
    if (width <= 0 || height <= 0) {
      throw new Error('Image dimensions appear invalid.');
    }

    if (width > maxDim || height > maxDim) {
      const scale = maxDim / Math.max(width, height);
      width = Math.max(1, Math.round(width * scale));
      height = Math.max(1, Math.round(height * scale));
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas image processor is unavailable in this browser.');

    // Dark background fill avoids transparent black artifacts on PNG->JPEG conversion
    ctx.fillStyle = '#0B0F17';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    // Keep crisp PNG when small & already PNG, otherwise JPEG 0.88 for fast uploads
    const prefersPng = file.type === 'image/png' && width * height <= 1_400_000;
    let mimeType: 'image/png' | 'image/jpeg' = prefersPng ? 'image/png' : 'image/jpeg';
    let dataUrl = canvas.toDataURL(mimeType, mimeType === 'image/jpeg' ? 0.88 : undefined);

    // If PNG is still large (> 2.8 MB base64), re-encode as JPEG
    if (dataUrl.length > 3_800_000) {
      mimeType = 'image/jpeg';
      dataUrl = canvas.toDataURL('image/jpeg', 0.82);
    }

    const kb = Math.round(((dataUrl.length * 3) / 4) / 1024);
    return { dataUrl, mimeType, width, height, kb };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function loadSavedHistory(): VisionTradePlan[] {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed.slice(0, 10) as VisionTradePlan[]) : [];
  } catch {
    return [];
  }
}

export const JessicaVision: React.FC<JessicaVisionProps> = ({
  instruments,
  selectedSymbol,
  selectedTimeframe,
  minConfidence,
  initialBrokerHint = 'Auto-detect',
  onNotify,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [symbol, setSymbol] = useState(selectedSymbol);
  const [timeframe, setTimeframe] = useState<string>(selectedTimeframe);
  const [broker, setBroker] = useState<string>(initialBrokerHint);
  const [autoAnalyze, setAutoAnalyze] = useState(true);
  const [dragActive, setDragActive] = useState(false);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [mimeType, setMimeType] = useState<'image/png' | 'image/jpeg' | 'image/webp'>('image/jpeg');
  const [imageBase64, setImageBase64] = useState<string>('');
  const [fileMeta, setFileMeta] = useState<string>('');

  const [processingImage, setProcessingImage] = useState(false);
  const [loading, setLoading] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [plan, setPlan] = useState<VisionTradePlan | null>(null);
  const [history, setHistory] = useState<VisionTradePlan[]>(() => loadSavedHistory());
  const [copiedPlan, setCopiedPlan] = useState(false);

  useEffect(() => {
    setBroker(initialBrokerHint);
  }, [initialBrokerHint]);

  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(history.slice(0, 10)));
    } catch {
      // Ignore storage quota issues
    }
  }, [history]);

  useEffect(() => {
    if (!loading) {
      setElapsedSec(0);
      return;
    }
    const start = Date.now();
    const timer = setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - start) / 1000));
    }, 500);
    return () => clearInterval(timer);
  }, [loading]);

  const runAnalysis = useCallback(
    async (payloadDataUrl: string, payloadMime: string) => {
      if (!payloadDataUrl) {
        setError('Upload, capture, or paste (Ctrl+V) a chart screenshot first.');
        return;
      }
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;

      setLoading(true);
      setError(null);
      try {
        const res = await fetch('/api/ai/vision-analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: ctrl.signal,
          body: JSON.stringify({
            mimeType: payloadMime,
            imageBase64: payloadDataUrl,
            symbol,
            timeframe,
            broker,
            minConfidence,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Vision analysis failed.');

        const nextPlan = data.plan as VisionTradePlan;
        setPlan(nextPlan);
        setHistory((prev) => [nextPlan, ...prev].slice(0, 10));
        onNotify(
          `Vision Verdict: ${nextPlan.direction}`,
          `${nextPlan.symbol} · ${nextPlan.confidence}% confidence · Expiry: ${nextPlan.suggestedExpiry}`,
          nextPlan.direction === 'WAIT' ? 'warning' : 'success'
        );
      } catch (err: unknown) {
        if (err instanceof Error && err.name === 'AbortError') {
          onNotify('Scan cancelled', 'Chart scan was stopped.', 'info');
          return;
        }
        const msg = err instanceof Error ? err.message : 'Unable to analyze screenshot.';
        setError(msg);
        onNotify('Vision error', msg, 'error');
      } finally {
        setLoading(false);
        abortRef.current = null;
      }
    },
    [broker, minConfidence, onNotify, symbol, timeframe]
  );

  const loadImageFile = useCallback(
    async (file: File | Blob, displayName?: string) => {
      setError(null);
      setPlan(null);
      setProcessingImage(true);
      try {
        const normalized = await normalizeImageFile(file);
        setPreviewUrl(normalized.dataUrl);
        setMimeType(normalized.mimeType);
        setImageBase64(normalized.dataUrl);
        const name = displayName || (file instanceof File && file.name ? file.name : 'pasted-chart');
        setFileMeta(`${name} · ${normalized.width}×${normalized.height}px · ${normalized.kb} KB`);
        if (autoAnalyze) {
          void runAnalysis(normalized.dataUrl, normalized.mimeType);
        } else {
          onNotify('Screenshot ready', 'Click Analyze Screenshot to scan it.', 'info');
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Could not load image.';
        setError(msg);
        onNotify('Image load failed', msg, 'error');
      } finally {
        setProcessingImage(false);
      }
    },
    [autoAnalyze, onNotify, runAnalysis]
  );

  // Support Ctrl+V / Cmd+V screenshot paste anywhere on this screen
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const items = event.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            event.preventDefault();
            void loadImageFile(blob, 'pasted-screenshot');
          }
          break;
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [loadImageFile]);

  const handleClipboardButton = async () => {
    setError(null);
    if (!navigator.clipboard || typeof navigator.clipboard.read !== 'function') {
      onNotify('Use Ctrl+V to paste', 'Your browser requires pressing Ctrl+V / Cmd+V to paste screenshots.', 'info');
      return;
    }
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imgType = item.types.find((t) => t.startsWith('image/'));
        if (imgType) {
          const blob = await item.getType(imgType);
          await loadImageFile(blob, 'clipboard-chart');
          return;
        }
      }
      onNotify('No image found in clipboard', 'Copy a chart screenshot first, then tap Paste.', 'warning');
    } catch {
      onNotify('Clipboard access blocked', 'Press Ctrl+V (or Cmd+V) directly, or tap Upload.', 'info');
    }
  };

  const clearImage = () => {
    abortRef.current?.abort();
    setPreviewUrl(null);
    setImageBase64('');
    setFileMeta('');
    setPlan(null);
    setError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (cameraInputRef.current) cameraInputRef.current.value = '';
  };

  const copyTradePlan = async () => {
    if (!plan) return;
    const text = [
      `JESSICA VISION — ${plan.platformDetected}`,
      `SYMBOL: ${plan.symbol} (${plan.timeframe})`,
      `DIRECTION: ${plan.direction} (${plan.confidence}% confidence)`,
      `ENTRY: ${plan.entry}`,
      `STOP LOSS: ${plan.stopLoss}`,
      `TP1: ${plan.tp1}`,
      `TP2: ${plan.tp2}`,
      `TP3: ${plan.tp3}`,
      `R:R: ${plan.riskReward}`,
      `EXPIRY: ${plan.suggestedExpiry}`,
      `INVALIDATION: ${plan.invalidationZone}`,
      `SUMMARY: ${plan.breakdown}`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedPlan(true);
      onNotify('Trade plan copied', `${plan.symbol} ${plan.direction} copied to clipboard.`, 'success');
      setTimeout(() => setCopiedPlan(false), 2000);
    } catch {
      onNotify('Copy failed', 'Clipboard access unavailable.', 'warning');
    }
  };

  const dirColor =
    plan?.direction === 'BUY'
      ? 'text-emerald-400 border-emerald-500/40 bg-emerald-500/10'
      : plan?.direction === 'SELL'
        ? 'text-rose-400 border-rose-500/40 bg-rose-500/10'
        : 'text-amber-300 border-amber-500/40 bg-amber-500/10';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-display font-semibold text-slate-100 flex items-center gap-2">
            <Camera className="w-5 h-5 text-blue-400" />
            <span>Jessica Vision — Chart Screenshot Scanner</span>
          </h2>
          <p className="mt-1 text-sm text-slate-400 max-w-3xl">
            Upload, snap with your phone camera, drag-and-drop, or press{' '}
            <kbd className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-200 font-mono text-[11px]">Ctrl+V</kbd>{' '}
            to scan TradingView, MT4/MT5, Exnova, Olymp Trade, Pocket Option, or OTC charts. Large photos are auto-compressed for fast scanning.
          </p>
        </div>
        <label className="inline-flex items-center gap-2 rounded-lg border border-slate-800 bg-[#111827] px-3 py-1.5 text-xs text-slate-300 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={autoAnalyze}
            onChange={(e) => setAutoAnalyze(e.target.checked)}
            className="accent-blue-500"
          />
          <span>Auto-scan on upload</span>
        </label>
      </div>

      {/* Hints & Action Bar */}
      <div className="rounded-xl border border-slate-800 bg-[#111827] p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
        <label className="block">
          <span className="text-[11px] text-slate-400">Pair / Symbol Hint</span>
          <select
            value={symbol}
            onChange={(e) => setSymbol(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0D1320] px-3 py-2 text-xs text-slate-100"
          >
            <option value="Auto-detect">Auto-detect from chart</option>
            {instruments.map((m) => (
              <option key={m.symbol} value={m.symbol}>{m.symbol}</option>
            ))}
            <option value="EUR/USD OTC">EUR/USD OTC</option>
            <option value="GBP/USD OTC">GBP/USD OTC</option>
            <option value="XAU/USD OTC">XAU/USD OTC</option>
            <option value="USD/JPY OTC">USD/JPY OTC</option>
          </select>
        </label>

        <label className="block">
          <span className="text-[11px] text-slate-400">Timeframe Hint</span>
          <select
            value={timeframe}
            onChange={(e) => setTimeframe(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0D1320] px-3 py-2 text-xs text-slate-100"
          >
            {['Auto', '1s', '5s', '15s', '1m', '5m', '15m', '30m', '1H', '4H', '1D'].map((tf) => (
              <option key={tf} value={tf}>{tf}</option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="text-[11px] text-slate-400">Broker / Platform</span>
          <select
            value={broker}
            onChange={(e) => setBroker(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0D1320] px-3 py-2 text-xs text-slate-100"
          >
            {BROKER_PLATFORMS.map((b) => (
              <option key={b} value={b}>{b}</option>
            ))}
          </select>
        </label>

        <div className="flex gap-2">
          <button
            onClick={() => { void runAnalysis(imageBase64, mimeType); }}
            disabled={loading || processingImage || !imageBase64}
            className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-semibold h-[34px] whitespace-nowrap"
          >
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : plan ? <RefreshCw className="w-3.5 h-3.5" /> : <Camera className="w-3.5 h-3.5" />}
            {loading ? `Scanning (${elapsedSec}s)...` : plan ? 'Re-Scan Chart' : 'Analyze Screenshot'}
          </button>
          {loading && (
            <button
              onClick={() => abortRef.current?.abort()}
              title="Cancel scan"
              className="px-2.5 rounded-lg border border-rose-500/40 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20 h-[34px]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Hidden inputs for Gallery/File and Mobile Camera */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/*"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void loadImageFile(file);
        }}
        className="hidden"
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void loadImageFile(file, 'camera-chart');
        }}
        className="hidden"
      />

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Upload / Preview Zone */}
        <div className="xl:col-span-7 space-y-4">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              const file = e.dataTransfer.files?.[0];
              if (file) void loadImageFile(file);
            }}
            className={`rounded-xl border-2 border-dashed p-4 sm:p-5 transition-colors bg-[#111827] ${
              dragActive ? 'border-blue-500 bg-blue-500/5' : 'border-slate-700'
            }`}
          >
            {previewUrl ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-slate-300 font-medium truncate max-w-[340px]">{fileMeta}</span>
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      onClick={() => fileInputRef.current?.click()}
                      className="px-2.5 py-1 rounded-md border border-slate-700 text-slate-200 hover:bg-slate-800 text-[11px]"
                    >
                      Replace
                    </button>
                    <button
                      onClick={() => { void handleClipboardButton(); }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-700 text-slate-200 hover:bg-slate-800 text-[11px]"
                    >
                      <ClipboardPaste className="w-3 h-3" />
                      Paste
                    </button>
                    <button
                      onClick={clearImage}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-rose-500/30 text-rose-300 hover:bg-rose-500/10 text-[11px]"
                    >
                      <Trash2 className="w-3 h-3" />
                      Clear
                    </button>
                  </div>
                </div>
                <div className="rounded-lg border border-slate-800 bg-[#0B0F17] overflow-hidden max-h-[460px] flex items-center justify-center relative">
                  <img
                    src={previewUrl}
                    alt="Uploaded chart screenshot for analysis"
                    className="max-h-[460px] w-auto object-contain"
                  />
                  {loading && (
                    <div className="absolute inset-0 bg-[#0B0F17]/75 backdrop-blur-[1px] flex flex-col items-center justify-center gap-2 text-xs text-slate-100">
                      <Loader2 className="w-6 h-6 animate-spin text-blue-400" />
                      <span className="font-semibold">Jessica Vision is reading price axis &amp; SMC zones...</span>
                      <span className="text-[11px] text-slate-300 font-mono">Elapsed: {elapsedSec}s</span>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="py-12 flex flex-col items-center justify-center gap-4 text-center">
                <div className="w-12 h-12 rounded-xl bg-blue-600/15 border border-blue-500/30 flex items-center justify-center text-blue-400">
                  {processingImage ? <Loader2 className="w-6 h-6 animate-spin" /> : <Upload className="w-6 h-6" />}
                </div>
                <div className="space-y-1">
                  <div className="text-sm font-semibold text-slate-100">
                    {processingImage ? 'Optimizing screenshot for sharp reading...' : 'Drop a chart screenshot here or pick an input below'}
                  </div>
                  <div className="text-xs text-slate-400">
                    Any PNG, JPEG, WebP, or phone photo · Auto-resized so large images upload fast
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Upload / Gallery
                  </button>
                  <button
                    type="button"
                    onClick={() => { void handleClipboardButton(); }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-700 bg-[#0D1320] hover:bg-slate-800 text-slate-200 text-xs font-semibold"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5" />
                    Paste Clipboard
                  </button>
                  <button
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-700 bg-[#0D1320] hover:bg-slate-800 text-slate-200 text-xs font-semibold"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    Use Camera
                  </button>
                </div>
              </div>
            )}
          </div>

          {error && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300 flex items-center justify-between gap-3">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
              {imageBase64 && (
                <button
                  onClick={() => { void runAnalysis(imageBase64, mimeType); }}
                  className="px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-semibold shrink-0"
                >
                  Retry
                </button>
              )}
            </div>
          )}

          {/* Recent Scans History */}
          {history.length > 0 && (
            <div className="rounded-xl border border-slate-800 bg-[#111827] p-4 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-200">
                  <History className="w-3.5 h-3.5 text-sky-400" />
                  Recent Scans ({history.length})
                </span>
                <button
                  onClick={() => setHistory([])}
                  className="text-[11px] text-slate-400 hover:text-rose-300"
                >
                  Clear History
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {history.slice(0, 6).map((item, idx) => (
                  <button
                    key={`${item.analyzedAt}-${idx}`}
                    onClick={() => setPlan(item)}
                    className="text-left rounded-lg border border-slate-800 bg-[#0D1320] hover:border-slate-600 px-3 py-2 text-[11px] transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-100 truncate">{item.symbol}</span>
                      <span
                        className={`font-semibold shrink-0 ${
                          item.direction === 'BUY'
                            ? 'text-emerald-400'
                            : item.direction === 'SELL'
                              ? 'text-rose-400'
                              : 'text-amber-300'
                        }`}
                      >
                        {item.direction} {item.confidence}%
                      </span>
                    </div>
                    <div className="text-slate-400 mt-0.5 truncate">
                      {item.timeframe} · {item.platformDetected} · Exp: {item.suggestedExpiry}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Structured Trade Plan Output */}
        <div className="xl:col-span-5">
          {plan ? (
            <div className="rounded-xl border border-slate-800 bg-[#111827] overflow-hidden">
              <div className="p-4 border-b border-slate-800 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[11px] text-slate-400 truncate">
                    {plan.platformDetected} · {plan.symbol} · {plan.timeframe}
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-sm font-semibold ${dirColor}`}>
                      {plan.direction === 'BUY' ? (
                        <ArrowUpRight className="w-4 h-4" />
                      ) : plan.direction === 'SELL' ? (
                        <ArrowDownRight className="w-4 h-4" />
                      ) : (
                        <PauseCircle className="w-4 h-4" />
                      )}
                      <span>{plan.direction}</span>
                    </span>
                    <button
                      onClick={() => { void copyTradePlan(); }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-700 bg-[#0D1320] hover:bg-slate-800 text-[11px] text-slate-200 font-medium"
                    >
                      {copiedPlan ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                      {copiedPlan ? 'Copied' : 'Copy Plan'}
                    </button>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="font-mono tabular-nums text-2xl font-semibold text-slate-100">
                    {plan.confidence}%
                  </div>
                  <div className="text-[11px] text-slate-400">Confidence</div>
                </div>
              </div>

              <div className="p-4 space-y-3 text-xs">
                <div className="divide-y divide-slate-800/80 border border-slate-800 rounded-lg bg-[#0D1320]">
                  {[
                    { label: 'Entry Zone', val: plan.entry, col: 'text-slate-100' },
                    { label: 'Stop Loss', val: plan.stopLoss, col: 'text-rose-400' },
                    { label: 'TP1 Target', val: plan.tp1, col: 'text-emerald-300' },
                    { label: 'TP2 Target (Min 1:2)', val: plan.tp2, col: 'text-emerald-400' },
                    { label: 'TP3 Runner', val: plan.tp3, col: 'text-emerald-500' },
                    { label: 'Risk : Reward', val: plan.riskReward, col: 'text-sky-300' },
                    { label: 'Invalidation Zone', val: plan.invalidationZone, col: 'text-amber-300' },
                  ].map((r) => (
                    <div key={r.label} className="flex items-center justify-between gap-3 px-3 py-2">
                      <span className="text-slate-400 shrink-0">{r.label}</span>
                      <span className={`font-mono font-semibold text-right ${r.col}`}>{r.val}</span>
                    </div>
                  ))}
                </div>

                <div className="rounded-lg border border-blue-500/30 bg-blue-500/10 px-3 py-2 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-blue-200 font-medium">
                    <Clock className="w-3.5 h-3.5" />
                    Suggested Binary / Expiry
                  </span>
                  <span className="font-mono font-semibold text-blue-100">{plan.suggestedExpiry}</span>
                </div>

                {Array.isArray(plan.smcZones) && plan.smcZones.length > 0 && (
                  <div>
                    <div className="text-[11px] font-semibold text-slate-300 mb-1">Visible SMC Zones</div>
                    <div className="flex flex-wrap gap-1.5">
                      {plan.smcZones.map((z, idx) => (
                        <span key={idx} className="px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-[11px] text-slate-200">
                          {z}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {Array.isArray(plan.visiblePatterns) && plan.visiblePatterns.length > 0 && (
                  <div>
                    <div className="text-[11px] font-semibold text-slate-300 mb-1">Patterns &amp; Rejections</div>
                    <ul className="list-disc list-inside text-slate-300 space-y-0.5">
                      {plan.visiblePatterns.map((p, idx) => (
                        <li key={idx}>{p}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <p className="pt-2 border-t border-slate-800 text-slate-300 leading-relaxed">
                  {plan.breakdown}
                </p>

                <div className="flex items-center gap-1.5 text-[10px] text-emerald-400/90 pt-1">
                  <CheckCircle2 className="w-3 h-3 shrink-0" />
                  <span>Saved to Recent Scans · Include the right-hand price axis for exact Entry/SL/TP levels.</span>
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-800 bg-[#111827] p-6 text-xs text-slate-400 space-y-2.5">
              <div className="text-sm font-semibold text-slate-200">Tips for Best Screenshot Accuracy</div>
              <ul className="list-disc list-inside space-y-1.5 text-slate-300">
                <li>Keep the <strong>right-hand price axis</strong> clearly visible</li>
                <li>Include the <strong>pair name &amp; timeframe</strong> at the top of the chart</li>
                <li>Zoom out enough to show <strong>40–100 candles</strong> and recent swing highs/lows</li>
                <li>Works with <strong>TradingView, MT4/MT5, Exnova, Olymp Trade, Pocket Option &amp; OTC</strong></li>
                <li>Enforces strict <strong>WAIT</strong> when confidence is below {minConfidence}% or blurry</li>
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
