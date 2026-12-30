import React from 'react';
import { AlertTriangle, RefreshCw, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  isChunkError: boolean;
  autoReloading: boolean;
}

const RELOAD_GUARD_KEY = 'aegisquant_auto_reload_ts';
const RELOAD_COOLDOWN_MS = 30_000;

export function isChunkLoadError(err: unknown): boolean {
  const text = err instanceof Error ? `${err.name} ${err.message}` : String(err ?? '');
  return /ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module|Importing a module script failed/i.test(
    text
  );
}

export async function clearCachesAndReload(): Promise<void> {
  try {
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.update().catch(() => undefined)));
    }
  } catch {
    // ignore cache cleanup failures
  }
  window.location.reload();
}

export function trySingleAutoReload(): boolean {
  try {
    const lastTs = Number(sessionStorage.getItem(RELOAD_GUARD_KEY) || '0');
    if (Date.now() - lastTs < RELOAD_COOLDOWN_MS) {
      return false;
    }
    sessionStorage.setItem(RELOAD_GUARD_KEY, String(Date.now()));
  } catch {
    return false;
  }
  void clearCachesAndReload();
  return true;
}

function formatReadableError(error: Error): string {
  const raw = error.message || 'An unexpected error occurred.';
  if (raw.startsWith('{') && raw.includes('"operationType"')) {
    try {
      const parsed = JSON.parse(raw) as { error?: string; operationType?: string; path?: string };
      return `Cloud sync error (${parsed.operationType || 'request'} on ${parsed.path || 'data'}): ${parsed.error || 'Permission or network issue.'}`;
    } catch {
      return raw.slice(0, 260);
    }
  }
  return raw.slice(0, 260);
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      message: '',
      isChunkError: false,
      autoReloading: false,
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const chunk = isChunkLoadError(error);
    return {
      hasError: true,
      message: formatReadableError(error),
      isChunkError: chunk,
      autoReloading: false,
    };
  }

  componentDidCatch(error: Error): void {
    console.error('AegisQuant ErrorBoundary caught:', error);
    if (isChunkLoadError(error) && trySingleAutoReload()) {
      this.setState({ autoReloading: true });
    }
  }

  private handleReset = (): void => {
    this.setState({
      hasError: false,
      message: '',
      isChunkError: false,
      autoReloading: false,
    });
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl border border-slate-800 bg-[#111827] p-6 space-y-4 shadow-2xl">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-300 shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base font-display font-semibold text-slate-100">
                {this.state.autoReloading
                  ? 'Updating to latest version…'
                  : 'Unexpected screen error'}
              </h1>
              <p className="mt-1 text-xs text-slate-400 break-words">
                {this.state.isChunkError
                  ? 'A newer app build was detected. Reloading automatically to fetch fresh files.'
                  : this.state.message}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5 pt-2">
            <button
              type="button"
              onClick={this.handleReset}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Try Again
            </button>
            <button
              type="button"
              onClick={() => void clearCachesAndReload()}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-200 text-xs font-semibold"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Reload Latest App
            </button>
          </div>
          <div className="text-[10px] text-slate-500 text-center">
            AegisQuant Trader · designed by MINGO WALKER
          </div>
        </div>
      </div>
    );
  }
}
