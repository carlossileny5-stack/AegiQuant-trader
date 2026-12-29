export interface Mt5AccountStatus {
  status: 'connected' | 'disconnected';
  account?: number;
  broker?: string;
  server?: string;
  balance?: number;
  equity?: number;
  margin_free?: number;
  currency?: string;
  leverage?: number;
  trade_allowed: boolean;
  account_trade_allowed?: boolean;
  terminal_algo_trading_enabled?: boolean;
}

export interface Mt5ConnectPayload {
  login: number;
  password: string;
  server: string;
}

export interface Mt5ExecutePayload {
  symbol: string;
  action: 'BUY' | 'SELL';
  lot: number;
  sl: number;
  tp: number;
  deviation?: number;
  comment?: string;
}

export interface Mt5ExecuteResult {
  status: 'executed';
  ticket: number;
  symbol: string;
  action: 'BUY' | 'SELL';
  volume: number;
  price: number;
  sl: number;
  tp: number;
}

export function normalizeBridgeUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) throw new Error('Enter your MT5 Bridge URL (e.g. http://127.0.0.1:8000).');
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Bridge URL must be a valid http:// or https:// address.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Bridge URL must start with http:// or https://.');
  }
  return parsed.origin + parsed.pathname.replace(/\/+$/, '');
}

function buildHeaders(bridgeToken?: string): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const cleanToken = bridgeToken?.trim();
  if (cleanToken) headers['X-Bridge-Token'] = cleanToken;
  return headers;
}

async function readBridgeError(res: Response, fallback: string): Promise<string> {
  try {
    const data = await res.json();
    if (typeof data?.detail === 'string' && data.detail.trim()) return data.detail;
    if (typeof data?.error === 'string' && data.error.trim()) return data.error;
  } catch {
    // ignore JSON parse error
  }
  return fallback;
}

export async function checkMt5BridgeStatus(
  bridgeUrl: string,
  bridgeToken?: string
): Promise<Mt5AccountStatus> {
  const base = normalizeBridgeUrl(bridgeUrl);
  const res = await fetch(`${base}/api/mt5-status`, {
    method: 'GET',
    headers: buildHeaders(bridgeToken),
  });
  if (!res.ok) {
    throw new Error(await readBridgeError(res, `Bridge status failed (HTTP ${res.status}).`));
  }
  return (await res.json()) as Mt5AccountStatus;
}

export async function connectMt5Bridge(
  bridgeUrl: string,
  creds: Mt5ConnectPayload,
  bridgeToken?: string
): Promise<Mt5AccountStatus> {
  const base = normalizeBridgeUrl(bridgeUrl);
  if (!Number.isInteger(creds.login) || creds.login <= 0) {
    throw new Error('Enter a valid numeric MT5 Login ID.');
  }
  if (!creds.password) {
    throw new Error('Enter your MT5 password.');
  }
  if (!creds.server.trim()) {
    throw new Error('Enter your broker server name.');
  }
  const res = await fetch(`${base}/api/connect-mt5`, {
    method: 'POST',
    headers: buildHeaders(bridgeToken),
    body: JSON.stringify({
      login: creds.login,
      password: creds.password,
      server: creds.server.trim(),
    }),
  });
  if (!res.ok) {
    throw new Error(await readBridgeError(res, `Broker login failed (HTTP ${res.status}).`));
  }
  return (await res.json()) as Mt5AccountStatus;
}

export async function disconnectMt5Bridge(
  bridgeUrl: string,
  bridgeToken?: string
): Promise<void> {
  const base = normalizeBridgeUrl(bridgeUrl);
  const res = await fetch(`${base}/api/disconnect-mt5`, {
    method: 'POST',
    headers: buildHeaders(bridgeToken),
  });
  if (!res.ok) {
    throw new Error(await readBridgeError(res, `Disconnect failed (HTTP ${res.status}).`));
  }
}

export async function executeMt5BridgeTrade(
  bridgeUrl: string,
  payload: Mt5ExecutePayload,
  bridgeToken?: string
): Promise<Mt5ExecuteResult> {
  const base = normalizeBridgeUrl(bridgeUrl);
  const res = await fetch(`${base}/api/execute-ai-trade`, {
    method: 'POST',
    headers: buildHeaders(bridgeToken),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(await readBridgeError(res, `MT5 order rejected (HTTP ${res.status}).`));
  }
  return (await res.json()) as Mt5ExecuteResult;
}

export interface Mt5Position {
  ticket: number;
  symbol: string;
  type: 'BUY' | 'SELL';
  volume: number;
  price_open: number;
  price_current: number;
  sl: number;
  tp: number;
  profit: number;
  comment: string;
}

export async function fetchMt5Positions(
  bridgeUrl: string,
  bridgeToken?: string
): Promise<{ positions: Mt5Position[]; balance?: number; equity?: number }> {
  const base = normalizeBridgeUrl(bridgeUrl);
  const res = await fetch(`${base}/api/mt5-positions`, {
    method: 'GET',
    headers: buildHeaders(bridgeToken),
  });
  if (!res.ok) {
    throw new Error(await readBridgeError(res, `Failed to read MT5 positions (HTTP ${res.status}).`));
  }
  return (await res.json()) as { positions: Mt5Position[]; balance?: number; equity?: number };
}

export async function modifyMt5Sltp(
  bridgeUrl: string,
  payload: { ticket: number; symbol: string; sl: number; tp: number },
  bridgeToken?: string
): Promise<{ status: string; ticket: number; sl: number; tp: number }> {
  const base = normalizeBridgeUrl(bridgeUrl);
  const res = await fetch(`${base}/api/mt5-modify-sltp`, {
    method: 'POST',
    headers: buildHeaders(bridgeToken),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(await readBridgeError(res, `Failed to update MT5 SL/TP (HTTP ${res.status}).`));
  }
  return (await res.json()) as { status: string; ticket: number; sl: number; tp: number };
}
