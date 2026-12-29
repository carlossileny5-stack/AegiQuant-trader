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
  '1s': { label: '5s – 15s', seconds: 15 },
  '5s': { label: '15s – 30s', seconds: 30 },
  '15s': { label: '30s – 1m', seconds: 60 },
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
 * Deterministic binary / short-expiry scanner (1s–1h).
 * Zero Math.random() — computes strictly from supplied OHLC candles using
 * EMA 9/21/50, SuperTrend(10,3), RSI(14), MACD(12,26,9), ATR(14), and wick rejection.
 * Strictly returns WAIT whenever confidence < minConfidence or trend/momentum conflict.
 */
export function evaluateBinarySignal(
  symbol: string,
  broker: BinaryBrokerOption,
  timeframe: Timeframe,
  candles: Candle[],
  dataSource: CandleFeedSource,
  minConfidence = 80
): BinarySignalResult {
  const expiryMeta = EXPIRY_RECOMMENDATIONS[timeframe] ?? { label: '5m', seconds: 300 };

  if (candles.length < 30) {
    return {
      symbol,
      broker,
      timeframe,
      action: 'WAIT',
      confidence: 0,
      suggestedExpiry: expiryMeta.label,
      expirySeconds: expiryMeta.seconds,
      trendBias: 'NEUTRAL',
      superTrend: 'NEUTRAL',
      rsi: 50,
      macdHistogram: 0,
      wickRejection: 'Insufficient candles',
      dataSource,
      reason: 'Need at least 30 closed OHLC bars to compute deterministic momentum.',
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

  // Trend alignment score
  let bullPts = 0;
  let bearPts = 0;

  if (e9 > e21 && e21 > e50 && cClose > e9) bullPts += 32;
  else if (e9 < e21 && e21 < e50 && cClose < e9) bearPts += 32;
  else if (cClose > e21 && e21 >= e50) bullPts += 18;
  else if (cClose < e21 && e21 <= e50) bearPts += 18;

  if (superTrendDir === 'BUY') bullPts += 24;
  else bearPts += 24;

  // Momentum confirmation (avoid chasing extreme overbought/oversold)
  if (rsi >= 52 && rsi <= 72) bullPts += 16;
  else if (rsi <= 48 && rsi >= 28) bearPts += 16;
  else if (rsi < 28) bullPts += 10; // potential bounce exhaustion
  else if (rsi > 72) bearPts += 10;

  if (hist > 0 && hist >= prevHist) bullPts += 18;
  else if (hist < 0 && hist <= prevHist) bearPts += 18;
  else if (hist > prevHist) bullPts += 8;
  else if (hist < prevHist) bearPts += 8;

  // Candle wick rejection analysis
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
  } else if (body / range >= 0.65) {
    if (lastCandle.close > lastCandle.open) {
      bullPts += 8;
      wickRejection = 'Strong bullish displacement body';
    } else {
      bearPts += 8;
      wickRejection = 'Strong bearish displacement body';
    }
  }

  const trendBias: SignalDirection =
    e9 > e21 && cClose > e50 ? 'BUY' : e9 < e21 && cClose < e50 ? 'SELL' : 'NEUTRAL';

  const total = Math.max(1, bullPts + bearPts);
  const winningSide: 'BUY' | 'SELL' = bullPts >= bearPts ? 'BUY' : 'SELL';
  const rawConf = Math.round((Math.max(bullPts, bearPts) / total) * 100);
  const confidence = Math.max(35, Math.min(96, rawConf));

  const alignedWithTrend = trendBias === winningSide && superTrendDir === winningSide;
  const extremeChop = rsi > 47 && rsi < 53 && Math.abs(hist) < atr * 0.01;
  const subMinuteNote =
    timeframe === '1s' || timeframe === '5s' || timeframe === '15s'
      ? ' Sub-minute public API candles use 1m anchor bars — confirm exact OTC tick visually in Jessica Vision.'
      : '';

  if (extremeChop || !alignedWithTrend || confidence < minConfidence) {
    const conflictReason = !alignedWithTrend
      ? `EMA trend (${trendBias}) and SuperTrend (${superTrendDir}) conflict — disciplined WAIT.`
      : extremeChop
        ? 'Flat chop zone around RSI 50 — wait for displacement.'
        : `Confidence ${confidence}% is below your ${minConfidence}% strict threshold.`;
    return {
      symbol,
      broker,
      timeframe,
      action: 'WAIT',
      confidence,
      suggestedExpiry: expiryMeta.label,
      expirySeconds: expiryMeta.seconds,
      trendBias,
      superTrend: superTrendDir,
      rsi: Number(rsi.toFixed(1)),
      macdHistogram: Number(hist.toFixed(6)),
      wickRejection,
      dataSource,
      reason: `${conflictReason}${subMinuteNote}`,
      checkedAt: Date.now(),
    };
  }

  return {
    symbol,
    broker,
    timeframe,
    action: winningSide,
    confidence,
    suggestedExpiry: expiryMeta.label,
    expirySeconds: expiryMeta.seconds,
    trendBias,
    superTrend: superTrendDir,
    rsi: Number(rsi.toFixed(1)),
    macdHistogram: Number(hist.toFixed(6)),
    wickRejection,
    dataSource,
    reason: `EMA stack, SuperTrend (${superTrendDir}), RSI ${rsi.toFixed(1)}, and MACD align ${winningSide}. Suggested expiry: ${expiryMeta.label}.${subMinuteNote}`,
    checkedAt: Date.now(),
  };
}
