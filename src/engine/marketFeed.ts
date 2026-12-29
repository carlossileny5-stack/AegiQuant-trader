import { TIMEFRAMES } from '../data/markets';
import type { Timeframe } from '../types/trading';

export function getTimeframeMs(tf: Timeframe): number {
  const meta = TIMEFRAMES.find((t) => t.id === tf);
  return (meta?.seconds ?? 900) * 1000;
}

export function roundPrice(price: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round(price * factor) / factor;
}

export function createClientId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${performance.now().toString(36).replace('.', '')}`;
}
