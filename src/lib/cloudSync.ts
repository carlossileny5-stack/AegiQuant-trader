import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import type { BrokerAdapter, ClosedTrade, RiskSettings, TradingMode } from '../types/trading';
import { db, handleFirestoreError, isTransientOfflineError, OperationType } from './firebase';

function sanitizeId(raw: string, fallback = 'item'): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return cleaned || fallback;
}

function clamp(n: number, min: number, max: number, fallback: number): number {
  const v = Number(n);
  if (!Number.isFinite(v)) return fallback;
  return Math.min(max, Math.max(min, v));
}

export const ADMIN_EMAIL = 'carlossileny5@gmail.com';

export const PRE_APPROVED_EMAILS: readonly string[] = ['mingokhoza@gmail.com'];

export function isPreApprovedEmail(email?: string | null): boolean {
  const normalized = (email || '').trim().toLowerCase();
  return PRE_APPROVED_EMAILS.includes(normalized);
}

export type UserAccountStatus = 'pending' | 'approved' | 'blocked';

export interface AppUserRecord {
  uid: string;
  displayName: string;
  email: string;
  status: UserAccountStatus;
  createdAtMs: number;
}

export async function ensureUserProfile(
  uid: string,
  displayName: string,
  email: string
): Promise<AppUserRecord> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  const safeEmail = (email || '').trim().toLowerCase().slice(0, 120);
  const isBootstrappedAdmin = safeEmail === ADMIN_EMAIL;
  const isPreApproved = isPreApprovedEmail(safeEmail);
  const safeName = (displayName || safeEmail.split('@')[0] || 'Trader').trim().slice(0, 80) || 'Trader';
  let op: OperationType = OperationType.GET;
  try {
    let snap;
    const retryDelays = [1500, 3000];
    for (let attempt = 0; ; attempt += 1) {
      try {
        snap = await getDoc(ref);
        break;
      } catch (err) {
        if (!isTransientOfflineError(err) || attempt >= retryDelays.length) throw err;
        await new Promise((resolve) => setTimeout(resolve, retryDelays[attempt]));
      }
    }
    if (!snap.exists()) {
      op = OperationType.CREATE;
      const status: UserAccountStatus = isBootstrappedAdmin || isPreApproved ? 'approved' : 'pending';
      await setDoc(ref, {
        ownerId: uid,
        displayName: safeName,
        email: safeEmail,
        status,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return { uid, displayName: safeName, email: safeEmail, status, createdAtMs: Date.now() };
    }
    const d = snap.data();
    const rawStatus = d.status;
    const status: UserAccountStatus =
      isBootstrappedAdmin
        ? 'approved'
        : rawStatus === 'blocked'
          ? 'blocked'
          : rawStatus === 'approved' || isPreApproved
            ? 'approved'
            : 'pending';
    const createdAtMs =
      typeof d.createdAt?.toMillis === 'function' ? d.createdAt.toMillis() : Date.now();
    return {
      uid,
      displayName: String(d.displayName || safeName),
      email: String(d.email || safeEmail),
      status,
      createdAtMs,
    };
  } catch (error) {
    handleFirestoreError(error, op, path);
  }
}

export async function listAllUsersForAdmin(): Promise<AppUserRecord[]> {
  const path = 'users';
  try {
    const q = query(collection(db, 'users'), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((docSnap) => {
        const d = docSnap.data();
        const status: UserAccountStatus =
          d.status === 'approved' || d.status === 'blocked' ? d.status : 'pending';
        const createdAtMs =
          typeof d.createdAt?.toMillis === 'function' ? d.createdAt.toMillis() : 0;
        return {
          uid: docSnap.id,
          displayName: String(d.displayName || 'Trader'),
          email: String(d.email || ''),
          status,
          createdAtMs,
        };
      })
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateUserApprovalStatus(
  targetUid: string,
  status: UserAccountStatus
): Promise<void> {
  const id = sanitizeId(targetUid);
  const path = `users/${id}`;
  const ref = doc(db, 'users', id);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error('User record not found.');
    const d = snap.data();
    await setDoc(ref, {
      ownerId: String(d.ownerId || id),
      displayName: String(d.displayName || 'Trader').slice(0, 80),
      email: String(d.email || '').slice(0, 120),
      status,
      createdAt: d.createdAt,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export interface SyncedSettingsBundle {
  riskSettings: RiskSettings;
  tradingMode: TradingMode;
  peakEquity: number;
}

export async function loadCloudTradingSettings(uid: string): Promise<SyncedSettingsBundle | null> {
  const path = `users/${uid}/settings/trading`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'settings', 'trading'));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      tradingMode: d.tradingMode === 'auto' || d.tradingMode === 'manual' ? d.tradingMode : 'both',
      peakEquity: Number(d.peakEquity) || 10000,
      riskSettings: {
        accountBalance: Number(d.accountBalance) || 10000,
        riskPerTradePct: Number(d.riskPerTradePct) || 0.5,
        dailyLossLimitPct: Number(d.dailyLossLimitPct) || 3,
        maxOpenTrades: Number(d.maxOpenTrades) || 3,
        maxSpreadPips: Number(d.maxSpreadPips) || 3.5,
        maxDrawdownPct: Number(d.maxDrawdownPct) || 8,
        newsRestrictionEnabled: Boolean(d.newsRestrictionEnabled),
        preventDuplicateTrades: Boolean(d.preventDuplicateTrades),
        autoBreakEvenAtTp1: Boolean(d.autoBreakEvenAtTp1),
        trailingStopEnabled: Boolean(d.trailingStopEnabled),
        trailingAtrMultiplier: Number(d.trailingAtrMultiplier) || 1.5,
        minAutoConfidence: Number(d.minAutoConfidence) || 85,
        longHoldModeOnly: Boolean(d.longHoldModeOnly),
        longHoldBuyOnly: Boolean(d.longHoldBuyOnly),
        quickProfitMode: Boolean(d.quickProfitMode),
        quickProfitTargetUsd: Number(d.quickProfitTargetUsd) || 35,
        quickMaxLossPerTradeUsd: Number(d.quickMaxLossPerTradeUsd) || 25,
        quickMaxSessionLossUsd: Number(d.quickMaxSessionLossUsd) || 75,
        quickMaxConsecutiveLosses: Number(d.quickMaxConsecutiveLosses) || 3,
        quickAutoCloseAtTp1: Boolean(d.quickAutoCloseAtTp1),
        quickReentrySeconds: Number(d.quickReentrySeconds) || 3,
        closeAllOnTpOrSl: Boolean(d.closeAllOnTpOrSl),
      },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveCloudTradingSettings(
  uid: string,
  settings: RiskSettings,
  tradingMode: TradingMode,
  peakEquity: number
): Promise<void> {
  const path = `users/${uid}/settings/trading`;
  try {
    await setDoc(doc(db, 'users', uid, 'settings', 'trading'), {
      ownerId: uid,
      accountBalance: clamp(settings.accountBalance, 0, 100000000, 10000),
      riskPerTradePct: clamp(settings.riskPerTradePct, 0.05, 10, 0.5),
      dailyLossLimitPct: clamp(settings.dailyLossLimitPct, 0.1, 100, 3),
      maxOpenTrades: Math.round(clamp(settings.maxOpenTrades, 1, 50, 3)),
      maxSpreadPips: clamp(settings.maxSpreadPips, 0, 100, 3.5),
      maxDrawdownPct: clamp(settings.maxDrawdownPct, 0.5, 100, 8),
      newsRestrictionEnabled: Boolean(settings.newsRestrictionEnabled),
      preventDuplicateTrades: Boolean(settings.preventDuplicateTrades),
      autoBreakEvenAtTp1: Boolean(settings.autoBreakEvenAtTp1),
      trailingStopEnabled: Boolean(settings.trailingStopEnabled),
      trailingAtrMultiplier: clamp(settings.trailingAtrMultiplier, 0.5, 10, 1.5),
      minAutoConfidence: clamp(settings.minAutoConfidence, 50, 100, 85),
      longHoldModeOnly: Boolean(settings.longHoldModeOnly),
      longHoldBuyOnly: Boolean(settings.longHoldBuyOnly),
      quickProfitMode: Boolean(settings.quickProfitMode),
      quickProfitTargetUsd: clamp(settings.quickProfitTargetUsd ?? 35, 1, 100000, 35),
      quickMaxLossPerTradeUsd: clamp(settings.quickMaxLossPerTradeUsd ?? 25, 1, 100000, 25),
      quickMaxSessionLossUsd: clamp(settings.quickMaxSessionLossUsd ?? 75, 1, 1000000, 75),
      quickMaxConsecutiveLosses: Math.round(clamp(settings.quickMaxConsecutiveLosses ?? 3, 1, 50, 3)),
      quickAutoCloseAtTp1: Boolean(settings.quickAutoCloseAtTp1 ?? true),
      quickReentrySeconds: Math.round(clamp(settings.quickReentrySeconds ?? 3, 1, 300, 3)),
      closeAllOnTpOrSl: Boolean(settings.closeAllOnTpOrSl ?? true),
      tradingMode: tradingMode === 'auto' || tradingMode === 'manual' ? tradingMode : 'both',
      peakEquity: clamp(peakEquity, 0, 100000000, 10000),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadCloudBrokerProfiles(uid: string): Promise<BrokerAdapter[]> {
  const path = `users/${uid}/brokerProfiles`;
  try {
    const q = query(
      collection(db, 'users', uid, 'brokerProfiles'),
      where('ownerId', '==', uid),
      limit(30)
    );
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const d = docSnap.data();
      const accountType = d.accountType === 'Real (Live)' ? 'Real (Live)' : 'Demo';
      return {
        id: docSnap.id,
        name: String(d.brokerName || 'MT5 Broker'),
        platformType: 'MT5 CFD / Forex',
        executionSupport: 'Automatic & Manual',
        supportsSlTp: true,
        status: 'Disconnected',
        serverName: String(d.serverName || ''),
        accountLabel: String(d.accountLabel || `${accountType} Account`),
        note: 'Cloud-synced MT5 broker profile label. Connect using AegisQuant_MT5_Bridge.mq5 or MetaApi cloud secrets — no MT5 password is stored.',
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCloudBrokerProfile(
  uid: string,
  broker: BrokerAdapter,
  accountType: 'Demo' | 'Real (Live)'
): Promise<void> {
  const id = sanitizeId(broker.id, `mt5_${Date.now()}`);
  const path = `users/${uid}/brokerProfiles/${id}`;
  const ref = doc(db, 'users', uid, 'brokerProfiles', id);
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await setDoc(ref, {
        ownerId: uid,
        brokerName: broker.name.trim().slice(0, 64) || 'MT5 Broker',
        serverName: broker.serverName.trim().slice(0, 80) || 'MT5-Server',
        accountLabel: broker.accountLabel.trim().slice(0, 64) || `${accountType} Account`,
        accountType,
        createdAt: existing.data().createdAt,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        brokerName: broker.name.trim().slice(0, 64) || 'MT5 Broker',
        serverName: broker.serverName.trim().slice(0, 80) || 'MT5-Server',
        accountLabel: broker.accountLabel.trim().slice(0, 64) || `${accountType} Account`,
        accountType,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCloudBrokerProfile(uid: string, brokerId: string): Promise<void> {
  const id = sanitizeId(brokerId);
  const path = `users/${uid}/brokerProfiles/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'brokerProfiles', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function loadCloudClosedTrades(uid: string): Promise<ClosedTrade[]> {
  const path = `users/${uid}/closedTrades`;
  try {
    const q = query(
      collection(db, 'users', uid, 'closedTrades'),
      where('ownerId', '==', uid),
      orderBy('closedAt', 'desc'),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: docSnap.id,
        symbol: String(d.symbol),
        category: d.category as ClosedTrade['category'],
        direction: d.direction === 'SELL' ? 'SELL' : 'BUY',
        mode: d.mode === 'AUTO' ? 'AUTO' : 'MANUAL',
        lots: Number(d.lots) || 0.01,
        entryPrice: Number(d.entryPrice) || 0,
        exitPrice: Number(d.exitPrice) || 0,
        initialStopLoss: Number(d.initialStopLoss) || 0,
        tp1: Number(d.exitPrice) || 0,
        tp2: Number(d.exitPrice) || 0,
        tp3: Number(d.exitPrice) || 0,
        confidence: Number(d.confidence) || 0,
        timeframe: d.timeframe as ClosedTrade['timeframe'],
        openedAt: Number(d.openedAt) || Date.now(),
        closedAt: Number(d.closedAt) || Date.now(),
        exitReason: d.exitReason as ClosedTrade['exitReason'],
        pnlUsd: Number(d.pnlUsd) || 0,
        pnlPips: Number(d.pnlPips) || 0,
        rMultiple: Number(d.rMultiple) || 0,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCloudClosedTrade(uid: string, trade: ClosedTrade): Promise<void> {
  const id = sanitizeId(trade.id, `tr_${Date.now()}`);
  const path = `users/${uid}/closedTrades/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'closedTrades', id), {
      ownerId: uid,
      symbol: trade.symbol.slice(0, 20),
      category: trade.category,
      direction: trade.direction,
      mode: trade.mode,
      lots: Math.max(0.001, Math.min(1000, Number(trade.lots) || 0.01)),
      entryPrice: Math.max(0.00001, Number(trade.entryPrice) || 1),
      exitPrice: Math.max(0.00001, Number(trade.exitPrice) || 1),
      initialStopLoss: Math.max(0.00001, Number(trade.initialStopLoss) || 1),
      confidence: clamp(trade.confidence, 0, 100, 50),
      timeframe: trade.timeframe.slice(0, 8),
      openedAt: Math.max(1, Number(trade.openedAt) || Date.now()),
      closedAt: Math.max(Number(trade.openedAt) || 1, Number(trade.closedAt) || Date.now()),
      exitReason: trade.exitReason.slice(0, 40),
      pnlUsd: Number.isFinite(trade.pnlUsd) ? Number(trade.pnlUsd.toFixed(2)) : 0,
      pnlPips: Number.isFinite(trade.pnlPips) ? Number(trade.pnlPips.toFixed(2)) : 0,
      rMultiple: Number.isFinite(trade.rMultiple) ? Number(trade.rMultiple.toFixed(2)) : 0,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}
