import React, { useMemo, useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import type { Timeframe } from '../types/trading';

// All tickers verified against TradingView's live symbol_search/v3 API.
const TV_SYMBOL_MAP: Record<string, string> = {
  'EUR/USD': 'OANDA:EURUSD',
  'GBP/USD': 'OANDA:GBPUSD',
  'USD/JPY': 'OANDA:USDJPY',
  'GBP/JPY': 'OANDA:GBPJPY',
  'AUD/USD': 'OANDA:AUDUSD',
  'USD/CAD': 'OANDA:USDCAD',
  'EUR/GBP': 'OANDA:EURGBP',
  'NZD/USD': 'OANDA:NZDUSD',
  'XAU/USD': 'OANDA:XAUUSD',
  'XAG/USD': 'OANDA:XAGUSD',
  NAS100: 'CAPITALCOM:NAS100',
  US30: 'CAPITALCOM:US30',
  SPX500: 'CAPITALCOM:SPX500',
  GER40: 'CAPITALCOM:GER40',
  'BTC/USD': 'BINANCE:BTCUSDT',
  'ETH/USD': 'BINANCE:ETHUSDT',
  'SOL/USD': 'BINANCE:SOLUSDT',
  NVDA: 'NASDAQ:NVDA',
  AAPL: 'NASDAQ:AAPL',
  TSLA: 'NASDAQ:TSLA',
  MSFT: 'NASDAQ:MSFT',
};

const TV_INTERVAL_MAP: Record<Timeframe, string> = {
  '1s': '1',
  '5s': '1',
  '15s': '1',
  '1m': '1',
  '5m': '5',
  '15m': '15',
  '30m': '30',
  '1H': '60',
  '4H': '240',
  '1D': 'D',
  '1W': 'W',
};

interface TradingViewWidgetProps {
  symbol: string;
  timeframe: Timeframe;
  height?: number;
  compact?: boolean;
}

export const TradingViewWidget: React.FC<TradingViewWidgetProps> = ({
  symbol,
  timeframe,
  height = 460,
  compact = false,
}) => {
  const [reloadNonce, setReloadNonce] = useState(0);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  const tvSymbol = TV_SYMBOL_MAP[symbol] ?? symbol.replace('/', '');
  const tvInterval = TV_INTERVAL_MAP[timeframe] ?? '15';

  // TradingView's official Advanced Real-Time Chart iframe endpoint (avoids injecting
  // external script tags that throw contentWindow listener errors during React unmount).
  const iframeSrc = useMemo(() => {
    const host = typeof window !== 'undefined' ? window.location.hostname : 'aegisquant.app';
    const pageUri = typeof window !== 'undefined' ? window.location.href : '';
    const config = {
      autosize: true,
      symbol: tvSymbol,
      interval: tvInterval,
      timezone: 'Etc/UTC',
      theme: 'dark',
      style: '1',
      locale: 'en',
      backgroundColor: 'rgba(19, 23, 34, 1)',
      gridColor: 'rgba(42, 46, 57, 0.5)',
      allow_symbol_change: true,
      hide_side_toolbar: compact,
      hide_top_toolbar: false,
      hide_legend: false,
      save_image: false,
      withdateranges: !compact,
      details: false,
      calendar: false,
      enable_publishing: false,
      support_host: 'https://www.tradingview.com',
      utm_source: host,
      utm_medium: 'widget',
      utm_campaign: 'advanced-chart',
      'page-uri': pageUri,
      frameElementId: `tv_chart_${tvSymbol.replace(/[^a-zA-Z0-9]/g, '_')}_${tvInterval}_${reloadNonce}`,
    };
    return `https://www.tradingview-widget.com/embed-widget/advanced-chart/?locale=en#${encodeURIComponent(
      JSON.stringify(config)
    )}`;
  }, [tvSymbol, tvInterval, compact, reloadNonce]);

  const loading = loadedSrc !== iframeSrc && failedSrc !== iframeSrc;
  const failed = failedSrc === iframeSrc;

  return (
    <div className="relative w-full bg-[#131722]" style={{ height: `${height}px` }}>
      {!failed && (
        <iframe
          key={iframeSrc}
          src={iframeSrc}
          title={`TradingView Live Chart — ${tvSymbol} (${timeframe})`}
          className="block w-full h-full border-0"
          allow="fullscreen; clipboard-write"
          allowFullScreen
          referrerPolicy="origin-when-cross-origin"
          loading="eager"
          onLoad={() => setLoadedSrc(iframeSrc)}
          onError={() => setFailedSrc(iframeSrc)}
        />
      )}

      {loading && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#131722]/75 text-xs text-[#9db2bd] gap-2">
          <Loader2 className="w-4 h-4 animate-spin text-[#2962ff]" />
          <span>Loading TradingView live chart ({tvSymbol})…</span>
        </div>
      )}

      {failed && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#131722] px-4 text-center">
          <p className="text-xs text-slate-300">
            TradingView chart could not load right now. Switch to <strong>AI Overlay</strong> for live Twelve Data candles or retry.
          </p>
          <button
            type="button"
            onClick={() => setReloadNonce((n) => n + 1)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#2962ff] hover:bg-[#1e53e5] text-white text-xs font-semibold"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Reload TradingView
          </button>
        </div>
      )}
    </div>
  );
};
