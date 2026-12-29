import { analyzeMarket } from './strategyEngine';
import type {
  BacktestResult,
  BacktestTrade,
  Candle,
  CandleFeedSource,
  CustomStrategyProfile,
  MarketInstrument,
  RiskSettings,
  Timeframe,
} from '../types/trading';

export interface BacktestOptions {
  minConfidence?: number;
  spreadPoints?: number;
  commissionPerLot?: number;
  dataSource?: CandleFeedSource;
  activeStrategy?: CustomStrategyProfile | null;
}

/**
 * Deterministic sequential backtester simulating the 12-strategy confluence engine
 * with Spread points, Commission ($/lot), Break-Even SL at TP1, Trailing Stop,
 * and optional Custom Strategy filter rules across up to 500 OHLCV bars.
 */
export function runStrategyBacktest(
  instrument: MarketInstrument,
  timeframe: Timeframe,
  candles: Candle[],
  riskSettings: RiskSettings,
  minConfidenceOrOptions: number | BacktestOptions = 72
): BacktestResult {
  const opts: BacktestOptions =
    typeof minConfidenceOrOptions === 'number'
      ? { minConfidence: minConfidenceOrOptions }
      : minConfidenceOrOptions;

  const minConfidence = opts.minConfidence ?? 72;
  const spreadPoints = Math.max(0, opts.spreadPoints ?? instrument.typicalSpreadPips);
  const commissionPerLot = Math.max(0, opts.commissionPerLot ?? 0);
  const dataSource: CandleFeedSource = opts.dataSource ?? 'unavailable';
  const activeStrategy = opts.activeStrategy ?? null;

  const startBalance = riskSettings.accountBalance;
  let equity = startBalance;
  let peakEquity = startBalance;
  let maxDrawdownPct = 0;
  let totalCostsUsd = 0;

  const trades: BacktestTrade[] = [];
  const equityCurve: { index: number; equity: number; time: number }[] = [
    { index: 0, equity: Number(equity.toFixed(2)), time: candles[0]?.time ?? Date.now() },
  ];

  const warmup = Math.min(55, Math.floor(candles.length * 0.25));
  let active: {
    direction: 'BUY' | 'SELL';
    entry: number;
    entryTime: number;
    sl: number;
    initialSl: number;
    tp1: number;
    tp2: number;
    tp3: number;
    tp1Hit: boolean;
    riskUsd: number;
    lots: number;
    confidence: number;
    atr: number;
  } | null = null;

  const effectiveMinConf = activeStrategy
    ? Math.max(minConfidence, Math.min(92, activeStrategy.minConfidence))
    : minConfidence;

  const checkCustomStrategyFilter = (signal: ReturnType<typeof analyzeMarket>): boolean => {
    if (!activeStrategy) return true;
    if (activeStrategy.biasMode === 'SMC_CONFLUENCE') {
      const smcAgree = signal.strategies.some(
        (s) => (s.id === 'smc' || s.id === 'ob' || s.id === 'fvg') && s.signal === signal.direction
      );
      if (!smcAgree) return false;
    } else if (activeStrategy.biasMode === 'TREND_FOLLOW') {
      const ema = signal.strategies.find((s) => s.id === 'ema');
      if (ema && ema.signal !== signal.direction) return false;
    } else if (activeStrategy.biasMode === 'MEAN_REVERSION') {
      const rsi = signal.strategies.find((s) => s.id === 'rsi');
      const bb = signal.strategies.find((s) => s.id === 'bb');
      if (rsi?.signal !== signal.direction && bb?.signal !== signal.direction) return false;
    }
    return true;
  };

  for (let i = warmup; i < candles.length; i++) {
    const bar = candles[i];

    if (active) {
      let exitPrice: number | null = null;
      let exitReason = '';

      if (active.direction === 'BUY') {
        if (bar.low <= active.sl) {
          exitPrice = active.sl;
          exitReason = active.tp1Hit
            ? Math.abs(active.sl - active.entry) < instrument.pipSize * 2
              ? 'Break-Even SL'
              : 'Trailing Stop'
            : 'Stop Loss';
        } else if (bar.high >= active.tp3) {
          exitPrice = active.tp3;
          exitReason = 'TP3 Target';
        } else {
          if (!active.tp1Hit && bar.high >= active.tp1) {
            active.tp1Hit = true;
            if (riskSettings.autoBreakEvenAtTp1) active.sl = active.entry;
          }
          if (active.tp1Hit && riskSettings.trailingStopEnabled) {
            const trail = bar.close - active.atr * riskSettings.trailingAtrMultiplier;
            if (trail > active.sl) active.sl = trail;
          }
        }
      } else {
        if (bar.high >= active.sl) {
          exitPrice = active.sl;
          exitReason = active.tp1Hit
            ? Math.abs(active.sl - active.entry) < instrument.pipSize * 2
              ? 'Break-Even SL'
              : 'Trailing Stop'
            : 'Stop Loss';
        } else if (bar.low <= active.tp3) {
          exitPrice = active.tp3;
          exitReason = 'TP3 Target';
        } else {
          if (!active.tp1Hit && bar.low <= active.tp1) {
            active.tp1Hit = true;
            if (riskSettings.autoBreakEvenAtTp1) active.sl = active.entry;
          }
          if (active.tp1Hit && riskSettings.trailingStopEnabled) {
            const trail = bar.close + active.atr * riskSettings.trailingAtrMultiplier;
            if (trail < active.sl) active.sl = trail;
          }
        }
      }

      if (exitPrice !== null) {
        const riskDist = Math.abs(active.entry - active.initialSl);
        const signedMove =
          active.direction === 'BUY' ? exitPrice - active.entry : active.entry - exitPrice;
        const spreadCostUsd = spreadPoints * instrument.pipSize * active.lots * instrument.contractSize;
        const commissionUsd = commissionPerLot * active.lots;
        const roundTripCost = Math.max(0, spreadCostUsd + commissionUsd);
        totalCostsUsd += roundTripCost;

        const grossPnlUsd = riskDist > 0 ? (signedMove / riskDist) * active.riskUsd : 0;
        const netPnlUsd = grossPnlUsd - roundTripCost;
        const rMultiple = active.riskUsd > 0 ? netPnlUsd / active.riskUsd : 0;

        equity += netPnlUsd;
        if (equity > peakEquity) peakEquity = equity;
        const dd = peakEquity > 0 ? ((peakEquity - equity) / peakEquity) * 100 : 0;
        if (dd > maxDrawdownPct) maxDrawdownPct = dd;

        trades.push({
          entryTime: active.entryTime,
          exitTime: bar.time,
          direction: active.direction,
          entry: active.entry,
          exit: exitPrice,
          pnlUsd: Number(netPnlUsd.toFixed(2)),
          rMultiple: Number(rMultiple.toFixed(2)),
          confidence: active.confidence,
          exitReason,
        });
        active = null;
      }
    } else if (i % 2 === 0 && i < candles.length - 5) {
      const slice = candles.slice(Math.max(0, i - 80), i + 1);
      const signal = analyzeMarket(instrument, timeframe, slice, riskSettings, false);
      if (
        signal.direction !== 'NEUTRAL' &&
        signal.confidence >= effectiveMinConf &&
        checkCustomStrategyFilter(signal)
      ) {
        active = {
          direction: signal.direction,
          entry: signal.entry,
          entryTime: bar.time,
          sl: signal.stopLoss,
          initialSl: signal.stopLoss,
          tp1: signal.tp1,
          tp2: signal.tp2,
          tp3: signal.tp3,
          tp1Hit: false,
          riskUsd: equity * (Math.min(1.0, riskSettings.riskPerTradePct) / 100),
          lots: signal.suggestedLots,
          confidence: signal.confidence,
          atr: signal.atr,
        };
      }
    }

    equityCurve.push({ index: i - warmup + 1, equity: Number(equity.toFixed(2)), time: bar.time });
  }

  // Close open position at final bar if still running
  if (active) {
    const lastBar = candles[candles.length - 1];
    const riskDist = Math.abs(active.entry - active.initialSl);
    const signedMove =
      active.direction === 'BUY' ? lastBar.close - active.entry : active.entry - lastBar.close;
    const spreadCostUsd = spreadPoints * instrument.pipSize * active.lots * instrument.contractSize;
    const commissionUsd = commissionPerLot * active.lots;
    const roundTripCost = Math.max(0, spreadCostUsd + commissionUsd);
    totalCostsUsd += roundTripCost;

    const grossPnlUsd = riskDist > 0 ? (signedMove / riskDist) * active.riskUsd : 0;
    const netPnlUsd = grossPnlUsd - roundTripCost;
    const rMultiple = active.riskUsd > 0 ? netPnlUsd / active.riskUsd : 0;
    equity += netPnlUsd;

    trades.push({
      entryTime: active.entryTime,
      exitTime: lastBar.time,
      direction: active.direction,
      entry: active.entry,
      exit: lastBar.close,
      pnlUsd: Number(netPnlUsd.toFixed(2)),
      rMultiple: Number(rMultiple.toFixed(2)),
      confidence: active.confidence,
      exitReason: 'End of Test',
    });
  }

  const wins = trades.filter((t) => t.pnlUsd > 0).length;
  const losses = trades.filter((t) => t.pnlUsd <= 0).length;
  const grossWin = trades.filter((t) => t.pnlUsd > 0).reduce((s, t) => s + t.pnlUsd, 0);
  const grossLoss = Math.abs(trades.filter((t) => t.pnlUsd < 0).reduce((s, t) => s + t.pnlUsd, 0));
  const netProfitUsd = equity - startBalance;
  const avgR = trades.length > 0 ? trades.reduce((s, t) => s + t.rMultiple, 0) / trades.length : 0;

  return {
    symbol: instrument.symbol,
    timeframe,
    barsTested: Math.max(0, candles.length - warmup),
    totalTrades: trades.length,
    wins,
    losses,
    winRatePct: trades.length > 0 ? Number(((wins / trades.length) * 100).toFixed(1)) : 0,
    netProfitUsd: Number(netProfitUsd.toFixed(2)),
    returnPct: Number(((netProfitUsd / startBalance) * 100).toFixed(2)),
    profitFactor: grossLoss > 0 ? Number((grossWin / grossLoss).toFixed(2)) : grossWin > 0 ? 9.9 : 0,
    maxDrawdownPct: Number(maxDrawdownPct.toFixed(2)),
    avgR: Number(avgR.toFixed(2)),
    equityCurve,
    trades: trades.slice().reverse(),
    spreadPoints,
    commissionPerLot,
    totalCostsUsd: Number(totalCostsUsd.toFixed(2)),
    dataSource,
    strategyName: activeStrategy?.name ?? '12-Strategy Confluence Engine',
  };
}
