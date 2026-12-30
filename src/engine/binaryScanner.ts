import { calcATR, calcEMA, calcMACD, calcRSI, calcSuperTrend } from './strategyEngine';
import type {
  BinaryBrokerOption,
  BinarySignalResult,
  Candle,
  CandleFeedSource,
  SignalDirection,
  Timeframe,
} from '../types/trading';

const EXPIRY_RECOMMENDATIONS: Record<Timeframe, { label: string; seconds: number }> = {
  '1s': { label: '15s', seconds: 15 },
  '5s': { label: '30s', seconds: 30 },
  '15s': { label: '1m', seconds: 60 },
  '1m': { label: '2m – 3m', seconds: 180 },
  '5m': { label: '10m – 15m', seconds: 900 },
  '15m': { label: '30m – 45m', seconds: 2700 },
  '30m': { label: '1h', seconds: 3600 },
  '1H': { label: '2h – 3h', seconds: 7200 },
  '4H': { label: '8h – 12h', seconds: 28800 },
  '1D': { label: '2 – 3 Days', seconds: 172800 },
  '1W': { label: '1 – 2 Weeks', seconds: 604800 },
};

/**
 * Deterministic Binary Options signal scanner computed strictly from real OHLC candles.
 */
export function evaluateBinarySignal(
  symbol: string,
  broker: BinaryBrokerOption,
  timeframe: Timeframe,
  candles: Candle[],
  dataSource: CandleFeedSource,
  minConfidence = 80
): BinarySignalResult {
  const expiry = EXPIRY_RECOMMENDATIONS[timeframe] ?? { label: '5m', seconds: 300 };

  if (candles.length < 30) {
    return {
      symbol,
      broker,
      timeframe,
      action: 'WAIT',
      confidence: 0,
      suggestedExpiry: expiry.label,
      expirySeconds: expiry.seconds,
      trendBias: 'NEUTRAL',
      superTrend: 'NEUTRAL',
      rsi: 50,
      macdHistogram: 0,
      wickRejection: 'Insufficient candles',
      dataSource,
      reason: 'Need at least 30 closed OHLC bars to evaluate momentum.',
      checkedAt: Date.now(),
    };
  }

  const closes = candles.map((c) => c.close);
  const last = candles.length - 1;
  const lastCandle = candles[last];

  const ema9 = calcEMA(closes, 9);
  const ema21 = calcEMA(closes, 21);
  const ema50 = calcEMA(closes, 50);
  const rsiArr = calcRSI(closes, 14);
  const macdObj = calcMACD(closes);
  const atrArr = calcATR(candles, 14);
  const st = calcSuperTrend(candles, 10, 3);

  const cClose = closes[last];
  const e9 = ema9[last];
  const e21 = ema21[last];
  const e50 = ema50[last];
  const rsi = rsiArr[last];
  const hist = macdObj.histogram[last];
  const prevHist = macdObj.histogram[Math.max(0, last - 1)];
  const atr = atrArr[last] || Math.abs(lastCandle.high - lastCandle.low) || 1e-6;
  const superTrendDir: SignalDirection = st.trend[last] === 'BUY' ? 'BUY' : 'SELL';

  let bullPts = 0;
  let bearPts = 0;

  if (e9 > e21 && e21 > e50 && cClose > e9) bullPts += 30;
  else if (e9 < e21 && e21 < e50 && cClose < e9) bearPts += 30;
  else if (cClose > e21 && e21 >= e50) bullPts += 16;
  else if (cClose < e21 && e21 <= e50) bearPts += 16;

  if (superTrendDir === 'BUY') bullPts += 24;
  else bearPts += 24;

  if (rsi >= 52 && rsi <= 70) bullPts += 16;
  else if (rsi <= 48 && rsi >= 30) bearPts += 16;

  if (hist > 0 && hist >= prevHist) bullPts += 16;
  else if (hist < 0 && hist <= prevHist) bearPts += 16;
  else if (hist > prevHist) bullPts += 8;
  else if (hist < prevHist) bearPts += 8;

  const range = Math.max(lastCandle.high - lastCandle.low, atr * 0.1);
  const body = Math.abs(lastCandle.close - lastCandle.open);
  const upperWick = lastCandle.high - Math.max(lastCandle.open, lastCandle.close);
  const lowerWick = Math.min(lastCandle.open, lastCandle.close) - lastCandle.low;
  let wickRejection = 'Balanced candle';

  if (lowerWick / range >= 0.45 && lowerWick > body) {
    bullPts += 14;
    wickRejection = 'Bullish lower-wick rejection';
  } else if (upperWick / range >= 0.45 && upperWick > body) {
    bearPts += 14;
    wickRejection = 'Bearish upper-wick rejection';
  }

  const trendBias: SignalDirection =
    e9 > e21 && cClose > e50 ? 'BUY' : e9 < e21 && cClose < e50 ? 'SELL' : 'NEUTRAL';

  const total = Math.max(1, bullPts + bearPts);
  const winningSide: 'BUY' | 'SELL' = bullPts >= bearPts ? 'BUY' : 'SELL';
  const confidence = Math.max(35, Math.min(96, Math.round((Math.max(bullPts, bearPts) / total) * 100)));

  const alignedWithTrend = trendBias === winningSide && superTrendDir === winningSide;
  const choppy = rsi > 47 && rsi < 53 && Math.abs(hist) < atr * 0.01;

  if (choppy || !alignedWithTrend || confidence < minConfidence) {
    const conflictReason = choppy
      ? 'Choppy / flat momentum — wait for cleaner direction.'
      : !alignedWithTrend
        ? `EMA trend (${trendBias}) and SuperTrend (${superTrendDir}) conflict — disciplined WAIT.`
        : `Confidence ${confidence}% is below your ${minConfidence}% threshold.`;
    return {
      symbol,
      broker,
      timeframe,
      action: 'WAIT',
      confidence,
      suggestedExpiry: expiry.label,
      expirySeconds: expiry.seconds,
      trendBias,
      superTrend: superTrendDir,
      rsi: Number(rsi.toFixed(1)),
      macdHistogram: Number(hist.toFixed(6)),
      wickRejection,
      dataSource,
      reason: conflictReason,
      checkedAt: Date.now(),
    };
  }

  return {
    symbol,
    broker,
    timeframe,
    action: winningSide,
    confidence,
    suggestedExpiry: expiry.label,
    expirySeconds: expiry.seconds,
    trendBias,
    superTrend: superTrendDir,
    rsi: Number(rsi.toFixed(1)),
    macdHistogram: Number(hist.toFixed(6)),
    wickRejection,
    dataSource,
    reason: `EMA stack, SuperTrend (${superTrendDir}), RSI ${rsi.toFixed(1)}, and MACD align ${winningSide}. Suggested expiry: ${expiry.label}.`,
    checkedAt: Date.now(),
  };
}
