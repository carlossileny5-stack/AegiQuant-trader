export type MarketCategory = 'Forex' | 'Gold & Metals' | 'Indices' | 'Crypto' | 'Stocks';

export type Timeframe = '1s' | '5s' | '15s' | '1m' | '5m' | '15m' | '30m' | '1H' | '4H' | '1D' | '1W';

export type TradingMode = 'both' | 'auto' | 'manual';

export type SignalDirection = 'BUY' | 'SELL' | 'NEUTRAL';

export type SignalTier = 'Strong Setup' | 'Good Setup' | 'Medium Setup' | 'Weak Setup';

export type NavTab =
  | 'terminal'
  | 'vision'
  | 'builder'
  | 'binary'
  | 'scanner'
  | 'positions'
  | 'risk'
  | 'news'
  | 'backtest'
  | 'admin';

export type CandleFeedSource = 'live_twelvedata' | 'live_yahoo' | 'live_binance' | 'unavailable';

export interface MarketInstrument {
  symbol: string;
  name: string;
  category: MarketCategory;
  basePrice: number;
  decimals: number;
  pipSize: number;
  contractSize: number; // units per 1.00 lot
  typicalSpreadPips: number;
  volatilityPct: number;
  priceSource: 'live' | 'reference';
  change24h?: number;
  description: string;
}

export interface TimeframeMeta {
  id: Timeframe;
  label: string;
  purpose: string;
  seconds: number;
  dataAvailability: 'Standard Feed' | '1m Feed Fallback';
  volatilityFactor: number;
}

export interface Candle {
  time: number; // unix ms
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface StrategyCheck {
  id: string;
  name: string;
  category: 'SMC' | 'Momentum' | 'Trend' | 'Volatility' | 'Structure';
  signal: SignalDirection;
  score: number; // 0 to 100
  weight: number;
  detail: string;
}

export interface ChartZone {
  type: 'OB_BULL' | 'OB_BEAR' | 'FVG_BULL' | 'FVG_BEAR';
  startIndex: number;
  endIndex: number;
  high: number;
  low: number;
  label: string;
}

export interface StructureMarker {
  index: number;
  price: number;
  label: 'BOS' | 'CHoCH' | 'SWEEP';
  direction: 'BUY' | 'SELL';
}

export interface MtfReading {
  timeframe: Timeframe;
  bias: SignalDirection;
  strength: number; // 0-100
  summary: string;
}

export interface TradingSignal {
  id: string;
  symbol: string;
  category: MarketCategory;
  timeframe: Timeframe;
  direction: SignalDirection;
  confidence: number; // 0-100
  tier: SignalTier;
  entry: number;
  stopLoss: number;
  tp1: number;
  tp2: number;
  tp3: number;
  atr: number;
  riskPercent: number;
  suggestedLots: number;
  riskRewardTp1: number;
  riskRewardTp2: number;
  riskRewardTp3: number;
  spreadPips: number;
  holdType: 'Scalp' | 'Intraday' | 'Swing / Long Hold';
  priceSource: 'live' | 'reference';
  strategies: StrategyCheck[];
  mtf: MtfReading[];
  zones: ChartZone[];
  markers: StructureMarker[];
  supportLevel: number;
  resistanceLevel: number;
  generatedAt: number;
  summary: string;
}

export interface AIEngineOpinion {
  id?: string;
  engine: string;
  group?: 'llm' | 'quant';
  mode?: 'live_api' | 'built_in_quant' | 'not_configured' | 'error';
  role?: string;
  status: 'completed' | 'not_configured' | 'error';
  verdict?: string;
  direction?: SignalDirection;
  confidence?: number;
  summary: string;
}

export interface EnsembleConsensus {
  direction: SignalDirection;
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

export interface TimeframeCascadeStep {
  timeframe: string;
  role: 'Bias' | 'Entry';
  bias: SignalDirection;
  strength: number;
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

export interface AIAnalysisReport {
  verdict: 'Strong Setup' | 'Good Setup' | 'Medium Setup' | 'Weak Setup' | 'Stand Aside';
  executiveSummary: string;
  keyDrivers: string[];
  riskFactors: string[];
  invalidationNote: string;
  holdProfile: string;
  managementPlan: string;
  analyzedAt: string;
  engines?: AIEngineOpinion[];
  consensus?: EnsembleConsensus;
  cascade?: TimeframeCascadeStep[];
  higherTimeframeBias?: string;
  entryTriggerNote?: string;
  marketRegime?: MarketRegimeTelemetry | null;
}

export interface OpenPosition {
  id: string;
  symbol: string;
  category: MarketCategory;
  direction: 'BUY' | 'SELL';
  mode: 'AUTO' | 'MANUAL';
  lots: number;
  entryPrice: number;
  currentPrice: number;
  initialStopLoss: number;
  stopLoss: number;
  tp1: number;
  tp2: number;
  tp3: number;
  tp1Hit: boolean;
  tp2Hit: boolean;
  breakEvenMoved: boolean;
  trailingActive: boolean;
  confidence: number;
  timeframe: Timeframe;
  holdType: 'Scalp' | 'Intraday' | 'Swing / Long Hold';
  openedAt: number;
  pnlUsd: number;
  pnlPips: number;
  pnlPercent: number;
  riskUsd: number;
  quickTargetUsd?: number;
  quickMaxLossUsd?: number;
  mt5CommandId?: string;
  mt5Ticket?: string;
}

export interface ClosedTrade {
  id: string;
  symbol: string;
  category: MarketCategory;
  direction: 'BUY' | 'SELL';
  mode: 'AUTO' | 'MANUAL';
  lots: number;
  entryPrice: number;
  exitPrice: number;
  initialStopLoss: number;
  tp1: number;
  tp2: number;
  tp3: number;
  confidence: number;
  timeframe: Timeframe;
  openedAt: number;
  closedAt: number;
  exitReason:
    | 'Quick Profit Target'
    | 'Quick Loss Protection'
    | 'Quick Session Loss Limit'
    | 'TP1 Quick Close'
    | 'TP1 Partial'
    | 'TP2 Partial'
    | 'TP3 Target'
    | 'Stop Loss'
    | 'Break-Even SL'
    | 'Trailing Stop'
    | 'Manual Close'
    | 'Emergency Stop All'
    | 'TP/SL Basket Close';
  pnlUsd: number;
  pnlPips: number;
  rMultiple: number;
}

export interface RiskSettings {
  accountBalance: number;
  riskPerTradePct: number; // max 1.0 default
  dailyLossLimitPct: number;
  maxOpenTrades: number;
  maxSpreadPips: number;
  maxDrawdownPct: number;
  newsRestrictionEnabled: boolean;
  preventDuplicateTrades: boolean;
  autoBreakEvenAtTp1: boolean;
  trailingStopEnabled: boolean;
  trailingAtrMultiplier: number;
  minAutoConfidence: number;
  longHoldModeOnly: boolean; // requires >=85% confidence and higher TF alignment
  longHoldBuyOnly: boolean; // restricts Long-Trade Auto Mode to BUY (long) setups only
  quickProfitMode: boolean; // closes winning trades quickly, recalculates balance/lots, and re-opens faster
  quickProfitTargetUsd: number; // closes position automatically once floating net profit hits this USD target
  quickMaxLossPerTradeUsd: number; // hard USD loss cut-off per Quick Profit trade (caps sizing & auto-closes)
  quickMaxSessionLossUsd: number; // stops Quick Profit & closes all trades if session loss reaches this USD cap
  quickMaxConsecutiveLosses: number; // pauses Quick Profit after this many consecutive losing trades
  quickAutoCloseAtTp1: boolean; // closes full trade immediately at TP1 in Quick Profit mode
  quickReentrySeconds: number; // cooldown seconds before recalculating & opening the next trade
  closeAllOnTpOrSl: boolean; // close ALL open trades immediately when any trade hits TP or Stop Loss
}

export interface BrokerAdapter {
  id: string;
  name: string;
  platformType: 'MT5 CFD / Forex' | 'Binary Options (Fixed Expiry)' | 'Verified REST API';
  executionSupport: 'Automatic & Manual' | 'Chart Scanning & Data First' | 'Custom API Bridge';
  supportsSlTp: boolean;
  status: 'Connected (Paper Sim)' | 'Data Preview Only' | 'Disconnected';
  serverName: string;
  accountLabel: string;
  note: string;
}

export interface EconomicEvent {
  id: string;
  title: string;
  currency: string;
  impact: 'High' | 'Medium' | 'Low';
  forecast: string;
  previous: string;
  actual?: string;
  revisionNote?: string;
  source?: string;
  sourceUrl?: string;
  released?: boolean;
  event_time_utc?: string;
  seconds_since_release?: number | null;
  stale_data?: boolean;
  minutesFromNow: number; // negative = recently released
  timeLabel: string;
  affectedSymbols: string[];
}

export interface TrustedHeadline {
  id: string;
  title: string;
  summary: string;
  source: string;
  link: string;
  published_utc: string;
  minutes_ago: number;
  stale_data: boolean;
  trusted: boolean;
  currencies: string[];
  affectedSymbols: string[];
}

export interface NewsAssetImpact {
  symbol: string;
  bias: 'BUY' | 'SELL' | 'NEUTRAL';
  confidence: number;
  rationale: string;
}

export interface NewsEventPairBias {
  symbol: string;
  bias: 'BUY' | 'SELL' | 'WAIT';
  reason: string;
}

export interface NewsEventAnalysis {
  eventId: string;
  status: 'ANALYZED' | 'WAIT_NO_DATA' | 'STALE_DATA';
  event_name: string;
  surprise_factor:
    | 'STRONG_BEAT'
    | 'MODERATE_BEAT'
    | 'IN_LINE'
    | 'MODERATE_MISS'
    | 'STRONG_MISS'
    | 'MIXED_WHIPSAW';
  primary_currency_bias: {
    currency: string;
    direction: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
    strength_score: number;
  };
  asset_impacts: NewsAssetImpact[];
  risk_controls: {
    execution_mode: 'EXECUTE_ALLOWED' | 'WAIT_FOR_SPREAD_SETTLE' | 'BLOCK_TRADES';
    recommended_cooldown_minutes: number;
    whipsaw_warning: boolean;
  };
  trade_action?: 'ALLOW' | 'BLOCK_TRADES' | 'NO_TRADE';
  stale_data: boolean;
  source_verified?: boolean;
  source_name?: string;
  // Friendly UI summary fields derived from the strict JSON
  action: 'BUY' | 'SELL' | 'WAIT';
  primarySymbol: string;
  confidence: number;
  reason: string;
  bullishCase: string;
  bearishCase: string;
  volatility: 'Extreme' | 'High' | 'Moderate' | 'Low';
  timing: string;
  livePriceContext?: string;
  affectedPairs: NewsEventPairBias[];
  engines?: AIEngineOpinion[];
  consensus?: EnsembleConsensus;
  strict_report?: string;
  analyzedAt: string;
}

export interface NewsBriefing {
  riskRegime: 'Elevated Volatility' | 'Moderate Event Risk' | 'Normal Conditions';
  headline: string;
  affectedMarkets: string[];
  recommendedAction: string;
  cautionWindows: string[];
  generatedAt: string;
  engines?: AIEngineOpinion[];
  consensus?: EnsembleConsensus;
}

export interface BacktestTrade {
  entryTime: number;
  exitTime: number;
  direction: 'BUY' | 'SELL';
  entry: number;
  exit: number;
  pnlUsd: number;
  rMultiple: number;
  confidence: number;
  exitReason: string;
}

export interface BacktestResult {
  symbol: string;
  timeframe: Timeframe;
  barsTested: number;
  totalTrades: number;
  wins: number;
  losses: number;
  winRatePct: number;
  netProfitUsd: number;
  returnPct: number;
  profitFactor: number;
  maxDrawdownPct: number;
  avgR: number;
  equityCurve: { index: number; equity: number; time: number }[];
  trades: BacktestTrade[];
  spreadPoints?: number;
  commissionPerLot?: number;
  totalCostsUsd?: number;
  dataSource?: CandleFeedSource;
  strategyName?: string;
}

export interface ServerCapabilities {
  twelveDataConfigured: boolean;
  geminiConfigured: boolean;
  openaiConfigured?: boolean;
  anthropicConfigured?: boolean;
  deepseekConfigured?: boolean;
  qwenConfigured?: boolean;
  xaiConfigured?: boolean;
  hfConfigured?: boolean;
  resendConfigured?: boolean;
}

export interface VisionTradePlan {
  platformDetected: string;
  symbol: string;
  timeframe: string;
  direction: 'BUY' | 'SELL' | 'WAIT';
  entry: string;
  stopLoss: string;
  tp1: string;
  tp2: string;
  tp3: string;
  riskReward: string;
  confidence: number;
  suggestedExpiry: string;
  invalidationZone: string;
  visiblePatterns: string[];
  smcZones: string[];
  breakdown: string;
  analyzedAt: string;
}

export interface RuleGraphNode {
  id: string;
  stage: 'ENTRY' | 'FILTER' | 'SESSION' | 'EXIT' | 'RISK';
  label: string;
  detail: string;
}

export interface CustomStrategyProfile {
  id: string;
  name: string;
  prompt: string;
  summary: string;
  biasMode: 'TREND_FOLLOW' | 'MEAN_REVERSION' | 'SMC_CONFLUENCE' | 'BREAKOUT';
  preferredSessions: string[];
  minConfidence: number;
  requiredSignals: string[];
  nodes: RuleGraphNode[];
  mql5Code: string;
  pineScriptCode: string;
  createdAt: string;
}

export type BinaryBrokerOption = 'Exnova' | 'Olymp Trade' | 'Pocket Option' | 'General OTC';

export interface BinarySignalResult {
  symbol: string;
  broker: BinaryBrokerOption;
  timeframe: Timeframe;
  action: 'BUY' | 'SELL' | 'WAIT';
  confidence: number;
  suggestedExpiry: string;
  expirySeconds: number;
  trendBias: SignalDirection;
  superTrend: SignalDirection;
  rsi: number;
  macdHistogram: number;
  wickRejection: string;
  dataSource: CandleFeedSource;
  reason: string;
  checkedAt: number;
}

export interface JessicaSuggestedAction {
  type: 'NAVIGATE' | 'OPEN_SETTINGS' | 'ANALYZE_ALL' | 'EXECUTE_BEST_MT5' | 'RUN_QUICK_MT5' | 'STOP_QUICK' | 'NONE';
  tab?: NavTab;
  symbol?: string;
  direction?: 'BUY' | 'SELL';
  label?: string;
}

export interface JessicaChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  stance?: 'ENTER' | 'WAIT' | 'STOP_TRADING';
  confidence?: number;
  enginesSummary?: string;
  suggestedAction?: JessicaSuggestedAction;
  timestamp: string;
}

export interface ToastNotice {
  id: string;
  title: string;
  detail?: string;
  tone: 'success' | 'warning' | 'error' | 'info';
}

export type SignalAlertSource =
  | 'Chart Analysis'
  | 'Auto-Analyze'
  | 'Market Scanner'
  | 'AI Deep Analysis'
  | '1H Entry';

export interface SignalAlert {
  id: string;
  symbol: string;
  category: MarketCategory;
  timeframe: Timeframe;
  direction: 'BUY' | 'SELL';
  confidence: number;
  entry: number;
  stopLoss: number;
  tp1: number;
  tp2: number;
  tp3: number;
  riskRewardTp2: number;
  source: SignalAlertSource;
  summary: string;
  decimals: number;
  createdAt: number;
  read: boolean;
  deliveredBrowser: boolean;
  deliveredWebhook: boolean;
}

export interface SignalNotificationSettings {
  enabled: boolean;
  browserEnabled: boolean;
  soundEnabled: boolean;
  minConfidence: number;
  notifyDirections: 'BOTH' | 'BUY' | 'SELL';
  cooldownMinutes: number;
  watchScanner: boolean;
  watch1hEntry: boolean;
  autoWebhook: boolean;
}

export type Mt5Transport = 'ea_bridge' | 'metaapi' | 'none';

export interface Mt5LivePosition {
  ticket: string;
  symbol: string;
  direction: 'BUY' | 'SELL';
  volume: number;
  openPrice: number;
  currentPrice: number;
  stopLoss: number;
  takeProfit: number;
  profit: number;
  swap: number;
  comment?: string;
  openedAt: number;
}

export interface Mt5CommandLog {
  id: string;
  action: 'OPEN' | 'MODIFY_SL' | 'CLOSE' | 'CLOSE_ALL';
  symbol: string;
  direction?: 'BUY' | 'SELL';
  volume?: number;
  stopLoss?: number;
  takeProfit?: number;
  ticket?: string;
  status: 'queued' | 'dispatched' | 'filled' | 'rejected';
  message?: string;
  createdAt: number;
  updatedAt: number;
}

export interface Mt5LiveStatus {
  connected: boolean;
  transport: Mt5Transport;
  eaSecretConfigured: boolean;
  metaApiConfigured: boolean;
  executionMode: 'paper_sim' | 'live_mt5';
  lastHeartbeatAt: number | null;
  secondsSinceHeartbeat: number | null;
  brokerName: string;
  serverName: string;
  accountMasked: string;
  currency: string;
  balance: number | null;
  equity: number | null;
  freeMargin: number | null;
  leverage: number | null;
  tradeAllowed: boolean;
  positions: Mt5LivePosition[];
  recentCommands: Mt5CommandLog[];
  endpointHint: string;
}

