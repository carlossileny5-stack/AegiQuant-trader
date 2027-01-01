import type { Candle, EconomicEvent, MtfReading, Timeframe } from '../types/trading';

export interface TwelveEngineInput {
  asset: string;
  timeframe: Timeframe;
  timestamp: string | null;
  current_price: number | null;
  atr_14: number | null;
  spread: number | null; // absolute price units (e.g. pips * pipSize)
  htf_trend: 'BUY' | 'SELL' | 'NEUTRAL' | null;
  candles: Candle[];
  mtfReadings: MtfReading[];
  economicEvents: EconomicEvent[];
  decimals?: number;
}

export interface TwelveEngineAbort {
  status: 'MISSING_DATA_ABORT';
  missing_fields: string[];
}

export interface TwelveEngineReportMap {
  E01_macro_trend: string;
  E02_market_structure: string;
  E03_liquidity_sweep: string;
  E04_fair_value_gap: string;
  E05_order_block: string;
  E06_ema_stack: string;
  E07_macd_momentum: string;
  E08_rsi_strength: string;
  E09_volume_vwap: string;
  E10_mtf_alignment: string;
  E11_volatility_spread: string;
  E12_news_shield: string;
}

export interface TwelveEngineSignalOutput {
  signal_header: {
    asset: string;
    timeframe: string;
    timestamp: string;
    action: 'STRONG BUY' | 'GOOD BUY' | 'STRONG SELL' | 'GOOD SELL' | 'WAIT';
    confidence_score: number;
    engines_passed: string;
    trade_mode_allowed: 'AUTO_AND_MANUAL' | 'MANUAL_ONLY' | 'DO_NOT_TRADE';
  };
  clear_levels: {
    entry_price: number;
    stop_loss: number;
    tp1: number;
    tp2: number;
    tp3: number;
    risk_reward_ratio: string;
    suggested_risk_percent: number;
  };
  twelve_engine_report: TwelveEngineReportMap;
  news_alert: string;
  clear_summary: string;
}

export type TwelveEngineResult = TwelveEngineAbort | TwelveEngineSignalOutput;

export function isTwelveEngineAbort(res: TwelveEngineResult): res is TwelveEngineAbort {
  return 'status' in res && res.status === 'MISSING_DATA_ABORT';
}

function roundTo(val: number, dec: number): number {
  const f = 10 ** Math.max(0, Math.min(8, dec));
  return Math.round(val * f) / f;
}

function emaSeries(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const out: number[] = [values[0]];
  for (let i = 1; i < values.length; i += 1) {
    out.push(values[i] * k + out[i - 1] * (1 - k));
  }
  return out;
}

export function computeAtr14(candles: Candle[]): number | null {
  if (!Array.isArray(candles) || candles.length < 15) return null;
  const trs: number[] = [];
  for (let i = 1; i < candles.length; i += 1) {
    const prev = candles[i - 1].close;
    const c = candles[i];
    if (!Number.isFinite(prev) || !Number.isFinite(c.high) || !Number.isFinite(c.low)) continue;
    trs.push(Math.max(c.high - c.low, Math.abs(c.high - prev), Math.abs(c.low - prev)));
  }
  if (trs.length < 14) return null;
  let atr = trs.slice(0, 14).reduce((a, b) => a + b, 0) / 14;
  for (let i = 14; i < trs.length; i += 1) {
    atr = (atr * 13 + trs[i]) / 14;
  }
  return Number.isFinite(atr) && atr > 0 ? atr : null;
}

function computeWilderRsi14(closes: number[]): number | null {
  if (closes.length < 15) return null;
  let gains = 0;
  let losses = 0;
  for (let i = 1; i <= 14; i += 1) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }
  let avgGain = gains / 14;
  let avgLoss = losses / 14;
  for (let i = 15; i < closes.length; i += 1) {
    const diff = closes[i] - closes[i - 1];
    avgGain = (avgGain * 13 + (diff > 0 ? diff : 0)) / 14;
    avgLoss = (avgLoss * 13 + (diff < 0 ? -diff : 0)) / 14;
  }
  if (avgLoss === 0) return avgGain === 0 ? 50 : 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

function computeMacd(closes: number[]): {
  macd: number;
  signal: number;
  hist: number;
  prevHist: number;
  prevMacd: number;
  prevSignal: number;
} | null {
  if (closes.length < 35) return null;
  const e12 = emaSeries(closes, 12);
  const e26 = emaSeries(closes, 26);
  const macdLine = e12.map((v, i) => v - e26[i]);
  const sigLine = emaSeries(macdLine, 9);
  const n = macdLine.length - 1;
  return {
    macd: macdLine[n],
    signal: sigLine[n],
    hist: macdLine[n] - sigLine[n],
    prevMacd: macdLine[n - 1],
    prevSignal: sigLine[n - 1],
    prevHist: macdLine[n - 1] - sigLine[n - 1],
  };
}

function formatEngineLine(pass: boolean, reason: string): string {
  return `${pass ? 'PASS' : 'FAIL'} - ${reason}`;
}

/**
 * Deterministic Institutional 12-Engine Signal Processor.
 * Strict anti-fake protocol: aborts with MISSING_DATA_ABORT when any
 * required live input field is missing, null, or non-finite.
 */
export function runTwelveEngineProcessor(input: TwelveEngineInput): TwelveEngineResult {
  const missing: string[] = [];
  if (input.current_price === null || input.current_price === undefined || !Number.isFinite(input.current_price) || input.current_price <= 0) {
    missing.push('current_price');
  }
  if (input.atr_14 === null || input.atr_14 === undefined || !Number.isFinite(input.atr_14) || input.atr_14 <= 0) {
    missing.push('atr_14');
  }
  if (input.spread === null || input.spread === undefined || !Number.isFinite(input.spread) || input.spread < 0) {
    missing.push('spread');
  }
  if (!input.htf_trend) {
    missing.push('htf_trend');
  }
  if (!input.timestamp || Number.isNaN(Date.parse(input.timestamp))) {
    missing.push('timestamp');
  }

  if (missing.length > 0) {
    return {
      status: 'MISSING_DATA_ABORT',
      missing_fields: missing,
    };
  }

  const price = input.current_price as number;
  const atr = input.atr_14 as number;
  const spread = input.spread as number;
  const htfTrend = input.htf_trend as 'BUY' | 'SELL' | 'NEUTRAL';
  const timestamp = input.timestamp as string;
  const tsMs = Date.parse(timestamp);
  const dec = input.decimals ?? (price < 10 ? 5 : 2);

  const bars = input.candles.filter(
    (c) =>
      Number.isFinite(c.open) &&
      Number.isFinite(c.high) &&
      Number.isFinite(c.low) &&
      Number.isFinite(c.close) &&
      c.close > 0 &&
      c.high >= c.low
  );
  const closes = bars.map((b) => b.close);

  // Determine candidate trade direction strictly from real HTF trend or live EMA stack
  const ema9Arr = closes.length >= 9 ? emaSeries(closes, 9) : [];
  const ema21Arr = closes.length >= 21 ? emaSeries(closes, 21) : [];
  const ema50Arr = closes.length >= 50 ? emaSeries(closes, 50) : [];
  const ema200Arr = closes.length >= 60 ? emaSeries(closes, Math.min(200, closes.length)) : [];

  const ema9 = ema9Arr.length ? ema9Arr[ema9Arr.length - 1] : price;
  const ema21 = ema21Arr.length ? ema21Arr[ema21Arr.length - 1] : price;
  const ema50 = ema50Arr.length ? ema50Arr[ema50Arr.length - 1] : price;
  const hasFullEma200 = closes.length >= 200;
  const ema200 = ema200Arr.length ? ema200Arr[ema200Arr.length - 1] : null;

  let dir: 'BUY' | 'SELL' = htfTrend === 'SELL' ? 'SELL' : 'BUY';
  if (htfTrend === 'NEUTRAL') {
    dir = ema9 >= ema21 ? 'BUY' : 'SELL';
  }
  const isBuy = dir === 'BUY';

  // Exact structural swing point from last 12 bars + 1.0 * ATR buffer
  const swingSlice = bars.slice(-Math.min(12, Math.max(1, bars.length)));
  const swingLow = swingSlice.length ? Math.min(...swingSlice.map((b) => b.low)) : price - atr;
  const swingHigh = swingSlice.length ? Math.max(...swingSlice.map((b) => b.high)) : price + atr;

  const rawSl = isBuy ? swingLow - atr * 1.0 : swingHigh + atr * 1.0;
  const riskDist = Math.max(atr * 0.5, Math.abs(price - rawSl));
  const stopLoss = isBuy ? price - riskDist : price + riskDist;
  const tp1 = isBuy ? price + riskDist * 1.5 : price - riskDist * 1.5;
  const tp2 = isBuy ? price + riskDist * 2.5 : price - riskDist * 2.5;
  const tp3 = isBuy ? price + riskDist * 4.0 : price - riskDist * 4.0;

  // Engine 01: Macro Trend (1D/4H EMA 200)
  let e01 = false;
  let e01Reason = '';
  if (hasFullEma200 && ema200 !== null) {
    e01 = isBuy ? price > ema200 : price < ema200;
    e01Reason = `Price ${price.toFixed(dec)} ${price > ema200 ? 'above' : 'below'} EMA200 ${ema200.toFixed(dec)}`;
  } else {
    e01 = htfTrend === dir;
    e01Reason = `HTF bias is ${htfTrend} (only ${closes.length}/200 bars on chart)`;
  }

  // Engine 02: Market Structure (SMC BOS / CHoCH)
  let e02 = false;
  let e02Reason = 'Need ≥20 real bars for BOS/CHoCH';
  if (bars.length >= 20) {
    const prior = bars.slice(-20, -5);
    const recent = bars.slice(-5);
    const priorHigh = Math.max(...prior.map((b) => b.high));
    const priorLow = Math.min(...prior.map((b) => b.low));
    const recentClose = recent[recent.length - 1].close;
    const recentHigh = Math.max(...recent.map((b) => b.high));
    const recentLow = Math.min(...recent.map((b) => b.low));
    if (isBuy) {
      e02 = recentClose > priorHigh || recentHigh > priorHigh;
      e02Reason = e02
        ? `Bullish BOS/CHoCH above ${priorHigh.toFixed(dec)}`
        : `No bullish break above ${priorHigh.toFixed(dec)}`;
    } else {
      e02 = recentClose < priorLow || recentLow < priorLow;
      e02Reason = e02
        ? `Bearish BOS/CHoCH below ${priorLow.toFixed(dec)}`
        : `No bearish break below ${priorLow.toFixed(dec)}`;
    }
  }

  // Engine 03: Liquidity Sweep (recent stop-hunt wick rejecting prior swing)
  let e03 = false;
  let e03Reason = 'No confirmed stop-hunt sweep in last 6 bars';
  if (bars.length >= 21) {
    const pool = bars.slice(-21, -6);
    const recent6 = bars.slice(-6);
    const poolHigh = Math.max(...pool.map((b) => b.high));
    const poolLow = Math.min(...pool.map((b) => b.low));
    if (isBuy) {
      const swept = recent6.find((b) => b.low < poolLow && b.close > poolLow);
      if (swept) {
        e03 = true;
        e03Reason = `Sell-side sweep below ${poolLow.toFixed(dec)} reclaimed`;
      }
    } else {
      const swept = recent6.find((b) => b.high > poolHigh && b.close < poolHigh);
      if (swept) {
        e03 = true;
        e03Reason = `Buy-side sweep above ${poolHigh.toFixed(dec)} rejected`;
      }
    }
  }

  // Engine 04: Fair Value Gap (FVG) — unmitigated 3-candle imbalance
  let e04 = false;
  let e04Reason = 'No unmitigated aligned FVG in last 20 bars';
  if (bars.length >= 5) {
    const startIdx = Math.max(2, bars.length - 20);
    for (let i = bars.length - 1; i >= startIdx; i -= 1) {
      const b0 = bars[i - 2];
      const b2 = bars[i];
      if (isBuy && b2.low > b0.high) {
        const gapLow = b0.high;
        const gapHigh = b2.low;
        const unmitigated = price >= gapLow;
        if (unmitigated) {
          e04 = true;
          e04Reason = `Bullish FVG ${gapLow.toFixed(dec)}–${gapHigh.toFixed(dec)} active`;
          break;
        }
      } else if (!isBuy && b2.high < b0.low) {
        const gapLow = b2.high;
        const gapHigh = b0.low;
        const unmitigated = price <= gapHigh;
        if (unmitigated) {
          e04 = true;
          e04Reason = `Bearish FVG ${gapLow.toFixed(dec)}–${gapHigh.toFixed(dec)} active`;
          break;
        }
      }
    }
  }

  // Engine 05: Institutional Order Block (last opposing candle prior to impulse move)
  let e05 = false;
  let e05Reason = 'No active aligned Order Block reaction';
  if (bars.length >= 12) {
    for (let i = bars.length - 3; i >= Math.max(1, bars.length - 25); i -= 1) {
      const candle = bars[i];
      const impulse = bars[i + 1];
      const bodyMove = Math.abs(impulse.close - impulse.open);
      if (bodyMove < atr * 0.75) continue;
      if (isBuy && candle.close < candle.open && impulse.close > impulse.open) {
        if (price >= candle.low - atr * 0.25 && price <= candle.high + atr * 1.5) {
          e05 = true;
          e05Reason = `Demand OB ${candle.low.toFixed(dec)}–${candle.high.toFixed(dec)} holding`;
          break;
        }
      } else if (!isBuy && candle.close > candle.open && impulse.close < impulse.open) {
        if (price <= candle.high + atr * 0.25 && price >= candle.low - atr * 1.5) {
          e05 = true;
          e05Reason = `Supply OB ${candle.low.toFixed(dec)}–${candle.high.toFixed(dec)} holding`;
          break;
        }
      }
    }
  }

  // Engine 06: Trend Stack (EMA 9 / 21 / 50 strict order)
  const e06 =
    ema50Arr.length > 0 &&
    (isBuy ? ema9 > ema21 && ema21 > ema50 : ema9 < ema21 && ema21 < ema50);
  const e06Reason =
    ema50Arr.length === 0
      ? 'Need ≥50 real bars for EMA 9/21/50'
      : e06
        ? `Strict ${isBuy ? 'bullish' : 'bearish'} EMA 9/21/50 stack`
        : `EMA 9/21/50 mixed (${ema9.toFixed(dec)} / ${ema21.toFixed(dec)} / ${ema50.toFixed(dec)})`;

  // Engine 07: Momentum (MACD line crossed signal + expanding histogram)
  const macd = computeMacd(closes);
  let e07 = false;
  let e07Reason = 'Need ≥35 real bars for MACD';
  if (macd) {
    const aligned = isBuy ? macd.macd > macd.signal : macd.macd < macd.signal;
    const expanding = isBuy ? macd.hist > macd.prevHist && macd.hist > 0 : macd.hist < macd.prevHist && macd.hist < 0;
    e07 = aligned && expanding;
    e07Reason = e07
      ? `MACD ${isBuy ? 'above' : 'below'} signal, histogram expanding`
      : `MACD ${aligned ? 'aligned but histogram not expanding' : 'opposes direction'}`;
  }

  // Engine 08: Strength & Exhaustion (RSI 14 strictly 52-72 BUY, 28-48 SELL)
  const rsi = computeWilderRsi14(closes);
  let e08 = false;
  let e08Reason = 'Need ≥15 real bars for RSI 14';
  if (rsi !== null) {
    e08 = isBuy ? rsi >= 52 && rsi <= 72 : rsi >= 28 && rsi <= 48;
    e08Reason = e08
      ? `RSI ${rsi.toFixed(1)} inside healthy ${isBuy ? '52–72' : '28–48'} zone`
      : `RSI ${rsi.toFixed(1)} outside ${isBuy ? '52–72' : '28–48'} entry zone`;
  }

  // Engine 09: Volume & VWAP (strictly FAIL if volume feed is absent/zero)
  let e09 = false;
  let e09Reason = 'Feed reports no live volume';
  if (bars.length >= 20) {
    const volBars = bars.slice(-20);
    const totalVol = volBars.reduce((acc, b) => acc + (Number.isFinite(b.volume) ? b.volume : 0), 0);
    if (totalVol > 0) {
      const avgVol = totalVol / volBars.length;
      const lastVol = volBars[volBars.length - 1].volume;
      let pv = 0;
      for (const b of volBars) {
        const typ = (b.high + b.low + b.close) / 3;
        pv += typ * Math.max(0, b.volume);
      }
      const vwap = pv / totalVol;
      const volOk = lastVol > avgVol;
      const vwapOk = isBuy ? price > vwap : price < vwap;
      e09 = volOk && vwapOk;
      e09Reason = e09
        ? `Vol ${((lastVol / avgVol) * 100).toFixed(0)}% avg & price ${isBuy ? 'above' : 'below'} VWAP ${vwap.toFixed(dec)}`
        : `Vol ${((lastVol / avgVol) * 100).toFixed(0)}% avg, price ${price > vwap ? 'above' : 'below'} VWAP ${vwap.toFixed(dec)}`;
    }
  }

  // Engine 10: Multi-Timeframe Alignment (1H/4H vs 5m/15m)
  const mtfMap = new Map(input.mtfReadings.map((r) => [r.timeframe, r.bias]));
  const htf1h = mtfMap.get('1H');
  const htf4h = mtfMap.get('4H');
  const ltf15m = mtfMap.get('15m');
  const ltf5m = mtfMap.get('5m');
  const htfMatch = (htf1h === dir || htf4h === dir) && htf1h !== (isBuy ? 'SELL' : 'BUY') && htf4h !== (isBuy ? 'SELL' : 'BUY');
  const ltfMatch = ltf15m === dir || ltf5m === dir;
  const e10 = input.mtfReadings.length > 0 && htfMatch && ltfMatch;
  const e10Reason =
    input.mtfReadings.length === 0
      ? 'No live MTF readings loaded'
      : e10
        ? `1H/4H & 5m/15m agree ${dir}`
        : `MTF mismatch (4H:${htf4h ?? '—'} 1H:${htf1h ?? '—'} 15m:${ltf15m ?? '—'} 5m:${ltf5m ?? '—'})`;

  // Engine 11: Volatility & Spread Filter (ATR active AND spread <= 12% of SL distance)
  const spreadRatioPct = riskDist > 0 ? (spread / riskDist) * 100 : 100;
  const atrActive = atr > 0 && (price > 0 ? atr / price >= 0.00015 : true);
  const spreadOk = spreadRatioPct <= 12;
  const e11 = atrActive && spreadOk;
  const e11Reason = e11
    ? `Spread ${spreadRatioPct.toFixed(1)}% of SL (<=12%), ATR active`
    : !spreadOk
      ? `Spread ${spreadRatioPct.toFixed(1)}% of SL exceeds 12% cap`
      : 'ATR indicates dead/flat market';

  // Engine 12: Economic News Shield (zero High-impact red-folder events within +/- 30 min)
  const redKeywords = /\b(nfp|non-?farm|cpi|fomc|ppi|rate decision|interest rate|fed|ecb|boe|boj|gdp|payroll)\b/i;
  const blockingEvent = input.economicEvents.find((evt) => {
    const isHigh = evt.impact === 'High' || redKeywords.test(evt.title);
    if (!isHigh) return false;
    const affects =
      evt.affectedSymbols?.includes(input.asset) ||
      input.asset.includes(evt.currency) ||
      evt.currency === 'USD';
    if (!affects) return false;
    if (evt.event_time_utc) {
      const evMs = Date.parse(evt.event_time_utc);
      if (Number.isFinite(evMs)) {
        return Math.abs(evMs - tsMs) <= 30 * 60_000;
      }
    }
    return typeof evt.minutesFromNow === 'number' && Math.abs(evt.minutesFromNow) <= 30;
  });
  const e12 = !blockingEvent;
  const newsAlert = blockingEvent
    ? `${blockingEvent.currency} ${blockingEvent.impact}: ${blockingEvent.title} (${blockingEvent.timeLabel})`
    : 'None';
  const e12Reason = e12
    ? 'Clear — no red-folder event within ±30m'
    : `Blocked by ${blockingEvent!.title} (${blockingEvent!.currency})`;

  const checks = [
    { key: 'E01_macro_trend', ok: e01, reason: e01Reason, label: 'Macro Trend' },
    { key: 'E02_market_structure', ok: e02, reason: e02Reason, label: 'Market Structure' },
    { key: 'E03_liquidity_sweep', ok: e03, reason: e03Reason, label: 'Liquidity Sweep' },
    { key: 'E04_fair_value_gap', ok: e04, reason: e04Reason, label: 'Fair Value Gap' },
    { key: 'E05_order_block', ok: e05, reason: e05Reason, label: 'Order Block' },
    { key: 'E06_ema_stack', ok: e06, reason: e06Reason, label: 'EMA Stack' },
    { key: 'E07_macd_momentum', ok: e07, reason: e07Reason, label: 'MACD Momentum' },
    { key: 'E08_rsi_strength', ok: e08, reason: e08Reason, label: 'RSI Strength' },
    { key: 'E09_volume_vwap', ok: e09, reason: e09Reason, label: 'Volume & VWAP' },
    { key: 'E10_mtf_alignment', ok: e10, reason: e10Reason, label: 'MTF Alignment' },
    { key: 'E11_volatility_spread', ok: e11, reason: e11Reason, label: 'Volatility & Spread' },
    { key: 'E12_news_shield', ok: e12, reason: e12Reason, label: 'News Shield' },
  ];

  const passed = checks.filter((c) => c.ok).length;
  const confidenceScore = Math.round((passed / 12) * 100);

  let action: TwelveEngineSignalOutput['signal_header']['action'] = 'WAIT';
  let tradeMode: TwelveEngineSignalOutput['signal_header']['trade_mode_allowed'] = 'DO_NOT_TRADE';
  let suggestedRisk = 0;

  if (passed >= 11 && e12) {
    action = isBuy ? 'STRONG BUY' : 'STRONG SELL';
    tradeMode = 'AUTO_AND_MANUAL';
    suggestedRisk = 1.0;
  } else if (passed >= 9 && e12) {
    action = isBuy ? 'GOOD BUY' : 'GOOD SELL';
    tradeMode = 'AUTO_AND_MANUAL';
    suggestedRisk = 0.75;
  } else if (passed >= 7) {
    action = 'WAIT';
    tradeMode = 'MANUAL_ONLY';
    suggestedRisk = 0.5;
  }

  const failedLabels = checks.filter((c) => !c.ok).map((c) => c.label);
  const tierNote =
    passed >= 11 && !e12
      ? 'High score, but News Shield is blocking auto-execution.'
      : passed >= 11
        ? `High-conviction ${action} setup eligible for auto/manual execution at 1.0% risk.`
        : passed >= 9
          ? `Qualified ${action} setup eligible at 0.75% risk.`
          : passed >= 7
            ? `Medium watchlist setup (${passed}/12) — manual review only, do NOT auto-execute.`
            : `Only ${passed}/12 engines agree — stay flat and wait for confirmation.`;

  const clearSummary =
    failedLabels.length > 0
      ? `${tierNote} Watch these failed engines before acting: ${failedLabels.slice(0, 4).join(', ')}${failedLabels.length > 4 ? ` (+${failedLabels.length - 4} more)` : ''}. No setup guarantees profit; always respect the Stop Loss.`
      : `${tierNote} All 12 institutional engines passed on verified live data. Still enforce strict risk management because losses can always occur.`;

  return {
    signal_header: {
      asset: input.asset,
      timeframe: input.timeframe,
      timestamp,
      action,
      confidence_score: confidenceScore,
      engines_passed: `${passed}/12`,
      trade_mode_allowed: tradeMode,
    },
    clear_levels: {
      entry_price: roundTo(price, dec),
      stop_loss: roundTo(stopLoss, dec),
      tp1: roundTo(tp1, dec),
      tp2: roundTo(tp2, dec),
      tp3: roundTo(tp3, dec),
      risk_reward_ratio: '1:2.5',
      suggested_risk_percent: suggestedRisk,
    },
    twelve_engine_report: {
      E01_macro_trend: formatEngineLine(e01, e01Reason),
      E02_market_structure: formatEngineLine(e02, e02Reason),
      E03_liquidity_sweep: formatEngineLine(e03, e03Reason),
      E04_fair_value_gap: formatEngineLine(e04, e04Reason),
      E05_order_block: formatEngineLine(e05, e05Reason),
      E06_ema_stack: formatEngineLine(e06, e06Reason),
      E07_macd_momentum: formatEngineLine(e07, e07Reason),
      E08_rsi_strength: formatEngineLine(e08, e08Reason),
      E09_volume_vwap: formatEngineLine(e09, e09Reason),
      E10_mtf_alignment: formatEngineLine(e10, e10Reason),
      E11_volatility_spread: formatEngineLine(e11, e11Reason),
      E12_news_shield: formatEngineLine(e12, e12Reason),
    },
    news_alert: newsAlert,
    clear_summary: clearSummary,
  };
}
