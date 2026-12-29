import React, { useState } from 'react';
import { Bell, CheckCircle2, KeyRound, Loader2, PlugZap, Send, Settings, Shield, Volume2, X, XCircle } from 'lucide-react';
import { connectMt5Bridge, disconnectMt5Bridge, type Mt5AccountStatus } from '../lib/mt5Bridge';
import { getBrowserNotificationPermission, type BrowserPermissionState } from '../lib/signalNotifications';
import type { RiskSettings, ServerCapabilities, SignalNotificationSettings } from '../types/trading';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  capabilities: ServerCapabilities;
  webhookUrl: string;
  onChangeWebhookUrl: (url: string) => void;
  riskSettings: RiskSettings;
  onChangeRiskSettings: (next: RiskSettings) => void;
  notifSettings: SignalNotificationSettings;
  onChangeNotifSettings: (next: SignalNotificationSettings) => void;
  onEnableBrowserAlerts: () => Promise<BrowserPermissionState>;
  onOpenAlertsDrawer: () => void;
  onNotify: (title: string, detail?: string, tone?: 'success' | 'warning' | 'error' | 'info') => void;
  mt5BridgeUrl: string;
  onChangeMt5BridgeUrl: (url: string) => void;
  mt5BridgeToken: string;
  onChangeMt5BridgeToken: (token: string) => void;
  mt5Status: Mt5AccountStatus | null;
  onChangeMt5Status: (status: Mt5AccountStatus | null) => void;
  mt5AutoTradeEnabled: boolean;
  onChangeMt5AutoTradeEnabled: (enabled: boolean) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  onClose,
  capabilities,
  webhookUrl,
  onChangeWebhookUrl,
  riskSettings,
  onChangeRiskSettings,
  notifSettings,
  onChangeNotifSettings,
  onEnableBrowserAlerts,
  onOpenAlertsDrawer,
  onNotify,
  mt5BridgeUrl,
  onChangeMt5BridgeUrl,
  mt5BridgeToken,
  onChangeMt5BridgeToken,
  mt5Status,
  onChangeMt5Status,
  mt5AutoTradeEnabled,
  onChangeMt5AutoTradeEnabled,
}) => {
  const [testing, setTesting] = useState(false);
  const [mt5Login, setMt5Login] = useState('');
  const [mt5Password, setMt5Password] = useState('');
  const [mt5Server, setMt5Server] = useState('');
  const [mt5Busy, setMt5Busy] = useState(false);
  const [mt5Err, setMt5Err] = useState<string | null>(null);

  if (!open) return null;
  const browserPerm = getBrowserNotificationPermission();

  const keyStatuses = [
    { name: 'GEMINI_API_KEY', label: 'Google Gemini (Jessica AI & Vision)', active: capabilities.geminiConfigured, required: true },
    { name: 'TWELVE_DATA_API_KEY', label: 'Twelve Data (Live FX / Gold / Indices)', active: capabilities.twelveDataConfigured, required: false },
    { name: 'OPENAI_API_KEY', label: 'OpenAI GPT (Consensus Engine)', active: Boolean(capabilities.openaiConfigured), required: false },
    { name: 'ANTHROPIC_API_KEY', label: 'Claude (Consensus Engine)', active: Boolean(capabilities.anthropicConfigured), required: false },
    { name: 'DEEPSEEK_API_KEY', label: 'DeepSeek (Consensus Engine)', active: Boolean(capabilities.deepseekConfigured), required: false },
    { name: 'QWEN_API_KEY', label: 'Qwen (Consensus Engine)', active: Boolean(capabilities.qwenConfigured), required: false },
    { name: 'XAI_API_KEY', label: 'Grok (Consensus Engine)', active: Boolean(capabilities.xaiConfigured), required: false },
    { name: 'HF_TOKEN', label: 'IBM Granite (Hugging Face)', active: Boolean(capabilities.hfConfigured), required: false },
  ];

  const activeCount = keyStatuses.filter((k) => k.active).length;

  const handleTestWebhook = async () => {
    if (!webhookUrl.trim()) {
      onNotify('Enter HTTPS Webhook URL', 'Provide your MetaApi / PineConnector HTTPS endpoint first.', 'warning');
      return;
    }
    setTesting(true);
    try {
      const res = await fetch('/api/webhook/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          webhookUrl: webhookUrl.trim(),
          payload: {
            source: 'AegisQuant Trader',
            event: 'TEST_PING',
            timestamp: new Date().toISOString(),
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Webhook test failed.');
      onNotify('Webhook delivered', `HTTP ${data.status} — endpoint responded cleanly.`, 'success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to reach webhook endpoint.';
      onNotify('Webhook failed', msg, 'error');
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-xl rounded-2xl border border-slate-700 bg-[#111827] overflow-hidden shadow-2xl">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2 text-slate-100">
            <Settings className="w-4 h-4 text-blue-400" />
            <h3 className="text-base font-display font-semibold">Platform Settings, API Status &amp; Risk Limits</h3>
          </div>
          <button onClick={onClose} aria-label="Close settings" className="text-slate-400 hover:text-slate-100">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 max-h-[76vh] overflow-y-auto text-xs">
          {/* Read-Only Server API Key Status */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-semibold text-slate-200">
                <KeyRound className="w-3.5 h-3.5 text-sky-400" />
                <span>AI &amp; Market Data API Keys ({activeCount}/{keyStatuses.length} Active)</span>
              </div>
              <span className="text-[10px] font-medium px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                Managed in AI Studio Secrets
              </span>
            </div>

            <div className="rounded-lg border border-blue-500/25 bg-blue-500/10 px-3 py-2 text-[11px] text-blue-100 leading-relaxed">
              For security, API keys are stored strictly on the server rather than inside browser inputs. To add or update any key below, open <strong>AI Studio → Settings → Secrets</strong> and add the exact variable name.
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {keyStatuses.map((k) => (
                <div
                  key={k.name}
                  className="rounded-lg border border-slate-800 bg-[#0D1320] px-3 py-2 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-slate-200 font-medium truncate">{k.label}</div>
                    <div className="font-mono text-[10px] text-slate-500 truncate">{k.name}</div>
                  </div>
                  {k.active ? (
                    <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold shrink-0">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Active
                    </span>
                  ) : (
                    <span className={`inline-flex items-center gap-1 font-medium shrink-0 ${k.required ? 'text-rose-300' : 'text-slate-400'}`}>
                      <XCircle className="w-3.5 h-3.5" /> {k.required ? 'Missing' : 'Optional'}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Optional HTTPS Webhook Bridge */}
          <div className="space-y-2 pt-3 border-t border-slate-800">
            <div className="font-semibold text-slate-200">Optional HTTPS Webhook Bridge (MetaApi / PineConnector)</div>
            <p className="text-[11px] text-slate-400">
              Send sanitized JSON trade parameters to an external HTTPS webhook. Never paste MT5 passwords here.
            </p>
            <div className="flex gap-2">
              <input
                type="url"
                value={webhookUrl}
                onChange={(e) => onChangeWebhookUrl(e.target.value)}
                placeholder="https://your-webhook-endpoint.example/orders"
                className="flex-1 min-w-0 rounded-lg border border-slate-700 bg-[#0D1320] px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-blue-500"
              />
              <button
                onClick={() => { void handleTestWebhook(); }}
                disabled={testing}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:bg-slate-800 text-white font-semibold whitespace-nowrap shrink-0"
              >
                {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                Test Webhook
              </button>
            </div>
          </div>

          {/* Real Local Windows MetaTrader 5 Bridge */}
          <div className="space-y-2.5 pt-3 border-t border-slate-800">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-semibold text-slate-200">
                <PlugZap className="w-3.5 h-3.5 text-emerald-400" />
                <span>Local Windows MT5 Bridge (mt5_bridge.py)</span>
              </div>
              <span
                className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${
                  mt5Status?.status === 'connected'
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-slate-700 bg-slate-800 text-slate-400'
                }`}
              >
                {mt5Status?.status === 'connected' ? 'Connected' : 'Disconnected'}
              </span>
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Connects directly from your browser to the Python bridge in <code className="text-slate-200">mt5_bridge/mt5_bridge.py</code> running on your Windows PC alongside MetaTrader 5 Desktop. Your password is cleared immediately after login and never saved.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="block">
                <span className="text-[11px] text-slate-400">Bridge URL</span>
                <input
                  type="url"
                  value={mt5BridgeUrl}
                  onChange={(e) => onChangeMt5BridgeUrl(e.target.value)}
                  placeholder="http://127.0.0.1:8000"
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0D1320] px-3 py-1.5 text-xs text-slate-100"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-slate-400">Optional Token (in-memory only)</span>
                <input
                  type="password"
                  value={mt5BridgeToken}
                  onChange={(e) => onChangeMt5BridgeToken(e.target.value)}
                  placeholder="Matches MT5_BRIDGE_TOKEN"
                  autoComplete="off"
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0D1320] px-3 py-1.5 text-xs text-slate-100"
                />
              </label>
            </div>

            {mt5Status?.status === 'connected' ? (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 space-y-1.5 text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="text-emerald-200 font-semibold">{mt5Status.broker}</span>
                  <span className="font-mono text-emerald-100">#{mt5Status.account} · {mt5Status.server}</span>
                </div>
                <div className="flex items-center justify-between text-emerald-100/90 font-mono">
                  <span>Balance: {Number(mt5Status.balance ?? 0).toFixed(2)} {mt5Status.currency}</span>
                  <span>Equity: {Number(mt5Status.equity ?? 0).toFixed(2)} {mt5Status.currency}</span>
                </div>
                <div className="flex items-center justify-between pt-1">
                  <span className={mt5Status.trade_allowed ? 'text-emerald-300 font-semibold' : 'text-amber-300 font-semibold'}>
                    {mt5Status.trade_allowed ? 'Auto-Trading Enabled' : 'Read-Only or Algo Trading OFF in MT5'}
                  </span>
                  <button
                    type="button"
                    disabled={mt5Busy}
                    onClick={() => {
                      void (async () => {
                        setMt5Busy(true);
                        setMt5Err(null);
                        try {
                          await disconnectMt5Bridge(mt5BridgeUrl, mt5BridgeToken);
                          onChangeMt5AutoTradeEnabled(false);
                          onChangeMt5Status(null);
                          onNotify('MT5 disconnected', undefined, 'info');
                        } catch (err: unknown) {
                          const msg = err instanceof Error ? err.message : 'Unable to disconnect MT5 bridge.';
                          setMt5Err(msg);
                          onNotify('MT5 disconnect failed', msg, 'error');
                        } finally {
                          setMt5Busy(false);
                        }
                      })();
                    }}
                    className="px-2.5 py-1 rounded border border-slate-600 bg-slate-800 hover:bg-slate-700 text-slate-100 text-[11px] font-medium"
                  >
                    Disconnect
                  </button>
                </div>
                <div className="pt-2 mt-1 border-t border-emerald-500/20 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-slate-100 font-semibold">Auto-Execute on MT5 when Run is Active</div>
                    <div className="text-[10px] text-emerald-100/75">
                      Protected mode: enforces SL/TP1, margin check, daily kill-switch, and halves risk after a loss (never doubles lots).
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={!mt5Status.trade_allowed}
                    onClick={() => onChangeMt5AutoTradeEnabled(!mt5AutoTradeEnabled)}
                    className={`px-2.5 py-1 rounded text-[11px] font-semibold border shrink-0 ${
                      mt5AutoTradeEnabled && mt5Status.trade_allowed
                        ? 'border-emerald-400 bg-emerald-600 text-white'
                        : 'border-slate-600 bg-slate-900 text-slate-300 disabled:opacity-50'
                    }`}
                  >
                    {mt5AutoTradeEnabled && mt5Status.trade_allowed ? 'LIVE ON' : 'OFF'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="number"
                  value={mt5Login}
                  onChange={(e) => setMt5Login(e.target.value)}
                  placeholder="MT5 Login ID"
                  className="rounded-lg border border-slate-700 bg-[#0D1320] px-3 py-1.5 text-xs text-slate-100"
                />
                <input
                  type="password"
                  value={mt5Password}
                  onChange={(e) => setMt5Password(e.target.value)}
                  placeholder="Password"
                  autoComplete="off"
                  className="rounded-lg border border-slate-700 bg-[#0D1320] px-3 py-1.5 text-xs text-slate-100"
                />
                <input
                  type="text"
                  value={mt5Server}
                  onChange={(e) => setMt5Server(e.target.value)}
                  placeholder="Server (e.g. Exness-MT5Trial7)"
                  className="rounded-lg border border-slate-700 bg-[#0D1320] px-3 py-1.5 text-xs text-slate-100"
                />
                <button
                  type="button"
                  disabled={mt5Busy}
                  onClick={() => {
                    void (async () => {
                      setMt5Busy(true);
                      setMt5Err(null);
                      try {
                        const result = await connectMt5Bridge(
                          mt5BridgeUrl,
                          { login: Number(mt5Login), password: mt5Password, server: mt5Server },
                          mt5BridgeToken
                        );
                        setMt5Password('');
                        onChangeMt5Status(result);
                        if (typeof result.balance === 'number' && result.balance >= 1) {
                          onChangeRiskSettings({
                            ...riskSettings,
                            accountBalance: Number(result.balance.toFixed(2)),
                          });
                        }
                        onNotify(
                          'MT5 Bridge Connected',
                          `${result.broker} · Balance ${Number(result.balance ?? 0).toFixed(2)} ${result.currency}`,
                          'success'
                        );
                      } catch (err: unknown) {
                        const msg = err instanceof Error ? err.message : 'Unable to reach local MT5 bridge.';
                        setMt5Err(msg);
                        onNotify('MT5 connection failed', msg, 'error');
                      } finally {
                        setMt5Busy(false);
                      }
                    })();
                  }}
                  className="sm:col-span-3 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 text-white font-semibold"
                >
                  {mt5Busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <PlugZap className="w-3.5 h-3.5" />}
                  {mt5Busy ? 'Connecting to Windows MT5...' : 'Connect Broker Account'}
                </button>
              </div>
            )}

            {mt5Err && (
              <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-200">
                {mt5Err}
              </div>
            )}
          </div>

          {/* Signal Notifications */}
          <div className="space-y-2.5 pt-3 border-t border-slate-800">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-semibold text-slate-200">
                <Bell className="w-3.5 h-3.5 text-emerald-400" />
                <span>Signal Notifications</span>
              </div>
              <button
                onClick={() => {
                  onClose();
                  onOpenAlertsDrawer();
                }}
                className="text-[11px] font-medium text-sky-400 hover:text-sky-300"
              >
                Open Alert History
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                onClick={() =>
                  onChangeNotifSettings({ ...notifSettings, enabled: !notifSettings.enabled })
                }
                className={`px-3 py-2 rounded-lg border text-[11px] font-medium flex items-center justify-between ${
                  notifSettings.enabled
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                    : 'border-slate-800 bg-[#0D1320] text-slate-400'
                }`}
              >
                <span>Alerts</span>
                <span className="font-semibold">{notifSettings.enabled ? 'ON' : 'OFF'}</span>
              </button>
              <button
                onClick={() =>
                  onChangeNotifSettings({ ...notifSettings, soundEnabled: !notifSettings.soundEnabled })
                }
                className={`px-3 py-2 rounded-lg border text-[11px] font-medium flex items-center justify-between ${
                  notifSettings.soundEnabled
                    ? 'border-sky-500/40 bg-sky-500/10 text-sky-200'
                    : 'border-slate-800 bg-[#0D1320] text-slate-400'
                }`}
              >
                <span className="inline-flex items-center gap-1">
                  <Volume2 className="w-3 h-3" /> Sound
                </span>
                <span className="font-semibold">{notifSettings.soundEnabled ? 'ON' : 'OFF'}</span>
              </button>
              <button
                onClick={() => {
                  if (browserPerm === 'granted') {
                    onChangeNotifSettings({
                      ...notifSettings,
                      browserEnabled: !notifSettings.browserEnabled,
                    });
                  } else {
                    void onEnableBrowserAlerts();
                  }
                }}
                className={`px-3 py-2 rounded-lg border text-[11px] font-medium flex items-center justify-between ${
                  browserPerm === 'granted' && notifSettings.browserEnabled
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                    : 'border-slate-800 bg-[#0D1320] text-slate-300'
                }`}
              >
                <span>Push</span>
                <span className="font-semibold">
                  {browserPerm === 'granted'
                    ? notifSettings.browserEnabled
                      ? 'ON'
                      : 'OFF'
                    : browserPerm === 'denied'
                      ? 'Blocked'
                      : browserPerm === 'unsupported'
                        ? 'N/A'
                        : 'Enable'}
                </span>
              </button>
            </div>
            <label className="block">
              <span className="text-[11px] text-slate-400">
                Notify for Signals ≥ {notifSettings.minConfidence}% confidence ({notifSettings.notifyDirections} directions, {notifSettings.cooldownMinutes}m cooldown)
              </span>
              <input
                type="range"
                min={60}
                max={95}
                step={1}
                value={notifSettings.minConfidence}
                onChange={(e) =>
                  onChangeNotifSettings({ ...notifSettings, minConfidence: Number(e.target.value) })
                }
                className="mt-1.5 w-full accent-emerald-500"
              />
            </label>
          </div>

          {/* PropPass Risk Limits */}
          <div className="space-y-3 pt-3 border-t border-slate-800">
            <div className="flex items-center gap-1.5 font-semibold text-slate-200">
              <Shield className="w-3.5 h-3.5 text-emerald-400" />
              <span>PropPass Drawdown &amp; Kill-Switch Limits</span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-[11px] text-slate-400">Account Balance ($ · min $1)</span>
                <input
                  type="number"
                  min={1}
                  step={1}
                  value={riskSettings.accountBalance}
                  onChange={(e) =>
                    onChangeRiskSettings({ ...riskSettings, accountBalance: Math.max(1, Number(e.target.value) || 1) })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0D1320] px-3 py-2 text-xs font-mono text-slate-100"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-slate-400">Risk Per Trade (%)</span>
                <input
                  type="number"
                  min={0.1}
                  max={5}
                  step={0.1}
                  value={riskSettings.riskPerTradePct}
                  onChange={(e) =>
                    onChangeRiskSettings({ ...riskSettings, riskPerTradePct: Math.min(5, Math.max(0.1, Number(e.target.value) || 1)) })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0D1320] px-3 py-2 text-xs font-mono text-slate-100"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-slate-400">Daily Loss Kill-Switch (%)</span>
                <input
                  type="number"
                  min={0.5}
                  max={20}
                  step={0.5}
                  value={riskSettings.dailyLossLimitPct}
                  onChange={(e) =>
                    onChangeRiskSettings({ ...riskSettings, dailyLossLimitPct: Math.min(20, Math.max(0.5, Number(e.target.value) || 3)) })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0D1320] px-3 py-2 text-xs font-mono text-slate-100"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-slate-400">Max Consecutive Losses</span>
                <input
                  type="number"
                  min={1}
                  max={10}
                  step={1}
                  value={riskSettings.quickMaxConsecutiveLosses}
                  onChange={(e) =>
                    onChangeRiskSettings({ ...riskSettings, quickMaxConsecutiveLosses: Math.min(10, Math.max(1, Math.round(Number(e.target.value) || 2))) })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0D1320] px-3 py-2 text-xs font-mono text-slate-100"
                />
              </label>
              <label className="block col-span-2">
                <span className="text-[11px] text-slate-400">Minimum Confidence Score ({riskSettings.minAutoConfidence}% — strictly WAIT below)</span>
                <input
                  type="range"
                  min={60}
                  max={95}
                  step={1}
                  value={riskSettings.minAutoConfidence}
                  onChange={(e) => onChangeRiskSettings({ ...riskSettings, minAutoConfidence: Number(e.target.value) })}
                  className="mt-1.5 w-full accent-blue-500"
                />
              </label>
            </div>
          </div>
        </div>

        <div className="px-5 py-3 border-t border-slate-800 flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-semibold"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
