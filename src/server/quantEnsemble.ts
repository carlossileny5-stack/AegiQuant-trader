export type EngineGroup = 'llm' | 'quant';
export type EngineDirection = 'BUY' | 'SELL' | 'NEUTRAL';
export type EngineStatus = 'completed' | 'not_configured' | 'error';

export interface EngineVote {
  id: string;
  engine: string;
  group: EngineGroup;
  mode: 'live_api' | 'built_in_quant' | 'not_configured' | 'error';
  role: string;
  status: EngineStatus;
  verdict?: string;
  direction?: EngineDirection;
  confidence?: number;
  summary: string;
}

export interface EnsembleConsensus {
  direction: EngineDirection;
  scorePct: number;
  buyVotes: number;
  sellVotes: number;
  neutralVotes: number;
  activeEngines: number;
  totalEngines: number;
  liveLlmCount: number;
  quantCount: number;
  summary: string;
}

export interface CandleSnapshot {
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface MarketRegimeTelemetry {
  regime: 'Trending' | 'Ranging / Choppy' | 'Volatility Squeeze' | 'Volatile Breakout';
  efficiencyRatio: number;
  zScore20: number;
  atrPct: number;
  atrRatio: number;
  channelPct20: number;
  wickPressure: number;
  rocShortPct: number;
  rocMedPct: number;
  sampleBars: number;
}

export interface QuantChartInput {
  symbol: string;
  direction: EngineDirection;
  confidence: number;
  entry: number;
  stopLoss: number;
  tp1: number;
  riskRewardRatio: number;
  cascade: Array<{
    timeframe: string;
    role: 'Bias' | 'Entry';
    bias: EngineDirection;
    strength: number;
  }>;
  strategies: Array<{
    name: string;
    signal: string;
    weight: number;
  }>;
  upcomingNews: Array<{
    impact: string;
  }>;
  recentCandles?: CandleSnapshot[];
  marketRegime?: MarketRegimeTelemetry | null;
}

/**
 * Pure real-candle statistical telemetry (zero simulated values).
 * Computes Kaufman Efficiency Ratio, 20-bar Z-Score, ATR% vs baseline,
 * Donchian 20-bar range position, 3-bar wick rejection pressure, and ROC slopes.
 */
export function computeMarketRegimeMetrics(candles?: CandleSnapshot[]): MarketRegimeTelemetry | null {
  if (!Array.isArray(candles)) return null;
  const clean = candles.filter(
    (c) =>
      c &&
      Number.isFinite(c.open) &&
      Number.isFinite(c.high) &&
      Number.isFinite(c.low) &&
      Number.isFinite(c.close) &&
      c.close > 0 &&
      c.high >= c.low
  );
  if (clean.length < 20) return null;

  const last = clean[clean.length - 1];

  // Kaufman Efficiency Ratio (ER) over last 14 bars (0 = pure chop, 1 = straight trend)
  const erPeriod = Math.min(14, clean.length - 1);
  const erStart = clean.length - 1 - erPeriod;
  const netMove = Math.abs(last.close - clean[erStart].close);
  let pathLength = 0;
  for (let i = erStart + 1; i < clean.length; i += 1) {
    pathLength += Math.abs(clean[i].close - clean[i - 1].close);
  }
  const efficiencyRatio = pathLength > 0 ? clamp(netMove / pathLength, 0, 1) : 0;

  // 20-bar Z-Score of close price
  const slice20 = clean.slice(-20);
  const mean20 = slice20.reduce((sum, c) => sum + c.close, 0) / slice20.length;
  const variance20 = slice20.reduce((sum, c) => sum + (c.close - mean20) ** 2, 0) / slice20.length;
  const std20 = Math.sqrt(variance20);
  const zScore20 = std20 > 0 ? clamp((last.close - mean20) / std20, -4, 4) : 0;

  // True Range series for ATR(14) and baseline comparison
  const trs: number[] = [];
  for (let i = 1; i < clean.length; i += 1) {
    const prevClose = clean[i - 1].close;
    const tr = Math.max(
      clean[i].high - clean[i].low,
      Math.abs(clean[i].high - prevClose),
      Math.abs(clean[i].low - prevClose)
    );
    trs.push(tr);
  }
  const recentTrs = trs.slice(-Math.min(14, trs.length));
  const atr14 = recentTrs.reduce((a, b) => a + b, 0) / Math.max(1, recentTrs.length);
  const baselineTrs = trs.slice(-Math.min(45, trs.length));
  const baselineAtr = baselineTrs.reduce((a, b) => a + b, 0) / Math.max(1, baselineTrs.length);
  const atrPct = last.close > 0 ? (atr14 / last.close) * 100 : 0;
  const atrRatio = baselineAtr > 0 ? clamp(atr14 / baselineAtr, 0.25, 4) : 1;

  // Donchian 20-bar channel position (0% = low, 100% = high)
  const high20 = Math.max(...slice20.map((c) => c.high));
  const low20 = Math.min(...slice20.map((c) => c.low));
  const channelPct20 = high20 > low20 ? clamp(((last.close - low20) / (high20 - low20)) * 100, 0, 100) : 50;

  // Last 3-bar buyer vs seller wick rejection pressure (-100 = strong upper rejection, +100 = strong lower rejection)
  const last3 = clean.slice(-3);
  let wickAccum = 0;
  let wickCount = 0;
  for (const bar of last3) {
    const range = bar.high - bar.low;
    if (range <= 0) continue;
    const lowerWick = Math.min(bar.open, bar.close) - bar.low;
    const upperWick = bar.high - Math.max(bar.open, bar.close);
    const bodyBias = (bar.close - bar.open) / range;
    wickAccum += ((lowerWick - upperWick) / range) * 0.7 + bodyBias * 0.3;
    wickCount += 1;
  }
  const wickPressure = wickCount > 0 ? Math.round(clamp((wickAccum / wickCount) * 100, -100, 100)) : 0;

  // Real Rate-of-Change (3-bar short vs 10-bar medium)
  const bar3 = clean[Math.max(0, clean.length - 4)];
  const bar10 = clean[Math.max(0, clean.length - 11)];
  const rocShortPct = bar3.close > 0 ? ((last.close - bar3.close) / bar3.close) * 100 : 0;
  const rocMedPct = bar10.close > 0 ? ((last.close - bar10.close) / bar10.close) * 100 : 0;

  let regime: MarketRegimeTelemetry['regime'] = 'Ranging / Choppy';
  if (atrRatio >= 1.35 && efficiencyRatio >= 0.35) {
    regime = 'Volatile Breakout';
  } else if (atrRatio <= 0.78) {
    regime = 'Volatility Squeeze';
  } else if (efficiencyRatio >= 0.42) {
    regime = 'Trending';
  }

  return {
    regime,
    efficiencyRatio: Number(efficiencyRatio.toFixed(2)),
    zScore20: Number(zScore20.toFixed(2)),
    atrPct: Number(atrPct.toFixed(3)),
    atrRatio: Number(atrRatio.toFixed(2)),
    channelPct20: Number(channelPct20.toFixed(1)),
    wickPressure,
    rocShortPct: Number(rocShortPct.toFixed(3)),
    rocMedPct: Number(rocMedPct.toFixed(3)),
    sampleBars: clean.length,
  };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function signScore(dir: EngineDirection | string, strength = 1): number {
  const d = dir.toUpperCase();
  if (d === 'BUY' || d === 'BULLISH') return strength;
  if (d === 'SELL' || d === 'BEARISH') return -strength;
  return 0;
}

function toVote(
  id: string,
  engine: string,
  role: string,
  rawScore: number,
  detail: string
): EngineVote {
  const s = clamp(rawScore, -1, 1);
  const abs = Math.abs(s);
  const direction: EngineDirection = abs < 0.16 ? 'NEUTRAL' : s > 0 ? 'BUY' : 'SELL';
  const confidence = Math.round(clamp(42 + abs * 53, 40, 95));
  const verdict =
    direction === 'NEUTRAL'
      ? 'Wait / Mixed'
      : confidence >= 78
        ? `Strong ${direction}`
        : confidence >= 63
          ? `Lean ${direction}`
          : `Weak ${direction}`;

  return {
    id,
    engine,
    group: 'quant',
    mode: 'built_in_quant',
    role,
    status: 'completed',
    verdict,
    direction,
    confidence,
    summary: detail,
  };
}

/**
 * Deterministic mathematical scorers running locally in Node.js on real
 * chart, multi-timeframe, indicator, and economic-calendar inputs.
 * Honestly labeled as built-in math formulas — never external neural models.
 */
export function runQuantChartEnsemble(input: QuantChartInput): EngineVote[] {
  const biasSteps = input.cascade.filter((c) => c.role === 'Bias'); // 1W, 1D, 4H
  const entrySteps = input.cascade.filter((c) => c.role === 'Entry'); // 1H, 30m, 15m, 5m, 1m

  const htfWeighted =
    biasSteps.length > 0
      ? biasSteps.reduce((acc, c) => acc + signScore(c.bias, Math.max(0.4, (c.strength || 50) / 100)), 0) /
        biasSteps.length
      : 0;
  const ltfWeighted =
    entrySteps.length > 0
      ? entrySteps.reduce((acc, c) => acc + signScore(c.bias, Math.max(0.35, (c.strength || 50) / 100)), 0) /
        entrySteps.length
      : 0;

  const totalStratWeight = input.strategies.reduce((sum, s) => sum + (s.weight || 1), 0) || 1;
  const stratScore =
    input.strategies.reduce((sum, s) => sum + signScore(s.signal, s.weight || 1), 0) / totalStratWeight;

  const baseDir = signScore(input.direction, clamp((input.confidence - 40) / 55, 0.1, 1));
  const highImpactCount = input.upcomingNews.filter((n) => n.impact.toLowerCase() === 'high').length;
  const newsPenalty = highImpactCount > 0 ? clamp(0.12 * highImpactCount, 0.1, 0.35) : 0;
  const rrBonus = input.riskRewardRatio >= 2 ? 0.15 : input.riskRewardRatio >= 1.4 ? 0.06 : -0.12;

  // 1. Weighted Tanh Blend
  const h1 = Math.tanh(htfWeighted * 1.4 + stratScore * 0.9);
  const h2 = Math.tanh(ltfWeighted * 1.1 + baseDir * 0.8 + rrBonus);
  const blendOut = Math.tanh((h1 * 0.58 + h2 * 0.42) * (1 - newsPenalty));

  // 2. Junction-Weighted MTF Scorer (prioritizes 4H/1H/15m junction)
  const attnWeights: Record<string, number> = {
    '1W': 0.12,
    '1D': 0.16,
    '4H': 0.22,
    '1H': 0.18,
    '30m': 0.12,
    '15m': 0.10,
    '5m': 0.06,
    '1m': 0.04,
  };
  const junctionScore = input.cascade.reduce(
    (sum, c) => sum + signScore(c.bias, (attnWeights[c.timeframe] ?? 0.05) * (0.6 + (c.strength || 50) / 200)),
    0
  );
  const junctionOut = Math.tanh(junctionScore * 1.9 + stratScore * 0.35) * (1 - newsPenalty * 0.8);

  // 3. Rule-Threshold Matrix
  let ruleScore = 0;
  ruleScore += Math.abs(htfWeighted) > 0.35 ? htfWeighted * 0.48 : htfWeighted * 0.18;
  ruleScore += htfWeighted * ltfWeighted > 0 ? ltfWeighted * 0.34 : -Math.sign(ltfWeighted) * 0.1;
  ruleScore += input.confidence >= 72 ? baseDir * 0.28 : baseDir * 0.1;
  ruleScore += rrBonus;
  ruleScore -= Math.sign(ruleScore) * newsPenalty * 0.65;

  // 4. Strategy Quorum Ratio
  const buyStrats = input.strategies.filter((s) => signScore(s.signal) > 0).length;
  const sellStrats = input.strategies.filter((s) => signScore(s.signal) < 0).length;
  const quorum = (buyStrats - sellStrats) / Math.max(1, input.strategies.length);
  const quorumOut = clamp((quorum * 0.52 + htfWeighted * 0.32 + ltfWeighted * 0.22) * (1 - newsPenalty), -1, 1);

  // 5. HTF/LTF Alignment Damper
  const alignment = htfWeighted * ltfWeighted;
  const alignDamper = alignment < 0 ? 0.45 : 1.0;
  const alignOut = clamp((htfWeighted * 0.55 + ltfWeighted * 0.3 + stratScore * 0.2) * alignDamper, -1, 1);

  // 6. Volatility-Adjusted Drift Ratio
  const volFactor = 1 + highImpactCount * 0.25;
  const driftOut = (baseDir * 0.45 + htfWeighted * 0.35 + ltfWeighted * 0.25) / volFactor;

  const neutralStrats = Math.max(0, input.strategies.length - buyStrats - sellStrats);
  const rrText = Number.isFinite(input.riskRewardRatio) && input.riskRewardRatio > 0 ? `1:${input.riskRewardRatio.toFixed(1)}` : 'N/A';

  const votes: EngineVote[] = [
    toVote(
      'tanh_blend',
      'Weighted Tanh Blend',
      'Built-in Math Scorer',
      blendOut,
      `Formula score: HTF bias ${htfWeighted >= 0 ? '+' : ''}${(htfWeighted * 100).toFixed(0)}%, LTF ${ltfWeighted >= 0 ? '+' : ''}${(ltfWeighted * 100).toFixed(0)}%, R:R ${rrText}, news adj ${(newsPenalty * 100).toFixed(0)}%.`
    ),
    toVote(
      'mtf_junction',
      'MTF Junction Weight',
      'Built-in Math Scorer',
      junctionOut,
      `Weighted 4H/1H/15m junction highest across ${input.cascade.length} timeframe(s) (score ${(junctionOut * 100).toFixed(0)}%).`
    ),
    toVote(
      'rule_matrix',
      'Threshold Rule Matrix',
      'Built-in Math Scorer',
      ruleScore,
      `Rule check: HTF/LTF ${alignment >= 0 ? 'aligned' : 'divergent'}, ${input.confidence.toFixed(0)}% base conf, R:R ${rrText}, ${highImpactCount} high-impact news.`
    ),
    toVote(
      'strategy_quorum',
      'Strategy Quorum Ratio',
      'Built-in Math Scorer',
      quorumOut,
      `Indicator vote count: ${buyStrats} BUY · ${sellStrats} SELL · ${neutralStrats} NEUTRAL across ${input.strategies.length} indicators.`
    ),
    toVote(
      'horizon_align',
      'Horizon Alignment',
      'Built-in Math Scorer',
      alignOut,
      alignment < 0
        ? `1W–4H vs 1H–1m conflict detected; conviction damped to ${(alignDamper * 100).toFixed(0)}%.`
        : `Multi-horizon trend alignment confirmed (HTF ${(htfWeighted * 100).toFixed(0)}% / LTF ${(ltfWeighted * 100).toFixed(0)}%).`
    ),
    toVote(
      'vol_drift',
      'Volatility Drift Ratio',
      'Built-in Math Scorer',
      driftOut,
      highImpactCount > 0
        ? `News-volatility divisor ×${volFactor.toFixed(2)} applied for ${highImpactCount} high-impact event(s).`
        : `Calm calendar window (×${volFactor.toFixed(2)} divisor).`
    ),
  ];

  // Real candle-derived statistical engines (only added when genuine OHLC bars exist)
  const regime = input.marketRegime ?? computeMarketRegimeMetrics(input.recentCandles);
  if (regime) {
    // 7. Kaufman Efficiency Ratio Regime Filter
    const erMultiplier =
      regime.regime === 'Trending' || regime.regime === 'Volatile Breakout'
        ? 1.0
        : regime.regime === 'Volatility Squeeze'
          ? 0.35
          : 0.25;
    const erScore = clamp(signScore(input.direction, Math.max(0.4, regime.efficiencyRatio + 0.15)) * erMultiplier, -1, 1);
    votes.push(
      toVote(
        'regime_er',
        'Kaufman ER Regime',
        'Live OHLC Quant',
        erScore,
        `${regime.regime} (ER ${regime.efficiencyRatio.toFixed(2)}, ATR ${regime.atrPct.toFixed(2)}% / ×${regime.atrRatio.toFixed(2)} baseline across ${regime.sampleBars} bars).`
      )
    );

    // 8. Statistical 20-Bar Z-Score Exhaustion Guard
    const zSign = -Math.sign(regime.zScore20);
    const zMag = Math.abs(regime.zScore20);
    const zScoreVote =
      zMag >= 2.0
        ? zSign * clamp((zMag - 1.2) * 0.55, 0.35, 0.9)
        : signScore(input.direction, 0.45) * clamp(1 - zMag / 2.2, 0.15, 0.85);
    votes.push(
      toVote(
        'zscore_stretch',
        'Z-Score Exhaustion',
        'Live OHLC Quant',
        zScoreVote,
        zMag >= 2.0
          ? `Price stretched ${regime.zScore20 > 0 ? '+' : ''}${regime.zScore20.toFixed(2)}σ from 20-bar mean — high snapback / exhaustion risk.`
          : `Healthy distance from 20-bar mean (z=${regime.zScore20 > 0 ? '+' : ''}${regime.zScore20.toFixed(2)}σ).`
      )
    );

    // 9. Donchian Structure & 3-Bar Wick Rejection Pressure
    const posBias = (regime.channelPct20 - 50) / 50; // -1 near low, +1 near high
    const wickNorm = regime.wickPressure / 100;
    const structScore = clamp(wickNorm * 0.6 + (regime.efficiencyRatio >= 0.4 ? posBias * 0.4 : -posBias * 0.25), -1, 1);
    votes.push(
      toVote(
        'structure_wick',
        'Structure & Wick Flow',
        'Live OHLC Quant',
        structScore,
        `20-bar range ${regime.channelPct20.toFixed(0)}% · 3-bar wick pressure ${regime.wickPressure >= 0 ? '+' : ''}${regime.wickPressure}% (${regime.wickPressure >= 20 ? 'buyer rejection below' : regime.wickPressure <= -20 ? 'seller rejection above' : 'balanced wicks'}).`
      )
    );

    // 10. Short vs Medium ROC Momentum Acceleration
    const scale = Math.max(0.08, regime.atrPct * 1.4);
    const rocShortNorm = clamp(regime.rocShortPct / scale, -1, 1);
    const rocMedNorm = clamp(regime.rocMedPct / (scale * 1.8), -1, 1);
    const rocScore = clamp(rocShortNorm * 0.58 + rocMedNorm * 0.42, -1, 1);
    votes.push(
      toVote(
        'roc_accel',
        'Momentum ROC Slope',
        'Live OHLC Quant',
        rocScore,
        `Real return slope: 3-bar ${regime.rocShortPct >= 0 ? '+' : ''}${regime.rocShortPct.toFixed(2)}% vs 10-bar ${regime.rocMedPct >= 0 ? '+' : ''}${regime.rocMedPct.toFixed(2)}% (ATR ${regime.atrPct.toFixed(2)}%).`
      )
    );
  }

  return votes;
}

export function runQuantNewsEnsemble(
  events: Array<{ currency: string; impact: string; title: string }>
): EngineVote[] {
  const highCount = events.filter((e) => e.impact.toLowerCase() === 'high').length;
  const medCount = events.filter((e) => e.impact.toLowerCase() === 'medium').length;
  const usdHigh = events.filter((e) => e.currency.toUpperCase() === 'USD' && e.impact.toLowerCase() === 'high').length;
  const riskScore = clamp(highCount * 0.28 + medCount * 0.1 + usdHigh * 0.12, 0, 1);

  const label =
    riskScore >= 0.65 ? 'Stand Aside / Blackout' : riskScore >= 0.35 ? 'Caution / Half Risk' : 'Normal Execution';
  const conf = Math.round(clamp(55 + riskScore * 38, 55, 93));

  const makeNewsVote = (id: string, engine: string, role: string, adj: number, summary: string): EngineVote => {
    const score = clamp(riskScore + adj, 0, 1);
    const verdict = score >= 0.65 ? 'High Risk' : score >= 0.35 ? 'Moderate Risk' : 'Low Risk';
    return {
      id,
      engine,
      group: 'quant',
      mode: 'built_in_quant',
      role,
      status: 'completed',
      verdict,
      direction: 'NEUTRAL',
      confidence: Math.round(clamp(52 + score * 40, 52, 92)),
      summary,
    };
  };

  return [
    makeNewsVote(
      'impact_tally',
      'Event Impact Tally',
      'Built-in Math Formula',
      0,
      `Calendar count: ${highCount} high-impact and ${medCount} medium-impact event(s) -> ${label}.`
    ),
    makeNewsVote(
      'usd_spillover',
      'USD Spillover Index',
      'Built-in Math Formula',
      usdHigh > 0 ? 0.08 : -0.04,
      `${usdHigh} USD high-impact catalyst(s) affecting major pairs, gold, and indices.`
    ),
    makeNewsVote(
      'cluster_risk',
      'Release Cluster Score',
      'Built-in Math Formula',
      highCount >= 2 ? 0.1 : -0.05,
      `Clustered-release risk index ${conf}% across ${events.length} scheduled event(s).`
    ),
    makeNewsVote(
      'blackout_rule',
      'Blackout Rule Check',
      'Built-in Math Formula',
      0.02,
      highCount > 0
        ? 'Pause automated entries around scheduled high-impact releases.'
        : 'No high-impact blackout cluster in this window.'
    ),
  ];
}

export function computeEnsembleConsensus(engines: EngineVote[]): EnsembleConsensus {
  let buyVotes = 0;
  let sellVotes = 0;
  let neutralVotes = 0;
  let liveLlmCount = 0;
  let quantCount = 0;

  for (const e of engines) {
    if (e.status !== 'completed') continue;
    if (e.group === 'llm') liveLlmCount += 1;
    else quantCount += 1;

    if (e.direction === 'BUY') buyVotes += 1;
    else if (e.direction === 'SELL') sellVotes += 1;
    else neutralVotes += 1;
  }

  const activeEngines = buyVotes + sellVotes + neutralVotes;
  let direction: EngineDirection = 'NEUTRAL';
  let winning = neutralVotes;
  if (buyVotes > sellVotes && buyVotes >= neutralVotes) {
    direction = 'BUY';
    winning = buyVotes;
  } else if (sellVotes > buyVotes && sellVotes >= neutralVotes) {
    direction = 'SELL';
    winning = sellVotes;
  }

  const scorePct = activeEngines > 0 ? Math.round((winning / activeEngines) * 100) : 0;
  const summary =
    activeEngines === 0
      ? 'No engines responded.'
      : `${direction} consensus (${winning}/${activeEngines} active · ${scorePct}% agreement) — ${liveLlmCount} live AI LLM(s) + ${quantCount} built-in math scorer(s).`;

  return {
    direction,
    scorePct,
    buyVotes,
    sellVotes,
    neutralVotes,
    activeEngines,
    totalEngines: engines.length,
    liveLlmCount,
    quantCount,
    summary,
  };
}
