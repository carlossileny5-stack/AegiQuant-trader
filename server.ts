import 'dotenv/config';
import express, { Request, Response } from 'express';
import path from 'path';
import dns from 'dns/promises';
import net from 'net';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import {
  computeEnsembleConsensus,
  computeMarketRegimeMetrics,
  runQuantChartEnsemble,
  runQuantNewsEnsemble,
  type CandleSnapshot,
  type EngineDirection,
  type EngineVote,
} from './src/server/quantEnsemble.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production' || path.basename(__filename) === 'server.js';

// Shared Gemini client (server-only)
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const app = express();
app.use(express.json({ limit: '8mb' }));

// Simple in-memory cache for public market quotes to prevent hammering upstream APIs
let quotesCache: { timestamp: number; data: Record<string, { price: number; source: 'live' | 'reference'; change24h?: number }> } | null = null;
const CACHE_TTL_MS = 30_000;

async function fetchWithTimeout(url: string, timeoutMs = 4500): Promise<globalThis.Response> {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(id);
  }
}

function isGoldMarketClosedUtc(now = new Date()): boolean {
  const day = now.getUTCDay();
  const mins = now.getUTCHours() * 60 + now.getUTCMinutes();
  const m = now.getUTCMonth();
  const d = now.getUTCDate();
  const isGoldHoliday = (m === 11 && d === 25) || (m === 0 && d === 1);
  const isGoldWeekend = (day === 5 && mins >= 22 * 60) || day === 6 || (day === 0 && mins < 22 * 60);
  return isGoldHoliday || isGoldWeekend;
}

const BINANCE_CANDLE_SYMBOL_MAP: Record<string, string> = {
  'BTC/USD': 'BTCUSDT',
  'ETH/USD': 'ETHUSDT',
  'SOL/USD': 'SOLUSDT',
  'XAU/USD': 'PAXGUSDT',
};

const BINANCE_INTERVAL_MAP: Record<string, string> = {
  '1s': '1m',
  '5s': '1m',
  '15s': '1m',
  '1m': '1m',
  '5m': '5m',
  '15m': '15m',
  '30m': '30m',
  '1H': '1h',
  '4H': '4h',
  '1D': '1d',
  '1W': '1w',
};

interface CandleBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

const TWELVE_DATA_SYMBOL_MAP: Record<string, string> = {
  'XAU/USD': 'XAU/USD',
  'XAG/USD': 'XAG/USD',
  'EUR/USD': 'EUR/USD',
  'GBP/USD': 'GBP/USD',
  'USD/JPY': 'USD/JPY',
  'AUD/USD': 'AUD/USD',
  'USD/CAD': 'USD/CAD',
  'NZD/USD': 'NZD/USD',
  'GBP/JPY': 'GBP/JPY',
  'EUR/GBP': 'EUR/GBP',
  'NAS100': 'NDX',
  'US30': 'DJI',
  'SPX500': 'SPX',
  'BTC/USD': 'BTC/USD',
  'ETH/USD': 'ETH/USD',
  'SOL/USD': 'SOL/USD',
  'NVDA': 'NVDA',
  'AAPL': 'AAPL',
  'TSLA': 'TSLA',
  'MSFT': 'MSFT',
};

const TWELVE_DATA_INTERVAL_MAP: Record<string, string> = {
  '1s': '1min',
  '5s': '1min',
  '15s': '1min',
  '1m': '1min',
  '5m': '5min',
  '15m': '15min',
  '30m': '30min',
  '1H': '1h',
  '4H': '4h',
  '1D': '1day',
  '1W': '1week',
};

const YAHOO_SYMBOL_MAP: Record<string, string> = {
  'EUR/USD': 'EURUSD=X',
  'GBP/USD': 'GBPUSD=X',
  'USD/JPY': 'USDJPY=X',
  'GBP/JPY': 'GBPJPY=X',
  'AUD/USD': 'AUDUSD=X',
  'USD/CAD': 'USDCAD=X',
  'EUR/GBP': 'EURGBP=X',
  'NZD/USD': 'NZDUSD=X',
  'XAU/USD': 'GC=F',
  'XAG/USD': 'SI=F',
  'NAS100': '^NDX',
  'US30': '^DJI',
  'SPX500': '^GSPC',
  'GER40': '^GDAXI',
  'BTC/USD': 'BTC-USD',
  'ETH/USD': 'ETH-USD',
  'SOL/USD': 'SOL-USD',
  'NVDA': 'NVDA',
  'AAPL': 'AAPL',
  'TSLA': 'TSLA',
  'MSFT': 'MSFT',
};

const YAHOO_TF_MAP: Record<string, { interval: string; range: string; aggregate4h?: boolean }> = {
  '1s': { interval: '1m', range: '1d' },
  '5s': { interval: '1m', range: '1d' },
  '15s': { interval: '1m', range: '1d' },
  '1m': { interval: '1m', range: '1d' },
  '5m': { interval: '5m', range: '5d' },
  '15m': { interval: '15m', range: '1mo' },
  '30m': { interval: '30m', range: '1mo' },
  '1H': { interval: '60m', range: '3mo' },
  '4H': { interval: '60m', range: '6mo', aggregate4h: true },
  '1D': { interval: '1d', range: '2y' },
  '1W': { interval: '1wk', range: '5y' },
};

function aggregateBars(bars: CandleBar[], groupSize: number): CandleBar[] {
  if (groupSize <= 1) return bars;
  const out: CandleBar[] = [];
  for (let i = 0; i < bars.length; i += groupSize) {
    const slice = bars.slice(i, i + groupSize);
    if (slice.length === 0) continue;
    out.push({
      time: slice[0].time,
      open: slice[0].open,
      high: Math.max(...slice.map((b) => b.high)),
      low: Math.min(...slice.map((b) => b.low)),
      close: slice[slice.length - 1].close,
      volume: slice.reduce((s, b) => s + b.volume, 0),
    });
  }
  return out;
}

async function fetchYahooCandles(symbol: string, timeframe: string, limit: number): Promise<CandleBar[] | null> {
  const ySym = YAHOO_SYMBOL_MAP[symbol];
  const cfg = YAHOO_TF_MAP[timeframe];
  if (!ySym || !cfg) return null;
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ySym)}?interval=${cfg.interval}&range=${cfg.range}`;
    const res = await fetchWithTimeout(url, 6000);
    // Retry with Mozilla UA if Yahoo rate-checks default UA
    const finalRes = res.ok
      ? res
      : await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(6000) });
    if (!finalRes.ok) return null;
    const json = (await finalRes.json()) as {
      chart?: {
        result?: Array<{
          timestamp?: number[];
          indicators?: {
            quote?: Array<{
              open?: Array<number | null>;
              high?: Array<number | null>;
              low?: Array<number | null>;
              close?: Array<number | null>;
              volume?: Array<number | null>;
            }>;
          };
        }>;
      };
    };
    const result = json.chart?.result?.[0];
    const ts = result?.timestamp;
    const q = result?.indicators?.quote?.[0];
    if (!Array.isArray(ts) || !q || !Array.isArray(q.close)) return null;
    const bars: CandleBar[] = [];
    for (let i = 0; i < ts.length; i++) {
      const open = q.open?.[i];
      const high = q.high?.[i];
      const low = q.low?.[i];
      const close = q.close?.[i];
      const volume = q.volume?.[i] ?? 0;
      if (
        typeof ts[i] !== 'number' ||
        typeof open !== 'number' ||
        typeof high !== 'number' ||
        typeof low !== 'number' ||
        typeof close !== 'number' ||
        !Number.isFinite(close) ||
        close <= 0
      ) {
        continue;
      }
      bars.push({
        time: ts[i] * 1000,
        open,
        high,
        low,
        close,
        volume: Number.isFinite(volume) && volume >= 0 ? volume : 0,
      });
    }
    const shaped = cfg.aggregate4h ? aggregateBars(bars, 4) : bars;
    if (shaped.length < 15) return null;
    return shaped.slice(-limit);
  } catch {
    return null;
  }
}

async function fetchYahooQuote(symbol: string): Promise<{ price: number; change24h?: number } | null> {
  const ySym = YAHOO_SYMBOL_MAP[symbol];
  if (!ySym) return null;
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ySym)}?interval=1d&range=5d`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      chart?: {
        result?: Array<{
          meta?: {
            regularMarketPrice?: number;
            chartPreviousClose?: number;
            previousClose?: number;
          };
        }>;
      };
    };
    const meta = json.chart?.result?.[0]?.meta;
    const price = meta?.regularMarketPrice;
    if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) return null;
    const prev = meta?.previousClose ?? meta?.chartPreviousClose;
    const change24h =
      typeof prev === 'number' && prev > 0 ? Number((((price - prev) / prev) * 100).toFixed(2)) : undefined;
    return { price, change24h };
  } catch {
    return null;
  }
}

const candlesCache = new Map<string, { timestamp: number; source: 'live_twelvedata' | 'live_yahoo' | 'live_binance'; data: CandleBar[] }>();
const CANDLES_CACHE_TTL_MS = 15_000;
const mtfCache = new Map<string, { timestamp: number; readings: Array<{ timeframe: string; bias: EngineDirection; strength: number; summary: string; source: string }> }>();
const MTF_CACHE_TTL_MS = 60_000;
let calendarCache: { timestamp: number; source: string; events: Array<Record<string, unknown>> } | null = null;
let calendarBackoffUntil = 0;
const CALENDAR_CACHE_TTL_MS = 2 * 60_000;

// Server capability status (never returns raw API keys to the browser)
app.get('/api/market/status', (_req: Request, res: Response) => {
  res.json({
    twelveDataConfigured: Boolean(process.env.TWELVE_DATA_API_KEY?.trim()),
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    openaiConfigured: Boolean(process.env.OPENAI_API_KEY?.trim()),
    anthropicConfigured: Boolean(process.env.ANTHROPIC_API_KEY?.trim()),
    deepseekConfigured: Boolean(process.env.DEEPSEEK_API_KEY?.trim()),
    qwenConfigured: Boolean(process.env.QWEN_API_KEY?.trim()),
    xaiConfigured: Boolean(process.env.XAI_API_KEY?.trim()),
    hfConfigured: Boolean(process.env.HF_TOKEN?.trim()),
    resendConfigured: Boolean(process.env.RESEND_API_KEY?.trim()),
  });
});

// Fetch live public quotes (allowlisted external hosts only)
app.get('/api/market/quotes', async (_req: Request, res: Response) => {
  if (quotesCache && Date.now() - quotesCache.timestamp < CACHE_TTL_MS) {
    res.json({ cached: true, updatedAt: quotesCache.timestamp, quotes: quotesCache.data });
    return;
  }

  const quotes: Record<string, { price: number; source: 'live' | 'reference'; change24h?: number }> = {};

  const tasks: Promise<void>[] = [];

  // 1. Live FX spot rates from Frankfurter (ECB reference)
  tasks.push(
    (async () => {
      try {
        const fxRes = await fetchWithTimeout('https://api.frankfurter.app/latest?from=USD&to=EUR,GBP,JPY,AUD,CAD,NZD');
        if (!fxRes.ok) return;
        const json = (await fxRes.json()) as { rates?: Record<string, number> };
        const r = json.rates;
        if (!r) return;
        if (r.EUR) quotes['EUR/USD'] = { price: Number((1 / r.EUR).toFixed(5)), source: 'live' };
        if (r.GBP) quotes['GBP/USD'] = { price: Number((1 / r.GBP).toFixed(5)), source: 'live' };
        if (r.JPY) quotes['USD/JPY'] = { price: Number(r.JPY.toFixed(3)), source: 'live' };
        if (r.AUD) quotes['AUD/USD'] = { price: Number((1 / r.AUD).toFixed(5)), source: 'live' };
        if (r.CAD) quotes['USD/CAD'] = { price: Number(r.CAD.toFixed(5)), source: 'live' };
        if (r.NZD) quotes['NZD/USD'] = { price: Number((1 / r.NZD).toFixed(5)), source: 'live' };
        if (r.GBP && r.JPY) quotes['GBP/JPY'] = { price: Number((r.JPY / r.GBP).toFixed(3)), source: 'live' };
        if (r.EUR && r.GBP) quotes['EUR/GBP'] = { price: Number((r.GBP / r.EUR).toFixed(5)), source: 'live' };
      } catch {
        // Upstream unavailable; client keeps calibrated reference feeds
      }
    })()
  );

  // 2. Live Crypto tickers from Binance public API
  tasks.push(
    (async () => {
      try {
        const cryptoRes = await fetchWithTimeout(
          'https://api.binance.com/api/v3/ticker/24hr?symbols=%5B%22BTCUSDT%22,%22ETHUSDT%22,%22SOLUSDT%22,%22PAXGUSDT%22%5D'
        );
        if (!cryptoRes.ok) return;
        const arr = (await cryptoRes.json()) as Array<{ symbol: string; lastPrice: string; priceChangePercent: string }>;
        if (!Array.isArray(arr)) return;
        for (const item of arr) {
          const price = Number(item.lastPrice);
          const change24h = Number(item.priceChangePercent);
          if (!Number.isFinite(price) || price <= 0) continue;
          if (item.symbol === 'BTCUSDT') quotes['BTC/USD'] = { price: Number(price.toFixed(2)), source: 'live', change24h };
          if (item.symbol === 'ETHUSDT') quotes['ETH/USD'] = { price: Number(price.toFixed(2)), source: 'live', change24h };
          if (item.symbol === 'SOLUSDT') quotes['SOL/USD'] = { price: Number(price.toFixed(2)), source: 'live', change24h };
          if (item.symbol === 'PAXGUSDT' && !isGoldMarketClosedUtc()) {
            quotes['XAU/USD'] = { price: Number(price.toFixed(2)), source: 'live', change24h };
          }
        }
      } catch {
        // Upstream unavailable; client keeps calibrated reference feeds
      }
    })()
  );

  // 3. Live Yahoo Finance spot quotes for Metals, Indices & Stocks
  const yahooQuoteSymbols = ['XAU/USD', 'XAG/USD', 'NAS100', 'US30', 'SPX500', 'GER40', 'NVDA', 'AAPL', 'TSLA', 'MSFT'];
  for (const sym of yahooQuoteSymbols) {
    tasks.push(
      (async () => {
        if (sym === 'XAU/USD' && isGoldMarketClosedUtc()) return;
        const yq = await fetchYahooQuote(sym);
        if (!yq) return;
        const decimals = sym === 'XAG/USD' ? 3 : sym === 'NAS100' || sym === 'US30' || sym === 'SPX500' || sym === 'GER40' ? 1 : 2;
        quotes[sym] = { price: Number(yq.price.toFixed(decimals)), source: 'live', change24h: yq.change24h };
      })()
    );
  }

  await Promise.allSettled(tasks);

  quotesCache = { timestamp: Date.now(), data: quotes };
  res.json({ cached: false, updatedAt: quotesCache.timestamp, quotes });
});

// Live OHLC candles from Twelve Data (when server env key is configured) or Binance public klines
app.get('/api/market/candles', async (req: Request, res: Response) => {
  const symbol = typeof req.query.symbol === 'string' ? req.query.symbol.trim() : '';
  const timeframe = typeof req.query.timeframe === 'string' ? req.query.timeframe.trim() : '15m';
  const rawLimit = Number(req.query.limit);
  const limit = Number.isFinite(rawLimit) ? Math.max(30, Math.min(500, Math.floor(rawLimit))) : 160;

  const twelveKey = process.env.TWELVE_DATA_API_KEY?.trim();
  const tdSym = TWELVE_DATA_SYMBOL_MAP[symbol];
  const tdInterval = TWELVE_DATA_INTERVAL_MAP[timeframe];

  // 1. Try Twelve Data first when server-side key is configured
  if (twelveKey && tdSym && tdInterval && !(symbol === 'XAU/USD' && isGoldMarketClosedUtc())) {
    const tdCacheKey = `td_${tdSym}_${tdInterval}_${limit}`;
    const tdCached = candlesCache.get(tdCacheKey);
    if (tdCached && Date.now() - tdCached.timestamp < CANDLES_CACHE_TTL_MS) {
      res.json({
        symbol,
        timeframe,
        source: tdCached.source,
        cached: true,
        updatedAt: tdCached.timestamp,
        candles: tdCached.data,
      });
      return;
    }

    try {
      const tdUrl =
        `https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(tdSym)}` +
        `&interval=${encodeURIComponent(tdInterval)}&outputsize=${limit}&apikey=${encodeURIComponent(twelveKey)}`;
      const tdRes = await fetchWithTimeout(tdUrl, 6000);
      if (tdRes.ok) {
        const tdJson = (await tdRes.json()) as {
          status?: string;
          values?: Array<{ datetime: string; open: string; high: string; low: string; close: string; volume?: string }>;
        };
        if (tdJson.status !== 'error' && Array.isArray(tdJson.values) && tdJson.values.length >= 20) {
          const bars: CandleBar[] = [];
          for (const v of tdJson.values) {
            const parsedTime = Date.parse(v.datetime.includes('T') ? v.datetime : `${v.datetime.replace(' ', 'T')}Z`);
            const open = Number(v.open);
            const high = Number(v.high);
            const low = Number(v.low);
            const close = Number(v.close);
            const volume = Number(v.volume ?? 0);
            if (
              !Number.isFinite(parsedTime) ||
              !Number.isFinite(open) ||
              !Number.isFinite(high) ||
              !Number.isFinite(low) ||
              !Number.isFinite(close) ||
              close <= 0
            ) {
              continue;
            }
            bars.push({
              time: parsedTime,
              open,
              high,
              low,
              close,
              volume: Number.isFinite(volume) && volume >= 0 ? volume : 0,
            });
          }
          bars.sort((a, b) => a.time - b.time);
          if (bars.length >= 20) {
            const now = Date.now();
            candlesCache.set(tdCacheKey, { timestamp: now, source: 'live_twelvedata', data: bars });
            res.json({ symbol, timeframe, source: 'live_twelvedata', cached: false, updatedAt: now, candles: bars });
            return;
          }
        }
      }
    } catch {
      // Fall through cleanly to Binance public klines if available
    }
  }

  // 2. Try Yahoo Finance real OHLC candles for ALL 21 symbols (Forex, Gold, Silver, Indices, Crypto, Stocks)
  const yCacheKey = `yh_${symbol}_${timeframe}_${limit}`;
  const yCached = candlesCache.get(yCacheKey);
  if (yCached && Date.now() - yCached.timestamp < CANDLES_CACHE_TTL_MS) {
    res.json({ symbol, timeframe, source: yCached.source, cached: true, updatedAt: yCached.timestamp, candles: yCached.data });
    return;
  }

  const yahooBars = await fetchYahooCandles(symbol, timeframe, limit);
  if (yahooBars && yahooBars.length >= 20) {
    const now = Date.now();
    candlesCache.set(yCacheKey, { timestamp: now, source: 'live_yahoo', data: yahooBars });
    res.json({ symbol, timeframe, source: 'live_yahoo', cached: false, updatedAt: now, candles: yahooBars });
    return;
  }

  // 3. Fallback to Binance public klines for Crypto & PAXG gold proxy
  const binanceSym = BINANCE_CANDLE_SYMBOL_MAP[symbol];
  const interval = BINANCE_INTERVAL_MAP[timeframe];

  if (!binanceSym || !interval || (symbol === 'XAU/USD' && isGoldMarketClosedUtc())) {
    res.json({ symbol, timeframe, source: 'unavailable', candles: [] });
    return;
  }

  const cacheKey = `bn_${binanceSym}_${interval}_${limit}`;
  const cached = candlesCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CANDLES_CACHE_TTL_MS) {
    res.json({ symbol, timeframe, source: cached.source, cached: true, updatedAt: cached.timestamp, candles: cached.data });
    return;
  }

  try {
    const url = `https://api.binance.com/api/v3/klines?symbol=${encodeURIComponent(binanceSym)}&interval=${encodeURIComponent(interval)}&limit=${limit}`;
    const klineRes = await fetchWithTimeout(url, 4500);
    if (!klineRes.ok) {
      res.json({ symbol, timeframe, source: 'unavailable', candles: [] });
      return;
    }
    const raw = (await klineRes.json()) as unknown[];
    if (!Array.isArray(raw) || raw.length === 0) {
      res.json({ symbol, timeframe, source: 'unavailable', candles: [] });
      return;
    }

    const candles: CandleBar[] = [];
    for (const row of raw) {
      if (!Array.isArray(row) || row.length < 6) continue;
      const time = Number(row[0]);
      const open = Number(row[1]);
      const high = Number(row[2]);
      const low = Number(row[3]);
      const close = Number(row[4]);
      const volume = Number(row[5]);
      if (
        !Number.isFinite(time) ||
        !Number.isFinite(open) ||
        !Number.isFinite(high) ||
        !Number.isFinite(low) ||
        !Number.isFinite(close) ||
        close <= 0
      ) {
        continue;
      }
      candles.push({
        time,
        open,
        high,
        low,
        close,
        volume: Number.isFinite(volume) && volume >= 0 ? volume : 0,
      });
    }

    if (candles.length < 20) {
      res.json({ symbol, timeframe, source: 'unavailable', candles: [] });
      return;
    }

    const now = Date.now();
    candlesCache.set(cacheKey, { timestamp: now, source: 'live_binance', data: candles });
    res.json({ symbol, timeframe, source: 'live_binance', cached: false, updatedAt: now, candles });
  } catch {
    res.json({ symbol, timeframe, source: 'unavailable', candles: [] });
  }
});

// Deterministic fast EMA trend bias computed on REAL fetched candles for MTF Matrix
function calcEmaLast(values: number[], period: number): number {
  if (values.length === 0) return 0;
  const k = 2 / (period + 1);
  let ema = values[0];
  for (let i = 1; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
  }
  return ema;
}

function fastBiasFromBars(bars: CandleBar[]): { bias: EngineDirection; strength: number; summary: string } {
  const closes = bars.map((b) => b.close);
  const last = closes[closes.length - 1] ?? 0;
  const e9 = calcEmaLast(closes, 9);
  const e21 = calcEmaLast(closes, 21);
  const e50 = calcEmaLast(closes, Math.min(50, Math.max(10, closes.length - 2)));
  let bull = 0;
  let bear = 0;
  if (last > e9) bull++; else bear++;
  if (e9 > e21) bull++; else bear++;
  if (e21 > e50) bull++; else bear++;
  const pctMove = closes.length >= 10 ? ((last - closes[closes.length - 10]) / closes[closes.length - 10]) * 100 : 0;
  if (bull >= 3) return { bias: 'BUY', strength: Math.min(94, 72 + Math.round(Math.abs(pctMove) * 12)), summary: `EMA stack bullish (${pctMove >= 0 ? '+' : ''}${pctMove.toFixed(2)}% / 10 bars)` };
  if (bear >= 3) return { bias: 'SELL', strength: Math.min(94, 72 + Math.round(Math.abs(pctMove) * 12)), summary: `EMA stack bearish (${pctMove >= 0 ? '+' : ''}${pctMove.toFixed(2)}% / 10 bars)` };
  return { bias: 'NEUTRAL', strength: 52, summary: 'Mixed EMA alignment on real candles' };
}

// Real multi-timeframe bias readings fetched in parallel (zero fake candles)
app.get('/api/market/mtf', async (req: Request, res: Response) => {
  const symbol = typeof req.query.symbol === 'string' ? req.query.symbol.trim() : '';
  if (!symbol || !YAHOO_SYMBOL_MAP[symbol]) {
    res.status(400).json({ error: 'Unknown symbol.' });
    return;
  }
  const cached = mtfCache.get(symbol);
  if (cached && Date.now() - cached.timestamp < MTF_CACHE_TTL_MS) {
    res.json({ symbol, cached: true, updatedAt: cached.timestamp, readings: cached.readings });
    return;
  }

  const tfs = ['1W', '1D', '4H', '1H', '30m', '15m', '5m', '1m'];
  const readings = await Promise.all(
    tfs.map(async (tf) => {
      const bars = await fetchYahooCandles(symbol, tf, 90);
      if (!bars || bars.length < 15) return null;
      const b = fastBiasFromBars(bars);
      return { timeframe: tf, bias: b.bias, strength: b.strength, summary: b.summary, source: 'live_yahoo' };
    })
  );
  const valid = readings.filter((r): r is NonNullable<typeof r> => r !== null);
  const now = Date.now();
  if (valid.length > 0) {
    mtfCache.set(symbol, { timestamp: now, readings: valid });
  }
  res.json({ symbol, cached: false, updatedAt: now, readings: valid });
});

// Live economic calendar from Forex Factory public weekly JSON feed
const CURRENCY_SYMBOL_MAP: Record<string, string[]> = {
  USD: ['EUR/USD', 'GBP/USD', 'USD/JPY', 'USD/CAD', 'AUD/USD', 'NZD/USD', 'XAU/USD', 'XAG/USD', 'NAS100', 'US30', 'SPX500', 'BTC/USD'],
  EUR: ['EUR/USD', 'EUR/GBP', 'GER40'],
  GBP: ['GBP/USD', 'GBP/JPY', 'EUR/GBP'],
  JPY: ['USD/JPY', 'GBP/JPY'],
  AUD: ['AUD/USD', 'NZD/USD'],
  NZD: ['NZD/USD', 'AUD/USD'],
  CAD: ['USD/CAD'],
  CHF: ['EUR/USD', 'USD/JPY'],
};

function formatRelativeTime(minutesFromNow: number, isoDate: string): string {
  if (minutesFromNow < 0) {
    const abs = Math.abs(minutesFromNow);
    if (abs < 60) return `${abs}m ago`;
    const hrs = Math.round(abs / 60);
    if (hrs < 48) return `${hrs}h ago`;
    return new Date(isoDate).toLocaleDateString([], { month: 'short', day: 'numeric' });
  }
  if (minutesFromNow < 60) return `In ${minutesFromNow} min`;
  const hrs = Math.floor(minutesFromNow / 60);
  const mins = minutesFromNow % 60;
  if (hrs < 24) return mins > 0 ? `In ${hrs}h ${mins}m` : `In ${hrs}h`;
  return new Date(isoDate).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' });
}

function formatBiquoteValue(
  raw: number | null | undefined,
  unit?: string | null,
  multiplier?: string | null,
  digits?: number | null
): string {
  if (raw === null || raw === undefined || !Number.isFinite(Number(raw))) return '';
  const num = Number(raw);
  const clampedDigits =
    typeof digits === 'number' && Number.isFinite(digits)
      ? Math.max(0, Math.min(3, Math.round(digits)))
      : Number.isInteger(num)
        ? 0
        : 2;
  const formatted = Number(num.toFixed(clampedDigits)).toString();
  const mult = String(multiplier || '').toLowerCase();
  const multSuffix =
    mult === 'thousands'
      ? 'K'
      : mult === 'millions'
        ? 'M'
        : mult === 'billions'
          ? 'B'
          : mult === 'trillions'
            ? 'T'
            : '';
  const unitSuffix = String(unit || '').toLowerCase() === 'percent' ? '%' : '';
  return `${formatted}${multSuffix}${unitSuffix}`;
}

app.get('/api/market/calendar', async (_req: Request, res: Response) => {
  const nowMs = Date.now();
  if (calendarCache && nowMs - calendarCache.timestamp < CALENDAR_CACHE_TTL_MS) {
    res.json({
      cached: true,
      source: calendarCache.source,
      current_time_utc: new Date(nowMs).toISOString(),
      updatedAt: calendarCache.timestamp,
      events: calendarCache.events,
    });
    return;
  }
  if (nowMs < calendarBackoffUntil) {
    res.json({
      cached: Boolean(calendarCache),
      source: calendarCache ? `${calendarCache.source.replace('_live', '')}_cached` : 'rate_limited',
      current_time_utc: new Date(nowMs).toISOString(),
      updatedAt: calendarCache?.timestamp ?? nowMs,
      events: calendarCache?.events ?? [],
    });
    return;
  }

  // Primary: Biquote live economic calendar API (includes real Actual prints, Forecast, Previous, Revisions)
  try {
    const fromIso = new Date(nowMs - 4 * 86_400_000).toISOString().slice(0, 10);
    const toIso = new Date(nowMs + 7 * 86_400_000).toISOString().slice(0, 10);
    const bqUrl = `https://biquote.io/api/calendar?from=${fromIso}&to=${toIso}&countries=US,EU,DE,FR,IT,ES,GB,JP,AU,NZ,CA,CH&limit=500`;
    const bqRes = await fetch(bqUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
      signal: AbortSignal.timeout(7000),
    });

    if (bqRes.ok) {
      const bqRaw = (await bqRes.json()) as Array<{
        id?: string;
        eventId?: string;
        time?: string;
        countryCode?: string;
        currency?: string;
        name?: string;
        importance?: string;
        type?: string;
        unit?: string | null;
        multiplier?: string | null;
        digits?: number | null;
        actual?: number | null;
        forecast?: number | null;
        previous?: number | null;
        revisedPrevious?: number | null;
        sourceUrl?: string | null;
      }>;

      if (Array.isArray(bqRaw) && bqRaw.length > 0) {
        const seen = new Set<string>();
        const events = bqRaw
          .filter((e) => e && e.name && e.currency && e.time)
          .map((e, idx) => {
            const ts = Date.parse(e.time!);
            const minutesFromNow = Number.isFinite(ts) ? Math.round((ts - nowMs) / 60000) : 0;
            const secondsSinceRelease = Number.isFinite(ts) ? Math.round((nowMs - ts) / 1000) : null;
            const ccy = String(e.currency).toUpperCase();
            const isHoliday = String(e.type || '').toLowerCase() === 'holiday';
            const rawImp = String(e.importance || 'low').toLowerCase();
            const impact: 'High' | 'Medium' | 'Low' = isHoliday
              ? 'Low'
              : rawImp === 'high'
                ? 'High'
                : rawImp === 'medium'
                  ? 'Medium'
                  : 'Low';
            const actualStr = formatBiquoteValue(e.actual, e.unit, e.multiplier, e.digits);
            const forecastStr = formatBiquoteValue(e.forecast, e.unit, e.multiplier, e.digits);
            const previousStr = formatBiquoteValue(e.previous, e.unit, e.multiplier, e.digits);
            const revisedStr = formatBiquoteValue(e.revisedPrevious, e.unit, e.multiplier, e.digits);
            const hasMeaningfulRevision =
              e.previous !== null &&
              e.previous !== undefined &&
              e.revisedPrevious !== null &&
              e.revisedPrevious !== undefined &&
              Math.abs(Number(e.revisedPrevious) - Number(e.previous)) > 0.001;
            const baseTitle = cleanText(e.name, 100);
            const title =
              isHoliday && !baseTitle.toLowerCase().includes('holiday')
                ? `${baseTitle} (Bank Holiday)`
                : baseTitle;
            const released = minutesFromNow < 0 || Boolean(actualStr);
            const staleData = released && secondsSinceRelease !== null && secondsSinceRelease > 3600;
            return {
              id: cleanText(e.id || `bq-${ccy}-${idx}-${Number.isFinite(ts) ? ts : 0}`, 64),
              title,
              currency: ccy,
              impact,
              forecast: forecastStr || '—',
              previous: previousStr || '—',
              actual: actualStr || undefined,
              revisionNote: hasMeaningfulRevision && revisedStr ? `Revised from ${previousStr} to ${revisedStr}` : undefined,
              source: 'Biquote',
              sourceUrl: cleanText(e.sourceUrl, 240) || undefined,
              released,
              event_time_utc: Number.isFinite(ts) ? new Date(ts).toISOString() : undefined,
              seconds_since_release: secondsSinceRelease,
              stale_data: staleData,
              minutesFromNow,
              timeLabel: Number.isFinite(ts) ? formatRelativeTime(minutesFromNow, e.time!) : 'TBD',
              affectedSymbols: CURRENCY_SYMBOL_MAP[ccy] ?? [],
            };
          })
          .filter((evt) => {
            const dedupeKey = `${evt.currency}|${evt.title.toLowerCase()}|${evt.event_time_utc ?? ''}`;
            if (seen.has(dedupeKey)) return false;
            seen.add(dedupeKey);
            return true;
          })
          .sort((a, b) => a.minutesFromNow - b.minutesFromNow)
          .slice(0, 250);

        if (events.length > 0) {
          const now = Date.now();
          calendarCache = { timestamp: now, source: 'biquote_live', events };
          res.json({
            cached: false,
            source: 'biquote_live',
            current_time_utc: new Date(now).toISOString(),
            updatedAt: now,
            events,
          });
          return;
        }
      }
    }
  } catch {
    // Fall through cleanly to Forex Factory weekly JSON fallback
  }

  // Fallback: Forex Factory public weekly JSON feed (note: FF JSON omits Actual prints)
  try {
    const calRes = await fetch('https://nfs.faireconomy.media/ff_calendar_thisweek.json', {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(6000),
    });
    if (calRes.status === 429) {
      const retrySec = Number(calRes.headers.get('retry-after')) || 300;
      calendarBackoffUntil = Date.now() + Math.min(900, Math.max(60, retrySec)) * 1000;
      res.json({
        cached: Boolean(calendarCache),
        source: calendarCache ? `${calendarCache.source.replace('_live', '')}_cached` : 'rate_limited',
        current_time_utc: new Date(Date.now()).toISOString(),
        updatedAt: calendarCache?.timestamp ?? Date.now(),
        events: calendarCache?.events ?? [],
      });
      return;
    }
    if (!calRes.ok) {
      calendarBackoffUntil = Date.now() + 120_000;
      res.json({
        cached: Boolean(calendarCache),
        source: calendarCache ? `${calendarCache.source.replace('_live', '')}_cached` : 'unavailable',
        current_time_utc: new Date(Date.now()).toISOString(),
        updatedAt: calendarCache?.timestamp ?? Date.now(),
        events: calendarCache?.events ?? [],
      });
      return;
    }
    const raw = (await calRes.json()) as Array<{
      title?: string;
      country?: string;
      date?: string;
      impact?: string;
      forecast?: string;
      previous?: string;
      actual?: string;
    }>;
    if (!Array.isArray(raw)) {
      res.json({
        cached: Boolean(calendarCache),
        source: calendarCache ? `${calendarCache.source.replace('_live', '')}_cached` : 'unavailable',
        events: calendarCache?.events ?? [],
      });
      return;
    }

    const events = raw
      .filter((e) => e && e.title && e.country && e.date)
      .map((e, idx) => {
        const ts = Date.parse(e.date!);
        const minutesFromNow = Number.isFinite(ts) ? Math.round((ts - nowMs) / 60000) : 0;
        const secondsSinceRelease = Number.isFinite(ts) ? Math.round((nowMs - ts) / 1000) : null;
        const ccy = String(e.country).toUpperCase();
        const actualClean = cleanText(e.actual, 24);
        const released = minutesFromNow < 0 || Boolean(actualClean);
        const staleData = released && secondsSinceRelease !== null && secondsSinceRelease > 3600;
        const rawImpact = String(e.impact || 'Low');
        const impact: 'High' | 'Medium' | 'Low' =
          rawImpact === 'High' || rawImpact === 'Medium' ? rawImpact : 'Low';
        const baseTitle = cleanText(e.title, 100);
        const title =
          rawImpact === 'Holiday' && !baseTitle.toLowerCase().includes('holiday')
            ? `${baseTitle} (Bank Holiday)`
            : baseTitle;
        return {
          id: `ff-${ccy}-${idx}-${Number.isFinite(ts) ? ts : 0}`,
          title,
          currency: ccy,
          impact,
          forecast: cleanText(e.forecast, 24) || '—',
          previous: cleanText(e.previous, 24) || '—',
          actual: actualClean || undefined,
          released,
          event_time_utc: Number.isFinite(ts) ? new Date(ts).toISOString() : undefined,
          seconds_since_release: secondsSinceRelease,
          stale_data: staleData,
          minutesFromNow,
          timeLabel: Number.isFinite(ts) ? formatRelativeTime(minutesFromNow, e.date!) : 'TBD',
          affectedSymbols: CURRENCY_SYMBOL_MAP[ccy] ?? [],
        };
      })
      .sort((a, b) => a.minutesFromNow - b.minutesFromNow)
      .slice(0, 250);

    const now = Date.now();
    calendarCache = { timestamp: now, source: 'forexfactory_live', events };
    res.json({ cached: false, source: 'forexfactory_live', current_time_utc: new Date(now).toISOString(), updatedAt: now, events });
  } catch {
    res.json({ cached: false, source: 'unavailable', current_time_utc: new Date().toISOString(), events: [] });
  }
});

// Real-time trusted institutional financial news headlines (official central banks & major wires)
const TRUSTED_NEWS_FEEDS: Array<{ source: string; url: string; defaultCurrencies: string[] }> = [
  { source: 'Federal Reserve', url: 'https://www.federalreserve.gov/feeds/press_all.xml', defaultCurrencies: ['USD'] },
  { source: 'ECB', url: 'https://www.ecb.europa.eu/rss/press.html', defaultCurrencies: ['EUR'] },
  { source: 'Bank of England', url: 'https://www.bankofengland.co.uk/rss/news', defaultCurrencies: ['GBP'] },
  { source: 'BLS', url: 'https://www.bls.gov/feed/bls_latest.rss', defaultCurrencies: ['USD'] },
  { source: 'CNBC Markets', url: 'https://www.cnbc.com/id/20910258/device/rss/rss.html', defaultCurrencies: ['USD'] },
  { source: 'CNBC Finance', url: 'https://www.cnbc.com/id/10000664/device/rss/rss.html', defaultCurrencies: ['USD'] },
  { source: 'MarketWatch', url: 'https://feeds.content.dowjones.io/public/rss/mw_topstories', defaultCurrencies: ['USD'] },
  { source: 'Investing.com', url: 'https://www.investing.com/rss/news_1.rss', defaultCurrencies: ['USD', 'EUR'] },
];

const TRUSTED_SOURCES_LIST = TRUSTED_NEWS_FEEDS.map((f) => f.source).concat([
  'Reuters',
  'Bloomberg',
  'TradingEconomics',
  'FMP',
  'Forex Factory',
  'Biquote',
]);
const TRUSTED_SOURCE_SET = new Set(TRUSTED_SOURCES_LIST.map((s) => s.toLowerCase()));

let headlinesCache: { timestamp: number; headlines: Array<Record<string, unknown>> } | null = null;
const HEADLINES_CACHE_TTL_MS = 2 * 60_000;

function decodeXmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => {
      const code = Number(n);
      return Number.isFinite(code) && code > 0 && code < 65536 ? String.fromCharCode(code) : '';
    });
}

function stripHtmlTags(raw: string): string {
  return decodeXmlEntities(raw)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractXmlTag(block: string, tag: string): string {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const m = block.match(re);
  return m ? m[1].trim() : '';
}

function detectCurrenciesFromText(text: string, defaults: string[]): string[] {
  const lower = text.toLowerCase();
  const found = new Set<string>();
  if (/\b(fed|fomc|powell|cpi|nfp|payroll|ppi|pce|u\.s\.|us dollar|usd|treasury|bls|gdp)\b/.test(lower)) found.add('USD');
  if (/\b(ecb|lagarde|euro|eurozone|eur\/usd|eur)\b/.test(lower)) found.add('EUR');
  if (/\b(boe|bank of england|pound|sterling|uk cpi|uk gdp|gbp)\b/.test(lower)) found.add('GBP');
  if (/\b(boj|bank of japan|yen|jpy|tokyo)\b/.test(lower)) found.add('JPY');
  if (/\b(rba|australia|aussie|aud)\b/.test(lower)) found.add('AUD');
  if (/\b(boc|canada|loonie|cad)\b/.test(lower)) found.add('CAD');
  if (/\b(snb|swiss|franc|chf)\b/.test(lower)) found.add('CHF');
  if (/\b(rbnz|new zealand|kiwi|nzd)\b/.test(lower)) found.add('NZD');
  if (found.size === 0) defaults.forEach((d) => found.add(d));
  return Array.from(found);
}

function detectSymbolsFromText(text: string, currencies: string[]): string[] {
  const lower = text.toLowerCase();
  const syms = new Set<string>();
  if (/\b(gold|xau|bullion)\b/.test(lower)) syms.add('XAU/USD');
  if (/\b(silver|xag)\b/.test(lower)) syms.add('XAG/USD');
  if (/\b(nasdaq|nas100|tech stocks|ai stocks)\b/.test(lower)) syms.add('NAS100');
  if (/\b(dow|us30|wall street|s&p|spx|equities|stocks)\b/.test(lower)) {
    syms.add('US30');
    syms.add('SPX500');
  }
  if (/\b(bitcoin|btc|crypto|ethereum|eth)\b/.test(lower)) {
    syms.add('BTC/USD');
    syms.add('ETH/USD');
  }
  for (const ccy of currencies) {
    for (const s of (CURRENCY_SYMBOL_MAP[ccy] ?? []).slice(0, 3)) {
      syms.add(s);
    }
  }
  return Array.from(syms).slice(0, 6);
}

function parseRssItems(xml: string, source: string, defaultCurrencies: string[], nowMs: number) {
  const matches = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) ?? [];
  return matches
    .slice(0, 8)
    .map((itemXml, idx) => {
      const title = stripHtmlTags(extractXmlTag(itemXml, 'title')).slice(0, 180);
      if (!title) return null;
      const descRaw = extractXmlTag(itemXml, 'description');
      const summary = stripHtmlTags(descRaw).slice(0, 260);
      const rawLink = decodeXmlEntities(extractXmlTag(itemXml, 'link')).trim();
      const safeLink = /^https?:\/\//i.test(rawLink) ? rawLink.slice(0, 400) : '';
      const rawDate = decodeXmlEntities(extractXmlTag(itemXml, 'pubDate') || extractXmlTag(itemXml, 'dc:date')).trim();
      const ts = Date.parse(rawDate);
      const publishedMs = Number.isFinite(ts) ? ts : nowMs;
      const minutesAgo = Math.max(0, Math.round((nowMs - publishedMs) / 60000));
      const currencies = detectCurrenciesFromText(`${title} ${summary}`, defaultCurrencies);
      const affectedSymbols = detectSymbolsFromText(`${title} ${summary}`, currencies);
      return {
        id: `rss-${source.toLowerCase().replace(/[^a-z0-9]/g, '')}-${idx}-${publishedMs}`,
        title,
        summary,
        source,
        link: safeLink,
        published_utc: new Date(publishedMs).toISOString(),
        minutes_ago: minutesAgo,
        stale_data: minutesAgo > 60,
        trusted: true,
        currencies,
        affectedSymbols,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);
}

app.get('/api/market/news-headlines', async (req: Request, res: Response) => {
  const nowMs = Date.now();
  const force = req.query.force === '1';
  if (!force && headlinesCache && nowMs - headlinesCache.timestamp < HEADLINES_CACHE_TTL_MS) {
    res.json({
      cached: true,
      source: 'trusted_live_rss',
      trusted_sources: TRUSTED_SOURCES_LIST,
      current_time_utc: new Date(nowMs).toISOString(),
      updatedAt: headlinesCache.timestamp,
      headlines: headlinesCache.headlines,
    });
    return;
  }

  const results = await Promise.all(
    TRUSTED_NEWS_FEEDS.map(async (feed) => {
      try {
        const r = await fetch(feed.url, {
          headers: { 'User-Agent': 'Mozilla/5.0' },
          signal: AbortSignal.timeout(5500),
        });
        if (!r.ok) return [];
        const xml = await r.text();
        return parseRssItems(xml, feed.source, feed.defaultCurrencies, nowMs);
      } catch {
        return [];
      }
    })
  );

  const merged = results
    .flat()
    .sort((a, b) => Date.parse(b.published_utc) - Date.parse(a.published_utc))
    .slice(0, 40);

  if (merged.length > 0) {
    headlinesCache = { timestamp: nowMs, headlines: merged };
  }

  res.json({
    cached: false,
    source: merged.length > 0 ? 'trusted_live_rss' : headlinesCache ? 'trusted_cached_rss' : 'unavailable',
    trusted_sources: TRUSTED_SOURCES_LIST,
    current_time_utc: new Date(nowMs).toISOString(),
    updatedAt: nowMs,
    headlines: merged.length > 0 ? merged : headlinesCache?.headlines ?? [],
  });
});

// Helper to sanitize short strings passed into prompts
function cleanText(value: unknown, maxLen = 400): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, maxLen);
}

function parseVoteDirection(text: string): EngineDirection {
  if (/^(SELL|BEARISH|SHORT|HIGH RISK)/i.test(text)) return 'SELL';
  if (/^(BUY|BULLISH|LONG|LOW RISK)/i.test(text)) return 'BUY';
  return 'NEUTRAL';
}

function parseRatio(rrText: string): number {
  const m = rrText.match(/1\s*:\s*([0-9]+(?:\.[0-9]+)?)/);
  const val = m ? Number(m[1]) : 1.5;
  return Number.isFinite(val) && val > 0 ? val : 1.5;
}

interface OpenAiCompatSpec {
  id: string;
  engine: string;
  role: string;
  envKey: string;
  url: string;
  model: string;
}

async function runOpenAiCompatEngine(
  spec: OpenAiCompatSpec,
  systemPrompt: string,
  userPrompt: string
): Promise<EngineVote> {
  const apiKey = process.env[spec.envKey]?.trim();
  if (!apiKey) {
    return {
      id: spec.id,
      engine: spec.engine,
      group: 'llm',
      mode: 'not_configured',
      role: spec.role,
      status: 'not_configured',
      summary: `Add ${spec.envKey} in Settings > Secrets to activate live ${spec.engine} review.`,
    };
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const r = await fetch(spec.url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: spec.model,
        max_tokens: 220,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
      signal: ctrl.signal,
    });
    if (!r.ok) {
      let detail = '';
      try {
        const errJson = (await r.json()) as { error?: { message?: string } | string; message?: string };
        const rawMsg =
          typeof errJson?.error === 'string'
            ? errJson.error
            : errJson?.error?.message || errJson?.message || '';
        detail = cleanText(rawMsg, 90);
      } catch {
        // ignore non-JSON error body
      }
      return {
        id: spec.id,
        engine: spec.engine,
        group: 'llm',
        mode: 'error',
        role: spec.role,
        status: 'error',
        summary: detail
          ? `HTTP ${r.status} (${detail})`
          : `HTTP ${r.status} from ${spec.engine} API.`,
      };
    }
    const data = (await r.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const txt = cleanText(data.choices?.[0]?.message?.content ?? '', 240);
    const dir = parseVoteDirection(txt);
    return {
      id: spec.id,
      engine: spec.engine,
      group: 'llm',
      mode: 'live_api',
      role: spec.role,
      status: 'completed',
      verdict: dir === 'NEUTRAL' ? 'Wait / Mixed' : `${dir} View`,
      direction: dir,
      summary: txt || 'Review completed.',
    };
  } catch {
    return {
      id: spec.id,
      engine: spec.engine,
      group: 'llm',
      mode: 'error',
      role: spec.role,
      status: 'error',
      summary: `${spec.engine} request timed out or failed.`,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function runAnthropicEngine(systemPrompt: string, userPrompt: string): Promise<EngineVote> {
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  const model = cleanText(process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-6', 64) || 'claude-sonnet-5-6';
  if (!apiKey) {
    return {
      id: 'claude',
      engine: 'Claude',
      group: 'llm',
      mode: 'not_configured',
      role: 'Risk & Structure LLM',
      status: 'not_configured',
      summary: 'Add ANTHROPIC_API_KEY in Settings > Secrets to activate live Claude review.',
    };
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: 240,
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
      }),
      signal: ctrl.signal,
    });
    if (!r.ok) {
      let detail = '';
      try {
        const errJson = (await r.json()) as { error?: { message?: string }; message?: string };
        detail = cleanText(errJson?.error?.message || errJson?.message || '', 90);
      } catch {
        // ignore non-JSON error body
      }
      return {
        id: 'claude',
        engine: 'Claude',
        group: 'llm',
        mode: 'error',
        role: 'Risk & Structure LLM',
        status: 'error',
        summary: detail ? `HTTP ${r.status} (${detail})` : `HTTP ${r.status} from Anthropic API.`,
      };
    }
    const data = (await r.json()) as { content?: Array<{ text?: string }> };
    const txt = cleanText(data.content?.[0]?.text ?? '', 240);
    const dir = parseVoteDirection(txt);
    return {
      id: 'claude',
      engine: 'Claude',
      group: 'llm',
      mode: 'live_api',
      role: 'Risk & Structure LLM',
      status: 'completed',
      verdict: dir === 'NEUTRAL' ? 'Wait / Mixed' : `${dir} View`,
      direction: dir,
      summary: txt || 'Review completed.',
    };
  } catch {
    return {
      id: 'claude',
      engine: 'Claude',
      group: 'llm',
      mode: 'error',
      role: 'Risk & Structure LLM',
      status: 'error',
      summary: 'Claude request timed out or failed.',
    };
  } finally {
    clearTimeout(timer);
  }
}

async function runOptionalCloudLlms(systemPrompt: string, userPrompt: string): Promise<EngineVote[]> {
  const openAiModel = cleanText(process.env.OPENAI_MODEL || 'gpt-4o-mini', 64) || 'gpt-4o-mini';
  const deepseekModel = cleanText(process.env.DEEPSEEK_MODEL || 'deepseek-flash', 64) || 'deepseek-flash';
  const qwenModel = cleanText(process.env.QWEN_MODEL || 'qwen3.7-plus', 64) || 'qwen3.7-plus';
  const xaiModel = cleanText(process.env.XAI_MODEL || 'grok-4.3', 64) || 'grok-4.3';
  const hfModel = cleanText(process.env.HF_MODEL || 'ibm-granite/granite-4.2-8b-instruct', 80) || 'ibm-granite/granite-4.2-8b-instruct';

  const specs: OpenAiCompatSpec[] = [
    {
      id: 'openai_gpt',
      engine: 'OpenAI GPT',
      role: 'Reasoning LLM',
      envKey: 'OPENAI_API_KEY',
      url: 'https://api.openai.com/v1/chat/completions',
      model: openAiModel,
    },
    {
      id: 'deepseek',
      engine: 'DeepSeek',
      role: 'Coding & Quant Research',
      envKey: 'DEEPSEEK_API_KEY',
      url: 'https://api.deepseek.com/chat/completions',
      model: deepseekModel,
    },
    {
      id: 'qwen',
      engine: 'Qwen',
      role: 'Multi-Factor Reasoning',
      envKey: 'QWEN_API_KEY',
      url: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions',
      model: qwenModel,
    },
    {
      id: 'grok',
      engine: 'Grok',
      role: 'Real-Time Macro Sentiment',
      envKey: 'XAI_API_KEY',
      url: 'https://api.x.ai/v1/chat/completions',
      model: xaiModel,
    },
    {
      id: 'granite',
      engine: 'Granite',
      role: 'IBM Enterprise Analyst',
      envKey: 'HF_TOKEN',
      url: 'https://router.huggingface.co/v1/chat/completions',
      model: hfModel,
    },
  ];

  const [openAiRes, claudeRes, ...restRes] = await Promise.all([
    runOpenAiCompatEngine(specs[0], systemPrompt, userPrompt),
    runAnthropicEngine(systemPrompt, userPrompt),
    ...specs.slice(1).map((spec) => runOpenAiCompatEngine(spec, systemPrompt, userPrompt)),
  ]);

  return [openAiRes, claudeRes, ...restRes];
}

// Server-side 13-engine top-down AI chart analysis (1W -> 1D -> 4H bias, 1H -> 30m -> 15m -> 5m -> 1m entry)
app.post('/api/ai/analyze-chart', async (req: Request, res: Response) => {
  if (!process.env.GEMINI_API_KEY) {
    res.status(503).json({
      error: 'AI analysis service is not configured yet. Please ensure the server API key is set in Settings > Secrets.',
    });
    return;
  }

  const body = req.body ?? {};
  const symbol = cleanText(body.symbol, 20);
  const category = cleanText(body.category, 24);
  const timeframe = cleanText(body.timeframe, 10);
  const direction: EngineDirection = body.direction === 'BUY' || body.direction === 'SELL' ? body.direction : 'NEUTRAL';
  const confidence = Number.isFinite(Number(body.confidence)) ? Math.min(100, Math.max(0, Number(body.confidence))) : 50;
  const entry = Number(body.entry);
  const stopLoss = Number(body.stopLoss);
  const tp1 = Number(body.tp1);
  const tp2 = Number(body.tp2);
  const tp3 = Number(body.tp3);
  const riskReward = cleanText(body.riskReward, 20);
  const priceSource = cleanText(body.priceSource, 32);

  if (!symbol || !Number.isFinite(entry) || !Number.isFinite(stopLoss)) {
    res.status(400).json({ error: 'Invalid chart analysis payload.' });
    return;
  }

  const strategiesSummary = Array.isArray(body.strategies)
    ? body.strategies.slice(0, 14).map((s: Record<string, unknown>) => ({
        name: cleanText(s.name, 50),
        signal: cleanText(s.signal, 16),
        weight: Number(s.weight) || 1,
        detail: cleanText(s.detail, 120),
      }))
    : [];

  const mtfRaw: Array<{ tf: string; bias: 'BUY' | 'SELL' | 'NEUTRAL'; strength: number }> = Array.isArray(body.mtf)
    ? body.mtf.slice(0, 12).map((m: Record<string, unknown>) => ({
        tf: cleanText(m.timeframe, 10),
        bias: m.bias === 'BUY' || m.bias === 'SELL' ? m.bias : 'NEUTRAL',
        strength: Number(m.strength) || 0,
      }))
    : [];

  const biasTfs = ['1W', '1D', '4H'];
  const entryTfs = ['1H', '30m', '15m', '5m', '1m'];
  const orderedTfs = [...biasTfs, ...entryTfs];
  const cascade = orderedTfs.map((tf) => {
    const found = mtfRaw.find((m) => m.tf === tf);
    return {
      timeframe: tf,
      role: biasTfs.includes(tf) ? ('Bias' as const) : ('Entry' as const),
      bias: (found?.bias ?? 'NEUTRAL') as 'BUY' | 'SELL' | 'NEUTRAL',
      strength: found?.strength ?? 0,
    };
  });

  const upcomingNews = Array.isArray(body.upcomingNews)
    ? body.upcomingNews.slice(0, 6).map((n: Record<string, unknown>) => ({
        title: cleanText(n.title, 80),
        currency: cleanText(n.currency, 8),
        impact: cleanText(n.impact, 12),
        window: cleanText(n.timeLabel, 32),
      }))
    : [];

  const recentCandles: CandleSnapshot[] = Array.isArray(body.recentCandles)
    ? body.recentCandles
        .slice(-60)
        .map((c: Record<string, unknown>) => ({
          open: Number(c.open),
          high: Number(c.high),
          low: Number(c.low),
          close: Number(c.close),
          volume: c.volume !== undefined ? Number(c.volume) : undefined,
        }))
        .filter(
          (c: CandleSnapshot) =>
            Number.isFinite(c.open) &&
            Number.isFinite(c.high) &&
            Number.isFinite(c.low) &&
            Number.isFinite(c.close) &&
            c.close > 0
        )
    : [];

  const marketRegime = computeMarketRegimeMetrics(recentCandles);

  const promptPayload = {
    symbol,
    category,
    activeTimeframe: timeframe,
    priceSource,
    quantitativeSignal: { direction, confidence, entry, stopLoss, tp1, tp2, tp3, riskReward },
    marketRegime,
    topDownBiasTimeframes: cascade.filter((c) => c.role === 'Bias'),
    entryTimingTimeframes: cascade.filter((c) => c.role === 'Entry'),
    strategies: strategiesSummary,
    upcomingNews,
  };

  const systemPrompt =
    'You are a senior quantitative trading analyst performing a disciplined top-down multi-timeframe review. ' +
    'ALWAYS evaluate higher-timeframe structural bias FIRST (1W -> 1D -> 4H), real statistical regime telemetry (Kaufman Efficiency Ratio, 20-bar Z-Score exhaustion, ATR ratio, Donchian % position, wick pressure, ROC slope), and then entry timing alignment (1H -> 30m -> 15m -> 5m -> 1m). ' +
    'If 1W/1D/4H conflict with lower-timeframe entry signals, if regime is choppy (ER < 0.30), or if |Z-Score| >= 2.0 suggests exhaustion, downgrade the verdict and advise Stand Aside or Wait for Confirmation. ' +
    'Never guarantee profits, never claim high-confidence setups cannot lose, and explicitly note news risk or live-feed data delay limitations.';

  const peerPrompt = `Give a concise 2-sentence verdict (start strictly with BUY, SELL, or WAIT) on this 1W/1D/4H -> 1H/30m/15m/5m/1m setup including its regime telemetry:\n${JSON.stringify(promptPayload)}`;

  try {
    // Run Gemini, all optional cloud LLMs, and up to 10 built-in quant/OHLC statistical engines simultaneously
    const quantVotes = runQuantChartEnsemble({
      symbol,
      direction,
      confidence,
      entry,
      stopLoss,
      tp1,
      riskRewardRatio: parseRatio(riskReward),
      cascade,
      strategies: strategiesSummary,
      upcomingNews,
      recentCandles,
      marketRegime,
    });

    const [geminiInteraction, optionalLlms] = await Promise.all([
      ai.interactions.create({
        model: 'gemini-helium',
        system_instruction: systemPrompt,
        generation_config: { thinking_level: 'low' },
        input: `Perform an independent top-down analysis from 1W/1D/4H bias down to 1H/30m/15m/5m/1m entry and return JSON matching the schema. Do NOT blindly agree with the quantitativeSignal direction — choose aiDirection = "NEUTRAL" if timeframes conflict or risk is elevated.\n${JSON.stringify(promptPayload)}`,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              aiDirection: {
                type: 'string',
                enum: ['BUY', 'SELL', 'NEUTRAL'],
                description: 'Your independent directional vote (use NEUTRAL if conflicting or Stand Aside).',
              },
              aiConfidence: {
                type: 'number',
                description: 'Your independent confidence score from 0 to 100.',
              },
              verdict: {
                type: 'string',
                enum: ['Strong Setup', 'Good Setup', 'Medium Setup', 'Weak Setup', 'Stand Aside'],
              },
              higherTimeframeBias: {
                type: 'string',
                description: '1 concise sentence summarizing 1W -> 1D -> 4H structural alignment or conflict.',
              },
              entryTriggerNote: {
                type: 'string',
                description: '1 concise sentence summarizing 1H -> 30m -> 15m -> 5m -> 1m entry timing precision.',
              },
              executiveSummary: {
                type: 'string',
                description: '2-3 crisp sentences summarizing the primary thesis and top-down confluence.',
              },
              keyDrivers: {
                type: 'array',
                items: { type: 'string' },
                description: '3 concise bullet points naming the strongest agreeing strategies.',
              },
              riskFactors: {
                type: 'array',
                items: { type: 'string' },
                description: '2-3 honest risks, divergences, spread or news hazards that could invalidate the setup.',
              },
              invalidationNote: {
                type: 'string',
                description: 'Specific price or structural condition that invalidates this trade thesis.',
              },
              holdProfile: {
                type: 'string',
                enum: ['Scalp (1m–15m)', 'Intraday (15m–4H)', 'Swing / Long Hold (4H–1W)', 'Wait for Confirmation'],
              },
              managementPlan: {
                type: 'string',
                description: '1 concise sentence on managing SL to break-even at TP1 and trailing toward TP2/TP3.',
              },
            },
            required: [
              'aiDirection',
              'aiConfidence',
              'verdict',
              'higherTimeframeBias',
              'entryTriggerNote',
              'executiveSummary',
              'keyDrivers',
              'riskFactors',
              'invalidationNote',
              'holdProfile',
              'managementPlan',
            ],
          },
        },
      }),
      runOptionalCloudLlms(systemPrompt, peerPrompt),
    ]);

    const raw = geminiInteraction.output_text?.trim();
    if (!raw) {
      res.status(502).json({ error: 'The analysis engine returned an empty response.' });
      return;
    }
    const parsed = safeJsonObject(raw);
    const rawAiDir = typeof parsed.aiDirection === 'string' ? parsed.aiDirection.toUpperCase() : 'NEUTRAL';
    const aiDirection: EngineDirection =
      parsed.verdict === 'Stand Aside' ? 'NEUTRAL' : rawAiDir === 'BUY' || rawAiDir === 'SELL' ? rawAiDir : 'NEUTRAL';
    const aiConfidence = Number.isFinite(Number(parsed.aiConfidence))
      ? Math.max(0, Math.min(100, Math.round(Number(parsed.aiConfidence))))
      : 50;

    const geminiVote: EngineVote = {
      id: 'gemini',
      engine: 'Google Gemini',
      group: 'llm',
      mode: 'live_api',
      role: 'Primary Top-Down LLM',
      status: 'completed',
      verdict: cleanText(parsed.verdict, 40) || 'Reviewed',
      direction: aiDirection,
      confidence: aiConfidence,
      summary: cleanText(parsed.higherTimeframeBias || parsed.executiveSummary, 220),
    };

    // Ordered ensemble: Google Gemini + OpenAI GPT + Claude + DeepSeek + Qwen + Grok + Granite + 6 Quant/TS Models
    const openAiVote = optionalLlms[0];
    const claudeVote = optionalLlms[1];
    const deepSeekVote = optionalLlms[2];
    const qwenVote = optionalLlms[3];
    const grokVote = optionalLlms[4];
    const graniteVote = optionalLlms[5];

    const engines: EngineVote[] = [
      openAiVote,
      geminiVote,
      claudeVote,
      deepSeekVote,
      qwenVote,
      grokVote,
      graniteVote,
      ...quantVotes,
    ];
    const consensus = computeEnsembleConsensus(engines);

    res.json({
      analysis: {
        ...parsed,
        keyDrivers: toStringArray(parsed.keyDrivers, 6),
        riskFactors: toStringArray(parsed.riskFactors, 6),
        cascade,
        engines,
        consensus,
        marketRegime,
      },
      analyzedAt: new Date().toISOString(),
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown upstream error';
    const status = message.includes('API_KEY_INVALID') || message.includes('PERMISSION_DENIED') ? 403 : 500;
    res.status(status).json({
      error:
        status === 403
          ? 'Please verify the server API key in Settings > Secrets.'
          : `Analysis request failed: ${message}`,
    });
  }
});

// Server-side 13-engine Macro News Briefing
app.post('/api/ai/news-briefing', async (req: Request, res: Response) => {
  if (!process.env.GEMINI_API_KEY) {
    res.status(503).json({
      error: 'AI news analysis requires the server API key in Settings > Secrets.',
    });
    return;
  }

  const events = Array.isArray(req.body?.events)
    ? req.body.events.slice(0, 12).map((e: Record<string, unknown>) => ({
        currency: cleanText(e.currency, 8),
        title: cleanText(e.title, 80),
        impact: cleanText(e.impact, 12),
        forecast: cleanText(e.forecast, 20),
        previous: cleanText(e.previous, 20),
        timeLabel: cleanText(e.timeLabel, 32),
      }))
    : [];

  if (events.length === 0) {
    res.status(400).json({ error: 'No economic events provided.' });
    return;
  }

  const systemPrompt =
    'You are a disciplined forex macro risk desk analyst. Summarize potential volatility regimes, affected currency/gold/index pairs, and whether automated traders should enable news blackout restrictions. Do not guarantee price direction.';
  const peerPrompt = `Give a concise 2-sentence macro risk note (start strictly with HIGH RISK, LOW RISK, or WAIT) for these economic events:\n${JSON.stringify(events)}`;

  try {
    const quantVotes = runQuantNewsEnsemble(events);
    const [interaction, optionalLlms] = await Promise.all([
      ai.interactions.create({
        model: 'gemini-helium',
        system_instruction: systemPrompt,
        generation_config: { thinking_level: 'low' },
        input: `Review these upcoming economic calendar events and return a concise JSON briefing:\n${JSON.stringify(events)}`,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              riskRegime: { type: 'string', enum: ['Elevated Volatility', 'Moderate Event Risk', 'Normal Conditions'] },
              headline: { type: 'string' },
              affectedMarkets: { type: 'array', items: { type: 'string' } },
              recommendedAction: { type: 'string' },
              cautionWindows: { type: 'array', items: { type: 'string' } },
            },
            required: ['riskRegime', 'headline', 'affectedMarkets', 'recommendedAction', 'cautionWindows'],
          },
        },
      }),
      runOptionalCloudLlms(systemPrompt, peerPrompt),
    ]);

    const raw = interaction.output_text?.trim();
    if (!raw) {
      res.status(502).json({ error: 'Empty briefing returned.' });
      return;
    }
    const parsed = safeJsonObject(raw);

    const geminiVote: EngineVote = {
      id: 'gemini',
      engine: 'Google Gemini',
      group: 'llm',
      mode: 'live_api',
      role: 'Primary Macro Desk LLM',
      status: 'completed',
      verdict: cleanText(parsed.riskRegime, 40) || 'Reviewed',
      direction: 'NEUTRAL',
      summary: cleanText(parsed.headline, 220),
    };

    const engines: EngineVote[] = [
      optionalLlms[0],
      geminiVote,
      optionalLlms[1],
      optionalLlms[2],
      optionalLlms[3],
      optionalLlms[4],
      optionalLlms[5],
      ...quantVotes,
    ];
    const consensus = computeEnsembleConsensus(engines);

    res.json({
      briefing: {
        ...parsed,
        affectedMarkets: toStringArray(parsed.affectedMarkets, 8),
        cautionWindows: toStringArray(parsed.cautionWindows, 8),
        engines,
        consensus,
      },
      generatedAt: new Date().toISOString(),
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    res.status(500).json({ error: `News briefing failed: ${message}` });
  }
});

function parseNumericMetric(raw: string): number | null {
  if (!raw || raw === '—' || raw.toUpperCase() === 'N/A') return null;
  const cleaned = raw.replace(/,/g, '').replace(/%/g, '').replace(/[^\d.-]/g, '');
  if (!cleaned || cleaned === '-' || cleaned === '.') return null;
  let num = Number(cleaned);
  if (!Number.isFinite(num)) return null;
  if (/k$/i.test(raw.trim())) num *= 1_000;
  else if (/m$/i.test(raw.trim())) num *= 1_000_000;
  else if (/b$/i.test(raw.trim())) num *= 1_000_000_000;
  return num;
}

function isMissingActual(raw: string): boolean {
  const s = (raw || '').trim().toLowerCase();
  return (
    !s ||
    s === '—' ||
    s === '-' ||
    s === 'n/a' ||
    s === 'na' ||
    s === 'null' ||
    s === 'tbd' ||
    s === 'pending' ||
    s === 'delayed'
  );
}

function buildInstitutionalMacroSystemPrompt(): string {
  return [
    'You are an institutional-grade Quantitative Macro & News Trading Analyst. Your sole purpose is to analyze real-time macroeconomic news releases (NFP, FOMC, CPI, PPI, GDP, Interest Rate Decisions, Retail Sales) and generate high-precision trading signals with strict risk discipline.',
    '',
    'CRITICAL ANTI-HALLUCINATION RULES:',
    '1. NEVER invent, guess, or recall past economic numbers from your training data.',
    '2. ONLY analyze the exact LIVE DATA provided in the user prompt (Actual, Forecast, Previous, Revision, Secondary Metrics, Headline Text, and Current Price).',
    '3. If the "Actual" figure is missing, delayed, or marked "Pending", and there are no verified breaking headlines, immediately return status "WAIT_NO_DATA", execution_mode "BLOCK_TRADES", confidence 0, and reason "Actual release data not yet published."',
    '4. SOURCE VERIFICATION: Only analyze headlines whose source is explicitly listed in trusted_sources (e.g., Federal Reserve, ECB, Bank of England, BLS, Reuters, Bloomberg, TradingEconomics, FMP, CNBC Markets, CNBC Finance, MarketWatch, Investing.com, Forex Factory). Ignore unverified rumors.',
    '5. TIMESTAMP CHECK: Compare event_time_utc against current_time_utc. If older than 60 minutes, flag stale_data: true, status "STALE_DATA", and reduce confidence below 40%.',
    '',
    'ANALYTICAL FRAMEWORK (evaluate step-by-step):',
    '1. Surprise Factor (Deviation): Compare Actual vs. Forecast. Classify beat/miss as minor, moderate, or extreme.',
    '2. Revision Check: Check if Previous was heavily revised up or down, as revisions often cancel out or amplify the headline surprise.',
    '3. Hawkish vs. Dovish Shift: Determine how this data impacts central bank interest rate expectations (hotter inflation/jobs = Hawkish = Bullish USD, Bearish Gold/Indices; cooler data = Dovish = Bearish USD, Bullish Gold/Indices).',
    '4. Cross-Asset Correlation: Confirm whether the reaction aligns across USD pairs (EUR/USD, GBP/USD, USD/JPY), Gold (XAU/USD), and Indices (US30, NAS100).',
    '5. Volatility & Slippage Warning: Flag if the release is within the first 1-3 minutes (seconds_since_release < 180 -> execution_mode "WAIT_FOR_SPREAD_SETTLE") or post-stabilization.',
    '',
    'CONFIDENCE SCORING BANDS:',
    '- 85-100%: Extreme deviation + clean revision + clear central bank impact',
    '- 70-84%: Clear beat/miss',
    '- 50-69%: Mixed data/revisions',
    '- Below 50%: No trade',
    '',
    'Respond ONLY with valid raw JSON matching the exact schema.',
  ].join('\n');
}

function buildStrictMacroReport(params: {
  eventName: string;
  currency: string;
  actual: string;
  forecast: string;
  previous: string;
  hasRevision: boolean;
  marketBias: string;
  signal: 'BUY' | 'SELL' | 'WAIT';
  targetAsset: string;
  confidence: number;
  reasoning: [string, string, string];
  riskWarning: string;
}): string {
  const signalText =
    params.signal === 'WAIT'
      ? `WAIT / NO TRADE — ${params.targetAsset}`
      : `${params.signal} — ${params.targetAsset}`;
  return [
    `- **EVENT ANALYZED:** ${params.eventName} (${params.currency})`,
    `- **DATA BREAKDOWN:** Actual: ${params.actual || 'Pending'} | Forecast: ${params.forecast || 'N/A'} | Previous: ${params.previous || 'N/A'} (Revision: ${params.hasRevision ? 'Yes' : 'No'})`,
    `- **MARKET BIAS:** ${params.marketBias}`,
    `- **SIGNAL:** ${signalText}`,
    `- **CONFIDENCE SCORE:** ${params.confidence}%`,
    '- **CORE REASONING:**',
    `  1. ${params.reasoning[0]}`,
    `  2. ${params.reasoning[1]}`,
    `  3. ${params.reasoning[2]}`,
    `- **RISK WARNING:** ${params.riskWarning}`,
  ].join('\n');
}

// Institutional Multi-Engine Live News Analyzer (Economic Calendar Releases & Breaking Trusted Headlines)
app.post('/api/ai/analyze-news-event', async (req: Request, res: Response) => {
  const nowMs = Date.now();
  const currentTimeUtc = new Date(nowMs).toISOString();
  const isHeadline = req.body?.type === 'headline' || Boolean(req.body?.headline);
  const isManual = req.body?.type === 'manual_release';

  // Normalize Calendar Event vs Breaking Headline vs Manual Live Release
  const eventObj = (isHeadline ? req.body?.headline : req.body?.event) as Record<string, unknown> | undefined;
  const eventId = cleanText(eventObj?.id, 100);
  const eventName = cleanText(eventObj?.title, 180);
  const headlineSummary = isHeadline ? cleanText(eventObj?.summary, 420) : '';
  const sourceName = cleanText(eventObj?.source, 48) || (isManual ? 'Manual Input' : isHeadline ? '' : 'Forex Factory');
  const sourceVerified = isManual ? true : sourceName ? TRUSTED_SOURCE_SET.has(sourceName.toLowerCase()) : false;

  const rawCurrencies = Array.isArray(eventObj?.currencies)
    ? toStringArray(eventObj?.currencies, 4).map((c) => c.toUpperCase())
    : [];
  const currency =
    cleanText(eventObj?.currency, 10).toUpperCase() || rawCurrencies[0] || 'USD';
  const rawImpact = cleanText(eventObj?.impact, 16);
  const impact = rawImpact === 'High' || rawImpact === 'Medium' ? rawImpact : isManual ? 'High' : isHeadline ? 'Medium' : 'Low';
  const forecast = isHeadline ? 'N/A' : cleanText(eventObj?.forecast, 48) || 'N/A';
  const previous = isHeadline ? 'N/A' : cleanText(eventObj?.previous, 64) || 'N/A';
  const revisionNote = cleanText(eventObj?.revisionNote, 120);
  const secondaryMetrics = cleanText(eventObj?.secondaryMetrics, 260);
  const targetAssetInput = cleanText(eventObj?.targetAsset, 24);
  const currentPriceInput = cleanText(eventObj?.currentPrice, 32);
  const actual = isHeadline ? '' : cleanText(eventObj?.actual, 48);
  const rawEventTimeUtc = cleanText(isHeadline ? eventObj?.published_utc : eventObj?.event_time_utc, 40);
  const parsedEventTs = rawEventTimeUtc ? Date.parse(rawEventTimeUtc) : NaN;
  const eventTimeUtc = Number.isFinite(parsedEventTs) ? new Date(parsedEventTs).toISOString() : '';
  const manualSecRaw = eventObj?.manualSecondsSinceRelease;
  const manualSec =
    manualSecRaw !== undefined && manualSecRaw !== '' && Number.isFinite(Number(manualSecRaw))
      ? Math.max(0, Math.round(Number(manualSecRaw)))
      : null;
  const secondsSinceRelease =
    manualSec !== null
      ? manualSec
      : Number.isFinite(parsedEventTs)
        ? Math.round((nowMs - parsedEventTs) / 1000)
        : null;
  const staleData = !isManual && secondsSinceRelease !== null && secondsSinceRelease > 3600;
  const hasRevisionDetected =
    Boolean(revisionNote) ||
    /\brevis/i.test(previous);

  const affectedSymbols = toStringArray(eventObj?.affectedSymbols, 8);
  const fallbackPairs = CURRENCY_SYMBOL_MAP[currency] ?? ['XAU/USD', 'US30', 'EUR/USD'];
  const candidateSymbols = Array.from(
    new Set([
      ...(targetAssetInput ? [targetAssetInput] : []),
      ...(affectedSymbols.length > 0 ? affectedSymbols : fallbackPairs),
      ...(currency === 'USD' ? ['XAU/USD', 'US30', 'NAS100', 'EUR/USD'] : []),
    ])
  ).slice(0, 6);
  const primaryCandidate = targetAssetInput || candidateSymbols[0] || 'XAU/USD';

  if (!eventName) {
    res.status(400).json({ error: 'Valid news event or headline title is required.' });
    return;
  }

  // Gather any verified breaking headlines provided or currently cached matching this currency/event
  const cachedHeadlines = (headlinesCache?.headlines ?? []) as Array<{
    title: string;
    summary: string;
    source: string;
    published_utc: string;
    currencies: string[];
  }>;
  const genericWords = new Set([
    'change', 'rate', 'sales', 'index', 'total', 'month', 'final', 'prelim', 'core', 'data',
    'report', 'news', 'year', 'weekly', 'monthly', 'annual', 'price', 'prices', 'bank',
  ]);
  const keywords = eventName
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4 && !genericWords.has(w));
  const minMatchCount = keywords.length >= 2 ? 2 : 1;
  const matchedBreakingHeadlines = cachedHeadlines
    .filter((h) => {
      if (!TRUSTED_SOURCE_SET.has(h.source.toLowerCase())) return false;
      const ageSec = (nowMs - Date.parse(h.published_utc)) / 1000;
      if (ageSec > 7200) return false;
      const text = `${h.title} ${h.summary}`.toLowerCase();
      const hits = keywords.filter((k) => new RegExp(`\\b${k}\\b`, 'i').test(text)).length;
      return hits >= minMatchCount;
    })
    .slice(0, 3)
    .map((h) => ({
      source: h.source,
      title: h.title,
      published_utc: h.published_utc,
    }));

  // 1) STRICT SOURCE CHECK FOR HEADLINES
  if (isHeadline && !sourceVerified) {
    res.json({
      analysis: {
        eventId: eventId || `unverified-${nowMs}`,
        status: 'WAIT_NO_DATA',
        event_name: eventName,
        surprise_factor: 'IN_LINE',
        primary_currency_bias: { currency, direction: 'NEUTRAL', strength_score: 0 },
        asset_impacts: [],
        risk_controls: {
          execution_mode: 'BLOCK_TRADES',
          recommended_cooldown_minutes: 0,
          whipsaw_warning: false,
        },
        trade_action: 'BLOCK_TRADES',
        stale_data: staleData,
        source_verified: false,
        source_name: sourceName || 'Unknown',
        action: 'WAIT',
        primarySymbol: primaryCandidate,
        confidence: 0,
        reason: 'Ignored unverified source. Only trusted institutional sources (Federal Reserve, ECB, Bank of England, BLS, Reuters, Bloomberg, CNBC, MarketWatch, Investing.com) are analyzed.',
        bullishCase: 'Wait for confirmation from a verified official source.',
        bearishCase: 'Wait for confirmation from a verified official source.',
        volatility: 'Low',
        timing: 'Trades blocked until verified data arrives.',
        affectedPairs: [],
        engines: [],
        analyzedAt: currentTimeUtc,
      },
    });
    return;
  }

  // 2) STRICT ANTI-HALLUCINATION MISSING DATA PROTOCOL (Calendar events without Actual & without matching breaking headline)
  if (!isHeadline && isMissingActual(actual) && matchedBreakingHeadlines.length === 0) {
    const isBankHoliday = /bank holiday|\(holiday\)/i.test(eventName);
    const isActiveWindow =
      !isBankHoliday &&
      secondsSinceRelease !== null &&
      secondsSinceRelease >= -900 &&
      secondsSinceRelease <= 900;
    const isUpcomingFar = secondsSinceRelease !== null && secondsSinceRelease < -900;
    const isPastNoPrint = secondsSinceRelease !== null && secondsSinceRelease > 900;
    const missingCooldownMin =
      isActiveWindow && impact === 'High'
        ? 15
        : isActiveWindow && impact === 'Medium'
          ? 5
          : 0;
    const missingExecMode: 'EXECUTE_ALLOWED' | 'WAIT_FOR_SPREAD_SETTLE' | 'BLOCK_TRADES' =
      isActiveWindow && impact === 'High'
        ? 'BLOCK_TRADES'
        : isActiveWindow && impact === 'Medium'
          ? 'WAIT_FOR_SPREAD_SETTLE'
          : 'WAIT_FOR_SPREAD_SETTLE';
    const missingTradeAction: 'ALLOW' | 'BLOCK_TRADES' | 'NO_TRADE' =
      isActiveWindow && impact === 'High' ? 'BLOCK_TRADES' : 'NO_TRADE';
    const missingReason = isBankHoliday
      ? 'Market / Bank Holiday — no economic figure released.'
      : isUpcomingFar
        ? `Scheduled in ${Math.abs(Math.round((secondsSinceRelease ?? 0) / 60))}m — Actual release data not yet published.`
        : isPastNoPrint
          ? 'No official Actual print published for this past event yet.'
          : 'Actual release data not yet published.';
    const missingTiming = isBankHoliday
      ? 'Liquidity may be thinner than usual on this currency; no news trade cooldown needed.'
      : isActiveWindow && impact === 'High'
        ? 'High-impact release window active — wait for the official Actual print before trading.'
        : isActiveWindow && impact === 'Medium'
          ? 'Medium-impact release window active — wait for the official Actual print before trading.'
          : isUpcomingFar
            ? 'Release is not yet due — no active news cooldown right now.'
            : 'No verified Actual print published yet — you can enter it manually or wait for the next refresh.';
    const missingRiskWarning =
      missingCooldownMin > 0
        ? `Active release window — avoid blind news entries until the official Actual print is published (${missingCooldownMin}m cooldown).`
        : 'No Actual print available to score this event. No active cooldown is blocking your terminal.';

    const guardVotes: EngineVote[] = [
      {
        id: 'missing_data_gate',
        engine: 'Anti-Hallucination Gate',
        group: 'quant',
        mode: 'built_in_quant',
        role: 'Strict Data Guard',
        status: 'completed',
        verdict: 'WAIT_NO_DATA',
        direction: 'NEUTRAL',
        confidence: 100,
        summary: isBankHoliday
          ? 'Bank Holiday event has no numerical release to score.'
          : 'Actual field is empty/N/A and no verified breaking headline matches this release.',
      },
      {
        id: 'timestamp_check',
        engine: 'Timestamp Freshness Check',
        group: 'quant',
        mode: 'built_in_quant',
        role: 'UTC Clock Guard',
        status: 'completed',
        verdict: isBankHoliday
          ? 'Holiday'
          : isUpcomingFar
            ? 'Upcoming'
            : isActiveWindow
              ? 'Live Window'
              : 'Past / No Print',
        direction: 'NEUTRAL',
        confidence: 100,
        summary: isBankHoliday
          ? 'No release countdown required.'
          : secondsSinceRelease !== null && secondsSinceRelease < 0
            ? `Scheduled in ${Math.abs(Math.round(secondsSinceRelease / 60))} minute(s).`
            : isActiveWindow
              ? 'Currently inside release window — awaiting published Actual print.'
              : 'Outside active release window — no cooldown applied.',
      },
    ];
    res.json({
      analysis: {
        eventId: eventId || `${currency}-${eventName.slice(0, 24)}`,
        status: 'WAIT_NO_DATA',
        event_name: eventName,
        surprise_factor: 'IN_LINE',
        primary_currency_bias: { currency, direction: 'NEUTRAL', strength_score: 0 },
        asset_impacts: candidateSymbols.slice(0, 4).map((sym) => ({
          symbol: sym,
          bias: 'NEUTRAL',
          confidence: 0,
          rationale: missingReason,
        })),
        risk_controls: {
          execution_mode: missingExecMode,
          recommended_cooldown_minutes: missingCooldownMin,
          whipsaw_warning: false,
        },
        trade_action: missingTradeAction,
        stale_data: staleData,
        source_verified: sourceVerified,
        source_name: sourceName,
        action: 'WAIT',
        primarySymbol: primaryCandidate,
        confidence: 0,
        reason: missingReason,
        bullishCase: 'Actual prints stronger than Forecast once published.',
        bearishCase: 'Actual prints weaker than Forecast once published.',
        volatility: isBankHoliday ? 'Low' : impact === 'High' ? 'High' : impact === 'Medium' ? 'Moderate' : 'Low',
        timing: missingTiming,
        affectedPairs: candidateSymbols.slice(0, 4).map((sym) => ({
          symbol: sym,
          bias: 'WAIT',
          reason: missingReason,
        })),
        engines: guardVotes,
        consensus: computeEnsembleConsensus(guardVotes),
        strict_report: buildStrictMacroReport({
          eventName,
          currency,
          actual: actual || (isBankHoliday ? 'N/A (Holiday)' : 'Pending'),
          forecast,
          previous: revisionNote ? `${previous} (${revisionNote})` : previous,
          hasRevision: hasRevisionDetected,
          marketBias: 'Neutral',
          signal: 'WAIT',
          targetAsset: primaryCandidate,
          confidence: 0,
          reasoning: [
            missingReason,
            'Central bank rate expectations cannot be evaluated without a verified Actual figure.',
            'Do not predict outcomes prior to official release confirmation.',
          ],
          riskWarning: missingRiskWarning,
        }),
        analyzedAt: currentTimeUtc,
      },
    });
    return;
  }

  if (!process.env.GEMINI_API_KEY) {
    res.status(503).json({
      error: 'AI news event analysis requires GEMINI_API_KEY in Settings > Secrets.',
    });
    return;
  }

  // Fetch REAL live quotes for up to 3 affected symbols in parallel
  const liveQuotes: Record<string, string> = {};
  await Promise.all(
    candidateSymbols.slice(0, 3).map(async (sym) => {
      try {
        const quote = await fetchYahooQuote(sym);
        if (quote && Number.isFinite(quote.price) && quote.price > 0) {
          const dec = sym.includes('JPY') ? 3 : quote.price < 10 ? 5 : 2;
          const pct =
            typeof quote.change24h === 'number' && Number.isFinite(quote.change24h)
              ? `${quote.change24h >= 0 ? '+' : ''}${quote.change24h.toFixed(2)}%`
              : 'n/a';
          liveQuotes[sym] = `${quote.price.toFixed(dec)} (24h ${pct})`;
        }
      } catch {
        // best-effort live quote enrichment
      }
    })
  );
  const livePriceContext = Object.entries(liveQuotes)
    .map(([sym, val]) => `${sym}: ${val}`)
    .join(' · ');

  // Built-in deterministic macro math / guardrail engines
  const actualNum = parseNumericMetric(actual);
  const forecastNum = parseNumericMetric(forecast);
  const previousNum = parseNumericMetric(previous);
  const deltaSummary =
    actualNum !== null && forecastNum !== null
      ? `Actual (${actual}) vs Forecast (${forecast}) = ${actualNum - forecastNum >= 0 ? '+' : ''}${(actualNum - forecastNum).toFixed(3)}`
      : isHeadline
        ? `Verified headline from ${sourceName}`
        : `Qualitative comparison (Actual: ${actual || 'N/A'}, Forecast: ${forecast})`;

  const quantDeltaDir: 'BUY' | 'SELL' | 'NEUTRAL' =
    actualNum !== null && forecastNum !== null && actualNum !== forecastNum
      ? actualNum > forecastNum
        ? 'BUY'
        : 'SELL'
      : 'NEUTRAL';
  const spikeActive = impact === 'High' && secondsSinceRelease !== null && secondsSinceRelease >= 0 && secondsSinceRelease < 180;

  const builtInMacroVotes: EngineVote[] = [
    {
      id: 'delta_math',
      engine: 'Actual vs Forecast Delta',
      group: 'quant',
      mode: 'built_in_quant',
      role: 'Built-in Math Engine',
      status: 'completed',
      verdict:
        actualNum !== null && forecastNum !== null
          ? actualNum > forecastNum
            ? 'BEAT'
            : actualNum < forecastNum
              ? 'MISS'
              : 'IN_LINE'
          : 'HEADLINE',
      direction: quantDeltaDir,
      confidence: staleData ? 35 : actualNum !== null && forecastNum !== null ? 78 : 55,
      summary: deltaSummary,
    },
    {
      id: 'timestamp_freshness',
      engine: 'Timestamp Freshness Guard',
      group: 'quant',
      mode: 'built_in_quant',
      role: 'UTC Clock Rule',
      status: 'completed',
      verdict: staleData ? 'STALE_DATA' : 'FRESH',
      direction: 'NEUTRAL',
      confidence: staleData ? 35 : 95,
      summary:
        secondsSinceRelease === null
          ? 'No release timestamp available.'
          : staleData
            ? `Older than 60m (${Math.round(secondsSinceRelease / 60)}m ago) — confidence capped below 40%.`
            : `Fresh release (${Math.max(0, Math.round(secondsSinceRelease / 60))}m ago).`,
    },
    {
      id: 'spread_settle_guard',
      engine: 'Spread-Settle Guardrail',
      group: 'quant',
      mode: 'built_in_quant',
      role: 'Execution Safety Rule',
      status: 'completed',
      verdict: spikeActive ? 'WAIT_SPREAD' : 'CLEAR',
      direction: 'NEUTRAL',
      confidence: spikeActive ? 95 : 80,
      summary: spikeActive
        ? `High-impact release ${secondsSinceRelease}s ago (<180s) -> WAIT_FOR_SPREAD_SETTLE.`
        : 'Past initial 3-minute high-impact spread spike window.',
    },
    {
      id: 'trusted_source_gate',
      engine: 'Trusted Source Gate',
      group: 'quant',
      mode: 'built_in_quant',
      role: 'Source Verification',
      status: 'completed',
      verdict: sourceVerified ? 'VERIFIED' : 'CAUTION',
      direction: 'NEUTRAL',
      confidence: sourceVerified ? 95 : 50,
      summary: `Source: ${sourceName || 'Unknown'} (${sourceVerified ? 'in trusted whitelist' : 'unverified'}).`,
    },
  ];

  const payloadForAi = {
    type: isManual ? 'MANUAL_LIVE_RELEASE' : isHeadline ? 'BREAKING_HEADLINE' : 'ECONOMIC_CALENDAR_RELEASE',
    current_time_utc: currentTimeUtc,
    event_time_utc: eventTimeUtc || 'Unknown',
    seconds_since_release: secondsSinceRelease,
    stale_data: staleData,
    source: sourceName,
    source_verified: sourceVerified,
    trusted_sources: TRUSTED_SOURCES_LIST,
    event_name: eventName,
    headline_summary: headlineSummary || undefined,
    currency,
    impact,
    actual: actual || (isHeadline ? 'HEADLINE_ONLY' : null),
    forecast,
    previous,
    revision_note: revisionNote || undefined,
    secondary_metrics: secondaryMetrics || undefined,
    target_asset: targetAssetInput || undefined,
    current_price_input: currentPriceInput || undefined,
    numeric_context:
      actualNum !== null && forecastNum !== null
        ? { actualNum, forecastNum, previousNum }
        : undefined,
    verified_breaking_headlines: matchedBreakingHeadlines,
    candidate_symbols: candidateSymbols,
    live_market_quotes: liveQuotes,
  };

  const systemPrompt = buildInstitutionalMacroSystemPrompt();
  const peerPrompt = `Analyze this verified real-time macro JSON payload. Start strictly with BUY, SELL, or WAIT followed by a 1-sentence reason tied strictly to Actual vs Forecast or headline tone:\n${JSON.stringify(payloadForAi)}`;

  try {
    const [interaction, optionalLlms] = await Promise.all([
      ai.interactions.create({
        model: 'gemini-helium',
        system_instruction: systemPrompt,
        generation_config: { thinking_level: 'low' },
        input: `Analyze this JSON payload and return strictly valid JSON matching the schema:\n${JSON.stringify(payloadForAi)}`,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              status: { type: 'string', enum: ['ANALYZED', 'WAIT_NO_DATA', 'STALE_DATA'] },
              event_name: { type: 'string' },
              surprise_factor: {
                type: 'string',
                enum: ['STRONG_BEAT', 'MODERATE_BEAT', 'IN_LINE', 'MODERATE_MISS', 'STRONG_MISS', 'MIXED_WHIPSAW'],
              },
              primary_currency_bias: {
                type: 'object',
                properties: {
                  currency: { type: 'string' },
                  direction: { type: 'string', enum: ['BULLISH', 'BEARISH', 'NEUTRAL'] },
                  strength_score: { type: 'number' },
                },
                required: ['currency', 'direction', 'strength_score'],
              },
              asset_impacts: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    symbol: { type: 'string' },
                    bias: { type: 'string', enum: ['BUY', 'SELL', 'NEUTRAL'] },
                    confidence: { type: 'number' },
                    rationale: { type: 'string' },
                  },
                  required: ['symbol', 'bias', 'confidence', 'rationale'],
                },
              },
              risk_controls: {
                type: 'object',
                properties: {
                  execution_mode: {
                    type: 'string',
                    enum: ['EXECUTE_ALLOWED', 'WAIT_FOR_SPREAD_SETTLE', 'BLOCK_TRADES'],
                  },
                  recommended_cooldown_minutes: { type: 'number' },
                  whipsaw_warning: { type: 'boolean' },
                },
                required: ['execution_mode', 'recommended_cooldown_minutes', 'whipsaw_warning'],
              },
              reason: { type: 'string' },
              bullishCase: { type: 'string' },
              bearishCase: { type: 'string' },
              timing: { type: 'string' },
            },
            required: [
              'status',
              'event_name',
              'surprise_factor',
              'primary_currency_bias',
              'asset_impacts',
              'risk_controls',
              'reason',
              'bullishCase',
              'bearishCase',
              'timing',
            ],
          },
        },
      }),
      runOptionalCloudLlms(systemPrompt, peerPrompt),
    ]);

    const raw = interaction.output_text?.trim();
    if (!raw) {
      res.status(502).json({ error: 'Empty institutional news analysis returned.' });
      return;
    }

    const parsed = safeJsonObject(raw);
    const normBias3 = (v: unknown): 'BUY' | 'SELL' | 'NEUTRAL' => {
      const s = String(v ?? '').toUpperCase().trim();
      return s === 'BUY' || s === 'SELL' ? s : 'NEUTRAL';
    };
    const normCcyDir = (v: unknown): 'BULLISH' | 'BEARISH' | 'NEUTRAL' => {
      const s = String(v ?? '').toUpperCase().trim();
      return s === 'BULLISH' || s === 'BEARISH' ? s : 'NEUTRAL';
    };
    const validSurprises = new Set([
      'STRONG_BEAT',
      'MODERATE_BEAT',
      'IN_LINE',
      'MODERATE_MISS',
      'STRONG_MISS',
      'MIXED_WHIPSAW',
    ]);
    const rawSurprise = cleanText(parsed.surprise_factor, 24).toUpperCase();
    const surpriseFactor = (validSurprises.has(rawSurprise) ? rawSurprise : 'IN_LINE') as
      | 'STRONG_BEAT'
      | 'MODERATE_BEAT'
      | 'IN_LINE'
      | 'MODERATE_MISS'
      | 'STRONG_MISS'
      | 'MIXED_WHIPSAW';

    // Cap confidence strictly below 40% whenever stale_data === true
    const capConf = (n: number): number => {
      const clamped = Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n))) : 40;
      return staleData ? Math.min(38, clamped) : clamped;
    };

    const pcbRaw = (parsed.primary_currency_bias && typeof parsed.primary_currency_bias === 'object'
      ? parsed.primary_currency_bias
      : {}) as Record<string, unknown>;
    const primaryCurrencyBias = {
      currency: cleanText(pcbRaw.currency, 10).toUpperCase() || currency,
      direction: normCcyDir(pcbRaw.direction),
      strength_score: capConf(Number(pcbRaw.strength_score)),
    };

    const rawImpacts = Array.isArray(parsed.asset_impacts) ? parsed.asset_impacts.slice(0, 6) : [];
    const assetImpacts = rawImpacts
      .map((item) => {
        const obj = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
        const sym = cleanText(obj.symbol, 20);
        if (!sym) return null;
        return {
          symbol: sym,
          bias: normBias3(obj.bias),
          confidence: capConf(Number(obj.confidence)),
          rationale: cleanText(obj.rationale, 240) || 'Tied to verified macro data release.',
        };
      })
      .filter((x): x is { symbol: string; bias: 'BUY' | 'SELL' | 'NEUTRAL'; confidence: number; rationale: string } => x !== null);

    const rcRaw = (parsed.risk_controls && typeof parsed.risk_controls === 'object'
      ? parsed.risk_controls
      : {}) as Record<string, unknown>;
    let execMode: 'EXECUTE_ALLOWED' | 'WAIT_FOR_SPREAD_SETTLE' | 'BLOCK_TRADES' =
      rcRaw.execution_mode === 'EXECUTE_ALLOWED' ||
      rcRaw.execution_mode === 'WAIT_FOR_SPREAD_SETTLE' ||
      rcRaw.execution_mode === 'BLOCK_TRADES'
        ? rcRaw.execution_mode
        : 'WAIT_FOR_SPREAD_SETTLE';
    let cooldownMin = Number.isFinite(Number(rcRaw.recommended_cooldown_minutes))
      ? Math.max(0, Math.min(120, Math.round(Number(rcRaw.recommended_cooldown_minutes))))
      : spikeActive
        ? 3
        : 0;
    let whipsawWarning = Boolean(rcRaw.whipsaw_warning) || surpriseFactor === 'MIXED_WHIPSAW';

    // HARD SERVER-SIDE GUARDRAILS
    const isPastSettled =
      staleData ||
      (secondsSinceRelease !== null && secondsSinceRelease > 1800) ||
      impact === 'Low';

    if (spikeActive) {
      execMode = 'WAIT_FOR_SPREAD_SETTLE';
      cooldownMin = Math.max(3, cooldownMin);
    } else if (isPastSettled) {
      cooldownMin = 0;
    }

    if (surpriseFactor === 'MIXED_WHIPSAW') {
      execMode = 'BLOCK_TRADES';
      whipsawWarning = true;
      if (isPastSettled) cooldownMin = 0;
    }

    const finalStatus: 'ANALYZED' | 'WAIT_NO_DATA' | 'STALE_DATA' = staleData
      ? 'STALE_DATA'
      : parsed.status === 'WAIT_NO_DATA'
        ? 'WAIT_NO_DATA'
        : 'ANALYZED';

    if (finalStatus === 'WAIT_NO_DATA') {
      const activeWaitWindow =
        impact === 'High' &&
        secondsSinceRelease !== null &&
        secondsSinceRelease >= -900 &&
        secondsSinceRelease <= 900;
      execMode = activeWaitWindow ? 'BLOCK_TRADES' : 'WAIT_FOR_SPREAD_SETTLE';
      cooldownMin = activeWaitWindow ? Math.max(5, Math.min(15, cooldownMin || 15)) : 0;
    }

    const topImpact = assetImpacts[0];
    const topAction: 'BUY' | 'SELL' | 'WAIT' =
      !topImpact || topImpact.bias === 'NEUTRAL' ? 'WAIT' : topImpact.bias;
    const topConf = topImpact ? topImpact.confidence : primaryCurrencyBias.strength_score;

    const geminiVote: EngineVote = {
      id: 'gemini',
      engine: 'Google Gemini',
      group: 'llm',
      mode: 'live_api',
      role: 'Primary Institutional Macro LLM',
      status: 'completed',
      verdict: `${topAction} ${topImpact?.symbol ?? primaryCandidate}`,
      direction: topAction === 'WAIT' ? 'NEUTRAL' : topAction,
      confidence: topConf,
      summary: cleanText(parsed.reason, 220),
    };

    const engines: EngineVote[] = [
      optionalLlms[0],
      geminiVote,
      optionalLlms[1],
      optionalLlms[2],
      optionalLlms[3],
      optionalLlms[4],
      optionalLlms[5],
      ...builtInMacroVotes,
    ];
    const consensus = computeEnsembleConsensus(engines);

    const topMarketBias =
      topAction === 'WAIT'
        ? 'Neutral'
        : topAction === 'BUY'
          ? topConf >= 85
            ? 'Strong Bullish'
            : 'Bullish'
          : topConf >= 85
            ? 'Strong Bearish'
            : 'Bearish';
    const strictReport = buildStrictMacroReport({
      eventName: cleanText(parsed.event_name, 160) || eventName,
      currency,
      actual: actual || (isHeadline ? 'Headline Only' : 'Pending'),
      forecast,
      previous: revisionNote ? `${previous} (${revisionNote})` : previous,
      hasRevision: hasRevisionDetected,
      marketBias: topMarketBias,
      signal: topAction,
      targetAsset: targetAssetInput || topImpact?.symbol || primaryCandidate,
      confidence: topConf,
      reasoning: [
        cleanText(parsed.reason, 300) || `Actual (${actual || 'Headline'}) vs Forecast (${forecast}) evaluated strictly from live input.`,
        `${primaryCurrencyBias.currency} rate-expectation bias: ${primaryCurrencyBias.direction} (${primaryCurrencyBias.strength_score}% strength).`,
        topImpact?.rationale || 'Confirm cross-asset reaction across USD pairs, XAU/USD, and US indices before entry.',
      ],
      riskWarning: spikeActive
        ? `Release is ${secondsSinceRelease}s old (< 3 minutes). High spread-widening, slippage, and whipsaw risk — wait ${cooldownMin} min for stabilization before executing.`
        : whipsawWarning
          ? 'Revision or mixed data creates whipsaw/fakeout risk. Wait for candle close confirmation and tighten invalidation risk.'
          : cleanText(parsed.timing, 200) || 'Monitor spread widening and invalidate if price breaks back through the pre-release level.',
    });

    res.json({
      analysis: {
        eventId: eventId || `${currency}-${eventName.slice(0, 24)}`,
        status: finalStatus,
        event_name: cleanText(parsed.event_name, 160) || eventName,
        surprise_factor: surpriseFactor,
        primary_currency_bias: primaryCurrencyBias,
        asset_impacts: assetImpacts,
        risk_controls: {
          execution_mode: execMode,
          recommended_cooldown_minutes: cooldownMin,
          whipsaw_warning: whipsawWarning,
        },
        trade_action: execMode === 'BLOCK_TRADES' ? 'BLOCK_TRADES' : 'ALLOW',
        stale_data: staleData,
        source_verified: sourceVerified,
        source_name: sourceName,
        action: topAction,
        primarySymbol: targetAssetInput || topImpact?.symbol || primaryCandidate,
        confidence: topConf,
        reason:
          cleanText(parsed.reason, 480) ||
          topImpact?.rationale ||
          'Institutional analysis based strictly on verified live data.',
        bullishCase:
          cleanText(parsed.bullishCase, 240) ||
          'Stronger-than-expected hawkish catalyst supports currency strength.',
        bearishCase:
          cleanText(parsed.bearishCase, 240) ||
          'Softer-than-expected dovish catalyst pressures the currency.',
        volatility:
          impact === 'High' ? (whipsawWarning ? 'Extreme' : 'High') : impact === 'Medium' ? 'Moderate' : 'Low',
        timing:
          cleanText(parsed.timing, 200) ||
          (execMode === 'WAIT_FOR_SPREAD_SETTLE'
            ? `Wait ${cooldownMin} min for spread to settle before entry.`
            : execMode === 'BLOCK_TRADES'
              ? 'Trades blocked by risk guardrail.'
              : 'Execution allowed within normal risk limits.'),
        livePriceContext:
          currentPriceInput
            ? `${targetAssetInput || primaryCandidate}: ${currentPriceInput}${livePriceContext ? ` · ${livePriceContext}` : ''}`
            : livePriceContext || undefined,
        affectedPairs: assetImpacts.slice(0, 4).map((imp) => ({
          symbol: imp.symbol,
          bias: imp.bias === 'NEUTRAL' ? 'WAIT' : imp.bias,
          reason: imp.rationale,
        })),
        engines,
        consensus,
        strict_report: strictReport,
        analyzedAt: currentTimeUtc,
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    res.status(500).json({ error: `Institutional news analysis failed: ${message}` });
  }
});

// Pre-Release News Scenario Outlook ("News Predict") — conditional IF-Beat / IF-Miss outlook ONLY while unreleased.
// Automatically returns cleared: true once an event is released or has an Actual figure.
app.post('/api/ai/predict-news-outlook', async (req: Request, res: Response) => {
  const eventObj = (req.body?.event ?? {}) as Record<string, unknown>;
  const eventId = cleanText(eventObj.id, 100);
  const title = cleanText(eventObj.title, 180);
  const currency = cleanText(eventObj.currency, 10).toUpperCase() || 'USD';
  const impact = eventObj.impact === 'High' || eventObj.impact === 'Medium' ? eventObj.impact : 'Low';
  const forecast = cleanText(eventObj.forecast, 48) || 'N/A';
  const previous = cleanText(eventObj.previous, 48) || 'N/A';
  const actual = cleanText(eventObj.actual, 48);
  const rawTime = cleanText(eventObj.event_time_utc, 40);
  const ts = rawTime ? Date.parse(rawTime) : NaN;
  const isReleased =
    Boolean(actual && actual !== '—' && actual.toLowerCase() !== 'pending') ||
    (Number.isFinite(ts) && Date.now() >= ts);

  if (!title) {
    res.status(400).json({ error: 'Event title is required for pre-release outlook.' });
    return;
  }

  if (isReleased) {
    res.json({
      cleared: true,
      eventId,
      reason: 'This event has already been released. Pre-release outlook was cleared automatically — use Analyze Live or Enter Actual for post-release analysis.',
    });
    return;
  }

  if (/bank holiday/i.test(title)) {
    res.json({
      cleared: false,
      outlook: {
        eventId,
        title,
        currency,
        impact,
        forecast,
        previous,
        event_time_utc: Number.isFinite(ts) ? new Date(ts).toISOString() : undefined,
        status: 'PRE_RELEASE_OUTLOOK',
        headline_summary: 'Bank Holiday — thinner liquidity expected; no macro figure release.',
        bias_if_beat: 'N/A (No numerical print)',
        bias_if_miss: 'N/A (No numerical print)',
        in_line_bias: 'Neutral / Low volume range',
        volatility_expectation: 'Low',
        affected_symbols: CURRENCY_SYMBOL_MAP[currency] ?? ['XAU/USD', 'EUR/USD'],
        risk_warning: 'Watch for slightly wider spreads during holiday sessions.',
        generatedAt: new Date().toISOString(),
      },
    });
    return;
  }

  if (!process.env.GEMINI_API_KEY) {
    res.status(503).json({
      error: 'Pre-release News Outlook requires GEMINI_API_KEY in Settings > Secrets.',
    });
    return;
  }

  const affectedSymbols = CURRENCY_SYMBOL_MAP[currency] ?? ['XAU/USD', 'EUR/USD', 'GBP/USD'];
  const prompt =
    `Event (UNRELEASED): ${title} (${currency}, ${impact} impact)\n` +
    `Scheduled Forecast: ${forecast} | Previous: ${previous}\n` +
    `Affected Symbols: ${affectedSymbols.join(', ')}\n\n` +
    'Generate a STRICTLY CONDITIONAL Pre-Release Scenario Outlook based ONLY on economic theory and Forecast vs Previous. ' +
    'NEVER predict or invent an Actual figure. Clearly state how markets typically react IF Actual beats Forecast vs IF Actual misses Forecast vs IF In-Line.';

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction:
        'You are an institutional macro strategist preparing a conditional PRE-RELEASE scenario plan before an economic release. ' +
        'STRICT ANTI-HALLUCINATION RULE: Never invent or claim to know the upcoming Actual figure. Only explain IF-Beat, IF-Miss, and IF-In-Line scenarios clearly and concisely.',
      generation_config: { thinking_level: 'low' },
      input: prompt,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            headline_summary: { type: 'string' },
            bias_if_beat: { type: 'string' },
            bias_if_miss: { type: 'string' },
            in_line_bias: { type: 'string' },
            volatility_expectation: { type: 'string', enum: ['High', 'Moderate', 'Low'] },
            risk_warning: { type: 'string' },
          },
          required: [
            'headline_summary',
            'bias_if_beat',
            'bias_if_miss',
            'in_line_bias',
            'volatility_expectation',
            'risk_warning',
          ],
        },
      },
    });
    const parsed = safeJsonObject(interaction.output_text || '{}');
    res.json({
      cleared: false,
      outlook: {
        eventId,
        title,
        currency,
        impact,
        forecast,
        previous,
        event_time_utc: Number.isFinite(ts) ? new Date(ts).toISOString() : undefined,
        status: 'PRE_RELEASE_OUTLOOK',
        headline_summary: cleanText(parsed.headline_summary, 280),
        bias_if_beat: cleanText(parsed.bias_if_beat, 260),
        bias_if_miss: cleanText(parsed.bias_if_miss, 260),
        in_line_bias: cleanText(parsed.in_line_bias, 220),
        volatility_expectation:
          parsed.volatility_expectation === 'High' || parsed.volatility_expectation === 'Moderate'
            ? parsed.volatility_expectation
            : 'Low',
        affected_symbols: affectedSymbols.slice(0, 4),
        risk_warning: cleanText(parsed.risk_warning, 240),
        generatedAt: new Date().toISOString(),
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    res.status(500).json({ error: `Pre-release outlook failed: ${message}` });
  }
});

// Engine 2: Jessica Vision — Multimodal Chart Screenshot Analyzer (TradingView, MT4/MT5, Exnova, Olymp Trade, Pocket Option, OTC)
const ALLOWED_VISION_MIME = new Set(['image/png', 'image/jpeg', 'image/webp']);

function normalizeImagePayload(rawMime: unknown, rawData: unknown): { mimeType: 'image/png' | 'image/jpeg' | 'image/webp'; base64: string } | null {
  if (typeof rawData !== 'string') return null;
  let detectedMime = typeof rawMime === 'string' ? rawMime.trim().toLowerCase() : '';
  let base64 = rawData.trim();

  const dataUriMatch = base64.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/s);
  if (dataUriMatch) {
    if (!detectedMime || !ALLOWED_VISION_MIME.has(detectedMime)) {
      detectedMime = dataUriMatch[1].toLowerCase();
    }
    base64 = dataUriMatch[2].trim();
  }

  if (detectedMime === 'image/jpg') detectedMime = 'image/jpeg';
  if (!ALLOWED_VISION_MIME.has(detectedMime)) return null;

  // Strip whitespace/newlines that some clipboard encoders insert
  base64 = base64.replace(/\s+/g, '');
  if (!base64 || base64.length < 100) return null;
  if (!/^[A-Za-z0-9+/=]+$/.test(base64)) return null;

  return {
    mimeType: detectedMime as 'image/png' | 'image/jpeg' | 'image/webp',
    base64,
  };
}

function safeJsonObject(raw: string): Record<string, unknown> {
  const cleaned = raw
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const parsed = JSON.parse(cleaned);
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
}

function toStringArray(val: unknown, maxItems = 8): string[] {
  if (!Array.isArray(val)) return [];
  return val
    .slice(0, maxItems)
    .map((item) => cleanText(typeof item === 'string' ? item : String(item ?? ''), 160))
    .filter(Boolean);
}

app.post('/api/ai/vision-analyze', async (req: Request, res: Response) => {
  if (!process.env.GEMINI_API_KEY) {
    res.status(503).json({
      error: 'Vision analysis requires the server GEMINI_API_KEY in AI Studio Settings > Secrets.',
    });
    return;
  }

  const body = req.body ?? {};
  const normalized = normalizeImagePayload(body.mimeType, body.imageBase64);
  const symbol = cleanText(body.symbol, 32) || 'Chart Screenshot';
  const timeframe = cleanText(body.timeframe, 16) || 'Auto';
  const broker = cleanText(body.broker, 32) || 'Auto-detect';
  const minConfidence = Number.isFinite(Number(body.minConfidence)) ? Math.max(50, Math.min(95, Number(body.minConfidence))) : 80;

  if (!normalized) {
    res.status(400).json({ error: 'Unsupported or invalid image. Upload or paste a PNG, JPEG, or WebP screenshot.' });
    return;
  }
  if (normalized.base64.length > 7_000_000) {
    res.status(400).json({ error: 'Image is too large (over 5 MB decoded). Please crop or compress the screenshot.' });
    return;
  }

  const systemPrompt =
    'You are Jessica Vision, an institutional Smart Money Concepts (SMC) chart screenshot analyst. ' +
    'Inspect the uploaded chart image (TradingView, MT4, MT5, Exnova, Olymp Trade, Pocket Option, or OTC). ' +
    'Read the visible right-hand price axis, ticker/timeframe headers, trend direction, support/resistance, trendlines, liquidity sweeps, unmitigated Order Blocks, Fair Value Gaps (FVG), and candlestick rejection wicks. ' +
    `Apply strict discipline: if the image is blurry, lacks price context, has conflicting structure, or confidence is below ${minConfidence}%, you MUST output direction: "WAIT". ` +
    'Always enforce a minimum 1:2 Risk-to-Reward ratio to TP2 when giving an actionable BUY/SELL trade plan. ' +
    'Also recommend an honest binary/short-expiry horizon if applicable (e.g. "30s", "1m", "5m", "15m", or "Swing / N/A"). Never fabricate prices that are not visibly anchored on the chart axis.';

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: systemPrompt,
      generation_config: {
        thinking_level: 'low',
      },
      input: [
        {
          type: 'image',
          mime_type: normalized.mimeType,
          data: normalized.base64,
        },
        {
          type: 'text',
          text:
            `Analyze this chart screenshot. User hint symbol: "${symbol}", timeframe: "${timeframe}", broker/platform: "${broker}". ` +
            'Return strict JSON matching the schema.',
        },
      ],
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            platformDetected: { type: 'string' },
            symbol: { type: 'string' },
            timeframe: { type: 'string' },
            direction: { type: 'string', enum: ['BUY', 'SELL', 'WAIT'] },
            entry: { type: 'string' },
            stopLoss: { type: 'string' },
            tp1: { type: 'string' },
            tp2: { type: 'string' },
            tp3: { type: 'string' },
            riskReward: { type: 'string' },
            confidence: { type: 'number' },
            suggestedExpiry: { type: 'string' },
            invalidationZone: { type: 'string' },
            visiblePatterns: { type: 'array', items: { type: 'string' } },
            smcZones: { type: 'array', items: { type: 'string' } },
            breakdown: { type: 'string' },
          },
          required: [
            'platformDetected',
            'symbol',
            'timeframe',
            'direction',
            'entry',
            'stopLoss',
            'tp1',
            'tp2',
            'tp3',
            'riskReward',
            'confidence',
            'suggestedExpiry',
            'invalidationZone',
            'visiblePatterns',
            'smcZones',
            'breakdown',
          ],
        },
      },
    });

    const raw = interaction.output_text?.trim();
    if (!raw) {
      res.status(502).json({ error: 'Vision analysis returned an empty response. Please try again.' });
      return;
    }
    const parsed = safeJsonObject(raw);
    const conf = Math.max(0, Math.min(100, Math.round(Number(parsed.confidence) || 0)));
    const rawDir = typeof parsed.direction === 'string' ? parsed.direction.toUpperCase() : 'WAIT';
    const safeDirection: 'BUY' | 'SELL' | 'WAIT' =
      conf < minConfidence ? 'WAIT' : rawDir === 'BUY' || rawDir === 'SELL' ? rawDir : 'WAIT';

    res.json({
      plan: {
        platformDetected: cleanText(parsed.platformDetected, 80) || broker,
        symbol: cleanText(parsed.symbol, 64) || symbol,
        timeframe: cleanText(parsed.timeframe, 40) || timeframe,
        direction: safeDirection,
        entry: cleanText(parsed.entry, 64) || 'N/A',
        stopLoss: cleanText(parsed.stopLoss, 64) || 'N/A',
        tp1: cleanText(parsed.tp1, 64) || 'N/A',
        tp2: cleanText(parsed.tp2, 64) || 'N/A',
        tp3: cleanText(parsed.tp3, 64) || 'N/A',
        riskReward: cleanText(parsed.riskReward, 40) || 'N/A',
        confidence: conf,
        suggestedExpiry: cleanText(parsed.suggestedExpiry, 48) || 'N/A',
        invalidationZone: cleanText(parsed.invalidationZone, 96) || 'N/A',
        visiblePatterns: toStringArray(parsed.visiblePatterns),
        smcZones: toStringArray(parsed.smcZones),
        breakdown: cleanText(parsed.breakdown, 1200) || 'No detailed breakdown returned.',
        analyzedAt: new Date().toISOString(),
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown vision error';
    if (message.includes('API_KEY_INVALID') || message.includes('PERMISSION_DENIED')) {
      res.status(403).json({ error: 'Please verify GEMINI_API_KEY in AI Studio Settings > Secrets.' });
      return;
    }
    if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
      res.status(429).json({ error: 'Gemini rate limit reached. Wait a few seconds and retry scanning.' });
      return;
    }
    res.status(500).json({ error: `Vision analysis failed: ${message}` });
  }
});

// Engine 3: Prompt Trading — Plain-English Strategy Compiler to Visual Rule Graph + MQL5 EA + Pine Script v5
app.post('/api/ai/build-strategy', async (req: Request, res: Response) => {
  if (!process.env.GEMINI_API_KEY) {
    res.status(503).json({
      error: 'Strategy builder requires the server GEMINI_API_KEY in Settings > Secrets.',
    });
    return;
  }

  const prompt = cleanText(req.body?.prompt, 1500);
  const selectedTags = Array.isArray(req.body?.selectedTags)
    ? req.body.selectedTags.slice(0, 25).map((t: unknown) => cleanText(t, 40)).filter(Boolean)
    : [];

  if (!prompt && selectedTags.length === 0) {
    res.status(400).json({ error: 'Describe your trading strategy or select at least one chip.' });
    return;
  }

  const systemPrompt =
    'You are an institutional quantitative developer compiling plain-English trading rules into: ' +
    '1) a structured strategy profile, 2) visual Rule Graph nodes (ENTRY, FILTER, SESSION, EXIT, RISK), ' +
    '3) clean compilable MQL5 Expert Advisor starter code (MetaTrader 5, using risk % sizing and SL/TP), and ' +
    '4) clean TradingView Pine Script v5 strategy code. Never include hardcoded API keys or passwords. Return strict JSON.';

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: systemPrompt,
      input:
        `Plain-English Strategy Prompt: "${prompt}"\n` +
        `Selected Indicator/SMC/Session Chips: ${selectedTags.length > 0 ? selectedTags.join(', ') : 'None'}\n` +
        'Compile this strategy and return JSON matching the schema.',
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            summary: { type: 'string' },
            biasMode: { type: 'string', enum: ['TREND_FOLLOW', 'MEAN_REVERSION', 'SMC_CONFLUENCE', 'BREAKOUT'] },
            preferredSessions: { type: 'array', items: { type: 'string' } },
            minConfidence: { type: 'number' },
            requiredSignals: { type: 'array', items: { type: 'string' } },
            nodes: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  stage: { type: 'string', enum: ['ENTRY', 'FILTER', 'SESSION', 'EXIT', 'RISK'] },
                  label: { type: 'string' },
                  detail: { type: 'string' },
                },
                required: ['id', 'stage', 'label', 'detail'],
              },
            },
            mql5Code: { type: 'string' },
            pineScriptCode: { type: 'string' },
          },
          required: [
            'name',
            'summary',
            'biasMode',
            'preferredSessions',
            'minConfidence',
            'requiredSignals',
            'nodes',
            'mql5Code',
            'pineScriptCode',
          ],
        },
      },
    });

    const raw = interaction.output_text?.trim();
    if (!raw) {
      res.status(502).json({ error: 'Strategy compiler returned an empty response.' });
      return;
    }
    const parsed = safeJsonObject(raw);
    const minConfidence = Math.max(60, Math.min(95, Math.round(Number(parsed.minConfidence) || 80)));

    res.json({
      strategy: {
        id: `strat-${Date.now()}`,
        prompt: prompt || selectedTags.join(', '),
        ...parsed,
        name: cleanText(parsed.name, 80) || 'Custom Strategy',
        summary: cleanText(parsed.summary, 400) || '',
        nodes: Array.isArray(parsed.nodes) ? parsed.nodes : [],
        preferredSessions: toStringArray(parsed.preferredSessions, 6),
        requiredSignals: toStringArray(parsed.requiredSignals, 12),
        mql5Code: typeof parsed.mql5Code === 'string' ? parsed.mql5Code : '',
        pineScriptCode: typeof parsed.pineScriptCode === 'string' ? parsed.pineScriptCode : '',
        minConfidence,
        createdAt: new Date().toISOString(),
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    res.status(500).json({ error: `Strategy compilation failed: ${message}` });
  }
});

// Talk with Jessica — Multi-Engine Voice + Chat Trading Copilot grounded in ALL strategies, scanner, news, risk & live MT5 status
app.post('/api/ai/jessica-chat', async (req: Request, res: Response) => {
  if (!process.env.GEMINI_API_KEY) {
    res.status(503).json({
      error: 'Jessica AI chat requires the server GEMINI_API_KEY in Settings > Secrets.',
    });
    return;
  }

  const message = cleanText(req.body?.message, 1000);
  if (!message) {
    res.status(400).json({ error: 'Please enter or speak a question for Jessica.' });
    return;
  }

  const history = Array.isArray(req.body?.history)
    ? req.body.history.slice(-20).map((m: Record<string, unknown>) => ({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        text: cleanText(m.text, 600),
      }))
    : [];

  const telemetry = req.body?.telemetry && typeof req.body.telemetry === 'object' ? req.body.telemetry : {};
  const tRec = telemetry as Record<string, unknown>;

  const systemPrompt =
    'You are Jessica AI, a senior institutional quantitative analyst and calm, disciplined voice & chat trading copilot inside AegisQuant Trader. ' +
    'Tone: crisp, objective, professional, zero hype, zero filler, zero slang — speak like a seasoned proprietary trading desk strategist. ' +
    'Evaluate ALL verified live telemetry before answering: the 12-Engine Institutional Processor (E01–E12 pass count, failed engines, trade_mode_allowed), the dedicated 1H Entry signal, Live Market Regime (Kaufman Efficiency Ratio, Z-Score exhaustion, ATR ratio, wick pressure), 1W–1m multi-timeframe alignment, 10 quantitative engines, live Economic Calendar (upcoming high-impact events AND recent released Actual prints), account risk/drawdown guards, and MT5 Bridge connection status. ' +
    'When asked about a trade or market condition, always state: (1) Clear stance (ENTER / WAIT / STOP_TRADING), (2) Key evidence (12-Engine score, 1H alignment, regime/ER/Z-Score, or blocking news), and (3) Exact risk guardrail or failed engines to watch. ' +
    'You can propose real executable actions via suggestedAction: ' +
    '- ANALYZE_ALL: runs a full live scan across all open markets, all 12 strategies, and all active AI & quant engines. ' +
    '- EXECUTE_BEST_MT5: places the single best confirmed trade directly on the connected MT5 account (only when MT5 is connected, Algo Trading is ON, and all risk/news guards pass; UI always requires explicit confirmation). ' +
    '- RUN_QUICK_MT5: starts the guarded continuous Quick Money auto-scanner & MT5 executor. ' +
    '- STOP_QUICK: stops the Quick Money auto-scanner immediately. ' +
    '- NAVIGATE: opens terminal, vision, builder, binary, scanner, positions, risk, news, or backtest. ' +
    '- OPEN_SETTINGS: opens Settings (MT5 Bridge connection, API status, PropPass risk limits, webhook). ' +
    'NEVER guarantee profits, NEVER invent live prices, Actual prints, tickets, or balances, and NEVER ask the user to paste API keys into chat. ' +
    'Keep replies concise (2–4 crisp institutional sentences ideal for voice playback). ' +
    'ALWAYS enforce live risk guards: if dailyKillSwitchHit is true or newsBlocked is true, return stance: "STOP_TRADING" and NEVER suggest EXECUTE_BEST_MT5 or RUN_QUICK_MT5. ' +
    'If twelveEngineSummary shows MISSING_DATA_ABORT, state which required fields are missing and advise WAIT. ' +
    'If MT5 is NOT connected and the user asks to execute on MT5, clearly state MT5 Bridge is disconnected and suggest OPEN_SETTINGS. ' +
    'Only return stance: "ENTER" when alignment, regime quality, R:R, news shield, and daily loss guard all pass.';

  const conversationReplay = history
    .map((h: { role: string; text: string }) => `${h.role === 'assistant' ? 'Jessica' : 'Trader'}: ${h.text}`)
    .join('\n');

  const inputPrompt =
    `Full Live Workspace Telemetry:\n${JSON.stringify(telemetry).slice(0, 7500)}\n\n` +
    (conversationReplay ? `Recent Chat:\n${conversationReplay}\n\n` : '') +
    `Trader says: "${message}"\nReturn strict JSON matching the schema.`;

  const peerPrompt =
    `Trader asked: "${message}". Live snapshot: symbol=${String(tRec.symbol ?? 'N/A')} tf=${String(tRec.timeframe ?? 'N/A')} ` +
    `dir=${String(tRec.signalDirection ?? 'NEUTRAL')} conf=${String(tRec.confidence ?? 0)}% ` +
    `mt5Connected=${String(tRec.mt5Connected ?? false)} newsBlocked=${String(tRec.newsBlocked ?? false)} ` +
    `killSwitch=${String(tRec.dailyKillSwitchHit ?? false)}. ` +
    `Reply starting with BUY, SELL, or WAIT followed by one concise sentence on trade quality and risk.`;

  const ALLOWED_TABS = new Set(['terminal', 'vision', 'builder', 'binary', 'scanner', 'positions', 'risk', 'news', 'backtest']);
  const ALLOWED_ACTIONS = new Set([
    'NAVIGATE',
    'OPEN_SETTINGS',
    'ANALYZE_ALL',
    'EXECUTE_BEST_MT5',
    'RUN_QUICK_MT5',
    'STOP_QUICK',
    'NONE',
  ]);

  try {
    const [interaction, optionalLlms] = await Promise.all([
      ai.interactions.create({
        model: 'gemini-helium',
        system_instruction: systemPrompt,
        generation_config: { thinking_level: 'low' },
        input: inputPrompt,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              reply: { type: 'string' },
              stance: { type: 'string', enum: ['ENTER', 'WAIT', 'STOP_TRADING'] },
              confidence: { type: 'number' },
              suggestedAction: {
                type: 'object',
                properties: {
                  type: {
                    type: 'string',
                    enum: ['NAVIGATE', 'OPEN_SETTINGS', 'ANALYZE_ALL', 'EXECUTE_BEST_MT5', 'RUN_QUICK_MT5', 'STOP_QUICK', 'NONE'],
                  },
                  tab: {
                    type: 'string',
                    enum: ['terminal', 'vision', 'builder', 'binary', 'scanner', 'positions', 'risk', 'news', 'backtest'],
                  },
                  symbol: { type: 'string' },
                  direction: { type: 'string', enum: ['BUY', 'SELL'] },
                  label: { type: 'string' },
                },
                required: ['type'],
              },
            },
            required: ['reply', 'stance'],
          },
        },
      }),
      runOptionalCloudLlms(systemPrompt, peerPrompt),
    ]);

    const raw = interaction.output_text?.trim();
    if (!raw) {
      res.status(502).json({ error: 'Jessica returned an empty response.' });
      return;
    }
    const parsed = safeJsonObject(raw);
    let stance: 'ENTER' | 'WAIT' | 'STOP_TRADING' =
      parsed.stance === 'ENTER' || parsed.stance === 'STOP_TRADING' ? parsed.stance : 'WAIT';
    const hardBlocked = tRec.dailyKillSwitchHit === true || tRec.newsBlocked === true;
    if (hardBlocked) {
      stance = 'STOP_TRADING';
    }

    const geminiVote: EngineVote = {
      id: 'gemini',
      engine: 'Google Gemini',
      group: 'llm',
      mode: 'live_api',
      role: 'Primary Voice & Copilot LLM',
      status: 'completed',
      verdict: stance,
      direction:
        stance === 'ENTER' && (tRec.signalDirection === 'BUY' || tRec.signalDirection === 'SELL')
          ? (tRec.signalDirection as EngineDirection)
          : 'NEUTRAL',
      summary: cleanText(parsed.reply, 200),
    };
    const allVotes: EngineVote[] = [optionalLlms[0], geminiVote, ...optionalLlms.slice(1)];
    const activeLlms = allVotes.filter((v) => v.status === 'completed');
    const erroredLlms = allVotes.filter((v) => v.status === 'error').length;
    const quantCount = Number(tRec.quantEnginesCount) || 10;
    const strategiesCount = Array.isArray(tRec.allStrategies) ? tRec.allStrategies.length : 12;
    const enginesSummary = `${activeLlms.length} live LLM(s) + ${quantCount} quant + ${strategiesCount} strategies${
      erroredLlms > 0 ? ` (${erroredLlms} optional key offline)` : ''
    }`;

    let suggestedAction:
      | {
          type: 'NAVIGATE' | 'OPEN_SETTINGS' | 'ANALYZE_ALL' | 'EXECUTE_BEST_MT5' | 'RUN_QUICK_MT5' | 'STOP_QUICK' | 'NONE';
          tab?: string;
          symbol?: string;
          direction?: 'BUY' | 'SELL';
          label?: string;
        }
      | undefined;

    if (parsed.suggestedAction && typeof parsed.suggestedAction === 'object') {
      const sa = parsed.suggestedAction as Record<string, unknown>;
      const rawType = typeof sa.type === 'string' && ALLOWED_ACTIONS.has(sa.type) ? sa.type : 'NONE';
      if (rawType === 'OPEN_SETTINGS') {
        suggestedAction = {
          type: 'OPEN_SETTINGS',
          label: cleanText(sa.label, 38) || 'Open MT5 & Settings',
        };
      } else if (rawType === 'NAVIGATE' && typeof sa.tab === 'string' && ALLOWED_TABS.has(sa.tab)) {
        suggestedAction = {
          type: 'NAVIGATE',
          tab: sa.tab,
          label: cleanText(sa.label, 38) || `Open ${sa.tab}`,
        };
      } else if (rawType === 'ANALYZE_ALL') {
        suggestedAction = {
          type: 'ANALYZE_ALL',
          label: cleanText(sa.label, 42) || 'Analyze All Markets & Engines',
        };
      } else if (rawType === 'STOP_QUICK') {
        suggestedAction = {
          type: 'STOP_QUICK',
          label: cleanText(sa.label, 38) || 'Stop Quick Bot',
        };
      } else if (rawType === 'EXECUTE_BEST_MT5' && !hardBlocked) {
        if (tRec.mt5Connected === true && tRec.mt5TradeAllowed === true) {
          suggestedAction = {
            type: 'EXECUTE_BEST_MT5',
            symbol: typeof sa.symbol === 'string' ? cleanText(sa.symbol, 20) : undefined,
            direction: sa.direction === 'BUY' || sa.direction === 'SELL' ? sa.direction : undefined,
            label: cleanText(sa.label, 42) || 'Confirm & Execute Best on MT5',
          };
        } else {
          suggestedAction = {
            type: 'OPEN_SETTINGS',
            label: 'Connect MT5 Bridge',
          };
        }
      } else if (rawType === 'RUN_QUICK_MT5' && !hardBlocked) {
        suggestedAction = {
          type: 'RUN_QUICK_MT5',
          label:
            cleanText(sa.label, 42) ||
            (tRec.mt5Connected === true && tRec.mt5TradeAllowed === true
              ? 'Start Quick Bot (MT5 Live)'
              : 'Start Quick Bot (Paper)'),
        };
      }
    }

    res.json({
      reply: cleanText(parsed.reply, 1200) || 'Standing by — review your chart and risk rules.',
      stance,
      confidence: Number.isFinite(Number(parsed.confidence))
        ? Math.max(0, Math.min(100, Math.round(Number(parsed.confidence))))
        : undefined,
      enginesSummary,
      engines: allVotes,
      suggestedAction,
    });
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : 'Unknown error';
    res.status(500).json({ error: `Jessica chat failed: ${errMsg}` });
  }
});

// Safe SSRF-guarded HTTPS Webhook Bridge (MetaApi / PineConnector / custom webhook endpoint)
function isDisallowedIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase();
  if (!normalized) return true;
  if (normalized === '::1' || normalized === '::' || normalized.startsWith('fc') || normalized.startsWith('fd') || normalized.startsWith('fe80:')) {
    return true;
  }
  const v4 = normalized.startsWith('::ffff:') ? normalized.slice(7) : normalized;
  if (net.isIPv4(v4)) {
    const parts = v4.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
  }
  return false;
}

async function validateWebhookTarget(rawUrl: string): Promise<{ ok: true; url: URL } | { ok: false; error: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, error: 'Webhook URL is invalid.' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Webhook URL must use HTTPS.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Webhook URL must not include embedded credentials.' };
  }
  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return { ok: false, error: 'Private or local webhook hosts are not allowed.' };
  }
  if (net.isIP(host) && isDisallowedIp(host)) {
    return { ok: false, error: 'Private or loopback IP addresses are not allowed.' };
  }
  try {
    const resolved = await dns.lookup(host, { all: true });
    if (!resolved.length || resolved.some((r) => isDisallowedIp(r.address))) {
      return { ok: false, error: 'Webhook host resolved to a restricted network address.' };
    }
  } catch {
    return { ok: false, error: 'Could not resolve webhook hostname.' };
  }
  return { ok: true, url: parsed };
}

app.post('/api/webhook/send', async (req: Request, res: Response) => {
  const webhookUrl = typeof req.body?.webhookUrl === 'string' ? req.body.webhookUrl.trim() : '';
  const payload = req.body?.payload;
  if (!webhookUrl) {
    res.status(400).json({ error: 'Please provide an HTTPS webhook URL in Settings.' });
    return;
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    res.status(400).json({ error: 'Invalid webhook JSON payload.' });
    return;
  }

  const check = await validateWebhookTarget(webhookUrl);
  if (!check.ok) {
    res.status(400).json({ error: check.error });
    return;
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    const bodyStr = JSON.stringify(payload).slice(0, 16_000);
    const outRes = await fetch(check.url.toString(), {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'user-agent': 'AegisQuant-WebhookBridge/1.0',
      },
      body: bodyStr,
      redirect: 'error',
      signal: ctrl.signal,
    });
    const textSnippet = cleanText(await outRes.text().catch(() => ''), 240);
    if (!outRes.ok) {
      res.status(502).json({ error: `Webhook returned HTTP ${outRes.status}${textSnippet ? `: ${textSnippet}` : ''}` });
      return;
    }
    res.json({ ok: true, status: outRes.status, responseSnippet: textSnippet || 'Delivered' });
  } catch (err: unknown) {
    const msg = err instanceof Error && err.name === 'AbortError' ? 'Webhook timed out after 5s.' : 'Webhook delivery failed.';
    res.status(502).json({ error: msg });
  } finally {
    clearTimeout(timer);
  }
});

// Real Admin Email Notification when a new user signs up (pending approval).
// Never fakes email delivery: returns { sent: false, configured: false } if RESEND_API_KEY is missing.
const signupNotifyCooldown = new Map<string, number>();

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

app.post('/api/admin/notify-signup', async (req: Request, res: Response) => {
  const uid = cleanText(req.body?.uid, 128);
  const email = cleanText(req.body?.email, 120).toLowerCase();
  const displayName = cleanText(req.body?.displayName, 80) || 'New Trader';

  if (!uid || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    res.status(400).json({ sent: false, error: 'Valid uid and email are required.' });
    return;
  }

  const now = Date.now();
  const lastSent = signupNotifyCooldown.get(uid) ?? 0;
  if (now - lastSent < 3600_000) {
    res.json({ sent: false, rateLimited: true, message: 'Approval email already requested recently.' });
    return;
  }

  const resendKey = process.env.RESEND_API_KEY?.trim();
  if (!resendKey) {
    res.json({
      sent: false,
      configured: false,
      reason: 'RESEND_API_KEY is not configured in server secrets yet. Approve pending users directly inside the Users & Access tab.',
    });
    return;
  }

  const adminEmails = (
    process.env.ADMIN_NOTIFY_EMAIL?.trim() || 'carlossileny5@gmail.com,mingokhoza@gmail.com'
  )
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
  const recipients = adminEmails.length > 0 ? adminEmails : ['carlossileny5@gmail.com', 'mingokhoza@gmail.com'];
  const fromEmail = process.env.NOTIFY_FROM_EMAIL?.trim() || 'AegisQuant Trader <onboarding@resend.dev>';
  const rawBaseUrl = (process.env.APP_URL?.trim() || '').replace(/\/+$/, '');
  const adminLink = /^https:\/\/[a-zA-Z0-9.-]+/.test(rawBaseUrl) ? `${rawBaseUrl}/?tab=admin` : '';

  const safeName = escapeHtml(displayName);
  const safeEmail = escapeHtml(email);
  const safeTime = escapeHtml(new Date(now).toUTCString());
  const safeLink = adminLink ? escapeHtml(adminLink) : '';

  const html = `
    <div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;background:#0B0F17;color:#E2E8F0;border-radius:12px;border:1px solid #1E293B;">
      <h2 style="margin:0 0 8px;color:#38BDF8;">New Signup Request — AegisQuant Trader</h2>
      <p style="margin:0 0 16px;font-size:14px;color:#94A3B8;">A new account signed up and is locked in <strong>Pending</strong> status waiting for your approval or cancellation.</p>
      <div style="background:#111827;padding:14px 16px;border-radius:8px;border:1px solid #1E293B;font-size:14px;line-height:1.6;">
        <div><strong>Name:</strong> ${safeName}</div>
        <div><strong>Email:</strong> ${safeEmail}</div>
        <div><strong>Requested:</strong> ${safeTime}</div>
      </div>
      ${
        safeLink
          ? `<p style="margin:20px 0 8px;"><a href="${safeLink}" style="display:inline-block;padding:10px 18px;background:#10B981;color:#022C22;font-weight:700;text-decoration:none;border-radius:8px;">Open Admin Access Control (Approve / Block)</a></p>`
          : `<p style="margin:20px 0 8px;font-size:13px;color:#CBD5E1;">Open your AegisQuant Trader app, sign in as admin, and open <strong>Users &amp; Access</strong> to Approve or Block this user.</p>`
      }
      <p style="margin:16px 0 0;font-size:11px;color:#64748B;">For security, approving or blocking requires your verified admin Google Sign-In inside the app.</p>
    </div>
  `;

  try {
    const controller = new AbortController();
    const tId = setTimeout(() => controller.abort(), 8000);
    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: recipients,
        subject: `AegisQuant Signup Approval Needed: ${displayName} (${email})`,
        html,
      }),
      signal: controller.signal,
    });
    clearTimeout(tId);

    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      res.status(502).json({
        sent: false,
        configured: true,
        error: `Email provider rejected request (HTTP ${resp.status}). ${cleanText(errText, 120)}`,
      });
      return;
    }

    if (signupNotifyCooldown.size >= 2000) signupNotifyCooldown.clear();
    signupNotifyCooldown.set(uid, now);
    res.json({ sent: true, configured: true });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Unable to send email notification.';
    res.status(502).json({ sent: false, configured: true, error: msg });
  }
});

async function startServer() {
  if (!isProd) {
    process.env.DISABLE_HMR = process.env.DISABLE_HMR || 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    // Prevent Vite's dev client from opening a dead HMR WebSocket when HMR is disabled
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const transformed = await vite.transformRequest('/@vite/client');
        if (!transformed?.code) {
          next();
          return;
        }
        const safeCode = transformed.code
          .replace(/await\s+wsTransport\.connect\(handlers\);/g, 'return;')
          .replace(/ws\.send\(JSON\.stringify\(data\)\);/g, 'ws?.send(JSON.stringify(data));')
          .replace(/wsTransport\.send\(data\);/g, 'return;')
          .replace(/console\.debug\("\[vite\] connecting\.\.\."\);/g, '');
        res.type('application/javascript').send(safeCode);
      } catch {
        next();
      }
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.use((err: unknown, req: Request, res: Response, _next: express.NextFunction) => {
    const msg = err instanceof Error ? err.message : 'Unexpected server error.';
    console.error(`[Server Error] ${req.method} ${req.path}:`, msg);
    if (res.headersSent) return;
    res.status(500).json({ error: msg });
  });

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AegisQuant Trader server listening on http://localhost:${PORT}`);
  });
}

process.on('unhandledRejection', (reason) => {
  console.error('[Unhandled Rejection]:', reason);
});

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
