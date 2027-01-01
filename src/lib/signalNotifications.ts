import type { SignalAlert, SignalNotificationSettings } from '../types/trading';

const SETTINGS_KEY = 'aegisquant_signal_notifications_v1';
const ALERTS_KEY = 'aegisquant_signal_alerts_v1';
const MAX_ALERTS = 50;

export const DEFAULT_NOTIFICATION_SETTINGS: SignalNotificationSettings = {
  enabled: true,
  browserEnabled: false,
  soundEnabled: true,
  minConfidence: 80,
  notifyDirections: 'BOTH',
  cooldownMinutes: 15,
  watchScanner: true,
  watch1hEntry: true,
  autoWebhook: false,
};

export function loadNotificationSettings(): SignalNotificationSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_NOTIFICATION_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<SignalNotificationSettings>;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : DEFAULT_NOTIFICATION_SETTINGS.enabled,
      browserEnabled:
        typeof parsed.browserEnabled === 'boolean'
          ? parsed.browserEnabled
          : DEFAULT_NOTIFICATION_SETTINGS.browserEnabled,
      soundEnabled:
        typeof parsed.soundEnabled === 'boolean'
          ? parsed.soundEnabled
          : DEFAULT_NOTIFICATION_SETTINGS.soundEnabled,
      minConfidence:
        typeof parsed.minConfidence === 'number'
          ? Math.min(95, Math.max(60, Math.round(parsed.minConfidence)))
          : DEFAULT_NOTIFICATION_SETTINGS.minConfidence,
      notifyDirections:
        parsed.notifyDirections === 'BUY' || parsed.notifyDirections === 'SELL' || parsed.notifyDirections === 'BOTH'
          ? parsed.notifyDirections
          : DEFAULT_NOTIFICATION_SETTINGS.notifyDirections,
      cooldownMinutes:
        typeof parsed.cooldownMinutes === 'number'
          ? Math.min(120, Math.max(1, Math.round(parsed.cooldownMinutes)))
          : DEFAULT_NOTIFICATION_SETTINGS.cooldownMinutes,
      watchScanner:
        typeof parsed.watchScanner === 'boolean'
          ? parsed.watchScanner
          : DEFAULT_NOTIFICATION_SETTINGS.watchScanner,
      watch1hEntry:
        typeof parsed.watch1hEntry === 'boolean'
          ? parsed.watch1hEntry
          : DEFAULT_NOTIFICATION_SETTINGS.watch1hEntry,
      autoWebhook:
        typeof parsed.autoWebhook === 'boolean'
          ? parsed.autoWebhook
          : DEFAULT_NOTIFICATION_SETTINGS.autoWebhook,
    };
  } catch {
    return DEFAULT_NOTIFICATION_SETTINGS;
  }
}

export function saveNotificationSettings(settings: SignalNotificationSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage quota errors
  }
}

export function loadSignalAlerts(): SignalAlert[] {
  try {
    const raw = localStorage.getItem(ALERTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SignalAlert[]).slice(0, MAX_ALERTS) : [];
  } catch {
    return [];
  }
}

export function saveSignalAlerts(alerts: SignalAlert[]): void {
  try {
    localStorage.setItem(ALERTS_KEY, JSON.stringify(alerts.slice(0, MAX_ALERTS)));
  } catch {
    // ignore storage quota errors
  }
}

export type BrowserPermissionState = 'granted' | 'denied' | 'default' | 'unsupported';

export function getBrowserNotificationPermission(): BrowserPermissionState {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestBrowserNotificationPermission(): Promise<BrowserPermissionState> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    const result = await Notification.requestPermission();
    return result;
  } catch {
    return Notification.permission;
  }
}

export function playSignalChime(direction: 'BUY' | 'SELL' | 'TEST'): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const freqs =
      direction === 'BUY'
        ? [523.25, 659.25, 783.99] // ascending C5-E5-G5
        : direction === 'SELL'
          ? [659.25, 523.25, 392.0] // descending E5-C5-G4
          : [587.33, 880.0]; // clean test ping

    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.09);

      gain.gain.setValueAtTime(0.0001, now + idx * 0.09);
      gain.gain.exponentialRampToValueAtTime(0.08, now + idx * 0.09 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.09 + 0.24);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.09);
      osc.stop(now + idx * 0.09 + 0.26);
    });

    setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 900);
  } catch {
    // autoplay or audio context unavailable
  }
}

export function formatAlertLevels(alert: Pick<SignalAlert, 'entry' | 'stopLoss' | 'tp2' | 'decimals'>): string {
  const d = alert.decimals;
  return `Entry ${alert.entry.toFixed(d)} · SL ${alert.stopLoss.toFixed(d)} · TP2 ${alert.tp2.toFixed(d)}`;
}

export async function sendBrowserSignalNotification(options: {
  title: string;
  body: string;
  tag: string;
  onClick?: () => void;
}): Promise<boolean> {
  if (getBrowserNotificationPermission() !== 'granted') return false;

  // Prefer ServiceWorkerRegistration.showNotification when active (works better on mobile/PWA)
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(options.title, {
          body: options.body,
          tag: options.tag,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          renotify: true,
        } as NotificationOptions);
        return true;
      }
    }
  } catch {
    // fall through to window Notification
  }

  try {
    const n = new Notification(options.title, {
      body: options.body,
      tag: options.tag,
      icon: '/pwa-192x192.png',
    });
    n.onclick = () => {
      window.focus();
      options.onClick?.();
      n.close();
    };
    return true;
  } catch {
    return false;
  }
}
