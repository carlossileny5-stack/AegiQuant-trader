import React, { useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Bell,
  BellOff,
  BellRing,
  CheckCheck,
  ExternalLink,
  Trash2,
  Volume2,
  VolumeX,
  Webhook,
  X,
} from 'lucide-react';
import {
  formatAlertLevels,
  getBrowserNotificationPermission,
  type BrowserPermissionState,
} from '../lib/signalNotifications';
import type { SignalAlert, SignalNotificationSettings } from '../types/trading';

interface SignalNotificationsDrawerProps {
  open: boolean;
  onClose: () => void;
  alerts: SignalAlert[];
  settings: SignalNotificationSettings;
  onChangeSettings: (next: SignalNotificationSettings) => void;
  onEnableBrowser: () => Promise<BrowserPermissionState>;
  onSendTestAlert: () => Promise<void>;
  onMarkAllRead: () => void;
  onClearAlerts: () => void;
  onOpenAlertChart: (alert: SignalAlert) => void;
  webhookConfigured: boolean;
}

function formatRelativeTime(ts: number): string {
  const diffSec = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(ts).toLocaleDateString();
}

export const SignalNotificationsDrawer: React.FC<SignalNotificationsDrawerProps> = ({
  open,
  onClose,
  alerts,
  settings,
  onChangeSettings,
  onEnableBrowser,
  onSendTestAlert,
  onMarkAllRead,
  onClearAlerts,
  onOpenAlertChart,
  webhookConfigured,
}) => {
  const [testing, setTesting] = useState(false);
  const [permission, setPermission] = useState<BrowserPermissionState>(() =>
    getBrowserNotificationPermission()
  );

  if (!open) return null;

  const unreadCount = alerts.filter((a) => !a.read).length;

  const handleEnableBrowser = async () => {
    const result = await onEnableBrowser();
    setPermission(result);
  };

  const handleTest = async () => {
    setTesting(true);
    try {
      await onSendTestAlert();
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/55" onClick={onClose}>
      <aside
        className="w-full max-w-md h-full bg-[#0D1320] border-l border-slate-800 shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
        aria-label="Signal Notifications"
      >
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {settings.enabled ? (
              <BellRing className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <BellOff className="w-4 h-4 text-slate-400 shrink-0" />
            )}
            <h2 className="text-sm font-display font-semibold text-slate-100 truncate">
              Signal Notifications
            </h2>
            {unreadCount > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/35 text-[10px] font-mono font-semibold">
                {unreadCount} new
              </span>
            )}
          </div>
          <button
            onClick={onClose}
            aria-label="Close notifications"
            className="p-1 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Settings & Permission Controls */}
        <div className="p-4 border-b border-slate-800 space-y-3 text-xs">
          {/* Browser Notification Permission Banner */}
          <div className="rounded-xl border border-slate-800 bg-[#111827] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-semibold text-slate-200">
                <Bell className="w-3.5 h-3.5 text-sky-400" />
                <span>Device Push Alerts</span>
              </div>
              <span
                className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                  permission === 'granted' && settings.browserEnabled
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                    : permission === 'denied'
                      ? 'bg-rose-500/15 text-rose-300 border-rose-500/35'
                      : 'bg-slate-800 text-slate-300 border-slate-700'
                }`}
              >
                {permission === 'unsupported'
                  ? 'Unsupported'
                  : permission === 'denied'
                    ? 'Blocked'
                    : permission === 'granted'
                      ? settings.browserEnabled
                        ? 'Active'
                        : 'Paused'
                      : 'Off'}
              </span>
            </div>

            {permission === 'granted' ? (
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <span className="text-[11px] text-slate-400">
                  Receive OS/browser pop-ups when qualifying signals trigger.
                </span>
                <button
                  onClick={() =>
                    onChangeSettings({ ...settings, browserEnabled: !settings.browserEnabled })
                  }
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    settings.browserEnabled
                      ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                      : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                  }`}
                >
                  {settings.browserEnabled ? 'Enabled' : 'Turn On'}
                </button>
              </div>
            ) : permission === 'denied' ? (
              <p className="text-[11px] text-rose-300/90 leading-relaxed">
                Notifications are blocked in your browser settings. Click the lock/site icon in the address bar and allow Notifications to receive pop-up alerts.
              </p>
            ) : permission === 'unsupported' ? (
              <p className="text-[11px] text-slate-400 leading-relaxed">
                This browser does not support pop-up notifications. In-app alerts and sound chimes still work while this tab is open.
              </p>
            ) : (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-400">
                  Get instant pop-up alerts even when this tab is in the background.
                </span>
                <button
                  onClick={() => {
                    void handleEnableBrowser();
                  }}
                  className="px-2.5 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-semibold whitespace-nowrap shrink-0"
                >
                  Enable Alerts
                </button>
              </div>
            )}
          </div>

          {/* Quick Toggle Row */}
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => onChangeSettings({ ...settings, enabled: !settings.enabled })}
              className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border text-[11px] font-medium transition-colors ${
                settings.enabled
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                  : 'border-slate-800 bg-[#111827] text-slate-400'
              }`}
            >
              <span>All Alerts</span>
              <span className="font-semibold">{settings.enabled ? 'ON' : 'OFF'}</span>
            </button>

            <button
              onClick={() =>
                onChangeSettings({ ...settings, soundEnabled: !settings.soundEnabled })
              }
              className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border text-[11px] font-medium transition-colors ${
                settings.soundEnabled
                  ? 'border-sky-500/40 bg-sky-500/10 text-sky-200'
                  : 'border-slate-800 bg-[#111827] text-slate-400'
              }`}
            >
              <span className="inline-flex items-center gap-1">
                {settings.soundEnabled ? (
                  <Volume2 className="w-3.5 h-3.5" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5" />
                )}
                Sound
              </span>
              <span className="font-semibold">{settings.soundEnabled ? 'ON' : 'OFF'}</span>
            </button>

            <button
              onClick={() =>
                onChangeSettings({ ...settings, watchScanner: !settings.watchScanner })
              }
              className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border text-[11px] font-medium transition-colors ${
                settings.watchScanner
                  ? 'border-blue-500/40 bg-blue-500/10 text-blue-200'
                  : 'border-slate-800 bg-[#111827] text-slate-400'
              }`}
            >
              <span>21-Market Scan</span>
              <span className="font-semibold">{settings.watchScanner ? 'ON' : 'OFF'}</span>
            </button>

            <button
              onClick={() =>
                webhookConfigured &&
                onChangeSettings({ ...settings, autoWebhook: !settings.autoWebhook })
              }
              disabled={!webhookConfigured}
              title={
                webhookConfigured
                  ? 'Auto-send qualifying signal JSON to your HTTPS webhook'
                  : 'Configure an HTTPS Webhook URL in Settings first'
              }
              className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border text-[11px] font-medium transition-colors disabled:opacity-45 ${
                settings.autoWebhook && webhookConfigured
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                  : 'border-slate-800 bg-[#111827] text-slate-400'
              }`}
            >
              <span className="inline-flex items-center gap-1">
                <Webhook className="w-3.5 h-3.5" />
                Webhook
              </span>
              <span className="font-semibold">
                {webhookConfigured ? (settings.autoWebhook ? 'ON' : 'OFF') : 'N/A'}
              </span>
            </button>

            <button
              onClick={() =>
                onChangeSettings({ ...settings, watch1hEntry: !settings.watch1hEntry })
              }
              title="Automatically check real 1H candles and send 1H entry signals even while viewing another timeframe"
              className={`col-span-2 flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border text-[11px] font-medium transition-colors ${
                settings.watch1hEntry
                  ? 'border-indigo-500/45 bg-indigo-500/12 text-indigo-200'
                  : 'border-slate-800 bg-[#111827] text-slate-400'
              }`}
            >
              <span>1H Entry Signals (All Timeframes)</span>
              <span className="font-semibold">{settings.watch1hEntry ? 'ON' : 'OFF'}</span>
            </button>
          </div>

          {/* Filters */}
          <div className="space-y-2.5 pt-1">
            <label className="block">
              <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
                <span>Minimum Confidence</span>
                <span className="font-mono font-semibold text-slate-200">
                  ≥ {settings.minConfidence}%
                </span>
              </div>
              <input
                type="range"
                min={60}
                max={95}
                step={1}
                value={settings.minConfidence}
                onChange={(e) =>
                  onChangeSettings({ ...settings, minConfidence: Number(e.target.value) })
                }
                className="w-full accent-emerald-500"
              />
            </label>

            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex rounded-lg border border-slate-800 bg-[#111827] p-0.5">
                {(['BOTH', 'BUY', 'SELL'] as const).map((dir) => (
                  <button
                    key={dir}
                    onClick={() => onChangeSettings({ ...settings, notifyDirections: dir })}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                      settings.notifyDirections === dir
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {dir}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5">
                <span className="text-[11px] text-slate-500">Cooldown</span>
                <select
                  aria-label="Alert cooldown minutes"
                  value={settings.cooldownMinutes}
                  onChange={(e) =>
                    onChangeSettings({ ...settings, cooldownMinutes: Number(e.target.value) })
                  }
                  className="rounded-md border border-slate-700 bg-[#111827] px-2 py-1 text-[11px] font-mono text-slate-200"
                >
                  <option value={5}>5m</option>
                  <option value={15}>15m</option>
                  <option value={30}>30m</option>
                  <option value={60}>60m</option>
                </select>
              </div>
            </div>
          </div>

          <button
            onClick={() => {
              void handleTest();
            }}
            disabled={testing}
            className="w-full py-1.5 rounded-lg border border-slate-700 bg-slate-800/80 hover:bg-slate-700 disabled:opacity-60 text-slate-100 text-[11px] font-semibold transition-colors"
          >
            {testing ? 'Sending Test Alert...' : 'Send Test Notification'}
          </button>
        </div>

        {/* History Actions */}
        <div className="px-4 py-2 border-b border-slate-800/80 flex items-center justify-between text-[11px] text-slate-400">
          <span>Triggered Signals ({alerts.length})</span>
          <div className="flex items-center gap-3">
            {unreadCount > 0 && (
              <button
                onClick={onMarkAllRead}
                className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                Mark read
              </button>
            )}
            {alerts.length > 0 && (
              <button
                onClick={onClearAlerts}
                className="inline-flex items-center gap-1 text-slate-400 hover:text-rose-300"
              >
                <Trash2 className="w-3 h-3" />
                Clear
              </button>
            )}
          </div>
        </div>

        {/* Alert Feed */}
        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {alerts.length === 0 ? (
            <div className="rounded-xl border border-slate-800/80 bg-[#111827] p-5 text-center space-y-1.5">
              <Bell className="w-6 h-6 text-slate-600 mx-auto" />
              <div className="text-xs font-semibold text-slate-300">No signal alerts yet</div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Alerts appear automatically whenever <strong>Analyze Chart</strong>,{' '}
                <strong>Auto-Analyze</strong>, <strong>1H Entry</strong>, or the{' '}
                <strong>Market Scanner</strong> finds a real BUY/SELL setup at or above{' '}
                {settings.minConfidence}% confidence.
              </p>
            </div>
          ) : (
            alerts.map((alert) => {
              const isBuy = alert.direction === 'BUY';
              return (
                <div
                  key={alert.id}
                  className={`rounded-xl border p-3 space-y-2 transition-colors ${
                    alert.read
                      ? 'border-slate-800 bg-[#111827]'
                      : isBuy
                        ? 'border-emerald-500/45 bg-emerald-500/5'
                        : 'border-rose-500/45 bg-rose-500/5'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                          isBuy
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/35'
                            : 'bg-rose-500/20 text-rose-300 border border-rose-500/35'
                        }`}
                      >
                        {isBuy ? (
                          <ArrowUpRight className="w-3 h-3" />
                        ) : (
                          <ArrowDownRight className="w-3 h-3" />
                        )}
                        {alert.direction}
                      </span>
                      <span className="font-mono font-semibold text-xs text-slate-100 truncate">
                        {alert.symbol}
                      </span>
                      <span className="text-[10px] font-mono text-slate-400 shrink-0">
                        {alert.timeframe}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] font-semibold text-slate-200 shrink-0">
                      {alert.confidence}%
                    </span>
                  </div>

                  <div className="font-mono text-[11px] text-slate-300">
                    {formatAlertLevels(alert)} · 1:{alert.riskRewardTp2}
                  </div>

                  <div className="text-[11px] text-slate-400 leading-snug">{alert.summary}</div>

                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800/80 text-[10px] text-slate-500">
                    <span className="truncate">
                      {alert.source} · {formatRelativeTime(alert.createdAt)}
                      {alert.deliveredBrowser ? ' · Push sent' : ''}
                      {alert.deliveredWebhook ? ' · Webhook sent' : ''}
                    </span>
                    <button
                      onClick={() => onOpenAlertChart(alert)}
                      className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300 font-semibold whitespace-nowrap shrink-0"
                    >
                      Open Chart
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </aside>
    </div>
  );
};
