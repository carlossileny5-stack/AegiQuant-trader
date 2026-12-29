import { TIMEFRAMES } from '../data/markets';
import { roundPrice } from './marketFeed';
import type {
  Candle,
  ChartZone,
  MarketInstrument,
  MtfReading,
  RiskSettings,
  SignalDirection,
  SignalTier,
  StrategyCheck,
  StructureMarker,
  Timeframe,
  TradingSignal,
} from '../types/trading';

export function calcEMA(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const result: number[] = new Array(values.length).fill(values[0]);
  let ema = values[0];
  for (let i = 1; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
    result[i] = ema;
  }
  return result;
}

export function calcRSI(values: number[], period = 14): number[] {
  const rsi: number[] = new Array(values.length).fill(50);
  if (values.length <= period) return rsi;

  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const delta = values[i] - values[i - 1];
    if (delta >= 0) gainSum += delta;
    else lossSum += Math.abs(delta);
  }
  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;
  rsi[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = period + 1; i < values.length; i++) {
    const delta = values[i] - values[i - 1];
    const gain = delta >= 0 ? delta : 0;
    const loss = delta < 0 ? Math.abs(delta) : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    rsi[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return rsi;
}

export function calcMACD(values: number[]): { macd: number[]; signal: number[]; histogram: number[] } {
  const ema12 = calcEMA(values, 12);
  const ema26 = calcEMA(values, 26);
  const macd = ema12.map((v, i) => v - ema26[i]);
  const signal = calcEMA(macd, 9);
  const histogram = macd.map((v, i) => v - signal[i]);
  return { macd, signal, histogram };
}

export function calcBollinger(values: number[], period = 20, mult = 2): { upper: number[]; mid: number[]; lower: number[] } {
  const upper: number[] = [];
  const mid: number[] = [];
  const lower: number[] = [];
  for (let i = 0; i < values.length; i++) {
    const start = Math.max(0, i - period + 1);
    const slice = values.slice(start, i + 1);
    const mean = slice.reduce((a, b) => a + b, 0) / slice.length;
    const variance = slice.reduce((a, b) => a + (b - mean) ** 2, 0) / slice.length;
    const std = Math.sqrt(variance);
    mid.push(mean);
    upper.push(mean + mult * std);
    lower.push(mean - mult * std);
  }
  return { upper, mid, lower };
}

export function calcATR(candles: Candle[], period = 14): number[] {
  const atr: number[] = new Array(candles.length).fill(0);
  if (candles.length === 0) return atr;
  const trs: number[] = [candles[0].high - candles[0].low];
  for (let i = 1; i < candles.length; i++) {
    const prevClose = candles[i - 1].close;
    const tr = Math.max(
      candles[i].high - candles[i].low,
      Math.abs(candles[i].high - prevClose),
      Math.abs(candles[i].low - prevClose)
    );
    trs.push(tr);
  }
  let sum = 0;
  for (let i = 0; i < trs.length; i++) {
    if (i < period) {
      sum += trs[i];
      atr[i] = sum / (i + 1);
    } else {
      atr[i] = (atr[i - 1] * (period - 1) + trs[i]) / period;
    }
  }
  return atr;
}

export function calcSuperTrend(
  candles: Candle[],
  period = 10,
  multiplier = 3
): { line: number[]; trend: ('BUY' | 'SELL')[] } {
  const n = candles.length;
  const line: number[] = new Array(n).fill(0);
  const trend: ('BUY' | 'SELL')[] = new Array(n).fill('BUY');
  if (n === 0) return { line, trend };

  const atr = calcATR(candles, period);
  const upperBand: number[] = new Array(n).fill(0);
  const lowerBand: number[] = new Array(n).fill(0);

  for (let i = 0; i < n; i++) {
    const hl2 = (candles[i].high + candles[i].low) / 2;
    const basicUpper = hl2 + multiplier * atr[i];
    const basicLower = hl2 - multiplier * atr[i];

    if (i === 0) {
      upperBand[i] = basicUpper;
      lowerBand[i] = basicLower;
      trend[i] = 'BUY';
      line[i] = lowerBand[i];
      continue;
    }

    const prevClose = candles[i - 1].close;
    upperBand[i] =
      basicUpper < upperBand[i - 1] || prevClose > upperBand[i - 1] ? basicUpper : upperBand[i - 1];
    lowerBand[i] =
      basicLower > lowerBand[i - 1] || prevClose < lowerBand[i - 1] ? basicLower : lowerBand[i - 1];

    if (trend[i - 1] === 'BUY') {
      if (candles[i].close < lowerBand[i]) {
        trend[i] = 'SELL';
        line[i] = upperBand[i];
      } else {
        trend[i] = 'BUY';
        line[i] = lowerBand[i];
      }
    } else {
      if (candles[i].close > upperBand[i]) {
        trend[i] = 'BUY';
        line[i] = lowerBand[i];
      } else {
        trend[i] = 'SELL';
        line[i] = upperBand[i];
      }
    }
  }

  return { line, trend };
}

export function classifyConfidence(confidence: number): SignalTier {
  if (confidence >= 85) return 'Strong Setup';
  if (confidence >= 70) return 'Good Setup';
  if (confidence >= 55) return 'Medium Setup';
  return 'Weak Setup';
}

function getFastTrendBias(candles: Candle[]): { bias: SignalDirection; strength: number; summary: string } {
  if (candles.length < 30) return { bias: 'NEUTRAL', strength: 50, summary: 'Insufficient bars' };
  const closes = candles.map((c) => c.close);
  const ema21 = calcEMA(closes, 21);
  const ema50 = calcEMA(closes, 50);
  const rsi = calcRSI(closes, 14);
  const last = closes.length - 1;
  const c = closes[last];
  const e21 = ema21[last];
  const e50 = ema50[last];
  const r = rsi[last];

  let score = 0;
  if (c > e21) score += 1;
  else score -= 1;
  if (e21 > e50) score += 1.4;
  else score -= 1.4;
  if (r > 54) score += 0.6;
  else if (r < 46) score -= 0.6;

  if (score >= 1.2) {
    return { bias: 'BUY', strength: Math.min(96, Math.round(58 + score * 12)), summary: `Bullish above EMA21 (${r.toFixed(0)} RSI)` };
  }
  if (score <= -1.2) {
    return { bias: 'SELL', strength: Math.min(96, Math.round(58 + Math.abs(score) * 12)), summary: `Bearish below EMA21 (${r.toFixed(0)} RSI)` };
  }
  return { bias: 'NEUTRAL', strength: 48, summary: 'Consolidating near mean' };
}

export function calculateLotSize(
  accountBalance: number,
  riskPct: number,
  entry: number,
  stopLoss: number,
  instrument: MarketInstrument
): number {
  const riskUsd = accountBalance * (riskPct / 100);
  const stopDistance = Math.abs(entry - stopLoss);
  if (stopDistance <= 0) return 0.01;
  const rawLots = riskUsd / (stopDistance * instrument.contractSize);
  const clamped = Math.max(0.01, Math.min(50, rawLots));
  return Number(clamped.toFixed(2));
}

export function computeFullMtfMatrix(
  _instrument: MarketInstrument,
  activeTimeframe: Timeframe,
  activeCandles: Candle[],
  externalMtf?: MtfReading[]
): MtfReading[] {
  const activeReading = activeCandles.length >= 10 ? getFastTrendBias(activeCandles) : null;
  const byTf = new Map<Timeframe, MtfReading>();
  if (Array.isArray(externalMtf)) {
    for (const r of externalMtf) {
      byTf.set(r.timeframe, r);
    }
  }
  if (activeReading) {
    byTf.set(activeTimeframe, {
      timeframe: activeTimeframe,
      bias: activeReading.bias,
      strength: activeReading.strength,
      summary: activeReading.summary,
    });
  }
  return Array.from(byTf.values());
}

/**
 * Full 12-strategy confluence analysis returning actionable signals, SL/TP1-3,
 * risk-adjusted lot sizing, SMC overlays (OB, FVG, BOS/CHoCH), and S/R levels.
 * Computes strictly from real supplied OHLC candles and optional real MTF readings.
 */
export function analyzeMarket(
  instrument: MarketInstrument,
  timeframe: Timeframe,
  candles: Candle[],
  riskSettings: RiskSettings,
  includeFullMtf = true,
  realMtfReadings?: MtfReading[]
): TradingSignal {
  const n = candles.length;
  const closes = candles.map((c) => c.close);
  const lastClose = closes[n - 1] ?? instrument.basePrice;
  const dec = instrument.decimals;

  const ema9 = calcEMA(closes, 9);
  const ema21 = calcEMA(closes, 21);
  const ema50 = calcEMA(closes, 50);
  const ema200 = calcEMA(closes, Math.min(200, Math.max(60, n - 5)));
  const rsiArr = calcRSI(closes, 14);
  const macdObj = calcMACD(closes);
  const bb = calcBollinger(closes, 20, 2);
  const atrArr = calcATR(candles, 14);

  const last = n - 1;
  const atr = Math.max(instrument.pipSize * 4, atrArr[last] || lastClose * instrument.volatilityPct * 1.5);

  // Recent swing structure for SMC (BOS / CHoCH), Order Blocks, Liquidity Sweeps, S/R
  const lookback = Math.min(n - 5, 65);
  const windowCandles = candles.slice(n - lookback);
  const swingHighs: { index: number; price: number }[] = [];
  const swingLows: { index: number; price: number }[] = [];

  for (let i = 2; i < windowCandles.length - 2; i++) {
    const absIdx = n - lookback + i;
    const c = windowCandles[i];
    if (
      c.high >= windowCandles[i - 1].high &&
      c.high >= windowCandles[i - 2].high &&
      c.high >= windowCandles[i + 1].high &&
      c.high >= windowCandles[i + 2].high
    ) {
      swingHighs.push({ index: absIdx, price: c.high });
    }
    if (
      c.low <= windowCandles[i - 1].low &&
      c.low <= windowCandles[i - 2].low &&
      c.low <= windowCandles[i + 1].low &&
      c.low <= windowCandles[i + 2].low
    ) {
      swingLows.push({ index: absIdx, price: c.low });
    }
  }

  const prevSwingHigh = swingHighs.length > 0 ? swingHighs[swingHighs.length - 1].price : Math.max(...windowCandles.map((c) => c.high));
  const prevSwingLow = swingLows.length > 0 ? swingLows[swingLows.length - 1].price : Math.min(...windowCandles.map((c) => c.low));
  const olderSwingHigh = swingHighs.length > 1 ? swingHighs[swingHighs.length - 2].price : prevSwingHigh;
  const olderSwingLow = swingLows.length > 1 ? swingLows[swingLows.length - 2].price : prevSwingLow;

  const markers: StructureMarker[] = [];
  const zones: ChartZone[] = [];

  // 1. Smart Money Concepts: BOS / CHoCH
  let smcSignal: SignalDirection = 'NEUTRAL';
  let smcScore = 52;
  let smcDetail = 'Price trading inside prior swing range';
  if (lastClose > prevSwingHigh * 0.9996 && prevSwingHigh >= olderSwingHigh) {
    smcSignal = 'BUY';
    smcScore = 88;
    smcDetail = 'Bullish BOS breaking prior swing high';
    markers.push({ index: Math.max(2, n - 4), price: prevSwingHigh, label: 'BOS', direction: 'BUY' });
  } else if (lastClose < prevSwingLow * 1.0004 && prevSwingLow <= olderSwingLow) {
    smcSignal = 'SELL';
    smcScore = 88;
    smcDetail = 'Bearish BOS breaking prior swing low';
    markers.push({ index: Math.max(2, n - 4), price: prevSwingLow, label: 'BOS', direction: 'SELL' });
  } else if (lastClose > olderSwingHigh && prevSwingLow < olderSwingLow) {
    smcSignal = 'BUY';
    smcScore = 82;
    smcDetail = 'Bullish CHoCH shifting structure upward';
    markers.push({ index: Math.max(2, n - 6), price: olderSwingHigh, label: 'CHoCH', direction: 'BUY' });
  } else if (lastClose < olderSwingLow && prevSwingHigh > olderSwingHigh) {
    smcSignal = 'SELL';
    smcScore = 82;
    smcDetail = 'Bearish CHoCH shifting structure downward';
    markers.push({ index: Math.max(2, n - 6), price: olderSwingLow, label: 'CHoCH', direction: 'SELL' });
  } else if (lastClose > (prevSwingHigh + prevSwingLow) / 2) {
    smcSignal = 'BUY';
    smcScore = 62;
    smcDetail = 'Bullish structure bias holding upper range';
  } else {
    smcSignal = 'SELL';
    smcScore = 62;
    smcDetail = 'Bearish structure bias holding lower range';
  }

  // 2. Order Block Detection (OB)
  let bullOB: ChartZone | null = null;
  let bearOB: ChartZone | null = null;
  for (let i = n - 4; i >= Math.max(4, n - 45); i--) {
    const c = candles[i];
    const next1 = candles[i + 1];
    const next2 = candles[i + 2];
    const bullImpulse = next1.close - c.open > atr * 1.15 || next2.close - c.open > atr * 1.45;
    const bearImpulse = c.open - next1.close > atr * 1.15 || c.open - next2.close > atr * 1.45;
    if (!bullOB && c.close < c.open && bullImpulse) {
      bullOB = {
        type: 'OB_BULL',
        startIndex: i,
        endIndex: n - 1,
        high: Math.max(c.open, c.high),
        low: c.low,
        label: 'Bullish OB',
      };
    }
    if (!bearOB && c.close > c.open && bearImpulse) {
      bearOB = {
        type: 'OB_BEAR',
        startIndex: i,
        endIndex: n - 1,
        high: c.high,
        low: Math.min(c.open, c.low),
        label: 'Bearish OB',
      };
    }
    if (bullOB && bearOB) break;
  }
  if (bullOB) zones.push(bullOB);
  if (bearOB) zones.push(bearOB);

  let obSignal: SignalDirection = 'NEUTRAL';
  let obScore = 54;
  let obDetail = 'No immediate order block mitigation';
  if (bullOB && lastClose >= bullOB.low && lastClose <= bullOB.high + atr * 1.2) {
    obSignal = 'BUY';
    obScore = 85;
    obDetail = `Price reacting near Bullish OB (${roundPrice(bullOB.low, dec)}–${roundPrice(bullOB.high, dec)})`;
  } else if (bearOB && lastClose <= bearOB.high && lastClose >= bearOB.low - atr * 1.2) {
    obSignal = 'SELL';
    obScore = 85;
    obDetail = `Price reacting near Bearish OB (${roundPrice(bearOB.low, dec)}–${roundPrice(bearOB.high, dec)})`;
  } else if (bullOB && (!bearOB || bullOB.startIndex > bearOB.startIndex)) {
    obSignal = 'BUY';
    obScore = 69;
    obDetail = 'Fresh demand Order Block supporting upside';
  } else if (bearOB) {
    obSignal = 'SELL';
    obScore = 69;
    obDetail = 'Fresh supply Order Block capping rallies';
  }

  // 3. Fair Value Gap (FVG)
  let latestBullFvg: ChartZone | null = null;
  let latestBearFvg: ChartZone | null = null;
  for (let i = n - 2; i >= Math.max(2, n - 40); i--) {
    const c1 = candles[i - 2];
    const c3 = candles[i];
    if (!latestBullFvg && c3.low > c1.high + atr * 0.15) {
      latestBullFvg = {
        type: 'FVG_BULL',
        startIndex: i - 1,
        endIndex: n - 1,
        high: c3.low,
        low: c1.high,
        label: 'Bull FVG',
      };
    }
    if (!latestBearFvg && c3.high < c1.low - atr * 0.15) {
      latestBearFvg = {
        type: 'FVG_BEAR',
        startIndex: i - 1,
        endIndex: n - 1,
        high: c1.low,
        low: c3.high,
        label: 'Bear FVG',
      };
    }
    if (latestBullFvg && latestBearFvg) break;
  }
  if (latestBullFvg) zones.push(latestBullFvg);
  if (latestBearFvg) zones.push(latestBearFvg);

  let fvgSignal: SignalDirection = 'NEUTRAL';
  let fvgScore = 50;
  let fvgDetail = 'Balanced price delivery — no fresh FVG nearby';
  if (latestBullFvg && (!latestBearFvg || latestBullFvg.startIndex >= latestBearFvg.startIndex)) {
    fvgSignal = 'BUY';
    fvgScore = lastClose <= latestBullFvg.high + atr * 0.6 ? 86 : 71;
    fvgDetail = `Bullish FVG imbalance (${roundPrice(latestBullFvg.low, dec)}–${roundPrice(latestBullFvg.high, dec)})`;
  } else if (latestBearFvg) {
    fvgSignal = 'SELL';
    fvgScore = lastClose >= latestBearFvg.low - atr * 0.6 ? 86 : 71;
    fvgDetail = `Bearish FVG imbalance (${roundPrice(latestBearFvg.low, dec)}–${roundPrice(latestBearFvg.high, dec)})`;
  }

  // 4. Liquidity Sweeps
  let liqSignal: SignalDirection = 'NEUTRAL';
  let liqScore = 52;
  let liqDetail = 'No recent stop-hunt sweep confirmed';
  const recent5 = candles.slice(n - 6);
  const sweptLow = recent5.some((c) => c.low < prevSwingLow && c.close > prevSwingLow);
  const sweptHigh = recent5.some((c) => c.high > prevSwingHigh && c.close < prevSwingHigh);
  if (sweptLow && !sweptHigh) {
    liqSignal = 'BUY';
    liqScore = 87;
    liqDetail = 'Sell-side liquidity swept with bullish reclaim';
    markers.push({ index: n - 2, price: Math.min(...recent5.map((c) => c.low)), label: 'SWEEP', direction: 'BUY' });
  } else if (sweptHigh && !sweptLow) {
    liqSignal = 'SELL';
    liqScore = 87;
    liqDetail = 'Buy-side liquidity swept with bearish rejection';
    markers.push({ index: n - 2, price: Math.max(...recent5.map((c) => c.high)), label: 'SWEEP', direction: 'SELL' });
  }

  // 5. EMA Trend Stack (9 / 21 / 50 / 200)
  const e9 = ema9[last];
  const e21 = ema21[last];
  const e50 = ema50[last];
  const e200 = ema200[last];
  let emaSignal: SignalDirection = 'NEUTRAL';
  let emaScore = 50;
  let emaDetail = 'Moving averages flat / intertwined';
  if (e9 > e21 && e21 > e50 && lastClose > e200) {
    emaSignal = 'BUY';
    emaScore = 92;
    emaDetail = 'Full bullish stack: Price > EMA9 > 21 > 50 > 200';
  } else if (e9 < e21 && e21 < e50 && lastClose < e200) {
    emaSignal = 'SELL';
    emaScore = 92;
    emaDetail = 'Full bearish stack: Price < EMA9 < 21 < 50 < 200';
  } else if (e9 > e21 && e21 > e50) {
    emaSignal = 'BUY';
    emaScore = 76;
    emaDetail = 'Short-term EMAs aligned bullishly';
  } else if (e9 < e21 && e21 < e50) {
    emaSignal = 'SELL';
    emaScore = 76;
    emaDetail = 'Short-term EMAs aligned bearishly';
  } else if (lastClose > e50) {
    emaSignal = 'BUY';
    emaScore = 60;
    emaDetail = 'Price holding above EMA50 dynamic support';
  } else {
    emaSignal = 'SELL';
    emaScore = 60;
    emaDetail = 'Price trading below EMA50 dynamic resistance';
  }

  // 6. RSI Momentum & Divergence (14)
  const rsiNow = rsiArr[last];
  const rsiPrev = rsiArr[Math.max(0, last - 8)];
  const pricePrev = closes[Math.max(0, last - 8)];
  let rsiSignal: SignalDirection = 'NEUTRAL';
  let rsiScore = 54;
  let rsiDetail = `RSI at ${rsiNow.toFixed(1)} (neutral momentum)`;
  if (lastClose < pricePrev && rsiNow > rsiPrev + 3 && rsiNow < 48) {
    rsiSignal = 'BUY';
    rsiScore = 88;
    rsiDetail = `Bullish RSI divergence (${rsiNow.toFixed(1)})`;
  } else if (lastClose > pricePrev && rsiNow < rsiPrev - 3 && rsiNow > 52) {
    rsiSignal = 'SELL';
    rsiScore = 88;
    rsiDetail = `Bearish RSI divergence (${rsiNow.toFixed(1)})`;
  } else if (rsiNow >= 52 && rsiNow <= 69) {
    rsiSignal = 'BUY';
    rsiScore = 74;
    rsiDetail = `Healthy bullish momentum (RSI ${rsiNow.toFixed(1)})`;
  } else if (rsiNow <= 48 && rsiNow >= 31) {
    rsiSignal = 'SELL';
    rsiScore = 74;
    rsiDetail = `Healthy bearish momentum (RSI ${rsiNow.toFixed(1)})`;
  } else if (rsiNow < 31) {
    rsiSignal = 'BUY';
    rsiScore = 79;
    rsiDetail = `Oversold mean-reversion bounce zone (RSI ${rsiNow.toFixed(1)})`;
  } else if (rsiNow > 69) {
    rsiSignal = 'SELL';
    rsiScore = 79;
    rsiDetail = `Overbought exhaustion pullback zone (RSI ${rsiNow.toFixed(1)})`;
  }

  // 7. MACD Crossover & Histogram
  const macdNow = macdObj.macd[last];
  const sigNow = macdObj.signal[last];
  const histNow = macdObj.histogram[last];
  const histPrev = macdObj.histogram[Math.max(0, last - 1)];
  let macdSignal: SignalDirection = 'NEUTRAL';
  let macdScore = 54;
  let macdDetail = 'MACD histogram flat';
  if (macdNow > sigNow && histNow > histPrev) {
    macdSignal = 'BUY';
    macdScore = macdNow > 0 ? 85 : 74;
    macdDetail = 'MACD bullish expansion above signal line';
  } else if (macdNow < sigNow && histNow < histPrev) {
    macdSignal = 'SELL';
    macdScore = macdNow < 0 ? 85 : 74;
    macdDetail = 'MACD bearish expansion below signal line';
  } else if (histNow > histPrev) {
    macdSignal = 'BUY';
    macdScore = 62;
    macdDetail = 'Selling momentum fading on histogram';
  } else {
    macdSignal = 'SELL';
    macdScore = 62;
    macdDetail = 'Buying momentum slowing on histogram';
  }

  // 8. Bollinger Bands Squeeze & Reversion
  const bbU = bb.upper[last];
  const bbM = bb.mid[last];
  const bbL = bb.lower[last];
  const bbWidth = (bbU - bbL) / Math.max(bbM, instrument.pipSize);
  const prevWidth = (bb.upper[Math.max(0, last - 10)] - bb.lower[Math.max(0, last - 10)]) / Math.max(bb.mid[Math.max(0, last - 10)], instrument.pipSize);
  let bbSignal: SignalDirection = 'NEUTRAL';
  let bbScore = 54;
  let bbDetail = 'Price within normal volatility envelope';
  if (lastClose <= bbL + atr * 0.25) {
    bbSignal = 'BUY';
    bbScore = 79;
    bbDetail = 'Lower Bollinger Band rejection / rebound setup';
  } else if (lastClose >= bbU - atr * 0.25) {
    bbSignal = 'SELL';
    bbScore = 79;
    bbDetail = 'Upper Bollinger Band rejection / pullback setup';
  } else if (bbWidth > prevWidth * 1.15 && lastClose > bbM) {
    bbSignal = 'BUY';
    bbScore = 74;
    bbDetail = 'Volatility expansion breakout above mid-band';
  } else if (bbWidth > prevWidth * 1.15 && lastClose < bbM) {
    bbSignal = 'SELL';
    bbScore = 74;
    bbDetail = 'Volatility expansion breakdown below mid-band';
  } else if (lastClose > bbM) {
    bbSignal = 'BUY';
    bbScore = 60;
    bbDetail = 'Holding upper half of Bollinger channel';
  } else {
    bbSignal = 'SELL';
    bbScore = 60;
    bbDetail = 'Holding lower half of Bollinger channel';
  }

  // 9. ATR Volatility Regime Filter
  const avgAtr = atrArr.slice(Math.max(0, last - 20)).reduce((a, b) => a + b, 0) / Math.min(20, n);
  const atrRatio = atr / Math.max(avgAtr, instrument.pipSize);
  const atrSignal: SignalDirection = emaSignal;
  let atrScore = 72;
  let atrDetail = `ATR balanced (${atrRatio.toFixed(2)}x avg) — optimal stop spacing`;
  if (atrRatio > 1.65) {
    atrScore = 58;
    atrDetail = `Elevated volatility (${atrRatio.toFixed(2)}x avg) — widened SL required`;
  } else if (atrRatio < 0.72) {
    atrScore = 66;
    atrDetail = `Compressed volatility (${atrRatio.toFixed(2)}x avg) — breakout imminent`;
  } else if (atrRatio >= 0.9 && atrRatio <= 1.35) {
    atrScore = 84;
    atrDetail = `Healthy institutional expansion (${atrRatio.toFixed(2)}x avg ATR)`;
  }

  // 10. VWAP & Volume Flow Proxy
  const vwapSlice = candles.slice(Math.max(0, n - 48));
  let pvSum = 0;
  let vSum = 0;
  for (const c of vwapSlice) {
    const typical = (c.high + c.low + c.close) / 3;
    pvSum += typical * c.volume;
    vSum += c.volume;
  }
  const vwap = vSum > 0 ? pvSum / vSum : lastClose;
  const avgVol = vwapSlice.reduce((a, b) => a + b.volume, 0) / Math.max(1, vwapSlice.length);
  const volRatio = candles[last].volume / Math.max(1, avgVol);
  const vwapSignal: SignalDirection = lastClose >= vwap ? 'BUY' : 'SELL';
  const vwapScore = volRatio >= 1.15 ? 84 : 67;
  const vwapDetail =
    lastClose >= vwap
      ? `Above VWAP ${roundPrice(vwap, dec)} (${volRatio.toFixed(2)}x vol)`
      : `Below VWAP ${roundPrice(vwap, dec)} (${volRatio.toFixed(2)}x vol)`;

  // 11. Support / Resistance Structure Zones
  const supportLevel = roundPrice(prevSwingLow, dec);
  const resistanceLevel = roundPrice(prevSwingHigh, dec);
  const distToSupport = Math.abs(lastClose - supportLevel);
  const distToResistance = Math.abs(resistanceLevel - lastClose);
  let srSignal: SignalDirection = 'NEUTRAL';
  let srScore = 58;
  let srDetail = `Mid-range between ${supportLevel} & ${resistanceLevel}`;
  if (distToSupport < atr * 1.1 && lastClose >= supportLevel * 0.998) {
    srSignal = 'BUY';
    srScore = 84;
    srDetail = `Testing demand support zone at ${supportLevel}`;
  } else if (distToResistance < atr * 1.1 && lastClose <= resistanceLevel * 1.002) {
    srSignal = 'SELL';
    srScore = 84;
    srDetail = `Testing supply resistance zone at ${resistanceLevel}`;
  } else if (lastClose > resistanceLevel) {
    srSignal = 'BUY';
    srScore = 80;
    srDetail = `Clean breakout holding above ${resistanceLevel}`;
  } else if (lastClose < supportLevel) {
    srSignal = 'SELL';
    srScore = 80;
    srDetail = `Clean breakdown below ${supportLevel}`;
  }

  // 12. Multi-Timeframe Confluence (real supplied readings only — zero fabricated bars)
  const mtf: MtfReading[] = includeFullMtf
    ? computeFullMtfMatrix(instrument, timeframe, candles, realMtfReadings)
    : [];
  const htfSet: Timeframe[] = ['1H', '4H', '1D', '1W'];
  const htfReadings = includeFullMtf ? mtf.filter((m) => htfSet.includes(m.timeframe)) : [];
  const htfBuy = htfReadings.filter((m) => m.bias === 'BUY').length;
  const htfSell = htfReadings.filter((m) => m.bias === 'SELL').length;

  let mtfSignal: SignalDirection = emaSignal;
  let mtfScore = 64;
  let mtfDetail = 'Higher timeframes mixed — trade reduced size';
  if (includeFullMtf) {
    if (htfBuy >= 3) {
      mtfSignal = 'BUY';
      mtfScore = htfBuy === 4 ? 95 : 86;
      mtfDetail = `${htfBuy}/4 higher timeframes aligned Bullish (1H–1W)`;
    } else if (htfSell >= 3) {
      mtfSignal = 'SELL';
      mtfScore = htfSell === 4 ? 95 : 86;
      mtfDetail = `${htfSell}/4 higher timeframes aligned Bearish (1H–1W)`;
    } else if (htfBuy === 2 && htfSell === 0) {
      mtfSignal = 'BUY';
      mtfScore = 72;
      mtfDetail = '2/4 higher timeframes Bullish, others neutral';
    } else if (htfSell === 2 && htfBuy === 0) {
      mtfSignal = 'SELL';
      mtfScore = 72;
      mtfDetail = '2/4 higher timeframes Bearish, others neutral';
    } else {
      mtfSignal = htfBuy >= htfSell ? 'BUY' : 'SELL';
      mtfScore = 52;
      mtfDetail = `Mixed HTF (${htfBuy} Buy / ${htfSell} Sell)`;
    }
  }

  const strategies: StrategyCheck[] = [
    { id: 'smc', name: 'SMC (BOS / CHoCH)', category: 'SMC', signal: smcSignal, score: smcScore, weight: 1.5, detail: smcDetail },
    { id: 'ob', name: 'Order Blocks (OB)', category: 'SMC', signal: obSignal, score: obScore, weight: 1.3, detail: obDetail },
    { id: 'fvg', name: 'Fair Value Gaps (FVG)', category: 'SMC', signal: fvgSignal, score: fvgScore, weight: 1.25, detail: fvgDetail },
    { id: 'liq', name: 'Liquidity Sweeps', category: 'SMC', signal: liqSignal, score: liqScore, weight: 1.2, detail: liqDetail },
    { id: 'ema', name: 'EMA Stack (9/21/50/200)', category: 'Trend', signal: emaSignal, score: emaScore, weight: 1.4, detail: emaDetail },
    { id: 'rsi', name: 'RSI & Divergence (14)', category: 'Momentum', signal: rsiSignal, score: rsiScore, weight: 1.1, detail: rsiDetail },
    { id: 'macd', name: 'MACD Histogram (12/26/9)', category: 'Momentum', signal: macdSignal, score: macdScore, weight: 1.15, detail: macdDetail },
    { id: 'bb', name: 'Bollinger Bands (20,2)', category: 'Volatility', signal: bbSignal, score: bbScore, weight: 0.95, detail: bbDetail },
    { id: 'atr', name: 'ATR Volatility Filter (14)', category: 'Volatility', signal: atrSignal, score: atrScore, weight: 0.9, detail: atrDetail },
    { id: 'vwap', name: 'VWAP & Volume Flow', category: 'Structure', signal: vwapSignal, score: vwapScore, weight: 1.15, detail: vwapDetail },
    { id: 'sr', name: 'Support / Resistance Zones', category: 'Structure', signal: srSignal, score: srScore, weight: 1.15, detail: srDetail },
    { id: 'mtf', name: 'Multi-Timeframe Confluence', category: 'Trend', signal: mtfSignal, score: mtfScore, weight: 1.6, detail: mtfDetail },
  ];

  // Aggregate weighted votes
  let buyWeight = 0;
  let sellWeight = 0;
  let totalWeight = 0;
  for (const s of strategies) {
    totalWeight += s.weight;
    const strength = s.score / 100;
    if (s.signal === 'BUY') buyWeight += s.weight * strength;
    else if (s.signal === 'SELL') sellWeight += s.weight * strength;
  }

  const direction: SignalDirection = buyWeight >= sellWeight ? 'BUY' : 'SELL';
  const dominant = Math.max(buyWeight, sellWeight);
  const opposing = Math.min(buyWeight, sellWeight);
  const agreeCount = strategies.filter((s) => s.signal === direction).length;
  const edgeRatio = dominant / Math.max(dominant + opposing, 0.01);
  const avgAgreeScore =
    strategies.filter((s) => s.signal === direction).reduce((sum, s) => sum + s.score, 0) /
    Math.max(1, agreeCount);

  // Calibrated realistic confidence 38% to 96%
  const rawConfidence = edgeRatio * 68 + (avgAgreeScore / 100) * 32 + (agreeCount >= 9 ? 6 : 0) - (atrRatio > 1.75 ? 6 : 0);
  const confidence = Math.max(38, Math.min(96, Math.round(rawConfidence)));
  const tier = classifyConfidence(confidence);

  // Determine Hold Type
  const isLongTf = ['4H', '1D', '1W'].includes(timeframe);
  const isScalpTf = ['1s', '5s', '15s', '1m', '5m'].includes(timeframe);
  const holdType: TradingSignal['holdType'] =
    confidence >= 85 && (isLongTf || mtfScore >= 85)
      ? 'Swing / Long Hold'
      : isScalpTf
        ? 'Scalp'
        : 'Intraday';

  // Calculate dynamic Entry, SL, TP1, TP2, TP3 using ATR
  const slMult = holdType === 'Swing / Long Hold' ? 1.9 : 1.5;
  const tp1Mult = holdType === 'Swing / Long Hold' ? 1.65 : 1.2;
  const tp2Mult = holdType === 'Swing / Long Hold' ? 3.1 : 2.35;
  const tp3Mult = holdType === 'Swing / Long Hold' ? 4.8 : 3.7;

  const entry = roundPrice(lastClose, dec);
  const slDistance = Math.max(instrument.pipSize * 6, atr * slMult);
  const stopLoss = roundPrice(direction === 'BUY' ? entry - slDistance : entry + slDistance, dec);
  const tp1 = roundPrice(direction === 'BUY' ? entry + slDistance * tp1Mult : entry - slDistance * tp1Mult, dec);
  const tp2 = roundPrice(direction === 'BUY' ? entry + slDistance * tp2Mult : entry - slDistance * tp2Mult, dec);
  const tp3 = roundPrice(direction === 'BUY' ? entry + slDistance * tp3Mult : entry - slDistance * tp3Mult, dec);

  const suggestedLots = calculateLotSize(
    riskSettings.accountBalance,
    Math.min(1.0, riskSettings.riskPerTradePct),
    entry,
    stopLoss,
    instrument
  );

  // Typical broker spread estimate adjusted for current volatility regime
  const spreadPips = Number((instrument.typicalSpreadPips * (atrRatio > 1.5 ? 1.3 : 1.0)).toFixed(1));

  const tfMeta = TIMEFRAMES.find((t) => t.id === timeframe);
  const topDrivers = strategies
    .filter((s) => s.signal === direction)
    .sort((a, b) => b.weight * b.score - a.weight * a.score)
    .slice(0, 3)
    .map((s) => s.name.split(' (')[0]);
  const isConflicted = agreeCount < 7 || opposing / Math.max(dominant, 0.01) > 0.72;
  const summary = isConflicted
    ? `WAIT — Conflicting signals (${agreeCount}/12 ${direction}, ${strategies.filter((s) => s.signal !== direction && s.signal !== 'NEUTRAL').length}/12 opposing). Avoid forced entries on ${instrument.symbol} (${timeframe}).`
    : `${agreeCount}/12 strategies align ${direction} on ${instrument.symbol} (${timeframe}${tfMeta?.dataAvailability === '1m Feed Fallback' ? ' via 1m feed' : ''}) — ${confidence}% (${tier}). Top drivers: ${topDrivers.join(', ')}.`;

  return {
    id: `${instrument.symbol}-${timeframe}-${Date.now()}`,
    symbol: instrument.symbol,
    category: instrument.category,
    timeframe,
    direction,
    confidence,
    tier,
    entry,
    stopLoss,
    tp1,
    tp2,
    tp3,
    atr: roundPrice(atr, dec),
    riskPercent: Math.min(1.0, riskSettings.riskPerTradePct),
    suggestedLots,
    riskRewardTp1: Number(tp1Mult.toFixed(2)),
    riskRewardTp2: Number(tp2Mult.toFixed(2)),
    riskRewardTp3: Number(tp3Mult.toFixed(2)),
    spreadPips,
    holdType,
    priceSource: instrument.priceSource,
    strategies,
    mtf,
    zones,
    markers,
    supportLevel,
    resistanceLevel,
    generatedAt: Date.now(),
    summary,
  };
}
