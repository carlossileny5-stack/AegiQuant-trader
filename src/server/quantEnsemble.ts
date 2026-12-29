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

  return [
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
