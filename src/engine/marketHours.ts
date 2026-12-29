import type { MarketCategory } from '../types/trading';

export interface MarketSessionStatus {
  open: boolean;
  label: string;
  reopensLabel?: string;
}

/**
 * Checks standard global CFD/broker market hours in UTC (matching FxPro / MT5 defaults).
 * Crypto trades 24/7. Forex, Gold & Metals, and Indices close over the weekend.
 * Stocks follow standard US regular equity session hours (Mon-Fri 13:30-20:00 UTC).
 */
export function getMarketSessionStatus(category: MarketCategory, now: Date = new Date()): MarketSessionStatus {
  if (category === 'Crypto') {
    return { open: true, label: 'Open 24/7' };
  }

  const month = now.getUTCMonth(); // 0 = Jan, 11 = Dec
  const date = now.getUTCDate();
  const day = now.getUTCDay(); // 0 = Sun, 5 = Fri, 6 = Sat
  const minutesUtc = now.getUTCHours() * 60 + now.getUTCMinutes();

  // Major global holiday closures (Christmas Day & New Year's Day)
  if ((month === 11 && date === 25) || (month === 0 && date === 1)) {
    return { open: false, label: 'Market Closed (Holiday)', reopensLabel: 'Next trading session' };
  }

  if (category === 'Forex' || category === 'Gold & Metals') {
    // Closed Fri 22:00 UTC -> Sun 22:00 UTC
    const closedFriNight = day === 5 && minutesUtc >= 22 * 60;
    const closedSat = day === 6;
    const closedSunDay = day === 0 && minutesUtc < 22 * 60;
    if (closedFriNight || closedSat || closedSunDay) {
      return { open: false, label: 'Market Closed (Weekend)', reopensLabel: 'Sun 22:00 UTC' };
    }
    return { open: true, label: 'Market Open' };
  }

  if (category === 'Indices') {
    // Closed Fri 21:00 UTC -> Sun 22:00 UTC
    const closedFriNight = day === 5 && minutesUtc >= 21 * 60;
    const closedSat = day === 6;
    const closedSunDay = day === 0 && minutesUtc < 22 * 60;
    if (closedFriNight || closedSat || closedSunDay) {
      return { open: false, label: 'Market Closed (Weekend)', reopensLabel: 'Sun 22:00 UTC' };
    }
    return { open: true, label: 'Market Open' };
  }

  // Stocks: Mon-Fri 13:30-20:00 UTC
  if (day === 0 || day === 6) {
    return { open: false, label: 'Market Closed (Weekend)', reopensLabel: 'Mon 13:30 UTC' };
  }
  if (minutesUtc < 13 * 60 + 30 || minutesUtc >= 20 * 60) {
    return { open: false, label: 'Market Closed (After Hours)', reopensLabel: 'Mon–Fri 13:30 UTC' };
  }
  return { open: true, label: 'Market Open' };
}

export function isMarketOpen(category: MarketCategory, now: Date = new Date()): boolean {
  return getMarketSessionStatus(category, now).open;
}
