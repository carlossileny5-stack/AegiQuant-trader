import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  AlertOctagon,
  Bell,
  Briefcase,
  CalendarClock,
  Camera,
  CandlestickChart,
  CheckCircle2,
  LineChart,
  Loader2,
  LogIn,
  LogOut,
  Mail,
  MessageCircle,
  MoreVertical,
  Pause,
  Play,
  Radar,
  RefreshCw,
  ScanSearch,
  Settings,
  Shield,
  Sparkles,
  Timer,
  Users,
  X,
  Zap,
} from 'lucide-react';
import {
  auth,
  isTransientOfflineError,
  signInWithGoogle,
  signOutAccount,
  testConnection,
} from './lib/firebase';
import {
  ensureUserProfile,
  isAdminEmail,
  isPreApprovedEmail,
  loadCloudClosedTrades,
  loadCloudTradingSettings,
  saveCloudClosedTrade,
  saveCloudTradingSettings,
  type UserAccountStatus,
} from './lib/cloudSync';
import { executeMt5BridgeTrade, type Mt5AccountStatus } from './lib/mt5Bridge';
import { AccessGate } from './components/AccessGate';
import { AdminUsersPanel } from './components/AdminUsersPanel';
import { OfflineIndicator } from './components/OfflineIndicator';
import {
  DEFAULT_RISK_SETTINGS,
  MARKET_CATEGORIES,
  MARKET_INSTRUMENTS,
  TIMEFRAMES,
} from './data/markets';
import { createClientId, roundPrice } from './engine/marketFeed';
import { getMarketSessionStatus, isMarketOpen } from './engine/marketHours';
import { analyzeMarket, calculateLotSize } from './engine/strategyEngine';
import { TradingChart } from './components/TradingChart';
import { SignalCard } from './components/SignalCard';
import { TwelveEngineCard } from './components/TwelveEngineCard';
import { computeAtr14, isTwelveEngineAbort, runTwelveEngineProcessor } from './engine/twelveEngineProcessor';
import { TradeTable } from './components/TradeTable';
import { RiskPanel } from './components/RiskPanel';
import { NewsCalendar } from './components/NewsCalendar';
import { BacktestPanel } from './components/BacktestPanel';
import { JessicaVision } from './components/JessicaVision';
import { StrategyBuilder } from './components/StrategyBuilder';
import { BinaryScanner } from './components/BinaryScanner';
import { JessicaChatDrawer } from './components/JessicaChatDrawer';
import { SettingsModal } from './components/SettingsModal';
import { SignalNotificationsDrawer } from './components/SignalNotificationsDrawer';
import {
  formatAlertLevels,
  getBrowserNotificationPermission,
  loadNotificationSettings,
  loadSignalAlerts,
  playSignalChime,
  requestBrowserNotificationPermission,
  saveNotificationSettings,
  saveSignalAlerts,
  sendBrowserSignalNotification,
  type BrowserPermissionState,
} from './lib/signalNotifications';
import type {
  AIAnalysisReport,
  BinaryBrokerOption,
  Candle,
  CandleFeedSource,
  ClosedTrade,
  CustomStrategyProfile,
  EconomicEvent,
  MarketCategory,
  MarketInstrument,
  MtfReading,
  NavTab,
  NewsBriefing,
  NewsEventAnalysis,
  OpenPosition,
  RiskSettings,
  ServerCapabilities,
  SignalAlert,
  SignalAlertSource,
  SignalNotificationSettings,
  Timeframe,
  ToastNotice,
  TradingMode,
  TradingSignal,
  TrustedHeadline,
} from './types/trading';

const STORAGE_KEY = 'aegisquant_state_v1';

interface PersistedState {
  riskSettings: RiskSettings;
  openPositions: OpenPosition[];
  closedTrades: ClosedTrade[];
  tradingMode: TradingMode;
  peakEquity: number;
}

function loadPersisted(): Partial<PersistedState> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Partial<PersistedState>;
  } catch {
    return {};
  }
}

export default function App() {
  const initial = useMemo(() => loadPersisted(), []);

  const [instruments, setInstruments] = useState<MarketInstrument[]>(MARKET_INSTRUMENTS);
  const [selectedSymbol, setSelectedSymbol] = useState<string>(() =>
    isMarketOpen('Forex') ? 'EUR/USD' : 'BTC/USD'
  );
  const [selectedCategory, setSelectedCategory] = useState<'All' | MarketCategory>('All');
  const [timeframe, setTimeframe] = useState<Timeframe>('15m');
  const [activeTab, setActiveTab] = useState<NavTab>(() => {
    try {
      const p = new URLSearchParams(window.location.search).get('tab');
      if (p === 'admin') return 'admin';
    } catch {
      // ignore invalid URL
    }
    return 'terminal';
  });

  const [autoAnalyzeEnabled, setAutoAnalyzeEnabled] = useState<boolean>(false);
  const [autoAnalyzeIntervalSec, setAutoAnalyzeIntervalSec] = useState<30 | 60 | 120 | 300>(60);
  const [autoAnalyzeCountdown, setAutoAnalyzeCountdown] = useState<number>(60);
  const [lastAutoAnalyzeAt, setLastAutoAnalyzeAt] = useState<string | null>(null);

  const [quickRunEnabled, setQuickRunEnabled] = useState<boolean>(false);
  const [quickRunCountdown, setQuickRunCountdown] = useState<number>(30);
  const [quickRunBusy, setQuickRunBusy] = useState<boolean>(false);
  const [lastQuickRunStatus, setLastQuickRunStatus] = useState<string | null>(null);

  const [riskSettings, setRiskSettings] = useState<RiskSettings>(() => ({
    ...DEFAULT_RISK_SETTINGS,
    ...initial.riskSettings,
    closeAllOnTpOrSl: initial.riskSettings?.closeAllOnTpOrSl ?? true,
    quickMaxLossPerTradeUsd: initial.riskSettings?.quickMaxLossPerTradeUsd ?? DEFAULT_RISK_SETTINGS.quickMaxLossPerTradeUsd,
    quickMaxSessionLossUsd: initial.riskSettings?.quickMaxSessionLossUsd ?? DEFAULT_RISK_SETTINGS.quickMaxSessionLossUsd,
    quickMaxConsecutiveLosses: initial.riskSettings?.quickMaxConsecutiveLosses ?? DEFAULT_RISK_SETTINGS.quickMaxConsecutiveLosses,
    longHoldBuyOnly: initial.riskSettings?.longHoldBuyOnly ?? false,
  }));
  const [openPositions, setOpenPositions] = useState<OpenPosition[]>(initial.openPositions ?? []);
  const [closedTrades, setClosedTrades] = useState<ClosedTrade[]>(initial.closedTrades ?? []);
  const [peakEquity, setPeakEquity] = useState<number>(
    initial.peakEquity ?? (initial.riskSettings?.accountBalance ?? DEFAULT_RISK_SETTINGS.accountBalance)
  );

  const [candles, setCandles] = useState<Candle[]>([]);
  const [candleSource, setCandleSource] = useState<CandleFeedSource>('unavailable');
  const [realMtfReadings, setRealMtfReadings] = useState<MtfReading[]>([]);
  const realMtfRef = useRef<MtfReading[]>([]);
  realMtfRef.current = realMtfReadings;
  const [economicEvents, setEconomicEvents] = useState<EconomicEvent[]>([]);
  const [calendarSource, setCalendarSource] = useState<string>('biquote_live');
  const [calendarUpdatedAt, setCalendarUpdatedAt] = useState<number | null>(null);
  const [refreshingCalendar, setRefreshingCalendar] = useState(false);
  const [newsHeadlines, setNewsHeadlines] = useState<TrustedHeadline[]>([]);
  const [headlinesSource, setHeadlinesSource] = useState<string>('trusted_live_rss');
  const [trustedSources, setTrustedSources] = useState<string[]>([]);
  const [refreshingHeadlines, setRefreshingHeadlines] = useState(false);
  const economicEventsRef = useRef<EconomicEvent[]>([]);
  economicEventsRef.current = economicEvents;
  const [serverCaps, setServerCaps] = useState<ServerCapabilities>({
    twelveDataConfigured: false,
    geminiConfigured: true,
  });
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showAlertsDrawer, setShowAlertsDrawer] = useState(false);
  const [showHeaderMenu, setShowHeaderMenu] = useState(false);
  const [notifSettings, setNotifSettings] = useState<SignalNotificationSettings>(() =>
    loadNotificationSettings()
  );
  const [signalAlerts, setSignalAlerts] = useState<SignalAlert[]>(() => loadSignalAlerts());
  const [visionBrokerHint, setVisionBrokerHint] = useState<string>('Auto-detect');
  const [webhookUrl, setWebhookUrl] = useState<string>(() => {
    try {
      return localStorage.getItem('aegisquant_webhook_url') || '';
    } catch {
      return '';
    }
  });
  const [mt5BridgeUrl, setMt5BridgeUrl] = useState<string>(() => {
    try {
      return localStorage.getItem('aegisquant_mt5_bridge_url') || 'http://127.0.0.1:8000';
    } catch {
      return 'http://127.0.0.1:8000';
    }
  });
  // Optional bridge token is kept strictly in memory (never written to localStorage or Firestore).
  const [mt5BridgeToken, setMt5BridgeToken] = useState<string>('');
  const [mt5Status, setMt5Status] = useState<Mt5AccountStatus | null>(null);
  const [mt5AutoTradeEnabled, setMt5AutoTradeEnabled] = useState<boolean>(false);
  const [mt5Sending, setMt5Sending] = useState<boolean>(false);
  const mt5StatusRef = useRef(mt5Status);
  mt5StatusRef.current = mt5Status;
  const mt5AutoTradeRef = useRef(mt5AutoTradeEnabled);
  mt5AutoTradeRef.current = mt5AutoTradeEnabled;
  const mt5BridgeUrlRef = useRef(mt5BridgeUrl);
  mt5BridgeUrlRef.current = mt5BridgeUrl;
  const mt5BridgeTokenRef = useRef(mt5BridgeToken);
  mt5BridgeTokenRef.current = mt5BridgeToken;
  const [savedStrategies, setSavedStrategies] = useState<CustomStrategyProfile[]>(() => {
    try {
      const raw = localStorage.getItem('aegisquant_strategies_v1');
      return raw ? (JSON.parse(raw) as CustomStrategyProfile[]) : [];
    } catch {
      return [];
    }
  });
  const [activeStrategyId, setActiveStrategyId] = useState<string | null>(() => {
    try {
      return localStorage.getItem('aegisquant_active_strategy_id');
    } catch {
      return null;
    }
  });
  const [signal, setSignal] = useState<TradingSignal | null>(null);
  const [h1Signal, setH1Signal] = useState<TradingSignal | null>(null);
  const [h1SignalLoading, setH1SignalLoading] = useState(false);
  const [scannerResults, setScannerResults] = useState<TradingSignal[]>([]);
  const [isScanningAll, setIsScanningAll] = useState(false);

  const [aiReport, setAiReport] = useState<AIAnalysisReport | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const [newsBriefing, setNewsBriefing] = useState<NewsBriefing | null>(null);
  const [newsLoading, setNewsLoading] = useState(false);
  const [newsError, setNewsError] = useState<string | null>(null);

  const [showEmergencyModal, setShowEmergencyModal] = useState(false);
  const [dailyLossOverride, setDailyLossOverride] = useState(false);
  const [showForceUnlockModal, setShowForceUnlockModal] = useState(false);
  const [toasts, setToasts] = useState<ToastNotice[]>([]);
  const [quotesLastSync, setQuotesLastSync] = useState<string | null>(null);
  const [liveQuotesCount, setLiveQuotesCount] = useState(0);
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [userStatus, setUserStatus] = useState<UserAccountStatus | null>(null);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const cloudHydratedRef = useRef(false);
  const syncedTradeIdsRef = useRef<Set<string>>(new Set());
  const isAdmin = Boolean(
    cloudUser?.emailVerified && isAdminEmail(cloudUser.email)
  );

  // Refs for stable interval callbacks
  const instrumentsRef = useRef(instruments);
  instrumentsRef.current = instruments;
  const openPositionsRef = useRef(openPositions);
  openPositionsRef.current = openPositions;
  const riskRef = useRef(riskSettings);
  riskRef.current = riskSettings;
  const autoAnalyzeRef = useRef(autoAnalyzeEnabled);
  autoAnalyzeRef.current = autoAnalyzeEnabled;
  const quickRunRef = useRef(quickRunEnabled);
  quickRunRef.current = quickRunEnabled;
  const quickRunInFlightRef = useRef(false);
  const candlesRef = useRef(candles);
  candlesRef.current = candles;
  const candleSourceRef = useRef<CandleFeedSource>(candleSource);
  candleSourceRef.current = candleSource;
  const selectedSymbolRef = useRef(selectedSymbol);
  selectedSymbolRef.current = selectedSymbol;
  const timeframeRef = useRef(timeframe);
  timeframeRef.current = timeframe;
  const notifSettingsRef = useRef(notifSettings);
  notifSettingsRef.current = notifSettings;
  const webhookUrlRef = useRef(webhookUrl);
  webhookUrlRef.current = webhookUrl;
  const alertCooldownRef = useRef<Map<string, number>>(new Map());
  const killSwitchLockedRef = useRef(false);
  const activeStrategyNameRef = useRef<string>('12-Strategy Confluence Engine');

  // Latest real synced market prices map for P&L updates across ALL open symbols
  const livePricesRef = useRef<Record<string, number>>(
    Object.fromEntries(MARKET_INSTRUMENTS.map((m) => [m.symbol, m.basePrice]))
  );

  const addToast = useCallback((title: string, detail?: string, tone: ToastNotice['tone'] = 'info') => {
    const id = createClientId('toast');
    setToasts((prev) => [{ id, title, detail, tone }, ...prev].slice(0, 4));
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const hydrateApprovedUser = useCallback(async (user: User) => {
    const profile = await ensureUserProfile(
      user.uid,
      user.displayName || user.email?.split('@')[0] || 'Trader',
      user.email || ''
    );
    setUserStatus(profile.status);
    if (profile.status !== 'approved') {
      cloudHydratedRef.current = false;
      setAutoAnalyzeEnabled(false);
      setQuickRunEnabled(false);
      return profile.status;
    }
    const [cloudSettings, cloudTrades] = await Promise.all([
      loadCloudTradingSettings(user.uid),
      loadCloudClosedTrades(user.uid),
    ]);
    if (cloudSettings) {
      setRiskSettings((prev) => ({ ...prev, ...cloudSettings.riskSettings }));
      setPeakEquity((prev) => Math.max(prev, cloudSettings.peakEquity));
    }
    if (cloudTrades.length > 0) {
      for (const t of cloudTrades) syncedTradeIdsRef.current.add(t.id);
      setClosedTrades((prev) => {
        const seen = new Set(prev.map((t) => t.id));
        const combined = [...prev, ...cloudTrades.filter((t) => !seen.has(t.id))];
        combined.sort((a, b) => b.closedAt - a.closedAt);
        return combined.slice(0, 200);
      });
    }
    cloudHydratedRef.current = true;
    return profile.status;
  }, []);

  // Validate Firestore connectivity once on startup & track Google Sign-In state
  useEffect(() => {
    let disposed = false;
    let retryTimer: number | null = null;
    let retryAttempt = 0;
    let connectionChecked = false;
    const scheduleRetry = (targetUser: User) => {
      if (disposed) return;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      const delayMs = Math.min(60_000, 15_000 * Math.pow(2, retryAttempt));
      retryAttempt = Math.min(retryAttempt + 1, 2);
      retryTimer = window.setTimeout(() => {
        retryTimer = null;
        if (!disposed && auth.currentUser?.uid === targetUser.uid && !cloudHydratedRef.current) {
          void hydrateApprovedUser(targetUser)
            .then(() => {
              retryAttempt = 0;
            })
            .catch(() => {
              scheduleRetry(targetUser);
            });
        }
      }, delayMs);
    };

    const unsub = onAuthStateChanged(auth, async (user) => {
      if (disposed) return;
      setCloudUser(user);
      if (!user) {
        if (retryTimer !== null) {
          window.clearTimeout(retryTimer);
          retryTimer = null;
        }
        retryAttempt = 0;
        setUserStatus(null);
        cloudHydratedRef.current = false;
        setAutoAnalyzeEnabled(false);
        setAuthReady(true);
        if (!connectionChecked) {
          connectionChecked = true;
          void testConnection();
        }
        return;
      }
      connectionChecked = true;
      try {
        await hydrateApprovedUser(user);
        retryAttempt = 0;
      } catch (err) {
        if (disposed) return;
        const verifiedTrusted = Boolean(
          user.emailVerified &&
            (isAdminEmail(user.email) || isPreApprovedEmail(user.email))
        );
        setUserStatus(verifiedTrusted ? 'approved' : 'pending');
        if (isTransientOfflineError(err)) {
          scheduleRetry(user);
          addToast(
            'Cloud sync reconnecting',
            verifiedTrusted
              ? 'Using your local workspace while Firestore reconnects.'
              : 'Temporarily offline — approval will re-check automatically when online.',
            'info'
          );
        } else {
          addToast('Cloud sync issue', 'Signed in, but could not verify approval status.', 'warning');
        }
      } finally {
        if (!disposed) setAuthReady(true);
      }
    });

    const handleOnline = () => {
      retryAttempt = 0;
      const current = auth.currentUser;
      if (!disposed && current && !cloudHydratedRef.current) {
        void hydrateApprovedUser(current).catch(() => undefined);
      }
    };
    window.addEventListener('online', handleOnline);

    return () => {
      disposed = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      unsub();
      window.removeEventListener('online', handleOnline);
    };
  }, [addToast, hydrateApprovedUser]);

  const handleRecheckApproval = useCallback(async () => {
    if (!cloudUser) return;
    setCheckingStatus(true);
    try {
      const nextStatus = await hydrateApprovedUser(cloudUser);
      if (nextStatus === 'approved') {
        addToast('Access Approved', 'Welcome! Your account is now active.', 'success');
      } else if (nextStatus === 'blocked') {
        addToast('Access Blocked', 'Contact the administrator for help.', 'error');
      } else {
        addToast('Still Pending', 'Your account is waiting for admin confirmation.', 'info');
      }
    } catch {
      addToast('Check failed', 'Could not refresh status right now.', 'warning');
    } finally {
      setCheckingStatus(false);
    }
  }, [cloudUser, hydrateApprovedUser, addToast]);

  // Debounced save of trading settings to Firestore (never runs inside tick loops)
  useEffect(() => {
    if (!authReady || !cloudUser || !cloudHydratedRef.current) return;
    const timer = setTimeout(() => {
      void saveCloudTradingSettings(cloudUser.uid, riskSettings, 'manual', peakEquity).catch(() => {});
    }, 2000);
    return () => clearTimeout(timer);
  }, [authReady, cloudUser, riskSettings, peakEquity]);

  // Sync newly closed trades to Firestore once per trade ID
  useEffect(() => {
    if (!authReady || !cloudUser || !cloudHydratedRef.current) return;
    const newest = closedTrades[0];
    if (!newest || syncedTradeIdsRef.current.has(newest.id)) return;
    syncedTradeIdsRef.current.add(newest.id);
    void saveCloudClosedTrade(cloudUser.uid, newest).catch(() => {
      syncedTradeIdsRef.current.delete(newest.id);
    });
  }, [authReady, cloudUser, closedTrades]);

  const handleCloudAuthClick = useCallback(async () => {
    try {
      if (cloudUser) {
        await signOutAccount();
        addToast('Signed out', 'Switched back to local browser storage.', 'info');
      } else {
        await signInWithGoogle();
        addToast('Cloud sync active', 'Your settings and analysis journal now sync privately via Firebase.', 'success');
      }
    } catch {
      addToast('Sign-in cancelled', 'Google Sign-In did not complete.', 'warning');
    }
  }, [cloudUser, addToast]);

  // Persist user data locally
  useEffect(() => {
    try {
      const payload: PersistedState = {
        riskSettings,
        openPositions,
        closedTrades: closedTrades.slice(0, 200),
        tradingMode: 'manual',
        peakEquity,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }, [riskSettings, openPositions, closedTrades, peakEquity]);

  useEffect(() => {
    try {
      localStorage.setItem('aegisquant_webhook_url', webhookUrl);
    } catch {
      // Ignore storage errors
    }
  }, [webhookUrl]);

  useEffect(() => {
    try {
      localStorage.setItem('aegisquant_mt5_bridge_url', mt5BridgeUrl);
    } catch {
      // Ignore storage errors
    }
  }, [mt5BridgeUrl]);

  useEffect(() => {
    saveNotificationSettings(notifSettings);
  }, [notifSettings]);

  useEffect(() => {
    saveSignalAlerts(signalAlerts);
  }, [signalAlerts]);

  useEffect(() => {
    try {
      localStorage.setItem('aegisquant_strategies_v1', JSON.stringify(savedStrategies));
      if (activeStrategyId) localStorage.setItem('aegisquant_active_strategy_id', activeStrategyId);
      else localStorage.removeItem('aegisquant_active_strategy_id');
    } catch {
      // Ignore storage errors
    }
  }, [savedStrategies, activeStrategyId]);

  useEffect(() => {
    let mounted = true;
    fetch('/api/market/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: ServerCapabilities | null) => {
        if (mounted && d) setServerCaps(d);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  // Fetch live public spot quotes from server proxy on mount & every 60s
  useEffect(() => {
    let active = true;
    const syncQuotes = async () => {
      try {
        const res = await fetch('/api/market/quotes');
        if (!res.ok) return;
        const data = (await res.json()) as {
          quotes?: Record<string, { price: number; source: 'live' | 'reference'; change24h?: number }>;
          updatedAt?: number;
        };
        if (!active || !data.quotes) return;
        const entries = Object.entries(data.quotes);
        if (entries.length === 0) return;

        setInstruments((prev) =>
          prev.map((m) => {
            const q = data.quotes?.[m.symbol];
            if (!q) return m;
            livePricesRef.current[m.symbol] = q.price;
            return { ...m, basePrice: q.price, priceSource: q.source, change24h: q.change24h };
          })
        );
        setLiveQuotesCount(entries.length);
        setQuotesLastSync(new Date(data.updatedAt ?? Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
      } catch {
        // Keep calibrated reference prices seamlessly
      }
    };
    syncQuotes();
    const id = setInterval(syncQuotes, 60_000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, []);

  const selectedInstrument = useMemo(
    () => instruments.find((i) => i.symbol === selectedSymbol) ?? instruments[0],
    [instruments, selectedSymbol]
  );

  const refreshCalendar = useCallback(async (showToast = false) => {
    setRefreshingCalendar(true);
    try {
      const res = await fetch('/api/market/calendar');
      if (!res.ok) return;
      const data = (await res.json()) as {
        events?: EconomicEvent[];
        source?: string;
        updatedAt?: number;
      };
      if (data.source) setCalendarSource(data.source);
      if (typeof data.updatedAt === 'number') setCalendarUpdatedAt(data.updatedAt);
      if (Array.isArray(data.events)) {
        setEconomicEvents(data.events);
        if (showToast) {
          addToast(
            'Live News Refreshed',
            `${data.events.length} economic releases loaded (${data.source === 'forexfactory_live' ? 'live feed' : data.source === 'forexfactory_cached' ? 'cached feed' : data.source ?? 'feed'}).`,
            data.events.length > 0 ? 'success' : 'warning'
          );
        }
      }
    } catch {
      if (showToast) {
        addToast('News refresh failed', 'Could not reach the live economic calendar feed.', 'error');
      }
    } finally {
      setRefreshingCalendar(false);
    }
  }, [addToast]);

  const refreshHeadlines = useCallback(async (force = false, showToast = false) => {
    setRefreshingHeadlines(true);
    try {
      const res = await fetch(`/api/market/news-headlines${force ? '?force=1' : ''}`);
      if (!res.ok) return;
      const data = (await res.json()) as {
        headlines?: TrustedHeadline[];
        source?: string;
        trusted_sources?: string[];
      };
      if (data.source) setHeadlinesSource(data.source);
      if (Array.isArray(data.trusted_sources)) setTrustedSources(data.trusted_sources);
      if (Array.isArray(data.headlines)) {
        setNewsHeadlines(data.headlines);
        if (showToast) {
          addToast(
            'Trusted Headlines Refreshed',
            `${data.headlines.length} live headlines loaded from official feeds.`,
            data.headlines.length > 0 ? 'success' : 'warning'
          );
        }
      }
    } catch {
      if (showToast) {
        addToast('Headlines refresh failed', 'Could not reach live financial news feeds.', 'error');
      }
    } finally {
      setRefreshingHeadlines(false);
    }
  }, [addToast]);

  // Fetch live economic calendar & trusted headlines on mount and poll periodically
  useEffect(() => {
    void refreshCalendar(false);
    void refreshHeadlines(false, false);
    const calId = setInterval(() => {
      void refreshCalendar(false);
    }, 15 * 60_000);
    const hlId = setInterval(() => {
      void refreshHeadlines(false, false);
    }, 3 * 60_000);
    return () => {
      clearInterval(calId);
      clearInterval(hlId);
    };
  }, [refreshCalendar, refreshHeadlines]);

  const fetchLiveCandles = useCallback(async (symbol: string, tf: Timeframe, limit = 160): Promise<{ source: CandleFeedSource; candles: Candle[] } | null> => {
    try {
      const res = await fetch(
        `/api/market/candles?symbol=${encodeURIComponent(symbol)}&timeframe=${encodeURIComponent(tf)}&limit=${limit}`
      );
      if (!res.ok) return null;
      const data = (await res.json()) as {
        source?: string;
        candles?: Candle[];
      };
      if (
        (data.source === 'live_twelvedata' || data.source === 'live_yahoo' || data.source === 'live_binance') &&
        Array.isArray(data.candles) &&
        data.candles.length >= 20
      ) {
        return { source: data.source, candles: data.candles };
      }
      return null;
    } catch {
      return null;
    }
  }, []);

  // Load real OHLC candles and real MTF readings whenever symbol or timeframe changes (zero synthetic bars)
  useEffect(() => {
    let cancelled = false;
    const inst = instrumentsRef.current.find((i) => i.symbol === selectedSymbol) ?? instrumentsRef.current[0];
    setCandles([]);
    setCandleSource('unavailable');
    candleSourceRef.current = 'unavailable';
    setSignal(null);
    setAiReport(null);
    setAiError(null);
    setRealMtfReadings([]);
    realMtfRef.current = [];

    const syncLive = async () => {
      const livePayload = await fetchLiveCandles(inst.symbol, timeframe, 160);
      if (cancelled) return;
      if (!livePayload) {
        setCandleSource('unavailable');
        candleSourceRef.current = 'unavailable';
        return;
      }
      const { source, candles: liveBars } = livePayload;
      const lastClose = liveBars[liveBars.length - 1]?.close;
      if (lastClose && lastClose > 0) {
        livePricesRef.current[inst.symbol] = lastClose;
      }
      setCandles(liveBars);
      setCandleSource(source);
      candleSourceRef.current = source;
      const syncedInst: MarketInstrument =
        lastClose && lastClose > 0 ? { ...inst, basePrice: lastClose, priceSource: 'live' } : inst;
      const computed = analyzeMarket(syncedInst, timeframe, liveBars, riskRef.current, true, realMtfRef.current);
      setSignal(computed);
      if (timeframe === '1H') {
        setH1Signal(computed);
        setH1SignalLoading(false);
      }
    };

    const syncH1Entry = async () => {
      if (timeframe === '1H') return;
      setH1SignalLoading(true);
      try {
        const h1Payload = await fetchLiveCandles(inst.symbol, '1H', 120);
        if (cancelled || !h1Payload || h1Payload.candles.length < 20) return;
        const lastClose = h1Payload.candles[h1Payload.candles.length - 1]?.close;
        const syncedInst: MarketInstrument =
          lastClose && lastClose > 0 ? { ...inst, basePrice: lastClose, priceSource: 'live' } : inst;
        const computedH1 = analyzeMarket(syncedInst, '1H', h1Payload.candles, riskRef.current, true, realMtfRef.current);
        setH1Signal(computedH1);
      } catch {
        // leave 1H signal empty when unreachable
      } finally {
        if (!cancelled) setH1SignalLoading(false);
      }
    };

    const syncMtf = async () => {
      try {
        const res = await fetch(`/api/market/mtf?symbol=${encodeURIComponent(inst.symbol)}`);
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as { readings?: MtfReading[] };
        if (cancelled || !Array.isArray(data.readings) || data.readings.length === 0) return;
        setRealMtfReadings(data.readings);
        realMtfRef.current = data.readings;
        if (candlesRef.current.length >= 20) {
          const lastClose = candlesRef.current[candlesRef.current.length - 1]?.close;
          const syncedInst: MarketInstrument =
            lastClose && lastClose > 0 ? { ...inst, basePrice: lastClose, priceSource: 'live' } : inst;
          const recomputed = analyzeMarket(syncedInst, timeframe, candlesRef.current, riskRef.current, true, data.readings);
          setSignal(recomputed);
          if (timeframe === '1H') {
            setH1Signal(recomputed);
          }
        }
      } catch {
        // Leave MTF empty honestly when unreachable
      }
    };

    void syncLive();
    void syncH1Entry();
    void syncMtf();
    const pollId = setInterval(() => {
      if (isMarketOpen(inst.category)) {
        void syncLive();
      }
    }, 15_000);
    const mtfPollId = setInterval(() => {
      if (isMarketOpen(inst.category)) {
        void syncMtf();
      }
    }, 60_000);

    return () => {
      cancelled = true;
      clearInterval(pollId);
      clearInterval(mtfPollId);
    };
  }, [selectedSymbol, timeframe, fetchLiveCandles]);

  // Derived account protection metrics
  const floatingPnl = useMemo(
    () => openPositions.reduce((sum, p) => sum + p.pnlUsd, 0),
    [openPositions]
  );
  const currentEquity = riskSettings.accountBalance + floatingPnl;

  useEffect(() => {
    if (currentEquity > peakEquity) {
      setPeakEquity(currentEquity);
    }
  }, [currentEquity, peakEquity]);

  const todayClosedTrades = useMemo(() => {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    return closedTrades
      .filter((t) => t.closedAt >= startOfDay.getTime())
      .sort((a, b) => b.closedAt - a.closedAt);
  }, [closedTrades]);

  const dailyClosedPnl = useMemo(
    () => todayClosedTrades.reduce((sum, t) => sum + t.pnlUsd, 0),
    [todayClosedTrades]
  );

  const todayConsecutiveLosses = useMemo(() => {
    let streak = 0;
    for (const t of todayClosedTrades) {
      if (t.pnlUsd < 0) streak++;
      else break;
    }
    return streak;
  }, [todayClosedTrades]);
  const consecutiveLossesRef = useRef(todayConsecutiveLosses);
  consecutiveLossesRef.current = todayConsecutiveLosses;

  const dailyNetPnl = dailyClosedPnl + floatingPnl;
  const todayLossUsd = dailyNetPnl < 0 ? Math.abs(dailyNetPnl) : 0;
  const dailyLossPct = dailyNetPnl < 0 ? Math.abs((dailyNetPnl / Math.max(1, riskSettings.accountBalance)) * 100) : 0;
  const drawdownPct = peakEquity > 0 ? Math.max(0, ((peakEquity - currentEquity) / peakEquity) * 100) : 0;

  const dailyLimitHit = dailyLossPct >= riskSettings.dailyLossLimitPct;
  const drawdownLimitHit = drawdownPct >= riskSettings.maxDrawdownPct;
  const quickSessionLossHit =
    riskSettings.quickProfitMode &&
    (riskSettings.quickMaxSessionLossUsd ?? 75) > 0 &&
    todayLossUsd >= (riskSettings.quickMaxSessionLossUsd ?? 75);
  const quickConsecutiveLossHit =
    riskSettings.quickProfitMode &&
    (riskSettings.quickMaxConsecutiveLosses ?? 3) > 0 &&
    todayConsecutiveLosses >= (riskSettings.quickMaxConsecutiveLosses ?? 3);

  const dailyLossOverrideRef = useRef(dailyLossOverride);
  dailyLossOverrideRef.current = dailyLossOverride;
  const effectiveDailyLimitHit = dailyLimitHit && !dailyLossOverride;
  const effectiveDrawdownLimitHit = drawdownLimitHit && !dailyLossOverride;
  const effectiveQuickSessionLossHit = quickSessionLossHit && !dailyLossOverride;
  const effectiveQuickConsecutiveLossHit = quickConsecutiveLossHit && !dailyLossOverride;

  const dailyClosedPnlRef = useRef(dailyClosedPnl);
  dailyClosedPnlRef.current = dailyClosedPnl;
  const quickSessionLossHitRef = useRef(effectiveQuickSessionLossHit);
  quickSessionLossHitRef.current = effectiveQuickSessionLossHit;
  const quickConsecutiveLossHitRef = useRef(effectiveQuickConsecutiveLossHit);
  quickConsecutiveLossHitRef.current = effectiveQuickConsecutiveLossHit;

  // High-impact news blackout window detection on REAL live calendar events (within 45 min)
  const activeBlackoutEvent = useMemo(
    () =>
      economicEvents.find(
        (e) => e.impact === 'High' && e.minutesFromNow >= -15 && e.minutesFromNow <= 45
      ) ?? null,
    [economicEvents]
  );

  const isSymbolNewsBlocked = useCallback(
    (symbol: string) => {
      if (!riskRef.current.newsRestrictionEnabled || !activeBlackoutEvent) return false;
      return activeBlackoutEvent.affectedSymbols.includes(symbol);
    },
    [activeBlackoutEvent]
  );

  // Protection alerts stay active for manual paper trades (auto-trading removed)

  // Execute a trade (shared by Auto & Manual modes)
  const openTradeFromSignal = useCallback(
    (sig: TradingSignal, direction: 'BUY' | 'SELL', mode: 'AUTO' | 'MANUAL'): boolean => {
      const cfg = riskRef.current;
      const inst = instrumentsRef.current.find((m) => m.symbol === sig.symbol);
      if (!inst) return false;

      const session = getMarketSessionStatus(inst.category);
      if (!session.open) {
        if (mode === 'MANUAL') {
          addToast(
            `${sig.symbol} ${session.label}`,
            session.reopensLabel ? `Trading resumes ${session.reopensLabel}.` : 'This market is currently closed.',
            'warning'
          );
        }
        return false;
      }

      if (openPositionsRef.current.length >= cfg.maxOpenTrades) {
        if (mode === 'MANUAL') addToast('Trade blocked', `Max open trades (${cfg.maxOpenTrades}) reached.`, 'warning');
        return false;
      }
      if (cfg.preventDuplicateTrades && openPositionsRef.current.some((p) => p.symbol === sig.symbol)) {
        if (mode === 'MANUAL') addToast('Duplicate blocked', `${sig.symbol} already has an open position.`, 'warning');
        return false;
      }
      if (sig.spreadPips > cfg.maxSpreadPips) {
        if (mode === 'MANUAL') addToast('Spread filter', `${sig.symbol} spread (${sig.spreadPips}) exceeds max (${cfg.maxSpreadPips}).`, 'warning');
        return false;
      }
      if (isSymbolNewsBlocked(sig.symbol)) {
        if (mode === 'MANUAL') addToast('News blackout active', `High-impact news restricts ${sig.symbol}.`, 'warning');
        return false;
      }
      if (!dailyLossOverrideRef.current && (dailyLossPct >= cfg.dailyLossLimitPct || drawdownPct >= cfg.maxDrawdownPct)) {
        if (mode === 'MANUAL') {
          addToast(
            'Risk limit active',
            'Daily loss limit reached. Click "Force Unlock Trades" at the top to override.',
            'error'
          );
        }
        return false;
      }

      const livePrice = livePricesRef.current[sig.symbol] ?? sig.entry;
      const stopDist = Math.abs(sig.entry - sig.stopLoss);
      const entry = roundPrice(livePrice, inst.decimals);
      const sl = roundPrice(direction === 'BUY' ? entry - stopDist : entry + stopDist, inst.decimals);
      const tp1 = roundPrice(direction === 'BUY' ? entry + stopDist * sig.riskRewardTp1 : entry - stopDist * sig.riskRewardTp1, inst.decimals);
      const tp2 = roundPrice(direction === 'BUY' ? entry + stopDist * sig.riskRewardTp2 : entry - stopDist * sig.riskRewardTp2, inst.decimals);
      const tp3 = roundPrice(direction === 'BUY' ? entry + stopDist * sig.riskRewardTp3 : entry - stopDist * sig.riskRewardTp3, inst.decimals);

      // Safe Capital-Protection Loss Recovery: after any consecutive loss, halve risk per trade
      // and require +5% higher confidence instead of dangerously doubling lot size (no Martingale).
      const recoveryActive = consecutiveLossesRef.current > 0;
      if (mode === 'AUTO' && recoveryActive) {
        const requiredRecoveryConf = Math.min(95, (cfg.minAutoConfidence ?? 80) + 5);
        if (sig.confidence < requiredRecoveryConf) {
          return false;
        }
      }
      const maxRiskPct = Math.min(1.0, cfg.riskPerTradePct);
      const riskPct = recoveryActive ? Math.max(0.25, maxRiskPct * 0.5) : maxRiskPct;
      const baseRiskUsd = Math.max(1, cfg.accountBalance) * (riskPct / 100);
      const maxQuickLoss = cfg.quickProfitMode ? Math.max(1, cfg.quickMaxLossPerTradeUsd ?? 25) : null;
      const effectiveRiskUsd = maxQuickLoss !== null ? Math.min(baseRiskUsd, maxQuickLoss) : baseRiskUsd;
      const effectiveRiskPct = Math.min(riskPct, (effectiveRiskUsd / Math.max(1, cfg.accountBalance)) * 100);
      const lots = calculateLotSize(Math.max(1, cfg.accountBalance), effectiveRiskPct, entry, sl, inst);
      const riskUsd = effectiveRiskUsd;

      const newPos: OpenPosition = {
        id: createClientId('pos'),
        symbol: sig.symbol,
        category: inst.category,
        direction,
        mode,
        lots,
        entryPrice: entry,
        currentPrice: entry,
        initialStopLoss: sl,
        stopLoss: sl,
        tp1,
        tp2,
        tp3,
        tp1Hit: false,
        tp2Hit: false,
        breakEvenMoved: false,
        trailingActive: false,
        confidence: sig.confidence,
        timeframe: sig.timeframe,
        holdType: sig.holdType,
        openedAt: Date.now(),
        pnlUsd: 0,
        pnlPips: 0,
        pnlPercent: 0,
        riskUsd,
        quickTargetUsd: cfg.quickProfitMode ? (cfg.quickProfitTargetUsd ?? 35) : undefined,
        quickMaxLossUsd: cfg.quickProfitMode ? (cfg.quickMaxLossPerTradeUsd ?? 25) : undefined,
      };

      openPositionsRef.current = [newPos, ...openPositionsRef.current];
      setOpenPositions((prev) => [newPos, ...prev]);

      // Real guarded MT5 execution ONLY when bridge is connected, Auto-Trade is allowed, AND user opted in
      if (
        mode === 'AUTO' &&
        mt5AutoTradeRef.current &&
        mt5StatusRef.current?.status === 'connected' &&
        mt5StatusRef.current?.trade_allowed
      ) {
        void executeMt5BridgeTrade(
          mt5BridgeUrlRef.current,
          {
            symbol: sig.symbol,
            action: direction,
            lot: lots,
            sl,
            tp: tp1,
            comment: recoveryActive ? 'AegisQ Recov' : 'AegisQuant AI',
          },
          mt5BridgeTokenRef.current
        )
          .then((res) => {
            addToast(
              `MT5 Auto #${res.ticket}`,
              `${res.action} ${res.volume} ${res.symbol} @ ${res.price}${recoveryActive ? ' (Recovery 50% size)' : ''}`,
              'success'
            );
          })
          .catch((err: unknown) => {
            addToast(
              'MT5 auto-order rejected',
              err instanceof Error ? err.message : 'Margin or broker limit rejected the order.',
              'error'
            );
          });
      }

      addToast(
        `${direction} ${sig.symbol} opened${recoveryActive ? ' (Recovery 50% risk)' : ' (Paper)'}`,
        `Entry ${entry.toFixed(inst.decimals)} · SL ${sl.toFixed(inst.decimals)} · TP1 ${tp1.toFixed(inst.decimals)} · ${lots.toFixed(2)} lots (${sig.confidence}%)`,
        'success'
      );
      return true;
    },
    [addToast, dailyLossPct, drawdownPct, isSymbolNewsBlocked]
  );

  // Close position helper
  const closePosition = useCallback(
    (id: string, reason: ClosedTrade['exitReason'] = 'Manual Close') => {
      setOpenPositions((prev) => {
        const target = prev.find((p) => p.id === id);
        if (!target) return prev;
        const inst = instrumentsRef.current.find((m) => m.symbol === target.symbol);
        const riskDist = Math.abs(target.entryPrice - target.initialStopLoss);
        const signedMove =
          target.direction === 'BUY'
            ? target.currentPrice - target.entryPrice
            : target.entryPrice - target.currentPrice;
        const rMultiple = riskDist > 0 ? signedMove / riskDist : 0;

        const closed: ClosedTrade = {
          id: target.id,
          symbol: target.symbol,
          category: target.category,
          direction: target.direction,
          mode: target.mode,
          lots: target.lots,
          entryPrice: target.entryPrice,
          exitPrice: target.currentPrice,
          initialStopLoss: target.initialStopLoss,
          tp1: target.tp1,
          tp2: target.tp2,
          tp3: target.tp3,
          confidence: target.confidence,
          timeframe: target.timeframe,
          openedAt: target.openedAt,
          closedAt: Date.now(),
          exitReason: reason,
          pnlUsd: Number(target.pnlUsd.toFixed(2)),
          pnlPips: Number(target.pnlPips.toFixed(1)),
          rMultiple: Number(rMultiple.toFixed(2)),
        };

        setClosedTrades((hist) => [closed, ...hist].slice(0, 200));
        setRiskSettings((cfg) => ({
          ...cfg,
          accountBalance: Number((cfg.accountBalance + closed.pnlUsd).toFixed(2)),
        }));
        addToast(
          `${target.symbol} closed (${reason})`,
          `${closed.pnlUsd >= 0 ? '+' : ''}$${closed.pnlUsd.toFixed(2)} (${closed.rMultiple >= 0 ? '+' : ''}${closed.rMultiple.toFixed(2)}R)${inst ? '' : ''}`,
          closed.pnlUsd >= 0 ? 'success' : 'warning'
        );
        return prev.filter((p) => p.id !== id);
      });
    },
    [addToast]
  );

  // Batch close AUTO, MANUAL, or ALL open trades
  const closeTradesByMode = useCallback(
    (mode: 'AUTO' | 'MANUAL' | 'ALL') => {
      const snapshot = openPositionsRef.current;
      const targets = mode === 'ALL' ? snapshot : snapshot.filter((p) => p.mode === mode);
      if (targets.length === 0) {
        addToast('No matching open trades', `No open ${mode.toLowerCase()} positions to close.`, 'info');
        return;
      }
      const now = Date.now();
      let totalPnl = 0;
      const closedList: ClosedTrade[] = targets.map((target) => {
        totalPnl += target.pnlUsd;
        const riskDist = Math.abs(target.entryPrice - target.initialStopLoss);
        const signedMove =
          target.direction === 'BUY'
            ? target.currentPrice - target.entryPrice
            : target.entryPrice - target.currentPrice;
        return {
          id: target.id,
          symbol: target.symbol,
          category: target.category,
          direction: target.direction,
          mode: target.mode,
          lots: target.lots,
          entryPrice: target.entryPrice,
          exitPrice: target.currentPrice,
          initialStopLoss: target.initialStopLoss,
          tp1: target.tp1,
          tp2: target.tp2,
          tp3: target.tp3,
          confidence: target.confidence,
          timeframe: target.timeframe,
          openedAt: target.openedAt,
          closedAt: now,
          exitReason: 'Manual Close',
          pnlUsd: Number(target.pnlUsd.toFixed(2)),
          pnlPips: Number(target.pnlPips.toFixed(1)),
          rMultiple: riskDist > 0 ? Number((signedMove / riskDist).toFixed(2)) : 0,
        };
      });
      const ids = new Set(targets.map((t) => t.id));
      setOpenPositions((prev) => prev.filter((p) => !ids.has(p.id)));
      setClosedTrades((prev) => [...closedList, ...prev].slice(0, 200));
      setRiskSettings((cfg) => ({
        ...cfg,
        accountBalance: Number((cfg.accountBalance + totalPnl).toFixed(2)),
      }));
      addToast(
        `Closed ${targets.length} ${mode === 'ALL' ? '' : `${mode} `}trade(s)`,
        `Realized ${totalPnl >= 0 ? '+' : ''}$${totalPnl.toFixed(2)}`,
        totalPnl >= 0 ? 'success' : 'warning'
      );
    },
    [addToast]
  );

  // Move SL to Break-Even manually
  const moveToBreakEven = useCallback(
    (id: string) => {
      setOpenPositions((prev) =>
        prev.map((p) =>
          p.id === id
            ? { ...p, stopLoss: p.entryPrice, breakEvenMoved: true }
            : p
        )
      );
      addToast('Stop Loss moved to Break-Even', 'Capital protected at entry price.', 'info');
    },
    [addToast]
  );

  // Emergency STOP ALL: stops Auto-Analyze & closes every open paper position immediately
  const executeEmergencyStopAll = useCallback(() => {
    setAutoAnalyzeEnabled(false);
    setQuickRunEnabled(false);
    setLastQuickRunStatus('Stopped by Emergency STOP ALL.');
    const snapshot = openPositionsRef.current;
    if (snapshot.length > 0) {
      let totalPnl = 0;
      const now = Date.now();
      const closedList: ClosedTrade[] = snapshot.map((target) => {
        totalPnl += target.pnlUsd;
        const riskDist = Math.abs(target.entryPrice - target.initialStopLoss);
        const signedMove =
          target.direction === 'BUY'
            ? target.currentPrice - target.entryPrice
            : target.entryPrice - target.currentPrice;
        return {
          id: target.id,
          symbol: target.symbol,
          category: target.category,
          direction: target.direction,
          mode: target.mode,
          lots: target.lots,
          entryPrice: target.entryPrice,
          exitPrice: target.currentPrice,
          initialStopLoss: target.initialStopLoss,
          tp1: target.tp1,
          tp2: target.tp2,
          tp3: target.tp3,
          confidence: target.confidence,
          timeframe: target.timeframe,
          openedAt: target.openedAt,
          closedAt: now,
          exitReason: 'Emergency Stop All',
          pnlUsd: Number(target.pnlUsd.toFixed(2)),
          pnlPips: Number(target.pnlPips.toFixed(1)),
          rMultiple: riskDist > 0 ? Number((signedMove / riskDist).toFixed(2)) : 0,
        };
      });
      setClosedTrades((prev) => [...closedList, ...prev].slice(0, 200));
      setOpenPositions([]);
      setRiskSettings((cfg) => ({
        ...cfg,
        accountBalance: Number((cfg.accountBalance + totalPnl).toFixed(2)),
      }));
      addToast(
        'Emergency STOP ALL executed',
        `Auto-Analyze stopped and ${snapshot.length} paper position(s) closed.`,
        'error'
      );
    } else {
      addToast('Emergency STOP ALL executed', 'Auto-Analyze stopped. No open paper positions.', 'warning');
    }
    setShowEmergencyModal(false);
  }, [addToast]);

  // Live tick loop (1.4s): animates active chart & manages all open positions (BE, Trailing, TP1-3, SL)
  useEffect(() => {
    const id = setInterval(() => {
      const activeInst =
        instrumentsRef.current.find((m) => m.symbol === selectedSymbolRef.current) ??
        instrumentsRef.current[0];

      // Open positions strictly use REAL synced live prices (zero random price drift or fake ticks)
      const currentOpen = openPositionsRef.current;
      if (currentOpen.length > 0) {
        const cfg = riskRef.current;
        const closeAllOnHit = cfg.closeAllOnTpOrSl ?? true;
        const toCloseMap = new Map<string, ClosedTrade['exitReason']>();
        const pendingToasts: Array<{ title: string; detail?: string; tone: ToastNotice['tone'] }> = [];

        const updated: OpenPosition[] = currentOpen.map((p) => {
          const inst = instrumentsRef.current.find((m) => m.symbol === p.symbol);
          if (!inst) return p;

          const price = livePricesRef.current[p.symbol] ?? p.currentPrice;

          const signedMove = p.direction === 'BUY' ? price - p.entryPrice : p.entryPrice - price;
          const pnlPips = signedMove / inst.pipSize;
          const pnlUsd = signedMove * p.lots * inst.contractSize;
          const pnlPercent = (pnlUsd / Math.max(1, cfg.accountBalance)) * 100;

          let { stopLoss, tp1Hit, tp2Hit, breakEvenMoved, trailingActive } = p;
          const atrProxy = Math.abs(p.entryPrice - p.initialStopLoss) / 1.5;

          const quickTarget = cfg.quickProfitMode
            ? (p.quickTargetUsd ?? cfg.quickProfitTargetUsd ?? 35)
            : null;
          const quickMaxLoss = cfg.quickProfitMode
            ? (p.quickMaxLossUsd ?? cfg.quickMaxLossPerTradeUsd ?? 25)
            : null;

          let hitReason: ClosedTrade['exitReason'] | null = null;

          if (quickTarget !== null && quickTarget > 0 && pnlUsd >= quickTarget) {
            hitReason = 'Quick Profit Target';
          } else if (quickMaxLoss !== null && quickMaxLoss > 0 && pnlUsd <= -quickMaxLoss) {
            hitReason = 'Quick Loss Protection';
          } else if (p.direction === 'BUY') {
            if (!tp1Hit && price >= p.tp1) {
              tp1Hit = true;
              if (closeAllOnHit || (cfg.quickProfitMode && (cfg.quickAutoCloseAtTp1 ?? true))) {
                hitReason = 'TP1 Quick Close';
              } else if (cfg.autoBreakEvenAtTp1 && stopLoss < p.entryPrice) {
                stopLoss = p.entryPrice;
                breakEvenMoved = true;
                pendingToasts.push({
                  title: `${p.symbol} hit TP1`,
                  detail: 'Stop Loss moved to Break-Even automatically.',
                  tone: 'info',
                });
              }
            }
            if (!hitReason && !tp2Hit && price >= p.tp2) {
              tp2Hit = true;
              if (closeAllOnHit) {
                hitReason = 'TP2 Partial';
              } else {
                pendingToasts.push({
                  title: `${p.symbol} hit TP2`,
                  detail: 'Trailing stop tightened toward TP3.',
                  tone: 'success',
                });
              }
            }
            if (!hitReason && tp1Hit && cfg.trailingStopEnabled) {
              const candidate = roundPrice(price - atrProxy * cfg.trailingAtrMultiplier, inst.decimals);
              if (candidate > stopLoss) {
                stopLoss = candidate;
                trailingActive = true;
              }
            }
            if (!hitReason && price >= p.tp3) {
              hitReason = 'TP3 Target';
            } else if (!hitReason && price <= stopLoss) {
              hitReason = trailingActive ? 'Trailing Stop' : breakEvenMoved ? 'Break-Even SL' : 'Stop Loss';
            }
          } else {
            if (!tp1Hit && price <= p.tp1) {
              tp1Hit = true;
              if (closeAllOnHit || (cfg.quickProfitMode && (cfg.quickAutoCloseAtTp1 ?? true))) {
                hitReason = 'TP1 Quick Close';
              } else if (cfg.autoBreakEvenAtTp1 && stopLoss > p.entryPrice) {
                stopLoss = p.entryPrice;
                breakEvenMoved = true;
                pendingToasts.push({
                  title: `${p.symbol} hit TP1`,
                  detail: 'Stop Loss moved to Break-Even automatically.',
                  tone: 'info',
                });
              }
            }
            if (!hitReason && !tp2Hit && price <= p.tp2) {
              tp2Hit = true;
              if (closeAllOnHit) {
                hitReason = 'TP2 Partial';
              } else {
                pendingToasts.push({
                  title: `${p.symbol} hit TP2`,
                  detail: 'Trailing stop tightened toward TP3.',
                  tone: 'success',
                });
              }
            }
            if (!hitReason && tp1Hit && cfg.trailingStopEnabled) {
              const candidate = roundPrice(price + atrProxy * cfg.trailingAtrMultiplier, inst.decimals);
              if (candidate < stopLoss) {
                stopLoss = candidate;
                trailingActive = true;
              }
            }
            if (!hitReason && price <= p.tp3) {
              hitReason = 'TP3 Target';
            } else if (!hitReason && price >= stopLoss) {
              hitReason = trailingActive ? 'Trailing Stop' : breakEvenMoved ? 'Break-Even SL' : 'Stop Loss';
            }
          }

          if (hitReason) {
            toCloseMap.set(p.id, hitReason);
          }

          return {
            ...p,
            currentPrice: price,
            stopLoss,
            tp1Hit,
            tp2Hit,
            breakEvenMoved,
            trailingActive,
            pnlPips,
            pnlUsd,
            pnlPercent,
          };
        });

        const buildClosedRecord = (target: OpenPosition, reason: ClosedTrade['exitReason'], now: number): ClosedTrade => {
          const riskDist = Math.abs(target.entryPrice - target.initialStopLoss);
          const signedMove =
            target.direction === 'BUY'
              ? target.currentPrice - target.entryPrice
              : target.entryPrice - target.currentPrice;
          const rMultiple = riskDist > 0 ? signedMove / riskDist : 0;
          return {
            id: target.id,
            symbol: target.symbol,
            category: target.category,
            direction: target.direction,
            mode: target.mode,
            lots: target.lots,
            entryPrice: target.entryPrice,
            exitPrice: target.currentPrice,
            initialStopLoss: target.initialStopLoss,
            tp1: target.tp1,
            tp2: target.tp2,
            tp3: target.tp3,
            confidence: target.confidence,
            timeframe: target.timeframe,
            openedAt: target.openedAt,
            closedAt: now,
            exitReason: reason,
            pnlUsd: Number(target.pnlUsd.toFixed(2)),
            pnlPips: Number(target.pnlPips.toFixed(1)),
            rMultiple: Number(rMultiple.toFixed(2)),
          };
        };

        const projectedDailyPnl =
          dailyClosedPnlRef.current + updated.reduce((sum, pos) => sum + pos.pnlUsd, 0);
        const quickSessionCap = cfg.quickMaxSessionLossUsd ?? 75;
        const quickSessionTripped =
          cfg.quickProfitMode && quickSessionCap > 0 && projectedDailyPnl <= -quickSessionCap;

        const firstTrigger = updated.find((pos) => toCloseMap.has(pos.id));
        if (quickSessionTripped || (closeAllOnHit && firstTrigger)) {
          const now = Date.now();
          const triggerReason: ClosedTrade['exitReason'] = quickSessionTripped
            ? 'Quick Session Loss Limit'
            : toCloseMap.get(firstTrigger!.id) ?? 'Stop Loss';
          const closedList = updated.map((pos) =>
            buildClosedRecord(
              pos,
              toCloseMap.get(pos.id) ??
                (quickSessionTripped ? 'Quick Session Loss Limit' : 'TP/SL Basket Close'),
              now
            )
          );
          const totalPnl = closedList.reduce((sum, c) => sum + c.pnlUsd, 0);

          openPositionsRef.current = [];
          setOpenPositions([]);
          setClosedTrades((hist) => [...closedList, ...hist].slice(0, 200));
          setRiskSettings((prevCfg) => ({
            ...prevCfg,
            accountBalance: Number((prevCfg.accountBalance + totalPnl).toFixed(2)),
          }));
          addToast(
            quickSessionTripped
              ? `Session Loss Limit (-$${quickSessionCap.toFixed(0)}) reached — All paper trades closed`
              : `${firstTrigger!.symbol} hit ${triggerReason} — All ${closedList.length} paper trade(s) closed`,
            `Net realized ${totalPnl >= 0 ? '+' : ''}$${totalPnl.toFixed(2)}`,
            quickSessionTripped ? 'error' : totalPnl >= 0 ? 'success' : 'warning'
          );
        } else if (toCloseMap.size > 0) {
          const now = Date.now();
          const closedList: ClosedTrade[] = [];
          const remaining: OpenPosition[] = [];
          for (const pos of updated) {
            const reason = toCloseMap.get(pos.id);
            if (reason) closedList.push(buildClosedRecord(pos, reason, now));
            else remaining.push(pos);
          }
          const totalPnl = closedList.reduce((sum, c) => sum + c.pnlUsd, 0);

          openPositionsRef.current = remaining;
          setOpenPositions(remaining);
          setClosedTrades((hist) => [...closedList, ...hist].slice(0, 200));
          setRiskSettings((prevCfg) => ({
            ...prevCfg,
            accountBalance: Number((prevCfg.accountBalance + totalPnl).toFixed(2)),
          }));

          for (const c of closedList) {
            addToast(
              `${c.symbol} closed (${c.exitReason})`,
              `${c.pnlUsd >= 0 ? '+' : ''}$${c.pnlUsd.toFixed(2)} (${c.rMultiple >= 0 ? '+' : ''}${c.rMultiple.toFixed(2)}R)`,
              c.pnlUsd >= 0 ? 'success' : 'warning'
            );
          }
        } else {
          openPositionsRef.current = updated;
          setOpenPositions(updated);
          for (const t of pendingToasts) {
            addToast(t.title, t.detail, t.tone);
          }
        }
      }
    }, 1400);

    return () => clearInterval(id);
  }, [addToast]);

  // Manual "Scan Chart" action
  const handleScanChart = useCallback(() => {
    const inst = instrumentsRef.current.find((m) => m.symbol === selectedSymbolRef.current) ?? instrumentsRef.current[0];
    const sig = analyzeMarket(inst, timeframeRef.current, candlesRef.current, riskRef.current, true);
    setSignal(sig);
    addToast(
      `Chart scanned: ${sig.symbol} (${sig.timeframe})`,
      `${sig.direction} · ${sig.confidence}% confidence (${sig.tier})`,
      sig.confidence >= 85 ? 'success' : 'info'
    );
  }, [addToast]);

  const handleEnableBrowserAlerts = useCallback(async (): Promise<BrowserPermissionState> => {
    const result = await requestBrowserNotificationPermission();
    if (result === 'granted') {
      setNotifSettings((prev) => ({ ...prev, enabled: true, browserEnabled: true }));
      addToast('Signal Alerts Enabled', 'You will now receive browser pop-ups for qualifying signals.', 'success');
    } else if (result === 'denied') {
      setNotifSettings((prev) => ({ ...prev, browserEnabled: false }));
      addToast('Permission Blocked', 'Allow Notifications in your browser site settings to receive pop-ups.', 'warning');
    } else if (result === 'unsupported') {
      addToast('Unsupported Browser', 'In-app alerts and sound chimes will still notify you while this tab is open.', 'info');
    }
    return result;
  }, [addToast]);

  const emitSignalAlert = useCallback(
    async (
      sig: TradingSignal,
      source: SignalAlertSource,
      options?: {
        summary?: string;
        decimals?: number;
        skipBrowserAndSound?: boolean;
        force?: boolean;
      }
    ): Promise<boolean> => {
      const cfg = notifSettingsRef.current;
      if (!cfg.enabled && !options?.force) return false;
      if (sig.direction !== 'BUY' && sig.direction !== 'SELL') return false;
      if (!options?.force) {
        if (sig.confidence < cfg.minConfidence) return false;
        if (cfg.notifyDirections !== 'BOTH' && sig.direction !== cfg.notifyDirections) return false;
      }

      const key = `${sig.symbol}:${sig.timeframe}:${sig.direction}`;
      const now = Date.now();
      const cooldownMs = Math.max(1, cfg.cooldownMinutes) * 60_000;
      const lastFired = alertCooldownRef.current.get(key) ?? 0;
      if (!options?.force && now - lastFired < cooldownMs) return false;
      alertCooldownRef.current.set(key, now);

      const inst = instrumentsRef.current.find((m) => m.symbol === sig.symbol);
      const decimals = options?.decimals ?? inst?.decimals ?? (sig.entry < 10 ? 5 : 2);
      const newsBlocked = isSymbolNewsBlocked(sig.symbol);
      const summary =
        options?.summary ??
        `${sig.tier} setup (${sig.strategies.filter((s) => s.signal === sig.direction).length}/${sig.strategies.length} aligned)${newsBlocked ? ' · Caution: high-impact news window' : ''}`;

      const alert: SignalAlert = {
        id: createClientId('alert'),
        symbol: sig.symbol,
        category: sig.category,
        timeframe: sig.timeframe,
        direction: sig.direction,
        confidence: sig.confidence,
        entry: sig.entry,
        stopLoss: sig.stopLoss,
        tp1: sig.tp1,
        tp2: sig.tp2,
        tp3: sig.tp3,
        riskRewardTp2: sig.riskRewardTp2,
        source,
        summary,
        decimals,
        createdAt: now,
        read: false,
        deliveredBrowser: false,
        deliveredWebhook: false,
      };

      const title = `${sig.direction} ${sig.symbol} (${sig.timeframe}) · ${sig.confidence}%`;
      const body = `${formatAlertLevels(alert)} · ${source}`;

      if (!options?.skipBrowserAndSound) {
        if (cfg.soundEnabled) {
          playSignalChime(sig.direction);
        }
        addToast(title, body, sig.direction === 'BUY' ? 'success' : 'warning');

        if (cfg.browserEnabled && getBrowserNotificationPermission() === 'granted') {
          alert.deliveredBrowser = await sendBrowserSignalNotification({
            title,
            body: `${body}\n${summary}`,
            tag: key,
            onClick: () => {
              setSelectedSymbol(sig.symbol);
              setTimeframe(sig.timeframe);
              setActiveTab('terminal');
            },
          });
        }
      }

      const activeWebhook = webhookUrlRef.current.trim();
      if (cfg.autoWebhook && activeWebhook && !killSwitchLockedRef.current && !newsBlocked && !options?.force) {
        try {
          const lots = inst
            ? calculateLotSize(
                riskRef.current.accountBalance,
                riskRef.current.riskPerTradePct,
                sig.entry,
                sig.stopLoss,
                inst
              )
            : 0.01;
          const res = await fetch('/api/webhook/send', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              webhookUrl: activeWebhook,
              payload: {
                source: 'AegisQuant Trader Signal Alert',
                alertSource: source,
                symbol: sig.symbol,
                timeframe: sig.timeframe,
                action: sig.direction,
                lots,
                entry: sig.entry,
                sl: sig.stopLoss,
                tp1: sig.tp1,
                tp2: sig.tp2,
                tp3: sig.tp3,
                confidence: sig.confidence,
                strategy: activeStrategyNameRef.current,
                timestamp: new Date(now).toISOString(),
              },
            }),
          });
          if (res.ok) alert.deliveredWebhook = true;
        } catch {
          // webhook failure does not block in-app/browser alerts
        }
      }

      setSignalAlerts((prev) => [alert, ...prev].slice(0, 50));
      return true;
    },
    [addToast, isSymbolNewsBlocked]
  );

  const handleSendTestAlert = useCallback(async () => {
    const cfg = notifSettingsRef.current;
    if (cfg.soundEnabled) playSignalChime('TEST');
    const title = 'AegisQuant Test Signal Alert';
    const body = `${selectedSymbolRef.current} (${timeframeRef.current}) · Browser push & sound chime test.`;
    let pushed = false;
    if (getBrowserNotificationPermission() === 'granted') {
      pushed = await sendBrowserSignalNotification({
        title,
        body,
        tag: 'aegisquant-test-alert',
      });
    }
    addToast(
      pushed ? 'Test Notification Sent' : 'Test In-App Alert Sent',
      pushed
        ? 'Check your device notification banner & listen for the chime.'
        : 'Enable Device Push Alerts above to also receive OS pop-ups.',
      'success'
    );
  }, [addToast]);

  // Scan ALL markets using REAL OHLC candles fetched from /api/market/candles (zero synthetic bars)
  const runMarketWideScan = useCallback(
    async (notify = true) => {
      setIsScanningAll(true);
      const tf = timeframeRef.current;
      const list = instrumentsRef.current;
      const results: TradingSignal[] = [];

      // Fetch in small parallel batches of 5 so upstream APIs stay fast and polite
      for (let i = 0; i < list.length; i += 5) {
        const batch = list.slice(i, i + 5);
        const batchRes = await Promise.all(
          batch.map(async (inst) => {
            try {
              if (inst.symbol === selectedSymbolRef.current && candlesRef.current.length >= 20) {
                const lastClose = candlesRef.current[candlesRef.current.length - 1]?.close;
                const synced: MarketInstrument =
                  lastClose && lastClose > 0 ? { ...inst, basePrice: lastClose, priceSource: 'live' } : inst;
                return analyzeMarket(synced, tf, candlesRef.current, riskRef.current, true, realMtfRef.current);
              }
              const payload = await fetchLiveCandles(inst.symbol, tf, 120);
              if (!payload || payload.candles.length < 20) return null;
              const lastClose = payload.candles[payload.candles.length - 1]?.close;
              if (lastClose && lastClose > 0) {
                livePricesRef.current[inst.symbol] = lastClose;
              }
              const synced: MarketInstrument =
                lastClose && lastClose > 0 ? { ...inst, basePrice: lastClose, priceSource: 'live' } : inst;
              return analyzeMarket(synced, tf, payload.candles, riskRef.current, false);
            } catch {
              return null;
            }
          })
        );
        for (const r of batchRes) {
          if (r) results.push(r);
        }
      }

      results.sort((a, b) => b.confidence - a.confidence);
      setScannerResults(results);
      setIsScanningAll(false);

      // Emit real signal notifications for qualifying scanner setups (limit audible/push alerts to top 2 per scan)
      if (notifSettingsRef.current.enabled && notifSettingsRef.current.watchScanner) {
        const qualifying = results.filter(
          (r) =>
            (r.direction === 'BUY' || r.direction === 'SELL') &&
            r.confidence >= notifSettingsRef.current.minConfidence &&
            (notifSettingsRef.current.notifyDirections === 'BOTH' ||
              r.direction === notifSettingsRef.current.notifyDirections)
        );
        let pushedCount = 0;
        for (const setup of qualifying.slice(0, 6)) {
          const skipLoud = pushedCount >= 2;
          const emitted = await emitSignalAlert(setup, 'Market Scanner', {
            skipBrowserAndSound: skipLoud,
          });
          if (emitted && !skipLoud) pushedCount += 1;
        }
      }

      // Dedicated real 1H Entry signal check across active symbol + top 4 scanner leaders when viewing another timeframe
      if (notifSettingsRef.current.enabled && notifSettingsRef.current.watch1hEntry && tf !== '1H') {
        const candidateSymbols = Array.from(
          new Set([
            selectedSymbolRef.current,
            ...results.slice(0, 4).map((r) => r.symbol),
          ])
        ).slice(0, 5);
        let h1Pushed = 0;
        await Promise.all(
          candidateSymbols.map(async (sym) => {
            const inst = list.find((m) => m.symbol === sym);
            if (!inst) return;
            try {
              const h1Payload = await fetchLiveCandles(sym, '1H', 120);
              if (!h1Payload || h1Payload.candles.length < 20) return;
              const lastClose = h1Payload.candles[h1Payload.candles.length - 1]?.close;
              const syncedInst: MarketInstrument =
                lastClose && lastClose > 0 ? { ...inst, basePrice: lastClose, priceSource: 'live' } : inst;
              const h1Sig = analyzeMarket(
                syncedInst,
                '1H',
                h1Payload.candles,
                riskRef.current,
                sym === selectedSymbolRef.current,
                sym === selectedSymbolRef.current ? realMtfRef.current : undefined
              );
              if (sym === selectedSymbolRef.current) {
                setH1Signal(h1Sig);
              }
              const skipLoud = h1Pushed >= 2;
              const emitted = await emitSignalAlert(h1Sig, '1H Entry', {
                decimals: inst.decimals,
                skipBrowserAndSound: skipLoud,
              });
              if (emitted && !skipLoud) h1Pushed += 1;
            } catch {
              // skip symbol if 1H feed unavailable
            }
          })
        );
      }

      if (notify) {
        const strongCount = results.filter((r) => r.confidence >= 85).length;
        addToast(
          `Scanned ${results.length}/${list.length} live markets (${tf})`,
          `${strongCount} strong setup(s) found (≥85% confidence).`,
          results.length > 0 ? 'success' : 'warning'
        );
      }
      return results;
    },
    [addToast, emitSignalAlert, fetchLiveCandles]
  );

  // Initial real scanner pass on mount
  useEffect(() => {
    void runMarketWideScan(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-Analyze mode: periodically refreshes live candles, top-down AI report, and scanner (never opens trades automatically)
  useEffect(() => {
    if (!autoAnalyzeEnabled) {
      setAutoAnalyzeCountdown(autoAnalyzeIntervalSec);
      return;
    }

    let remaining = autoAnalyzeIntervalSec;
    setAutoAnalyzeCountdown(remaining);

    const runCycle = async () => {
      if (!autoAnalyzeRef.current) return;
      void runMarketWideScan(false);
      await handleAnalyzeFromChart();
      setLastAutoAnalyzeAt(
        new Date().toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' })
      );
    };

    void runCycle();

    const tickId = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        remaining = autoAnalyzeIntervalSec;
        setAutoAnalyzeCountdown(remaining);
        void runCycle();
      } else {
        setAutoAnalyzeCountdown(remaining);
      }
    }, 1000);

    return () => {
      clearInterval(tickId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoAnalyzeEnabled, autoAnalyzeIntervalSec]);

  // Deep AI analysis call via server-side Gemini + optional Claude/ChatGPT/DeepSeek/Qwen/Grok/Granite ensemble
  const handleRequestAiAnalysis = async (overrideSignal?: TradingSignal): Promise<AIAnalysisReport | null> => {
    const activeSignal = overrideSignal ?? signal;
    if (!activeSignal) return null;
    setAiLoading(true);
    setAiError(null);
    try {
      const relevantUpcomingNews = economicEventsRef.current
        .filter((e) => {
          if (typeof e.minutesFromNow !== 'number') return false;
          if (e.minutesFromNow < -15 || e.minutesFromNow > 24 * 60) return false;
          const affectsSymbol =
            e.affectedSymbols?.includes(activeSignal.symbol) ||
            activeSignal.symbol.includes(e.currency) ||
            e.currency === 'USD';
          return affectsSymbol && (e.impact === 'High' || e.impact === 'Medium');
        })
        .sort((a, b) => a.minutesFromNow - b.minutesFromNow)
        .slice(0, 6);

      const recentCandles = candlesRef.current.slice(-60).map((c) => ({
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume,
      }));

      const res = await fetch('/api/ai/analyze-chart', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: activeSignal.symbol,
          category: activeSignal.category,
          timeframe: activeSignal.timeframe,
          direction: activeSignal.direction,
          confidence: activeSignal.confidence,
          entry: activeSignal.entry,
          stopLoss: activeSignal.stopLoss,
          tp1: activeSignal.tp1,
          tp2: activeSignal.tp2,
          tp3: activeSignal.tp3,
          riskReward: `1:${activeSignal.riskRewardTp1} / 1:${activeSignal.riskRewardTp2} / 1:${activeSignal.riskRewardTp3}`,
          priceSource: activeSignal.priceSource,
          strategies: activeSignal.strategies,
          mtf: activeSignal.mtf,
          upcomingNews: relevantUpcomingNews,
          recentCandles,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Analysis failed.');
      const report = { ...data.analysis, analyzedAt: data.analyzedAt } as AIAnalysisReport;
      setAiReport(report);
      if (
        (activeSignal.direction === 'BUY' || activeSignal.direction === 'SELL') &&
        report.verdict !== 'Stand Aside'
      ) {
        void emitSignalAlert(activeSignal, 'AI Deep Analysis', {
          summary: report.executiveSummary || `${report.verdict} (${activeSignal.confidence}%)`,
        });
      }
      return report;
    } catch (err: unknown) {
      setAiError(err instanceof Error ? err.message : 'Unable to complete deep analysis.');
      return null;
    } finally {
      setAiLoading(false);
    }
  };

  // Triggered right from the chart toolbar ("Analyze Chart") across TradingView / AI Overlay / Split Sync
  const handleAnalyzeFromChart = async () => {
    const inst = instrumentsRef.current.find((i) => i.symbol === selectedSymbolRef.current) ?? instrumentsRef.current[0];
    const tf = timeframeRef.current;
    let activeCandles = candlesRef.current;
    let liveSynced = candleSourceRef.current !== 'unavailable';

    const livePayload = await fetchLiveCandles(inst.symbol, tf, 160);
    if (livePayload) {
      activeCandles = livePayload.candles;
      liveSynced = true;
      const lastClose = livePayload.candles[livePayload.candles.length - 1]?.close;
      if (lastClose && lastClose > 0) {
        livePricesRef.current[inst.symbol] = lastClose;
      }
      setCandles(livePayload.candles);
      setCandleSource(livePayload.source);
      candleSourceRef.current = livePayload.source;
    }

    if (activeCandles.length < 20) {
      addToast('Live feed unavailable', `Could not load real candles for ${inst.symbol} (${tf}). Retry shortly.`, 'error');
      return;
    }

    const activeInst: MarketInstrument = liveSynced
      ? { ...inst, basePrice: activeCandles[activeCandles.length - 1]?.close ?? inst.basePrice, priceSource: 'live' }
      : inst;
    const freshSig = analyzeMarket(activeInst, tf, activeCandles, riskRef.current, true, realMtfRef.current);
    setSignal(freshSig);
    if (tf === '1H') {
      setH1Signal(freshSig);
    }
    const feedName =
      candleSourceRef.current === 'live_twelvedata'
        ? 'Twelve Data'
        : candleSourceRef.current === 'live_yahoo'
          ? 'Yahoo Finance'
          : 'Binance';
    addToast(
      `Analyzing ${activeInst.symbol} (${tf})`,
      `Using live ${feedName} OHLC candles + real MTF bias readings.`,
      'info'
    );
    if (typeof window !== 'undefined' && window.innerWidth < 1280) {
      document.getElementById('signal-analysis-card')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    void emitSignalAlert(
      freshSig,
      autoAnalyzeRef.current ? 'Auto-Analyze' : 'Chart Analysis',
      { decimals: activeInst.decimals }
    );
    if (notifSettingsRef.current.enabled && notifSettingsRef.current.watch1hEntry && tf !== '1H') {
      setH1SignalLoading(true);
      void fetchLiveCandles(activeInst.symbol, '1H', 120)
        .then((h1Payload) => {
          if (!h1Payload || h1Payload.candles.length < 20) return;
          const h1Close = h1Payload.candles[h1Payload.candles.length - 1]?.close;
          const h1Inst: MarketInstrument =
            h1Close && h1Close > 0 ? { ...activeInst, basePrice: h1Close, priceSource: 'live' } : activeInst;
          const h1Sig = analyzeMarket(h1Inst, '1H', h1Payload.candles, riskRef.current, true, realMtfRef.current);
          setH1Signal(h1Sig);
          return emitSignalAlert(h1Sig, '1H Entry', { decimals: activeInst.decimals });
        })
        .catch(() => undefined)
        .finally(() => setH1SignalLoading(false));
    }
    await handleRequestAiAnalysis(freshSig);
  };

  const handleToggleAutoAnalyze = useCallback(() => {
    setAutoAnalyzeEnabled((prev) => {
      const next = !prev;
      addToast(
        next ? 'Auto-Analyze Started' : 'Auto-Analyze Paused',
        next
          ? `Refreshing live candles, AI ensemble report, and scanner every ${autoAnalyzeIntervalSec}s (analysis only, no auto-trades).`
          : 'Continuous analysis paused.',
        next ? 'success' : 'info'
      );
      return next;
    });
  }, [addToast, autoAnalyzeIntervalSec]);

  // Run Quick cycle: scans live markets (12 strategies), picks the highest-confidence valid setup,
  // confirms with ALL live AI + quant engines, and opens the trade (real MT5 order when connected & allowed).
  const runQuickCycle = useCallback(async () => {
    if (!quickRunRef.current || quickRunInFlightRef.current) return;
    const cfg = riskRef.current;

    if (!dailyLossOverrideRef.current && (killSwitchLockedRef.current || quickSessionLossHitRef.current)) {
      setQuickRunEnabled(false);
      setLastQuickRunStatus('Auto-stopped: daily/session loss protection limit reached.');
      addToast('Run Quick Auto-Stopped', 'Account protection limit reached. Trading paused to protect capital.', 'error');
      return;
    }
    if (!dailyLossOverrideRef.current && quickConsecutiveLossHitRef.current) {
      setQuickRunEnabled(false);
      setLastQuickRunStatus('Auto-stopped: consecutive loss cap reached.');
      addToast('Run Quick Auto-Stopped', 'Max consecutive losses reached. Review setups before resuming.', 'warning');
      return;
    }
    if (openPositionsRef.current.length >= cfg.maxOpenTrades) {
      setLastQuickRunStatus(
        `Monitoring ${openPositionsRef.current.length}/${cfg.maxOpenTrades} open trade(s) — waiting for slot before next entry.`
      );
      return;
    }

    quickRunInFlightRef.current = true;
    setQuickRunBusy(true);
    try {
      const recoveryActive = consecutiveLossesRef.current > 0;
      const minConf = recoveryActive
        ? Math.min(95, (cfg.minAutoConfidence ?? 80) + 5)
        : Math.max(55, cfg.minAutoConfidence ?? 80);

      setLastQuickRunStatus('Scanning live markets with 12 strategies + quant engine...');
      const scanned = await runMarketWideScan(false);
      if (!quickRunRef.current) return;

      const eligible = scanned.filter((s) => {
        if (s.direction !== 'BUY' && s.direction !== 'SELL') return false;
        if (!getMarketSessionStatus(s.category).open) return false;
        if (s.spreadPips > cfg.maxSpreadPips) return false;
        if (isSymbolNewsBlocked(s.symbol)) return false;
        if (cfg.preventDuplicateTrades && openPositionsRef.current.some((p) => p.symbol === s.symbol)) {
          return false;
        }
        return s.confidence >= minConf;
      });

      const bestSig = eligible[0];
      if (!bestSig || (bestSig.direction !== 'BUY' && bestSig.direction !== 'SELL')) {
        setLastQuickRunStatus(
          `No setup >=${minConf}% across ${scanned.length} live market(s)${recoveryActive ? ' (recovery filter active)' : ''} — waiting for next cycle.`
        );
        return;
      }

      // Refresh exact live candles for the top signal so entry/SL/TP1-3 match the latest tick
      const bestInst = instrumentsRef.current.find((m) => m.symbol === bestSig.symbol);
      let confirmedSig = bestSig;
      if (bestInst) {
        const freshPayload = await fetchLiveCandles(bestInst.symbol, timeframeRef.current, 160);
        if (freshPayload && freshPayload.candles.length >= 20) {
          const lastClose = freshPayload.candles[freshPayload.candles.length - 1]?.close;
          if (lastClose && lastClose > 0) {
            livePricesRef.current[bestInst.symbol] = lastClose;
          }
          const syncedInst: MarketInstrument =
            lastClose && lastClose > 0 ? { ...bestInst, basePrice: lastClose, priceSource: 'live' } : bestInst;
          confirmedSig = analyzeMarket(
            syncedInst,
            timeframeRef.current,
            freshPayload.candles,
            riskRef.current,
            bestInst.symbol === selectedSymbolRef.current,
            bestInst.symbol === selectedSymbolRef.current ? realMtfRef.current : undefined
          );
          if (bestInst.symbol === selectedSymbolRef.current) {
            setCandles(freshPayload.candles);
            setCandleSource(freshPayload.source);
            candleSourceRef.current = freshPayload.source;
          }
        }
      }

      if (confirmedSig.direction !== 'BUY' && confirmedSig.direction !== 'SELL') {
        setLastQuickRunStatus(`${confirmedSig.symbol} faded to ${confirmedSig.direction} on refresh — skipped.`);
        return;
      }
      if (confirmedSig.confidence < minConf) {
        setLastQuickRunStatus(`${confirmedSig.symbol} dropped to ${confirmedSig.confidence}% (<${minConf}%) — skipped.`);
        return;
      }

      setSelectedSymbol(confirmedSig.symbol);
      setSignal(confirmedSig);
      setLastQuickRunStatus(
        `Confirming best signal ${confirmedSig.direction} ${confirmedSig.symbol} (${confirmedSig.confidence}%) across all AI + quant engines...`
      );

      const report = await handleRequestAiAnalysis(confirmedSig);
      if (!quickRunRef.current) return;

      if (!report) {
        setLastQuickRunStatus(`AI ensemble check unavailable for ${confirmedSig.symbol} — trade skipped for safety.`);
        return;
      }

      const aiDir = report.consensus?.direction;
      const aiOpposes =
        (confirmedSig.direction === 'BUY' && aiDir === 'SELL') ||
        (confirmedSig.direction === 'SELL' && aiDir === 'BUY');
      if (report.verdict === 'Stand Aside' || aiOpposes) {
        setLastQuickRunStatus(
          `Skipped ${confirmedSig.direction} ${confirmedSig.symbol}: AI ensemble advised ${aiOpposes ? aiDir : 'Stand Aside'}.`
        );
        return;
      }

      const opened = openTradeFromSignal(confirmedSig, confirmedSig.direction, 'AUTO');
      const liveMt5 =
        mt5AutoTradeRef.current &&
        mt5StatusRef.current?.status === 'connected' &&
        Boolean(mt5StatusRef.current?.trade_allowed);
      if (opened) {
        const engineCount = report.consensus?.activeEngines ?? 0;
        setLastQuickRunStatus(
          `Opened ${confirmedSig.direction} ${confirmedSig.symbol} (${confirmedSig.confidence}% · ${engineCount} engines) → ${
            liveMt5 ? 'MT5 Live + Paper' : 'Paper Mode'
          }${recoveryActive ? ' · 50% recovery size' : ''}`
        );
      } else {
        setLastQuickRunStatus(
          `${confirmedSig.symbol} blocked by risk/spread/news/duplicate filter — waiting.`
        );
      }
    } finally {
      quickRunInFlightRef.current = false;
      setQuickRunBusy(false);
    }
  }, [addToast, fetchLiveCandles, isSymbolNewsBlocked, openTradeFromSignal, runMarketWideScan]);

  const handleToggleRunQuick = useCallback(() => {
    if (quickRunRef.current) {
      setQuickRunEnabled(false);
      setLastQuickRunStatus('Quick Money Bot paused by user.');
      addToast('Run Quick Stopped', 'Automatic quick scanning & trade entries stopped.', 'info');
      return;
    }

    setRiskSettings((prev) => ({
      ...prev,
      quickProfitMode: true,
      longHoldModeOnly: false,
    }));

    const connected = mt5StatusRef.current?.status === 'connected';
    const tradeAllowed = Boolean(mt5StatusRef.current?.trade_allowed);

    if (connected && tradeAllowed) {
      setMt5AutoTradeEnabled(true);
      mt5AutoTradeRef.current = true;
      setLastQuickRunStatus(
        `MT5 Live active (${mt5StatusRef.current?.broker || 'Connected'} · $${(mt5StatusRef.current?.balance ?? riskRef.current.accountBalance).toFixed(2)}) — scanning best signal...`
      );
      addToast(
        'Run Quick Started (MT5 LIVE)',
        `Connected to ${mt5StatusRef.current?.broker || 'MT5'}. Scanning all engines and executing best confirmed signal with SL/TP1-TP3 protection.`,
        'success'
      );
    } else if (connected && !tradeAllowed) {
      setMt5AutoTradeEnabled(false);
      mt5AutoTradeRef.current = false;
      setLastQuickRunStatus('MT5 connected, but Algo Trading is OFF in MT5 Desktop — running Paper Mode.');
      addToast(
        'MT5 Algo Trading Disabled',
        'Enable "Algo Trading" inside MetaTrader 5 Desktop for live orders. Running in Paper Mode for now.',
        'warning'
      );
    } else {
      setMt5AutoTradeEnabled(false);
      mt5AutoTradeRef.current = false;
      setLastQuickRunStatus('Running in Paper Mode — connect your Windows MT5 Bridge in Settings for live orders.');
      addToast(
        'Run Quick Started (Paper Mode)',
        'MT5 Bridge is not connected. Open Settings → MT5 Bridge to send real broker orders.',
        'info'
      );
    }

    setQuickRunEnabled(true);
  }, [addToast]);

  // Quick Money continuous cycle when Run Quick is active
  useEffect(() => {
    if (!quickRunEnabled) {
      setQuickRunCountdown(Math.max(15, Math.min(300, riskRef.current.quickReentrySeconds || 30)));
      return;
    }

    const cycleSec = Math.max(15, Math.min(300, riskSettings.quickReentrySeconds || 30));
    let remaining = cycleSec;
    setQuickRunCountdown(remaining);
    void runQuickCycle();

    const tickId = setInterval(() => {
      if (quickRunInFlightRef.current) return;
      remaining -= 1;
      if (remaining <= 0) {
        remaining = cycleSec;
        setQuickRunCountdown(remaining);
        void runQuickCycle();
      } else {
        setQuickRunCountdown(remaining);
      }
    }, 1000);

    return () => {
      clearInterval(tickId);
    };
  }, [quickRunEnabled, riskSettings.quickReentrySeconds, runQuickCycle]);

  const handleAnalyzeNews = useCallback(async () => {
    const eventsToAnalyze = economicEventsRef.current;
    if (eventsToAnalyze.length === 0) {
      const msg = 'No live economic calendar events are loaded yet. Check back once the feed updates.';
      setNewsError(msg);
      addToast('No calendar events', msg, 'warning');
      return;
    }
    setNewsLoading(true);
    setNewsError(null);
    try {
      const res = await fetch('/api/ai/news-briefing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ events: eventsToAnalyze }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'News analysis failed');
      const next: NewsBriefing = { ...data.briefing, generatedAt: data.generatedAt };
      setNewsBriefing(next);
      addToast(
        `News Analyzed: ${next.riskRegime}`,
        next.headline,
        next.riskRegime === 'Elevated Volatility' ? 'warning' : 'success'
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to analyze economic news.';
      setNewsError(msg);
      addToast('News analysis failed', msg, 'error');
    } finally {
      setNewsLoading(false);
    }
  }, [addToast]);

  const handleRunFullAnalysis = useCallback(async () => {
    const inst = instrumentsRef.current.find((m) => m.symbol === selectedSymbolRef.current) ?? instrumentsRef.current[0];
    if (candlesRef.current.length >= 20) {
      const activeSig = analyzeMarket(inst, timeframeRef.current, candlesRef.current, riskRef.current, true, realMtfRef.current);
      setSignal(activeSig);
    }
    const results = await runMarketWideScan(false);
    const top = results[0];
    const strongCount = results.filter((r) => r.confidence >= 85).length;
    addToast(
      `Analyzed ${results.length} live markets (12 strategies)`,
      top
        ? `Top setup: ${top.symbol} ${top.direction} (${top.confidence}% · ${strongCount} strong)`
        : 'Waiting for live market candles.',
      strongCount > 0 ? 'success' : 'info'
    );
  }, [addToast, runMarketWideScan]);

  const activePositionOnSymbol = openPositions.find((p) => p.symbol === selectedSymbol) ?? null;
  const filteredInstruments =
    selectedCategory === 'All'
      ? instruments
      : instruments.filter((m) => m.category === selectedCategory);
  const filteredScanner =
    selectedCategory === 'All'
      ? scannerResults
      : scannerResults.filter((s) => s.category === selectedCategory);

  const navItems: Array<{ id: NavTab; label: string; icon: React.FC<{ className?: string }> }> = [
    { id: 'terminal', label: 'Jessica AI Chart', icon: CandlestickChart },
    { id: 'vision', label: 'Jessica Vision', icon: Camera },
    { id: 'builder', label: 'Prompt Trading', icon: Sparkles },
    { id: 'binary', label: 'Binary 1s–1h', icon: Timer },
    { id: 'scanner', label: 'Market Scanner', icon: Radar },
    { id: 'positions', label: 'Positions', icon: Briefcase },
    { id: 'risk', label: 'PropPass Risk', icon: Shield },
    { id: 'news', label: 'News Guard', icon: CalendarClock },
    { id: 'backtest', label: 'Backtest Studio', icon: LineChart },
    ...(isAdmin ? [{ id: 'admin' as NavTab, label: 'Admin Users', icon: Users }] : []),
  ];

  const activeStrategy = savedStrategies.find((s) => s.id === activeStrategyId) ?? null;
  activeStrategyNameRef.current = activeStrategy?.name ?? '12-Strategy Confluence Engine';
  const killSwitchLocked =
    effectiveDailyLimitHit ||
    effectiveDrawdownLimitHit ||
    effectiveQuickSessionLossHit ||
    effectiveQuickConsecutiveLossHit;
  killSwitchLockedRef.current = killSwitchLocked;
  const unreadAlertsCount = useMemo(
    () => signalAlerts.reduce((acc, a) => (a.read ? acc : acc + 1), 0),
    [signalAlerts]
  );

  const handleCopyMt5Order = async (
    side: 'BUY' | 'SELL',
    entry: number,
    sl: number,
    tp1: number,
    tp2: number,
    tp3: number,
    lots: number
  ) => {
    const dec = selectedInstrument.decimals;
    const text = [
      `SYMBOL: ${selectedInstrument.symbol}`,
      `ACTION: ${side}`,
      `LOTS: ${lots.toFixed(2)}`,
      `ENTRY: ${entry.toFixed(dec)}`,
      `SL: ${sl.toFixed(dec)}`,
      `TP1: ${tp1.toFixed(dec)}`,
      `TP2: ${tp2.toFixed(dec)}`,
      `TP3: ${tp3.toFixed(dec)}`,
      `RISK: ${riskSettings.riskPerTradePct.toFixed(2)}%`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      addToast('MT5 Order Copied', `${side} ${selectedInstrument.symbol} (${lots.toFixed(2)} lots) copied to clipboard.`, 'success');
    } catch {
      addToast('Copy failed', 'Clipboard permission unavailable.', 'warning');
    }
  };

  const handleSendOrderWebhook = async (
    side: 'BUY' | 'SELL',
    entry: number,
    sl: number,
    tp1: number,
    tp2: number,
    tp3: number,
    lots: number
  ) => {
    if (!webhookUrl.trim()) {
      setShowSettingsModal(true);
      addToast('Webhook URL required', 'Add your HTTPS webhook endpoint in Settings first.', 'warning');
      return;
    }
    try {
      const res = await fetch('/api/webhook/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          webhookUrl: webhookUrl.trim(),
          payload: {
            source: 'AegisQuant Trader',
            symbol: selectedInstrument.symbol,
            timeframe,
            action: side,
            lots,
            entry,
            sl,
            tp1,
            tp2,
            tp3,
            confidence: signal?.confidence ?? 0,
            strategy: activeStrategy?.name ?? '12-Strategy Confluence Engine',
            timestamp: new Date().toISOString(),
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Webhook failed.');
      addToast('Webhook sent', `${side} ${selectedInstrument.symbol} delivered (HTTP ${data.status}).`, 'success');
    } catch (err: unknown) {
      addToast('Webhook error', err instanceof Error ? err.message : 'Unable to send webhook.', 'error');
    }
  };

  const handleSendToMt5 = async (
    side: 'BUY' | 'SELL',
    sl: number,
    tp: number,
    lots: number
  ) => {
    if (mt5Status?.status !== 'connected') {
      setShowSettingsModal(true);
      addToast('MT5 bridge not connected', 'Link your local Windows MT5 bridge in Settings first.', 'warning');
      return;
    }
    setMt5Sending(true);
    try {
      const result = await executeMt5BridgeTrade(
        mt5BridgeUrl,
        {
          symbol: selectedInstrument.symbol,
          action: side,
          lot: lots,
          sl,
          tp,
          comment: 'AegisQuant AI',
        },
        mt5BridgeToken
      );
      addToast(
        `MT5 Executed #${result.ticket}`,
        `${result.action} ${result.volume} ${result.symbol} @ ${result.price}`,
        'success'
      );
    } catch (err: unknown) {
      addToast(
        'MT5 order rejected',
        err instanceof Error ? err.message : 'Unable to reach your local MT5 bridge.',
        'error'
      );
    } finally {
      setMt5Sending(false);
    }
  };

  // Jessica AI full multi-engine analysis: scans all open markets (12 strategies), refreshes live candles
  // on the single best setup, and confirms across ALL configured AI & built-in quant engines.
  const handleJessicaAnalyzeAll = useCallback(async (): Promise<{
    summary: string;
    signal: TradingSignal | null;
    report: AIAnalysisReport | null;
  }> => {
    const cfg = riskRef.current;
    const scanned = await runMarketWideScan(false);
    const eligible = scanned.filter((s) => {
      if (s.direction !== 'BUY' && s.direction !== 'SELL') return false;
      if (!getMarketSessionStatus(s.category).open) return false;
      if (s.spreadPips > cfg.maxSpreadPips) return false;
      if (isSymbolNewsBlocked(s.symbol)) return false;
      return true;
    });
    const best = eligible[0] ?? scanned[0] ?? null;
    if (!best) {
      return {
        summary: 'I scanned the market feed, but no live candles were available right now. Please retry shortly.',
        signal: null,
        report: null,
      };
    }

    const bestInst = instrumentsRef.current.find((m) => m.symbol === best.symbol);
    let confirmedSig = best;
    if (bestInst) {
      const fresh = await fetchLiveCandles(bestInst.symbol, timeframeRef.current, 160);
      if (fresh && fresh.candles.length >= 20) {
        const lastClose = fresh.candles[fresh.candles.length - 1]?.close;
        if (lastClose && lastClose > 0) livePricesRef.current[bestInst.symbol] = lastClose;
        const syncedInst: MarketInstrument =
          lastClose && lastClose > 0 ? { ...bestInst, basePrice: lastClose, priceSource: 'live' } : bestInst;
        confirmedSig = analyzeMarket(
          syncedInst,
          timeframeRef.current,
          fresh.candles,
          cfg,
          bestInst.symbol === selectedSymbolRef.current,
          bestInst.symbol === selectedSymbolRef.current ? realMtfRef.current : undefined
        );
        if (bestInst.symbol === selectedSymbolRef.current) {
          setCandles(fresh.candles);
          setCandleSource(fresh.source);
          candleSourceRef.current = fresh.source;
        }
      }
    }

    setSelectedSymbol(confirmedSig.symbol);
    setSignal(confirmedSig);
    const report = await handleRequestAiAnalysis(confirmedSig);
    const aligned = confirmedSig.strategies.filter((s) => s.signal === confirmedSig.direction).length;
    const engineCount = report?.consensus?.activeEngines ?? 0;
    const llmCount = report?.consensus?.liveLlmCount ?? 0;
    const quantCount = report?.consensus?.quantCount ?? 6;
    const aiDir = report?.consensus?.direction ?? 'NEUTRAL';
    const dec = bestInst?.decimals ?? (confirmedSig.entry < 10 ? 5 : 2);

    const summary =
      confirmedSig.direction === 'BUY' || confirmedSig.direction === 'SELL'
        ? `Best setup across ${scanned.length} live markets is ${confirmedSig.direction} ${confirmedSig.symbol} (${confirmedSig.timeframe}) at ${confirmedSig.confidence}% confidence (${aligned}/${confirmedSig.strategies.length} strategies aligned). Entry ${confirmedSig.entry.toFixed(dec)}, SL ${confirmedSig.stopLoss.toFixed(dec)}, TP1 ${confirmedSig.tp1.toFixed(dec)}, TP2 ${confirmedSig.tp2.toFixed(dec)}, TP3 ${confirmedSig.tp3.toFixed(dec)}. ${engineCount} engines scored it (${llmCount} live LLM + ${quantCount} quant) with consensus ${aiDir} and verdict ${report?.verdict ?? 'Unavailable'}.`
        : `Across ${scanned.length} live markets, the top reading is ${confirmedSig.symbol} at ${confirmedSig.confidence}% (${confirmedSig.direction}). No strong directional edge yet — I recommend waiting.`;

    return { summary, signal: confirmedSig, report };
  }, [fetchLiveCandles, isSymbolNewsBlocked, runMarketWideScan]);

  // Jessica AI guarded direct MT5 trade executor: runs full multi-engine analysis first, enforces all safety guards,
  // and submits a real MT5 order only when MT5 Bridge is connected and Algo Trading is ON.
  const handleJessicaExecuteBestMt5 = useCallback(async (): Promise<string> => {
    const cfg = riskRef.current;
    if (!dailyLossOverrideRef.current && (killSwitchLockedRef.current || quickSessionLossHitRef.current)) {
      return 'Blocked: daily or session loss protection limit is active. I will not open any trade while capital protection is locked.';
    }
    if (!dailyLossOverrideRef.current && quickConsecutiveLossHitRef.current) {
      return 'Blocked: max consecutive losses reached. Review your setups before resuming trading.';
    }
    if (mt5StatusRef.current?.status !== 'connected' || !mt5StatusRef.current.trade_allowed) {
      return 'MT5 Bridge is not connected with Algo Trading enabled yet. Open Settings to connect your local Windows MT5 Bridge so I can send real broker orders.';
    }

    const analysis = await handleJessicaAnalyzeAll();
    const best = analysis.signal;
    const report = analysis.report;
    if (!best || (best.direction !== 'BUY' && best.direction !== 'SELL')) {
      return `${analysis.summary} No trade was sent to MT5.`;
    }

    const recoveryActive = consecutiveLossesRef.current > 0;
    const minConf = recoveryActive
      ? Math.min(95, (cfg.minAutoConfidence ?? 80) + 5)
      : Math.max(55, cfg.minAutoConfidence ?? 80);

    if (best.confidence < minConf) {
      return `Trade skipped for safety: ${best.direction} ${best.symbol} scored ${best.confidence}%, below your ${minConf}% minimum${recoveryActive ? ' (recovery filter active)' : ''}.`;
    }
    if (isSymbolNewsBlocked(best.symbol)) {
      return `Trade skipped for safety: ${best.symbol} is inside a high-impact news blackout window.`;
    }
    if (!report) {
      return `Trade skipped for safety: AI ensemble verification did not return a report for ${best.symbol}.`;
    }
    const aiDir = report.consensus?.direction;
    const aiOpposes = (best.direction === 'BUY' && aiDir === 'SELL') || (best.direction === 'SELL' && aiDir === 'BUY');
    if (report.verdict === 'Stand Aside' || aiOpposes) {
      return `Trade skipped for safety: AI ensemble advised ${aiOpposes ? aiDir : 'Stand Aside'} on ${best.symbol}, conflicting with the ${best.direction} technical signal.`;
    }

    const prevAuto = mt5AutoTradeRef.current;
    mt5AutoTradeRef.current = true;
    const opened = openTradeFromSignal(best, best.direction, 'AUTO');
    mt5AutoTradeRef.current = prevAuto;

    if (!opened) {
      return `Trade on ${best.symbol} was blocked by your risk, spread, duplicate, or max-open-trades guard. No MT5 order was sent.`;
    }

    return `Verified and dispatched ${best.direction} ${best.symbol} (${best.confidence}%, ${report.consensus?.activeEngines ?? 0} engines) to MT5 with SL and TP1–TP3${recoveryActive ? ' using 50% recovery sizing' : ''}. Watch the confirmation toast for your broker ticket number.`;
  }, [handleJessicaAnalyzeAll, isSymbolNewsBlocked, openTradeFromSignal]);

  const twelveEngineSummary = (() => {
    const lastBar = candles.length > 0 ? candles[candles.length - 1] : null;
    const htf4h = realMtfReadings.find((r) => r.timeframe === '4H');
    const htf1d = realMtfReadings.find((r) => r.timeframe === '1D');
    const res = runTwelveEngineProcessor({
      asset: selectedInstrument.symbol,
      timeframe,
      timestamp: lastBar && Number.isFinite(lastBar.time) ? new Date(lastBar.time).toISOString() : null,
      current_price: lastBar?.close ?? null,
      atr_14: computeAtr14(candles),
      spread: selectedInstrument.typicalSpreadPips * selectedInstrument.pipSize,
      htf_trend: htf4h?.bias ?? htf1d?.bias ?? null,
      candles,
      mtfReadings: realMtfReadings,
      economicEvents,
      decimals: selectedInstrument.decimals,
    });
    if (isTwelveEngineAbort(res)) {
      return { status: res.status, missing_fields: res.missing_fields };
    }
    const failed = Object.entries(res.twelve_engine_report)
      .filter(([, v]) => v.startsWith('FAIL'))
      .map(([k]) => k);
    return {
      action: res.signal_header.action,
      engines_passed: res.signal_header.engines_passed,
      confidence_score: res.signal_header.confidence_score,
      trade_mode_allowed: res.signal_header.trade_mode_allowed,
      stop_loss: res.clear_levels.stop_loss,
      tp1: res.clear_levels.tp1,
      tp2: res.clear_levels.tp2,
      tp3: res.clear_levels.tp3,
      news_alert: res.news_alert,
      failed_engines: failed,
    };
  })();

  const jessicaTelemetry = {
    activeTab,
    openPositionsCount: openPositions.length,
    openPositionsSummary: openPositions.slice(0, 6).map((p) => `${p.direction} ${p.symbol} ${p.lots} lots PnL=$${p.pnlUsd.toFixed(2)}`),
    savedStrategiesCount: savedStrategies.length,
    webhookConfigured: Boolean(webhookUrl.trim()),
    serverCapabilities: serverCaps,
    quantEnginesCount: 10,
    mt5Connected: mt5Status?.status === 'connected',
    mt5TradeAllowed: Boolean(mt5Status?.trade_allowed),
    mt5Broker: mt5Status?.broker ?? null,
    mt5Balance: mt5Status?.balance ?? null,
    mt5AutoTradeEnabled,
    quickRunEnabled,
    quickProfitMode: riskSettings.quickProfitMode,
    accountBalance: riskSettings.accountBalance,
    floatingPnl: Number(floatingPnl.toFixed(2)),
    drawdownPct: Number(drawdownPct.toFixed(2)),
    symbol: selectedInstrument.symbol,
    timeframe,
    candleSource,
    price: candles[candles.length - 1]?.close ?? selectedInstrument.basePrice,
    signalDirection: signal?.direction ?? 'NEUTRAL',
    confidence: signal?.confidence ?? 0,
    minConfidence: riskSettings.minAutoConfidence,
    entry: signal?.entry,
    stopLoss: signal?.stopLoss,
    tp1: signal?.tp1,
    tp2: signal?.tp2,
    tp3: signal?.tp3,
    rrTp2: signal?.riskRewardTp2,
    spreadPips: signal?.spreadPips,
    h1EntrySignal: h1Signal
      ? {
          direction: h1Signal.direction,
          confidence: h1Signal.confidence,
          entry: h1Signal.entry,
          stopLoss: h1Signal.stopLoss,
          tp1: h1Signal.tp1,
          tp2: h1Signal.tp2,
        }
      : null,
    twelveEngineSummary,
    marketRegime: aiReport?.marketRegime ?? null,
    activeStrategy: activeStrategy?.name ?? '12-Strategy Confluence Engine',
    newsBlocked: isSymbolNewsBlocked(selectedInstrument.symbol),
    dailyKillSwitchHit: killSwitchLocked,
    dailyLossPct: Number(dailyLossPct.toFixed(2)),
    dailyLossLimitPct: riskSettings.dailyLossLimitPct,
    consecutiveLosses: todayConsecutiveLosses,
    allStrategies: signal?.strategies.map((s) => `${s.name}:${s.signal}(${s.score}%)`) ?? [],
    mtfBias: (signal?.mtf ?? realMtfReadings).map((m) => `${m.timeframe}:${m.bias}(${m.strength}%)`),
    topScannerSetups: scannerResults.slice(0, 5).map((s) => `${s.symbol} ${s.direction} ${s.confidence}% RR1:${s.riskRewardTp2}`),
    aiEnsembleConsensus: aiReport?.consensus
      ? {
          verdict: aiReport.verdict,
          direction: aiReport.consensus.direction,
          scorePct: aiReport.consensus.scorePct,
          activeEngines: aiReport.consensus.activeEngines,
          liveLlmCount: aiReport.consensus.liveLlmCount,
          quantCount: aiReport.consensus.quantCount,
        }
      : null,
    upcomingHighImpactNews: economicEvents
      .filter((e) => e.impact === 'High' && typeof e.minutesFromNow === 'number' && e.minutesFromNow >= -15)
      .sort((a, b) => a.minutesFromNow - b.minutesFromNow)
      .slice(0, 4)
      .map((e) => `${e.currency} ${e.title} (${e.timeLabel})`),
    recentActualReleases: economicEvents
      .filter((e) => Boolean(e.actual) && e.impact !== 'Low')
      .slice(-4)
      .map((e) => `${e.currency} ${e.title}: Actual ${e.actual} vs Fcst ${e.forecast}`),
  };

  const currentTfMeta = TIMEFRAMES.find((t) => t.id === timeframe) ?? TIMEFRAMES[5];
  const liveSpotPrice = candles[candles.length - 1]?.close ?? selectedInstrument.basePrice;

  if (!authReady) {
    return (
      <AccessGate
        mode="loading"
        onSignIn={handleCloudAuthClick}
        onSignOut={handleCloudAuthClick}
        onRecheck={handleRecheckApproval}
      />
    );
  }

  if (!cloudUser) {
    return (
      <AccessGate
        mode="signed_out"
        onSignIn={handleCloudAuthClick}
        onSignOut={handleCloudAuthClick}
        onRecheck={handleRecheckApproval}
      />
    );
  }

  if (!isAdmin && userStatus !== 'approved') {
    return (
      <AccessGate
        mode={userStatus ?? 'pending'}
        userEmail={cloudUser.email}
        onSignIn={handleCloudAuthClick}
        onSignOut={handleCloudAuthClick}
        onRecheck={handleRecheckApproval}
        checking={checkingStatus}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-60 lg:shrink-0 border-r border-slate-800 bg-[#0D1320]">
        <div className="h-14 px-5 flex flex-col justify-center border-b border-slate-800">
          <span className="font-display text-base font-bold tracking-tight text-slate-100 whitespace-nowrap leading-tight">
            AegisQuant Trader
          </span>
          <span className="text-[10px] font-medium tracking-wider text-sky-400 whitespace-nowrap leading-tight">
            designed by MINGO WALKER
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-blue-600/15 text-blue-300'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/60'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
                {item.id === 'positions' && openPositions.length > 0 && (
                  <span className="ml-auto font-mono tabular-nums text-[11px] text-emerald-400">
                    {openPositions.length}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Quiet account summary at bottom of sidebar */}
        <div className="p-4 border-t border-slate-800 text-xs space-y-2">
          <div className="flex items-center justify-between text-slate-400">
            <span>Floating P&amp;L</span>
            <span className={`font-mono tabular-nums font-semibold ${floatingPnl >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
              {floatingPnl >= 0 ? '+' : ''}${floatingPnl.toFixed(2)}
            </span>
          </div>
          <div className="flex items-center justify-between text-slate-400">
            <span>Risk / Trade</span>
            <span className="font-mono tabular-nums text-slate-200">
              {riskSettings.riskPerTradePct.toFixed(2)}% max
            </span>
          </div>
          <div className="pt-2 border-t border-slate-800/80 text-[11px] text-slate-400">
            AI Analysis Mode
            {liveQuotesCount > 0 ? ` · ${liveQuotesCount} live` : ''}
            {quotesLastSync ? ` (${quotesLastSync})` : ''}
          </div>
          <div className="pt-2 border-t border-slate-800/80 space-y-1.5 text-[11px]">
            <div className="text-slate-500 font-medium">Live Support</div>
            <a
              href="https://wa.me/27735711597"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 text-emerald-400 hover:text-emerald-300"
            >
              <MessageCircle className="w-3 h-3 shrink-0" />
              <span>+27735711597</span>
            </a>
            <a
              href="mailto:Mingokhoza@gmail.com"
              className="flex items-center gap-1.5 text-slate-400 hover:text-slate-200 truncate"
            >
              <Mail className="w-3 h-3 shrink-0" />
              <span className="truncate">Mingokhoza@gmail.com</span>
            </a>
          </div>
          <div className="pt-2 border-t border-slate-800/80 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            designed by <span className="text-sky-400">MINGO WALKER</span>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col pb-16 lg:pb-0">
        {/* Clean Single-Row Top Header */}
        <header className="sticky top-0 z-30 h-14 px-4 lg:px-6 border-b border-slate-800 bg-[#0D1320]/95 backdrop-blur flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="lg:hidden flex flex-col leading-tight shrink-0">
              <span className="font-display text-sm font-bold text-slate-100 whitespace-nowrap">
                AegisQuant
              </span>
              <span className="text-[9px] font-medium tracking-wide text-sky-400 whitespace-nowrap">
                designed by MINGO WALKER
              </span>
            </div>
            <span className="hidden lg:inline text-sm font-medium text-slate-400 whitespace-nowrap">
              {navItems.find((n) => n.id === activeTab)?.label}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setShowAlertsDrawer(true)}
              title="Signal Notifications & Alert History"
              aria-label="Signal Notifications"
              className="relative inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-700 bg-[#111827] hover:bg-slate-800 text-slate-200 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
            >
              <Bell
                className={`w-3.5 h-3.5 ${
                  unreadAlertsCount > 0
                    ? 'text-emerald-400'
                    : notifSettings.enabled
                      ? 'text-sky-400'
                      : 'text-slate-400'
                }`}
              />
              <span className="hidden md:inline">Alerts</span>
              {unreadAlertsCount > 0 && (
                <span className="ml-0.5 min-w-[16px] h-4 px-1 inline-flex items-center justify-center rounded-full bg-emerald-500 text-[#0B0F17] text-[10px] font-bold font-mono">
                  {unreadAlertsCount > 9 ? '9+' : unreadAlertsCount}
                </span>
              )}
            </button>

            <button
              onClick={() => setShowEmergencyModal(true)}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-600/90 hover:bg-rose-500 text-white transition-colors whitespace-nowrap shrink-0"
            >
              <AlertOctagon className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Stop All</span>
            </button>

            <div className="relative">
              <button
                onClick={() => setShowHeaderMenu((prev) => !prev)}
                title="More options (Auto-Analyze, Settings, Cloud, Admin Users)"
                aria-label="More options"
                aria-expanded={showHeaderMenu}
                className="inline-flex items-center justify-center p-1.5 rounded-lg border border-slate-700 bg-[#111827] hover:bg-slate-800 text-slate-200 transition-colors shrink-0"
              >
                <MoreVertical className="w-4 h-4" />
              </button>

              {showHeaderMenu && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setShowHeaderMenu(false)}
                  />
                  <div className="absolute right-0 mt-2 w-60 z-50 rounded-xl border border-slate-700 bg-[#111827] shadow-2xl py-1.5 text-xs">
                    <button
                      onClick={() => {
                        setShowHeaderMenu(false);
                        handleToggleAutoAnalyze();
                      }}
                      className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left hover:bg-slate-800 transition-colors border-b border-slate-800 mb-1 pb-2.5"
                    >
                      {autoAnalyzeEnabled ? (
                        <Pause className="w-4 h-4 text-amber-400 shrink-0" />
                      ) : (
                        <Play className="w-4 h-4 text-emerald-400 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className={`font-semibold ${autoAnalyzeEnabled ? 'text-amber-300' : 'text-emerald-300'}`}>
                          {autoAnalyzeEnabled ? `Pause Auto-Analyze (${autoAnalyzeCountdown}s)` : 'Start Auto-Analyze'}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {autoAnalyzeEnabled ? 'Live scanning active' : 'Tap to scan markets continuously'}
                        </div>
                      </div>
                    </button>

                    <button
                      onClick={() => {
                        setShowHeaderMenu(false);
                        setShowSettingsModal(true);
                      }}
                      className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-slate-200 hover:bg-slate-800 transition-colors"
                    >
                      <Settings className="w-4 h-4 text-slate-300 shrink-0" />
                      <span>Settings</span>
                    </button>

                    <button
                      onClick={() => {
                        setShowHeaderMenu(false);
                        void handleCloudAuthClick();
                      }}
                      className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-slate-200 hover:bg-slate-800 transition-colors"
                    >
                      {cloudUser ? (
                        <LogOut className="w-4 h-4 text-emerald-400 shrink-0" />
                      ) : (
                        <LogIn className="w-4 h-4 text-sky-400 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="font-medium">
                          {cloudUser ? 'Cloud On (Sign Out)' : 'Sign In with Google'}
                        </div>
                        {cloudUser?.email && (
                          <div className="text-[10px] text-slate-400 truncate">
                            {cloudUser.email}
                          </div>
                        )}
                      </div>
                    </button>

                    {isAdmin && (
                      <button
                        onClick={() => {
                          setShowHeaderMenu(false);
                          setActiveTab('admin');
                        }}
                        className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-blue-300 hover:bg-slate-800 transition-colors border-t border-slate-800 mt-1 pt-2.5"
                      >
                        <Users className="w-4 h-4 text-blue-400 shrink-0" />
                        <span>Admin Users</span>
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        {/* Active Protection Alert Strip */}
        {(dailyLimitHit || drawdownLimitHit || quickSessionLossHit || quickConsecutiveLossHit) && (
          <div
            className={`px-4 lg:px-6 py-2.5 border-b text-xs flex flex-wrap items-center justify-between gap-2.5 ${
              dailyLossOverride
                ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
            }`}
          >
            <span>
              {dailyLossOverride ? (
                <>
                  <span className="font-semibold text-amber-300">Force Unlock Active:</span>{' '}
                  Trading past your loss limit (${todayLossUsd.toFixed(2)} today). Stop Loss, news, and market-hours rules remain active.
                </>
              ) : (
                <>
                  <span className="font-semibold">Account Protection Triggered:</span>{' '}
                  {dailyLimitHit
                    ? `Daily loss limit (${riskSettings.dailyLossLimitPct}%) reached.`
                    : drawdownLimitHit
                      ? `Drawdown limit (${riskSettings.maxDrawdownPct}%) reached.`
                      : quickSessionLossHit
                        ? `Quick Profit session loss cap (-$${(riskSettings.quickMaxSessionLossUsd ?? 75).toFixed(0)}) reached.`
                        : `Loss streak guard (${riskSettings.quickMaxConsecutiveLosses ?? 3} consecutive losses) reached.`}{' '}
                  New trades are locked until you force unlock or review limits.
                </>
              )}
            </span>
            <div className="flex items-center gap-2.5 shrink-0">
              {dailyLossOverride ? (
                <button
                  onClick={() => {
                    setDailyLossOverride(false);
                    addToast('Daily loss guard re-locked', 'New trades are blocked until the loss limit resets or you force unlock again.', 'info');
                  }}
                  className="px-3 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100 text-[11px] font-semibold whitespace-nowrap"
                >
                  Re-Lock Guard
                </button>
              ) : (
                <button
                  onClick={() => setShowForceUnlockModal(true)}
                  className="px-3 py-1 rounded-md bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-semibold whitespace-nowrap"
                >
                  Force Unlock Trades
                </button>
              )}
              <button
                onClick={() => setActiveTab('risk')}
                className="underline font-medium whitespace-nowrap"
              >
                Review Risk Guards
              </button>
            </div>
          </div>
        )}

        {/* Routed Workspace Body */}
        <main className="flex-1 p-4 lg:p-6 max-w-[1600px] w-full mx-auto space-y-5">
          {activeTab === 'terminal' && !serverCaps.twelveDataConfigured && candleSource === 'unavailable' && candles.length === 0 && (
            <div className="rounded-xl border border-slate-700 bg-slate-900/70 px-4 py-2.5 text-xs text-slate-300 flex flex-wrap items-center justify-between gap-2">
              <span>
                Connecting to real live market OHLC feeds for <strong>{selectedInstrument.symbol}</strong> (Twelve Data / Yahoo Finance / Binance). No synthetic candles are generated.
              </span>
              <button
                onClick={() => setShowSettingsModal(true)}
                className="underline font-semibold whitespace-nowrap text-sky-300 hover:text-sky-200"
              >
                Check Feed Status
              </button>
            </div>
          )}

          {activeTab === 'terminal' && (
            <>
              {/* Workspace Toolbar */}
              <div className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-[#111827] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  {/* Market Selector */}
                  <div className="flex flex-wrap items-center gap-2.5">
                    <label className="inline-flex items-center gap-2 rounded-lg border border-blue-500/40 bg-blue-600/10 px-2.5 py-1">
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-blue-300 whitespace-nowrap">
                        Analyze
                      </span>
                      <select
                        aria-label="Select trading symbol to analyze"
                        value={selectedSymbol}
                        onChange={(e) => setSelectedSymbol(e.target.value)}
                        className="rounded-md border border-slate-700 bg-[#0D1320] px-2.5 py-1 text-xs font-semibold text-slate-100 focus:outline-none focus:border-blue-500"
                      >
                        {MARKET_CATEGORIES.filter((c) => c !== 'All').map((cat) => (
                          <optgroup key={cat} label={cat}>
                            {instruments
                              .filter((m) => m.category === cat)
                              .map((m) => (
                                <option key={m.symbol} value={m.symbol}>
                                  {m.symbol} — {m.name}
                                </option>
                              ))}
                          </optgroup>
                        ))}
                      </select>
                    </label>

                    <label className="inline-flex items-center gap-2 rounded-lg border border-sky-500/40 bg-sky-600/10 px-2.5 py-1">
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-sky-300 whitespace-nowrap">
                        Timeframe
                      </span>
                      <select
                        aria-label="Select analysis timeframe"
                        value={timeframe}
                        onChange={(e) => setTimeframe(e.target.value as Timeframe)}
                        className="rounded-md border border-slate-700 bg-[#0D1320] px-2 py-1 text-xs font-mono font-semibold text-slate-100 focus:outline-none focus:border-sky-500"
                      >
                        {TIMEFRAMES.map((tf) => (
                          <option key={tf.id} value={tf.id}>
                            {tf.label} — {tf.purpose}
                          </option>
                        ))}
                      </select>
                    </label>

                    <div className="font-mono tabular-nums text-lg font-semibold text-slate-100">
                      {liveSpotPrice.toFixed(selectedInstrument.decimals)}
                    </div>
                    <span className="text-[11px] text-slate-400">
                      {selectedInstrument.category} ·{' '}
                      {selectedInstrument.priceSource === 'live' ? 'Live spot anchor' : 'Reference feed'}
                    </span>
                    {(() => {
                      const session = getMarketSessionStatus(selectedInstrument.category);
                      if (session.open) {
                        return (
                          <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                            {session.label}
                          </span>
                        );
                      }
                      return (
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium bg-amber-500/10 text-amber-300 border border-amber-500/30">
                            {session.label}{session.reopensLabel ? ` · Opens ${session.reopensLabel}` : ''}
                          </span>
                          <button
                            onClick={() => setSelectedSymbol('BTC/USD')}
                            className="text-[11px] font-medium text-sky-400 hover:underline whitespace-nowrap"
                          >
                            Switch to BTC/USD (24/7)
                          </button>
                        </div>
                      );
                    })()}
                  </div>

                  {/* Primary Analyze Chart CTA + Auto-Analyze Controls */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() => {
                        void handleAnalyzeFromChart();
                      }}
                      disabled={aiLoading}
                      title="Refresh live candles for this symbol and timeframe, run all 12 technical strategies, and generate AI analysis"
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#26a69a] hover:bg-[#2bbbad] disabled:opacity-60 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                    >
                      {aiLoading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" />
                      )}
                      {aiLoading ? 'Analyzing Chart...' : 'Analyze Chart'}
                    </button>

                    <button
                      onClick={handleToggleAutoAnalyze}
                      title="Continuously analyze live candles, AI & math engines, and scanner signals without opening trades automatically"
                      className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                        autoAnalyzeEnabled
                          ? 'bg-amber-600 hover:bg-amber-500 text-white'
                          : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                      }`}
                    >
                      {autoAnalyzeEnabled ? (
                        <Pause className="w-3.5 h-3.5" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" />
                      )}
                      {autoAnalyzeEnabled
                        ? `Stop Auto-Analyze (${autoAnalyzeCountdown}s)`
                        : 'Run Auto-Analyze'}
                    </button>

                    <button
                      onClick={handleToggleRunQuick}
                      title="Start Quick Money mode: scans live markets with all 12 strategies, confirms the best signal across all live AI & quant engines, and auto-opens with SL/TP1-TP3 (sends real MT5 orders when connected & Algo Trading is ON)"
                      className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                        quickRunEnabled
                          ? 'bg-rose-600 hover:bg-rose-500 text-white'
                          : mt5Status?.status === 'connected' && mt5Status.trade_allowed
                            ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                            : 'bg-violet-600 hover:bg-violet-500 text-white'
                      }`}
                    >
                      {quickRunBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : quickRunEnabled ? (
                        <Pause className="w-3.5 h-3.5" />
                      ) : (
                        <Zap className="w-3.5 h-3.5" />
                      )}
                      {quickRunEnabled
                        ? quickRunBusy
                          ? 'Scanning Best Signal...'
                          : `Stop Quick (${quickRunCountdown}s)`
                        : mt5Status?.status === 'connected' && mt5Status.trade_allowed
                          ? 'Run Quick (MT5 Live)'
                          : 'Run Quick (Paper)'}
                    </button>

                    <select
                      value={autoAnalyzeIntervalSec}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (v === 30 || v === 60 || v === 120 || v === 300) {
                          setAutoAnalyzeIntervalSec(v);
                        }
                      }}
                      aria-label="Auto-Analyze Interval"
                      className="rounded-lg border border-slate-700 bg-[#0D1320] px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
                    >
                      <option value={30}>Every 30s</option>
                      <option value={60}>Every 60s</option>
                      <option value={120}>Every 2m</option>
                      <option value={300}>Every 5m</option>
                    </select>

                    {lastAutoAnalyzeAt && (
                      <span className="text-[11px] text-slate-400 font-mono whitespace-nowrap">
                        Last: {lastAutoAnalyzeAt}
                      </span>
                    )}

                    <button
                      onClick={handleRunFullAnalysis}
                      title="Analyze Forex, Gold, Indices, Crypto & Stocks with all 12 strategies and indicators"
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                    >
                      <ScanSearch className="w-3.5 h-3.5" />
                      Run Full Analysis
                    </button>

                    <button
                      onClick={() => setActiveTab('news')}
                      title="Open all live upcoming and released economic news events with per-event BUY/SELL analysis"
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 hover:bg-sky-500/20 text-sky-200 text-xs font-semibold transition-colors whitespace-nowrap"
                    >
                      <CalendarClock className="w-3.5 h-3.5" />
                      See All News{economicEvents.length > 0 ? ` (${economicEvents.length})` : ''}
                    </button>

                    <button
                      onClick={handleAnalyzeNews}
                      disabled={newsLoading}
                      title="Analyze high-impact economic news (CPI, NFP, FOMC, PPI, Central Bank Rates) and get risk guidance"
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 disabled:opacity-60 text-amber-200 text-xs font-semibold transition-colors whitespace-nowrap"
                    >
                      {newsLoading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" />
                      )}
                      {newsLoading ? 'Analyzing News...' : 'Analyze News'}
                    </button>
                  </div>
                </div>

                {(quickRunEnabled || lastQuickRunStatus) && (
                  <div
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-[11px] ${
                      mt5Status?.status === 'connected' && mt5Status.trade_allowed && mt5AutoTradeEnabled
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                        : 'border-violet-500/35 bg-violet-500/10 text-violet-200'
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <Zap className="w-3.5 h-3.5 shrink-0" />
                      <span className="font-semibold whitespace-nowrap">
                        {mt5Status?.status === 'connected' && mt5Status.trade_allowed && mt5AutoTradeEnabled
                          ? 'Quick Money · MT5 Live'
                          : 'Quick Money · Paper Mode'}
                      </span>
                      <span className="text-slate-300 truncate">{lastQuickRunStatus}</span>
                      {todayConsecutiveLosses > 0 && (
                        <span className="rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200 whitespace-nowrap">
                          Recovery: 50% size · +5% min conf
                        </span>
                      )}
                    </div>
                    {mt5Status?.status !== 'connected' && (
                      <button
                        onClick={() => setShowSettingsModal(true)}
                        className="rounded-md border border-slate-600 bg-[#0D1320] px-2.5 py-1 text-[11px] font-semibold text-sky-300 hover:border-sky-400 hover:text-white whitespace-nowrap shrink-0"
                      >
                        Connect MT5
                      </button>
                    )}
                  </div>
                )}

                {/* Quick Market Switcher Buttons */}
                <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-800/80">
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 mr-1 whitespace-nowrap">
                    Quick Pick:
                  </span>
                  {['BTC/USD', 'ETH/USD', 'SOL/USD', 'XAU/USD', 'EUR/USD', 'GBP/USD', 'NAS100', 'NVDA']
                    .filter((sym) => instruments.some((m) => m.symbol === sym))
                    .map((sym) => (
                      <button
                        key={sym}
                        onClick={() => setSelectedSymbol(sym)}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-mono font-semibold transition-colors whitespace-nowrap shrink-0 ${
                          selectedSymbol === sym
                            ? 'bg-emerald-600 text-white'
                            : 'bg-[#0D1320] border border-slate-800 text-slate-300 hover:text-white hover:border-slate-600'
                        }`}
                      >
                        {sym}
                      </button>
                    ))}
                </div>

                {/* 11-Timeframe Selector Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
                  <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 mr-1 whitespace-nowrap shrink-0">
                      TF:
                    </span>
                    {TIMEFRAMES.map((tf) => (
                      <button
                        key={tf.id}
                        onClick={() => setTimeframe(tf.id)}
                        title={`${tf.purpose} (${tf.dataAvailability})`}
                        className={`px-2.5 py-1 rounded-md text-xs font-mono font-medium transition-colors whitespace-nowrap shrink-0 ${
                          timeframe === tf.id
                            ? 'bg-blue-600 text-white'
                            : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800'
                        }`}
                      >
                        {tf.label}
                      </button>
                    ))}
                  </div>
                  <span className="text-[11px] text-slate-500 whitespace-nowrap">
                    {currentTfMeta.purpose} · {currentTfMeta.dataAvailability}
                  </span>
                </div>
              </div>

              {/* Inline News Briefing Strip (shown right after pressing Analyze News on Terminal) */}
              {newsBriefing && (
                <div className="rounded-xl border border-amber-500/30 bg-[#111827] px-4 py-3 flex flex-wrap items-start justify-between gap-3 text-xs">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`font-semibold ${
                          newsBriefing.riskRegime === 'Elevated Volatility'
                            ? 'text-rose-400'
                            : newsBriefing.riskRegime === 'Moderate Event Risk'
                              ? 'text-amber-400'
                              : 'text-emerald-400'
                        }`}
                      >
                        {newsBriefing.riskRegime}
                      </span>
                      <span className="text-slate-600">·</span>
                      <span className="font-semibold text-slate-100">{newsBriefing.headline}</span>
                    </div>
                    <p className="text-slate-300 leading-relaxed">{newsBriefing.recommendedAction}</p>
                    <div className="text-[11px] text-slate-400">
                      Affected: <span className="text-slate-200">{newsBriefing.affectedMarkets.join(' · ')}</span>
                      {newsBriefing.cautionWindows.length > 0 && (
                        <>
                          {' '}· Caution:{' '}
                          <span className="text-amber-300">{newsBriefing.cautionWindows.join(' · ')}</span>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => setActiveTab('news')}
                      className="text-[11px] text-sky-400 hover:underline whitespace-nowrap"
                    >
                      Full Calendar
                    </button>
                    <button
                      onClick={() => setNewsBriefing(null)}
                      aria-label="Dismiss news briefing"
                      className="text-slate-500 hover:text-slate-300"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {/* Main 2-Column Trading Grid: Chart + Signal Card */}
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
                <div className="xl:col-span-8 space-y-5 min-w-0">
                  <TradingChart
                    instrument={selectedInstrument}
                    timeframe={timeframe}
                    candles={candles}
                    signal={signal}
                    openPosition={activePositionOnSymbol}
                    candleSource={candleSource}
                    onAnalyzeChart={handleAnalyzeFromChart}
                    analyzingChart={aiLoading}
                    instruments={instruments}
                    onSelectSymbol={setSelectedSymbol}
                    onSelectTimeframe={setTimeframe}
                  />

                  {/* Multi-Timeframe Confluence Matrix */}
                  {signal && signal.mtf.length > 0 && (
                    <div className="rounded-xl border border-slate-800 bg-[#111827] p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                        <h3 className="text-xs font-semibold text-slate-200">
                          Multi-Timeframe Analysis Matrix (1s – 1W)
                        </h3>
                        <span className="text-[11px] text-slate-500">
                          Real OHLC trend reads from live market feeds (1m–1W)
                        </span>
                      </div>
                      <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-11 gap-2">
                        {signal.mtf.map((row) => (
                          <button
                            key={row.timeframe}
                            onClick={() => setTimeframe(row.timeframe)}
                            title={row.summary}
                            className={`rounded-lg border px-2 py-2 text-center transition-colors ${
                              row.timeframe === timeframe
                                ? 'border-blue-500/60 bg-blue-600/10'
                                : 'border-slate-800 bg-[#0D1320] hover:border-slate-700'
                            }`}
                          >
                            <div className="font-mono text-[11px] font-semibold text-slate-200">{row.timeframe}</div>
                            <div
                              className={`mt-0.5 text-[10px] font-semibold ${
                                row.bias === 'BUY'
                                  ? 'text-emerald-400'
                                  : row.bias === 'SELL'
                                    ? 'text-rose-400'
                                    : 'text-slate-400'
                              }`}
                            >
                              {row.bias}
                            </div>
                            <div className="font-mono tabular-nums text-[10px] text-slate-500">{row.strength}%</div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* 12-Strategy Confluence Grid */}
                  {signal && (
                    <div className="rounded-xl border border-slate-800 bg-[#111827] p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                        <div className="flex items-center gap-2">
                          <h3 className="text-xs font-semibold text-slate-200">
                            12-Strategy Technical Engines
                          </h3>
                          <span className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/25">
                            <CheckCircle2 className="w-3 h-3" />
                            {signal.strategies.length}/12 Complete
                          </span>
                        </div>
                        <span className="text-[11px] text-slate-400 tabular-nums">
                          {signal.strategies.filter((s) => s.signal === signal.direction).length}/12 aligned {signal.direction}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                        {signal.strategies.map((st) => (
                          <div
                            key={st.id}
                            className="rounded-lg border border-slate-800/90 bg-[#0D1320] p-3 flex flex-col justify-between gap-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-200 min-w-0">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                <span className="truncate">{st.name}</span>
                              </span>
                              <span
                                className={`font-mono text-[11px] font-semibold shrink-0 ${
                                  st.signal === 'BUY'
                                    ? 'text-emerald-400'
                                    : st.signal === 'SELL'
                                      ? 'text-rose-400'
                                      : 'text-slate-400'
                                }`}
                              >
                                {st.signal} · {st.score}%
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-400 leading-snug">{st.detail}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Right Signal Panel */}
                <div id="signal-analysis-card" className="xl:col-span-4 min-w-0 scroll-mt-4 space-y-4">
                  <SignalCard
                    signal={signal}
                    instrument={selectedInstrument}
                    aiReport={aiReport}
                    aiLoading={aiLoading}
                    aiError={aiError}
                    onRequestAiAnalysis={() => {
                      void handleRequestAiAnalysis();
                    }}
                    onExecuteManual={(side) => {
                      if (signal) openTradeFromSignal(signal, side, 'MANUAL');
                    }}
                    activePosition={activePositionOnSymbol}
                    onClosePosition={(id) => closePosition(id, 'Manual Close')}
                    onMoveToBreakEven={moveToBreakEven}
                    canExecuteManual={true}
                    newsBlocked={isSymbolNewsBlocked(selectedInstrument.symbol)}
                    killSwitchLocked={killSwitchLocked}
                    minConfidence={riskSettings.minAutoConfidence}
                    duplicateBlocked={
                      riskSettings.preventDuplicateTrades &&
                      openPositions.some((p) => p.symbol === selectedInstrument.symbol)
                    }
                    marketClosed={!getMarketSessionStatus(selectedInstrument.category).open}
                    marketClosedLabel={(() => {
                      const s = getMarketSessionStatus(selectedInstrument.category);
                      return s.reopensLabel ? `${s.label} · Opens ${s.reopensLabel}` : s.label;
                    })()}
                    onCopyOrder={(side, entry, sl, tp1, tp2, tp3, lots) => {
                      void handleCopyMt5Order(side, entry, sl, tp1, tp2, tp3, lots);
                    }}
                    onSendWebhook={(side, entry, sl, tp1, tp2, tp3, lots) => {
                      void handleSendOrderWebhook(side, entry, sl, tp1, tp2, tp3, lots);
                    }}
                    webhookConfigured={Boolean(webhookUrl.trim())}
                    mt5Connected={mt5Status?.status === 'connected'}
                    mt5TradeAllowed={Boolean(mt5Status?.trade_allowed)}
                    mt5Sending={mt5Sending}
                    onSendToMt5={(side, sl, tp, lots) => {
                      void handleSendToMt5(side, sl, tp, lots);
                    }}
                    h1Signal={h1Signal}
                    h1Loading={h1SignalLoading}
                    onSwitchTo1h={() => setTimeframe('1H')}
                  />
                  <TwelveEngineCard
                    instrument={selectedInstrument}
                    timeframe={timeframe}
                    candles={candles}
                    mtfReadings={realMtfReadings}
                    economicEvents={economicEvents}
                  />
                </div>
              </div>

              {/* Bottom Open Positions & History Strip */}
              <TradeTable
                openPositions={openPositions}
                closedTrades={closedTrades}
                instruments={instruments}
                onClosePosition={(id) => closePosition(id, 'Manual Close')}
                onCloseByMode={closeTradesByMode}
                onMoveToBreakEven={moveToBreakEven}
                onClearHistory={() => setClosedTrades([])}
                compact
              />
            </>
          )}

          {activeTab === 'scanner' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2 className="text-xl font-display font-semibold text-slate-100">Multi-Market AI Scanner</h2>
                  <p className="mt-1 text-sm text-slate-400">
                    Scans Forex, Gold &amp; Metals, Indices, Crypto, and Stocks using all 12 confluence strategies ranked by confidence.
                  </p>
                </div>
                <button
                  onClick={() => runMarketWideScan(true)}
                  disabled={isScanningAll}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-500 text-white whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isScanningAll ? 'animate-spin' : ''}`} />
                  Scan All {instruments.length} Markets
                </button>
              </div>

              {/* Category filter tabs */}
              <div className="flex items-center gap-1 p-1 rounded-lg bg-[#111827] border border-slate-800 overflow-x-auto w-fit max-w-full">
                {MARKET_CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    onClick={() => setSelectedCategory(cat)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      selectedCategory === cat ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              <div className="rounded-xl border border-slate-800 bg-[#111827] overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-800 text-[11px] text-slate-400 bg-[#0D1320]/60">
                        <th className="py-2.5 px-4 whitespace-nowrap">Symbol / Class</th>
                        <th className="py-2.5 px-4 whitespace-nowrap">Signal</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">Confidence</th>
                        <th className="py-2.5 px-4 whitespace-nowrap">Setup Tier</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">Entry</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">Stop Loss</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">TP1 / TP2 / TP3</th>
                        <th className="py-2.5 px-4 whitespace-nowrap">Profile</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {(filteredScanner.length > 0 ? filteredScanner : []).map((row) => {
                        const inst = instruments.find((m) => m.symbol === row.symbol);
                        const dec = inst?.decimals ?? 4;
                        const tierCol =
                          row.confidence >= 85
                            ? 'text-emerald-400'
                            : row.confidence >= 70
                              ? 'text-sky-400'
                              : row.confidence >= 55
                                ? 'text-amber-400'
                                : 'text-rose-400';
                        return (
                          <tr key={row.symbol} className="hover:bg-slate-800/35 transition-colors">
                            <td className="py-2.5 px-4 whitespace-nowrap">
                              <div className="font-semibold text-slate-100">{row.symbol}</div>
                              <div className="text-[11px] text-slate-500">
                                {row.category} · {row.priceSource === 'live' ? 'Live' : 'Ref'}
                              </div>
                            </td>
                            <td className={`py-2.5 px-4 font-semibold whitespace-nowrap ${row.direction === 'BUY' ? 'text-emerald-400' : 'text-rose-400'}`}>
                              {row.direction}
                            </td>
                            <td className={`py-2.5 px-4 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${tierCol}`}>
                              {row.confidence}%
                            </td>
                            <td className={`py-2.5 px-4 whitespace-nowrap ${tierCol}`}>
                              {row.tier}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-200 whitespace-nowrap">
                              {row.entry.toFixed(dec)}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums text-rose-400 whitespace-nowrap">
                              {row.stopLoss.toFixed(dec)}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-400/90 whitespace-nowrap">
                              {row.tp1.toFixed(dec)} / {row.tp2.toFixed(dec)} / {row.tp3.toFixed(dec)}
                            </td>
                            <td className="py-2.5 px-4 text-slate-400 whitespace-nowrap">
                              {row.holdType}
                            </td>
                            <td className="py-2.5 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  onClick={() => {
                                    setSelectedSymbol(row.symbol);
                                    setActiveTab('terminal');
                                  }}
                                  className="px-2.5 py-1 rounded border border-slate-700 text-slate-200 hover:bg-slate-800 text-[11px] font-medium"
                                >
                                  Chart
                                </button>
                                {(() => {
                                  const closed = !isMarketOpen(row.category);
                                  return (
                                    <button
                                      onClick={() => openTradeFromSignal(row, row.direction === 'SELL' ? 'SELL' : 'BUY', 'MANUAL')}
                                      disabled={closed}
                                      className={`px-2.5 py-1 rounded text-[11px] font-semibold ${
                                        closed
                                          ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                                          : row.direction === 'BUY'
                                            ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                                            : 'bg-rose-600 hover:bg-rose-500 text-white'
                                      }`}
                                    >
                                      {closed ? 'Closed' : 'Trade'}
                                    </button>
                                  );
                                })()}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                      {filteredScanner.length === 0 && (
                        <tr>
                          <td colSpan={9} className="py-8 text-center text-slate-400">
                            No markets match this category ({filteredInstruments.length} available).
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'positions' && (
            <div className="space-y-5">
              <div>
                <h2 className="text-xl font-display font-semibold text-slate-100">Positions &amp; Trade History</h2>
                <p className="mt-1 text-sm text-slate-400">
                  Live management for open positions with automatic Break-Even and trailing stops, plus exportable closed trade history.
                </p>
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-xl border border-slate-800 bg-[#111827] p-4">
                  <div className="text-xs text-slate-400">Paper Equity</div>
                  <div className="mt-1 font-mono tabular-nums text-xl font-semibold text-slate-100">
                    ${currentEquity.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-[#111827] p-4">
                  <div className="text-xs text-slate-400">Account Balance</div>
                  <div className="mt-1 font-mono tabular-nums text-xl font-semibold text-slate-200">
                    ${riskSettings.accountBalance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-[#111827] p-4">
                  <div className="text-xs text-slate-400">Floating P&amp;L</div>
                  <div className={`mt-1 font-mono tabular-nums text-xl font-semibold ${floatingPnl >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {floatingPnl >= 0 ? '+' : ''}${floatingPnl.toFixed(2)}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-[#111827] p-4">
                  <div className="text-xs text-slate-400">Drawdown</div>
                  <div className={`mt-1 font-mono tabular-nums text-xl font-semibold ${drawdownPct > riskSettings.maxDrawdownPct * 0.7 ? 'text-rose-400' : 'text-slate-200'}`}>
                    {drawdownPct.toFixed(2)}%
                  </div>
                </div>
              </div>
              <TradeTable
                openPositions={openPositions}
                closedTrades={closedTrades}
                instruments={instruments}
                onClosePosition={(id) => closePosition(id, 'Manual Close')}
                onCloseByMode={closeTradesByMode}
                onMoveToBreakEven={moveToBreakEven}
                onClearHistory={() => {
                  setClosedTrades([]);
                  addToast('History cleared', undefined, 'info');
                }}
              />
            </div>
          )}

          {activeTab === 'risk' && (
            <RiskPanel
              settings={riskSettings}
              onChange={setRiskSettings}
              dailyLossPct={dailyLossPct}
              drawdownPct={drawdownPct}
              openCount={openPositions.length}
              dailyLimitHit={dailyLimitHit}
              drawdownLimitHit={drawdownLimitHit}
              onEmergencyStopAll={() => setShowEmergencyModal(true)}
              todayConsecutiveLosses={todayConsecutiveLosses}
              todayLossUsd={todayLossUsd}
            />
          )}

          {activeTab === 'news' && (
            <NewsCalendar
              events={economicEvents}
              headlines={newsHeadlines}
              headlinesSource={headlinesSource}
              trustedSources={trustedSources}
              refreshingHeadlines={refreshingHeadlines}
              onRefreshHeadlines={() => refreshHeadlines(true, true)}
              restrictionEnabled={riskSettings.newsRestrictionEnabled}
              onToggleRestriction={() =>
                setRiskSettings((prev) => ({
                  ...prev,
                  newsRestrictionEnabled: !prev.newsRestrictionEnabled,
                }))
              }
              activeBlackoutEvent={activeBlackoutEvent}
              briefing={newsBriefing}
              loading={newsLoading}
              error={newsError}
              onAnalyzeNews={handleAnalyzeNews}
              calendarSource={calendarSource}
              calendarUpdatedAt={calendarUpdatedAt}
              refreshingCalendar={refreshingCalendar}
              onRefreshCalendar={() => refreshCalendar(true)}
              onOpenSymbol={(sym) => {
                if (instruments.some((m) => m.symbol === sym)) {
                  setSelectedSymbol(sym);
                  setActiveTab('terminal');
                }
              }}
              onNewsAnalysisResult={(title, currency, analysis: NewsEventAnalysis) => {
                const execMode = analysis.risk_controls?.execution_mode;
                const cooldownMin = analysis.risk_controls?.recommended_cooldown_minutes ?? 0;
                if (analysis.status === 'WAIT_NO_DATA') {
                  addToast(
                    cooldownMin > 0
                      ? `Awaiting Print · ${currency || 'MACRO'} (${cooldownMin}m)`
                      : `No Print Yet · ${currency || 'MACRO'}`,
                    `${title}: ${analysis.reason.slice(0, 120)}${analysis.reason.length > 120 ? '…' : ''}`,
                    'info'
                  );
                } else if (execMode === 'BLOCK_TRADES') {
                  addToast(
                    cooldownMin > 0
                      ? `News BLOCKED · ${currency || 'MACRO'} (${cooldownMin}m)`
                      : `No Trade · ${currency || 'MACRO'}`,
                    `${title}: ${analysis.reason.slice(0, 120)}${analysis.reason.length > 120 ? '…' : ''}`,
                    'info'
                  );
                } else if (analysis.status === 'STALE_DATA') {
                  addToast(
                    `Stale News · ${currency || 'MACRO'} (${analysis.confidence}%)`,
                    `${title}: ${analysis.reason.slice(0, 120)}${analysis.reason.length > 120 ? '…' : ''}`,
                    'info'
                  );
                } else if (analysis.action === 'BUY' || analysis.action === 'SELL') {
                  if (notifSettingsRef.current.enabled && notifSettingsRef.current.soundEnabled) {
                    playSignalChime(analysis.action);
                  }
                  const spreadNote = execMode === 'WAIT_FOR_SPREAD_SETTLE' ? ' · Wait for spread' : '';
                  addToast(
                    `News ${analysis.action} ${analysis.primarySymbol} · ${analysis.confidence}%${spreadNote}`,
                    `${title}: ${analysis.reason.slice(0, 120)}${analysis.reason.length > 120 ? '…' : ''}`,
                    analysis.action === 'BUY' ? 'success' : 'warning'
                  );
                } else {
                  addToast(
                    `News WAIT · ${currency || 'MACRO'} (${analysis.confidence}%)`,
                    analysis.reason.slice(0, 120),
                    'info'
                  );
                }
              }}
            />
          )}

          {activeTab === 'vision' && (
            <JessicaVision
              instruments={instruments}
              selectedSymbol={selectedSymbol}
              selectedTimeframe={timeframe}
              minConfidence={riskSettings.minAutoConfidence}
              initialBrokerHint={visionBrokerHint}
              onNotify={addToast}
            />
          )}

          {activeTab === 'builder' && (
            <StrategyBuilder
              savedStrategies={savedStrategies}
              activeStrategyId={activeStrategyId}
              onSaveStrategy={(strat) => {
                setSavedStrategies((prev) => [strat, ...prev.filter((s) => s.id !== strat.id)]);
                addToast('Strategy saved', `${strat.name} saved to your workspace.`, 'success');
              }}
              onActivateStrategy={(id) => {
                setActiveStrategyId(id);
                const found = savedStrategies.find((s) => s.id === id);
                addToast(
                  found ? 'Strategy activated' : 'Default engine active',
                  found ? `${found.name} now filters Backtest Studio & Jessica AI.` : 'Using default 12-strategy confluence engine.',
                  'info'
                );
              }}
              onDeleteStrategy={(id) => {
                setSavedStrategies((prev) => prev.filter((s) => s.id !== id));
                if (activeStrategyId === id) setActiveStrategyId(null);
                addToast('Strategy removed', undefined, 'info');
              }}
              onNotify={addToast}
            />
          )}

          {activeTab === 'binary' && (
            <BinaryScanner
              instruments={instruments}
              selectedSymbol={selectedSymbol}
              onSelectSymbol={setSelectedSymbol}
              timeframe={timeframe}
              onSelectTimeframe={setTimeframe}
              candles={candles}
              candleSource={candleSource}
              minConfidence={riskSettings.minAutoConfidence}
              onJumpToVision={(broker: BinaryBrokerOption) => {
                setVisionBrokerHint(broker);
                setActiveTab('vision');
              }}
            />
          )}

          {activeTab === 'backtest' && (
            <BacktestPanel
              instruments={instruments}
              selectedSymbol={selectedSymbol}
              selectedTimeframe={timeframe}
              riskSettings={riskSettings}
              activeStrategy={activeStrategy}
            />
          )}

          {activeTab === 'admin' && isAdmin && (
            <AdminUsersPanel
              resendConfigured={Boolean(serverCaps.resendConfigured)}
              onNotify={addToast}
            />
          )}
          {activeTab === 'admin' && !isAdmin && (
            <div className="rounded-xl border border-slate-800 bg-[#111827] p-6 text-center space-y-2">
              <div className="text-sm font-semibold text-slate-100">Admin Access Restricted</div>
              <p className="text-xs text-slate-400">
                Only authorized administrators can view or manage user accounts.
              </p>
              <button
                onClick={() => setActiveTab('terminal')}
                className="mt-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold"
              >
                Back to Trading Terminal
              </button>
            </div>
          )}
        </main>
      </div>

      {/* Android / Mobile Bottom Navigation Bar */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-14 border-t border-slate-800 bg-[#0D1320]/95 backdrop-blur grid grid-cols-6">
        {[
          { id: 'terminal' as NavTab, label: 'Chart', icon: CandlestickChart },
          { id: 'vision' as NavTab, label: 'Vision', icon: Camera },
          { id: 'builder' as NavTab, label: 'Build', icon: Sparkles },
          { id: 'binary' as NavTab, label: 'Binary', icon: Timer },
          { id: 'risk' as NavTab, label: 'Risk', icon: Shield },
          { id: 'backtest' as NavTab, label: 'Test', icon: LineChart },
        ].map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setActiveTab(item.id)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
                active ? 'text-blue-400' : 'text-slate-400'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Emergency Stop All Confirmation Modal */}
      {showEmergencyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-xl border border-rose-500/40 bg-[#111827] p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 text-rose-400">
                <AlertOctagon className="w-5 h-5 shrink-0" />
                <h3 className="text-base font-display font-semibold text-slate-100">
                  Confirm Emergency Stop All
                </h3>
              </div>
              <button
                onClick={() => setShowEmergencyModal(false)}
                className="text-slate-400 hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm text-slate-300 leading-relaxed">
              This will immediately pause Auto-Analyze and close all{' '}
              <span className="font-semibold text-slate-100">{openPositions.length}</span> open paper position(s) at current market prices.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                onClick={() => setShowEmergencyModal(false)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                onClick={executeEmergencyStopAll}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-rose-600 hover:bg-rose-500 text-white"
              >
                Stop Analysis &amp; Close All
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Force Unlock Daily Loss Protection Confirmation Modal */}
      {showForceUnlockModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-xl border border-amber-500/40 bg-[#111827] p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 text-amber-400">
                <Shield className="w-5 h-5 shrink-0" />
                <h3 className="text-base font-display font-semibold text-slate-100">
                  Force Unlock Daily Loss Guard?
                </h3>
              </div>
              <button
                onClick={() => setShowForceUnlockModal(false)}
                className="text-slate-400 hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm text-slate-300 leading-relaxed">
              Your account already hit a loss protection limit (<span className="font-semibold text-rose-300">-${todayLossUsd.toFixed(2)}</span> today).
              Forcing more trades increases the risk of larger losses.
            </p>
            <p className="text-xs text-slate-400 leading-relaxed">
              This only overrides the daily/session loss lock for your current session. Stop Loss, market-hours, duplicate-symbol, and news blackout protections stay active. You can click <span className="text-slate-200">Re-Lock Guard</span> at any time.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                onClick={() => setShowForceUnlockModal(false)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800"
              >
                Keep Locked
              </button>
              <button
                onClick={() => {
                  dailyLossOverrideRef.current = true;
                  setDailyLossOverride(true);
                  setShowForceUnlockModal(false);
                  addToast(
                    'Daily Loss Guard Force Unlocked',
                    'You can now open more trades manually or press Run Auto / Long / Quick Profit. Click Re-Lock Guard anytime.',
                    'warning'
                  );
                }}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-amber-600 hover:bg-amber-500 text-white"
              >
                Confirm Force Unlock
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast Stack */}
      <div className="fixed bottom-16 lg:bottom-5 right-4 z-40 flex flex-col gap-2 w-80 max-w-[calc(100vw-2rem)] pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto rounded-lg border px-3.5 py-2.5 shadow-lg bg-[#111827] text-xs ${
              t.tone === 'success'
                ? 'border-emerald-500/40'
                : t.tone === 'error'
                  ? 'border-rose-500/40'
                  : t.tone === 'warning'
                    ? 'border-amber-500/40'
                    : 'border-slate-700'
            }`}
          >
            <div className="font-semibold text-slate-100">{t.title}</div>
            {t.detail && <div className="text-slate-400 mt-0.5">{t.detail}</div>}
          </div>
        ))}
      </div>
      <JessicaChatDrawer
        telemetry={jessicaTelemetry}
        mt5Ready={mt5Status?.status === 'connected' && Boolean(mt5Status?.trade_allowed)}
        quickRunEnabled={quickRunEnabled}
        onNavigate={setActiveTab}
        onOpenSettings={() => setShowSettingsModal(true)}
        onAnalyzeAll={handleJessicaAnalyzeAll}
        onExecuteBestMt5={handleJessicaExecuteBestMt5}
        onStartQuickRun={() => {
          if (!quickRunRef.current) handleToggleRunQuick();
        }}
        onStopQuickRun={() => {
          if (quickRunRef.current) handleToggleRunQuick();
        }}
        onNotify={addToast}
      />
      <SettingsModal
        open={showSettingsModal}
        onClose={() => setShowSettingsModal(false)}
        capabilities={serverCaps}
        webhookUrl={webhookUrl}
        onChangeWebhookUrl={setWebhookUrl}
        riskSettings={riskSettings}
        onChangeRiskSettings={setRiskSettings}
        notifSettings={notifSettings}
        onChangeNotifSettings={setNotifSettings}
        onEnableBrowserAlerts={handleEnableBrowserAlerts}
        onOpenAlertsDrawer={() => setShowAlertsDrawer(true)}
        onNotify={addToast}
        mt5BridgeUrl={mt5BridgeUrl}
        onChangeMt5BridgeUrl={setMt5BridgeUrl}
        mt5BridgeToken={mt5BridgeToken}
        onChangeMt5BridgeToken={setMt5BridgeToken}
        mt5Status={mt5Status}
        onChangeMt5Status={setMt5Status}
        mt5AutoTradeEnabled={mt5AutoTradeEnabled}
        onChangeMt5AutoTradeEnabled={setMt5AutoTradeEnabled}
      />
      <SignalNotificationsDrawer
        open={showAlertsDrawer}
        onClose={() => setShowAlertsDrawer(false)}
        alerts={signalAlerts}
        settings={notifSettings}
        onChangeSettings={setNotifSettings}
        onEnableBrowser={handleEnableBrowserAlerts}
        onSendTestAlert={handleSendTestAlert}
        onMarkAllRead={() =>
          setSignalAlerts((prev) => prev.map((a) => (a.read ? a : { ...a, read: true })))
        }
        onClearAlerts={() => setSignalAlerts([])}
        onOpenAlertChart={(alert) => {
          setSelectedSymbol(alert.symbol);
          setTimeframe(alert.timeframe);
          setActiveTab('terminal');
          setShowAlertsDrawer(false);
          setSignalAlerts((prev) =>
            prev.map((a) => (a.id === alert.id ? { ...a, read: true } : a))
          );
        }}
        webhookConfigured={Boolean(webhookUrl.trim())}
      />
      <OfflineIndicator />
    </div>
  );
}
