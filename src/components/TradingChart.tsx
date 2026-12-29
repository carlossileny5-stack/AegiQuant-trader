import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ZoomIn, ZoomOut, RotateCcw, Sparkles, Columns2, Loader2 } from 'lucide-react';
import { MARKET_CATEGORIES, TIMEFRAMES } from '../data/markets';
import { calcBollinger, calcEMA, calcMACD, calcRSI } from '../engine/strategyEngine';
import { TradingViewWidget } from './TradingViewWidget';
import type { Candle, MarketInstrument, OpenPosition, Timeframe, TradingSignal } from '../types/trading';

interface TradingChartProps {
  instrument: MarketInstrument;
  timeframe: Timeframe;
  candles: Candle[];
  signal: TradingSignal | null;
  openPosition?: OpenPosition | null;
  candleSource?: 'live_twelvedata' | 'live_yahoo' | 'live_binance' | 'unavailable';
  onAnalyzeChart?: () => void;
  analyzingChart?: boolean;
  instruments?: MarketInstrument[];
  onSelectSymbol?: (symbol: string) => void;
  onSelectTimeframe?: (tf: Timeframe) => void;
}

type SubPaneMode = 'volume' | 'rsi' | 'macd' | 'none';
type ChartEngineMode = 'tradingview' | 'overlay' | 'split';

export const TradingChart: React.FC<TradingChartProps> = ({
  instrument,
  timeframe,
  candles,
  signal,
  openPosition,
  candleSource = 'unavailable',
  onAnalyzeChart,
  analyzingChart = false,
  instruments,
  onSelectSymbol,
  onSelectTimeframe,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [visibleCount, setVisibleCount] = useState(86);
  const [panOffset, setPanOffset] = useState(0); // bars from the right edge
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [hoverY, setHoverY] = useState<number | null>(null);

  const [showEma, setShowEma] = useState(true);
  const [showBb, setShowBb] = useState(false);
  const [showSmc, setShowSmc] = useState(true);
  const [showLevels, setShowLevels] = useState(true);
  const [subPane, setSubPane] = useState<SubPaneMode>('rsi');
  const [chartEngine, setChartEngine] = useState<ChartEngineMode>('tradingview');

  const dragRef = useRef<{ active: boolean; startX: number; startOffset: number }>({
    active: false,
    startX: 0,
    startOffset: 0,
  });

  // Reset pan when symbol/timeframe changes
  useEffect(() => {
    setPanOffset(0);
    setHoverIdx(null);
  }, [instrument.symbol, timeframe]);

  const safeCandles = useMemo(
    () =>
      candles.filter(
        (c) =>
          Number.isFinite(c.time) &&
          Number.isFinite(c.open) &&
          Number.isFinite(c.high) &&
          Number.isFinite(c.low) &&
          Number.isFinite(c.close) &&
          c.close > 0 &&
          c.high >= c.low
      ),
    [candles]
  );

  const activeSignal = useMemo(
    () => (signal && signal.symbol === instrument.symbol ? signal : null),
    [signal, instrument.symbol]
  );

  const activePos = useMemo(
    () => (openPosition && openPosition.symbol === instrument.symbol ? openPosition : null),
    [openPosition, instrument.symbol]
  );

  const indicators = useMemo(() => {
    const closes = safeCandles.map((c) => c.close);
    return {
      ema21: calcEMA(closes, 21),
      ema50: calcEMA(closes, 50),
      ema200: calcEMA(closes, Math.min(200, Math.max(60, safeCandles.length - 5))),
      bb: calcBollinger(closes, 20, 2),
      rsi: calcRSI(closes, 14),
      macd: calcMACD(closes),
    };
  }, [safeCandles]);

  const [dims, setDims] = useState({ width: 820, height: 440 });

  const showOverlay = chartEngine === 'overlay' || chartEngine === 'split';

  // Measure the active chart container synchronously on mode switch and on resize
  useEffect(() => {
    const measure = () => {
      const el = showOverlay ? (canvasWrapRef.current ?? containerRef.current) : containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width > 80) {
        const w = Math.floor(rect.width);
        const h = chartEngine === 'split' ? (w < 500 ? 340 : 420) : w < 640 ? 340 : 440;
        setDims((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
      }
    };

    measure();
    const rafId = window.requestAnimationFrame(measure);
    const el = showOverlay ? (canvasWrapRef.current ?? containerRef.current) : containerRef.current;
    if (!el) return () => window.cancelAnimationFrame(rafId);

    const observer = new ResizeObserver(() => measure());
    observer.observe(el);
    return () => {
      window.cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [chartEngine, showOverlay]);

  // Attach non-passive wheel listener for smooth zoom without console errors
  useEffect(() => {
    if (!showOverlay) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setVisibleCount((prev) =>
        Math.max(24, Math.min(Math.max(24, safeCandles.length), prev + (e.deltaY > 0 ? 8 : -8)))
      );
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [showOverlay, safeCandles.length]);

  useEffect(() => {
    if (!showOverlay) return;
    const canvas = canvasRef.current;
    if (!canvas || safeCandles.length < 2) return;

    const measuredW = Math.floor(canvas.getBoundingClientRect().width || dims.width);
    const W = Math.max(200, measuredW);
    const H = dims.height;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const rightAxisW = W < 540 ? 64 : 78;
    const bottomAxisH = 24;
    const topPad = 14;
    const hasSub = subPane !== 'none';
    const subHeight = hasSub ? Math.floor((H - bottomAxisH - topPad) * 0.24) : 0;
    const subGap = hasSub ? 10 : 0;
    const mainHeight = H - bottomAxisH - topPad - subHeight - subGap;
    const plotW = W - rightAxisW;

    // Background (exact TradingView dark theme)
    ctx.fillStyle = '#131722';
    ctx.fillRect(0, 0, W, H);

    // Determine visible candle slice
    const total = safeCandles.length;
    const count = Math.max(2, Math.min(visibleCount, total));
    const maxOffset = Math.max(0, total - count);
    const safeOffset = Math.min(panOffset, maxOffset);
    const endIdx = total - safeOffset;
    const startIdx = Math.max(0, endIdx - count);
    const slice = safeCandles.slice(startIdx, endIdx);
    const futureSpace = safeOffset === 0 ? 5 : 0;
    const totalSlots = slice.length + futureSpace;
    const slotW = plotW / Math.max(1, totalSlots);
    const bodyW = Math.max(2, Math.min(11, slotW * 0.66));

    // Compute min/max price including overlays if close
    let minP = Infinity;
    let maxP = -Infinity;
    for (const c of slice) {
      if (c.low < minP) minP = c.low;
      if (c.high > maxP) maxP = c.high;
    }

    const activeLevels = showLevels && Boolean(activeSignal);
    if (activeLevels && activeSignal) {
      const span = Math.max(maxP - minP, instrument.pipSize * 10);
      const candidates = [activeSignal.entry, activeSignal.stopLoss, activeSignal.tp1, activeSignal.tp2];
      for (const lvl of candidates) {
        if (Number.isFinite(lvl) && Math.abs(lvl - (minP + maxP) / 2) < span * 2.2) {
          if (lvl < minP) minP = lvl;
          if (lvl > maxP) maxP = lvl;
        }
      }
      if (activePos) {
        for (const lvl of [activePos.entryPrice, activePos.stopLoss, activePos.tp1]) {
          if (Number.isFinite(lvl)) {
            if (lvl < minP) minP = lvl;
            if (lvl > maxP) maxP = lvl;
          }
        }
      }
    }

    if (showBb) {
      for (let i = startIdx; i < endIdx; i++) {
        if (indicators.bb.lower[i] < minP) minP = indicators.bb.lower[i];
        if (indicators.bb.upper[i] > maxP) maxP = indicators.bb.upper[i];
      }
    }

    const pad = Math.max((maxP - minP) * 0.1, instrument.pipSize * 4);
    minP -= pad;
    maxP += pad;
    const priceRange = Math.max(maxP - minP, instrument.pipSize * 2);

    const xOfSlice = (localIdx: number) => localIdx * slotW + slotW / 2;
    const xOfAbs = (absIdx: number) => (absIdx - startIdx) * slotW + slotW / 2;
    const yOfPrice = (p: number) => topPad + ((maxP - p) / priceRange) * mainHeight;

    // TradingView horizontal grid lines
    ctx.strokeStyle = 'rgba(42, 46, 57, 0.65)';
    ctx.lineWidth = 1;
    const gridSteps = 5;
    ctx.font = '10px "Trebuchet MS", "JetBrains Mono", monospace';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    for (let g = 0; g <= gridSteps; g++) {
      const p = minP + (priceRange * g) / gridSteps;
      const y = Math.round(yOfPrice(p)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(plotW, y);
      ctx.stroke();

      ctx.fillStyle = '#9db2bd';
      ctx.fillText(p.toFixed(instrument.decimals), plotW + 6, y);
    }

    // TradingView vertical time grid
    const timeStep = Math.max(6, Math.floor(slice.length / 6));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let i = 0; i < slice.length; i += timeStep) {
      const x = Math.round(xOfSlice(i)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(x, topPad);
      ctx.lineTo(x, topPad + mainHeight);
      ctx.stroke();

      const dt = new Date(slice[i].time);
      const label =
        timeframe === '1D' || timeframe === '1W'
          ? `${dt.getMonth() + 1}/${dt.getDate()}`
          : timeframe === '1s' || timeframe === '5s' || timeframe === '15s'
            ? dt.toLocaleTimeString([], { hour12: false, minute: '2-digit', second: '2-digit' })
            : dt.toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit' });
      ctx.fillStyle = '#9db2bd';
      ctx.fillText(label, x, H - bottomAxisH + 6);
    }

    // SMC Zones (Order Blocks & Fair Value Gaps)
    if (showSmc && activeSignal) {
      for (const zone of activeSignal.zones) {
        if (zone.endIndex < startIdx || zone.startIndex >= endIdx) continue;
        const zx1 = Math.max(0, xOfAbs(zone.startIndex) - slotW / 2);
        const zx2 = Math.min(plotW, xOfAbs(Math.min(zone.endIndex, endIdx - 1)) + slotW * (futureSpace ? 2.5 : 0.5));
        const zy1 = Math.max(topPad, yOfPrice(zone.high));
        const zy2 = Math.min(topPad + mainHeight, yOfPrice(zone.low));
        if (zy2 <= zy1) continue;

        if (zone.type === 'OB_BULL') {
          ctx.fillStyle = 'rgba(22, 163, 74, 0.10)';
          ctx.strokeStyle = 'rgba(22, 163, 74, 0.35)';
        } else if (zone.type === 'OB_BEAR') {
          ctx.fillStyle = 'rgba(220, 38, 38, 0.10)';
          ctx.strokeStyle = 'rgba(220, 38, 38, 0.35)';
        } else if (zone.type === 'FVG_BULL') {
          ctx.fillStyle = 'rgba(56, 189, 248, 0.08)';
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.30)';
        } else {
          ctx.fillStyle = 'rgba(245, 158, 11, 0.08)';
          ctx.strokeStyle = 'rgba(245, 158, 11, 0.30)';
        }
        ctx.fillRect(zx1, zy1, zx2 - zx1, zy2 - zy1);
        ctx.lineWidth = 1;
        ctx.strokeRect(zx1 + 0.5, zy1 + 0.5, Math.max(0, zx2 - zx1 - 1), Math.max(0, zy2 - zy1 - 1));

        ctx.font = '600 9px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillStyle =
          zone.type === 'OB_BULL'
            ? '#4ADE80'
            : zone.type === 'OB_BEAR'
              ? '#F87171'
              : zone.type === 'FVG_BULL'
                ? '#7DD3FC'
                : '#FCD34D';
        ctx.fillText(zone.label, zx1 + 4, zy1 + 2);
      }

      // Support / Resistance Lines
      const drawSr = (price: number, color: string, label: string) => {
        if (price < minP || price > maxP) return;
        const y = Math.round(yOfPrice(price)) + 0.5;
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(plotW, y);
        ctx.stroke();
        ctx.restore();
        ctx.font = '500 9px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillStyle = color;
        ctx.fillText(label, 6, y - 2);
      };
      drawSr(activeSignal.supportLevel, 'rgba(34, 197, 94, 0.5)', `Support ${activeSignal.supportLevel.toFixed(instrument.decimals)}`);
      drawSr(activeSignal.resistanceLevel, 'rgba(248, 113, 113, 0.5)', `Resistance ${activeSignal.resistanceLevel.toFixed(instrument.decimals)}`);
    }

    // Bollinger Bands
    if (showBb) {
      const drawBand = (arr: number[], color: string) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let i = startIdx; i < endIdx; i++) {
          const x = xOfAbs(i);
          const y = yOfPrice(arr[i]);
          if (i === startIdx) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      };
      drawBand(indicators.bb.upper, 'rgba(148, 163, 184, 0.35)');
      drawBand(indicators.bb.lower, 'rgba(148, 163, 184, 0.35)');
    }

    // Candles (exact TradingView teal/coral palette)
    for (let i = 0; i < slice.length; i++) {
      const c = slice[i];
      const x = xOfSlice(i);
      const isUp = c.close >= c.open;
      const color = isUp ? '#26a69a' : '#ef5350';

      const yHigh = yOfPrice(c.high);
      const yLow = yOfPrice(c.low);
      const yOpen = yOfPrice(c.open);
      const yClose = yOfPrice(c.close);

      // Wick
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.round(x) + 0.5, yHigh);
      ctx.lineTo(Math.round(x) + 0.5, yLow);
      ctx.stroke();

      // Body
      const bodyTop = Math.min(yOpen, yClose);
      const bodyH = Math.max(1.5, Math.abs(yClose - yOpen));
      ctx.fillStyle = color;
      ctx.fillRect(x - bodyW / 2, bodyTop, bodyW, bodyH);
    }

    // EMA Lines
    if (showEma) {
      const drawEma = (arr: number[], color: string, width = 1.4) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.beginPath();
        for (let i = startIdx; i < endIdx; i++) {
          const x = xOfAbs(i);
          const y = yOfPrice(arr[i]);
          if (i === startIdx) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      };
      drawEma(indicators.ema21, '#38BDF8', 1.3);
      drawEma(indicators.ema50, '#F59E0B', 1.3);
      drawEma(indicators.ema200, '#A78BFA', 1.2);
    }

    // Structure markers (BOS / CHoCH / SWEEP)
    if (showSmc && activeSignal) {
      for (const m of activeSignal.markers) {
        if (m.index < startIdx || m.index >= endIdx) continue;
        const x = xOfAbs(m.index);
        const y = Math.max(topPad + 14, Math.min(topPad + mainHeight - 14, yOfPrice(m.price)));
        const bg = m.direction === 'BUY' ? '#15803D' : '#B91C1C';
        ctx.fillStyle = bg;
        const label = m.label;
        ctx.font = '600 9px "JetBrains Mono", monospace';
        const tw = ctx.measureText(label).width + 8;
        const ry = m.direction === 'BUY' ? y - 20 : y + 6;
        ctx.fillRect(x - tw / 2, ry, tw, 14);
        ctx.fillStyle = '#F8FAFC';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, x, ry + 7);
      }
    }

    // Draw Entry / SL / TP1 / TP2 / TP3 horizontal lines + right-axis tags
    const drawLevelTag = (price: number, color: string, label: string, dashed = true) => {
      if (price < minP || price > maxP) return;
      const y = Math.round(yOfPrice(price)) + 0.5;
      ctx.save();
      if (dashed) ctx.setLineDash([5, 3]);
      ctx.strokeStyle = color;
      ctx.lineWidth = dashed ? 1.1 : 1.4;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(plotW, y);
      ctx.stroke();
      ctx.restore();

      // Left inline label
      ctx.font = '600 9px "JetBrains Mono", monospace';
      const txt = `${label} ${price.toFixed(instrument.decimals)}`;
      const tw = ctx.measureText(txt).width + 8;
      ctx.fillStyle = 'rgba(19, 23, 34, 0.92)';
      ctx.fillRect(8, y - 8, tw, 15);
      ctx.strokeStyle = color;
      ctx.lineWidth = 0.8;
      ctx.strokeRect(8.5, y - 7.5, tw - 1, 14);
      ctx.fillStyle = color;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, 12, y);

      // Right axis price chip
      ctx.fillStyle = color;
      ctx.fillRect(plotW + 1, y - 8, rightAxisW - 2, 16);
      ctx.fillStyle = '#0B0F17';
      ctx.font = '600 9px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(price.toFixed(instrument.decimals), plotW + rightAxisW / 2, y);
    };

    if (activeLevels && activeSignal) {
      if (activePos) {
        drawLevelTag(activePos.entryPrice, '#3B82F6', `POS ${activePos.direction}`, false);
        drawLevelTag(
          activePos.stopLoss,
          activePos.breakEvenMoved ? '#F59E0B' : '#EF4444',
          activePos.trailingActive ? 'TRAIL SL' : activePos.breakEvenMoved ? 'BE SL' : 'SL',
          true
        );
        drawLevelTag(activePos.tp1, '#22C55E', activePos.tp1Hit ? 'TP1 HIT' : 'TP1', true);
        drawLevelTag(activePos.tp2, '#16A34A', activePos.tp2Hit ? 'TP2 HIT' : 'TP2', true);
        drawLevelTag(activePos.tp3, '#10B981', 'TP3', true);
      } else {
        drawLevelTag(activeSignal.entry, '#3B82F6', 'ENTRY', false);
        drawLevelTag(activeSignal.stopLoss, '#EF4444', 'SL', true);
        drawLevelTag(activeSignal.tp1, '#4ADE80', 'TP1', true);
        drawLevelTag(activeSignal.tp2, '#22C55E', 'TP2', true);
        drawLevelTag(activeSignal.tp3, '#10B981', 'TP3', true);
      }
    }

    // Live price horizontal line (TradingView bull/bear colors)
    const lastBar = safeCandles[safeCandles.length - 1];
    const livePrice = lastBar.close;
    if (livePrice >= minP && livePrice <= maxP) {
      const ly = Math.round(yOfPrice(livePrice)) + 0.5;
      const up = livePrice >= lastBar.open;
      const col = up ? '#26a69a' : '#ef5350';
      ctx.save();
      ctx.setLineDash([2, 2]);
      ctx.strokeStyle = col;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, ly);
      ctx.lineTo(plotW, ly);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = col;
      ctx.fillRect(plotW + 1, ly - 9, rightAxisW - 2, 18);
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 10px "Trebuchet MS", "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(livePrice.toFixed(instrument.decimals), plotW + rightAxisW / 2, ly);
    }

    // Divider line before right axis
    ctx.strokeStyle = '#2a2e39';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(plotW + 0.5, 0);
    ctx.lineTo(plotW + 0.5, H - bottomAxisH);
    ctx.stroke();

    // Sub-pane (Volume / RSI / MACD)
    if (hasSub) {
      const subTop = topPad + mainHeight + subGap;
      ctx.strokeStyle = '#2a2e39';
      ctx.beginPath();
      ctx.moveTo(0, subTop - 4.5);
      ctx.lineTo(W, subTop - 4.5);
      ctx.stroke();

      ctx.font = '500 9px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';

      if (subPane === 'volume') {
        const maxVol = Math.max(...slice.map((c) => c.volume), 1);
        for (let i = 0; i < slice.length; i++) {
          const c = slice[i];
          const vh = (c.volume / maxVol) * (subHeight - 12);
          ctx.fillStyle = c.close >= c.open ? 'rgba(38, 166, 154, 0.45)' : 'rgba(239, 83, 80, 0.45)';
          ctx.fillRect(xOfSlice(i) - bodyW / 2, subTop + subHeight - vh, bodyW, vh);
        }
        ctx.fillStyle = '#9db2bd';
        ctx.fillText('Volume', 6, subTop);
      } else if (subPane === 'rsi') {
        const yRsi = (val: number) => subTop + ((100 - val) / 100) * subHeight;
        // 70 / 30 lines
        ctx.save();
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
        [30, 50, 70].forEach((lvl) => {
          const y = Math.round(yRsi(lvl)) + 0.5;
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(plotW, y);
          ctx.stroke();
          ctx.fillStyle = '#64748B';
          ctx.fillText(String(lvl), plotW + 8, y - 4);
        });
        ctx.restore();

        ctx.strokeStyle = '#60A5FA';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        for (let i = startIdx; i < endIdx; i++) {
          const x = xOfAbs(i);
          const y = yRsi(indicators.rsi[i]);
          if (i === startIdx) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        const rawRsi = indicators.rsi[endIdx - 1];
        const currRsi = Number.isFinite(rawRsi) ? rawRsi : 50;
        ctx.fillStyle = '#93C5FD';
        ctx.fillText(`RSI (14)  ${currRsi.toFixed(1)}`, 6, subTop);
      } else if (subPane === 'macd') {
        const macdSlice = indicators.macd.macd.slice(startIdx, endIdx);
        const sigSlice = indicators.macd.signal.slice(startIdx, endIdx);
        const histSlice = indicators.macd.histogram.slice(startIdx, endIdx);
        const maxAbs = Math.max(
          ...macdSlice.map(Math.abs),
          ...sigSlice.map(Math.abs),
          ...histSlice.map(Math.abs),
          instrument.pipSize * 0.5
        );
        const yMacd = (v: number) => subTop + subHeight / 2 - (v / (maxAbs * 1.15)) * (subHeight / 2);

        for (let i = 0; i < histSlice.length; i++) {
          const h = histSlice[i];
          const y0 = yMacd(0);
          const y1 = yMacd(h);
          ctx.fillStyle = h >= 0 ? 'rgba(38, 166, 154, 0.55)' : 'rgba(239, 83, 80, 0.55)';
          ctx.fillRect(xOfSlice(i) - bodyW / 2, Math.min(y0, y1), bodyW, Math.max(1, Math.abs(y1 - y0)));
        }

        const drawLine = (arr: number[], color: string) => {
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          for (let i = 0; i < arr.length; i++) {
            const x = xOfSlice(i);
            const y = yMacd(arr[i]);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
        };
        drawLine(macdSlice, '#38BDF8');
        drawLine(sigSlice, '#F59E0B');
        ctx.fillStyle = '#94A3B8';
        ctx.fillText('MACD (12, 26, 9)', 6, subTop);
      }
    }

    // Crosshair on hover
    if (hoverIdx !== null && hoverIdx >= 0 && hoverIdx < slice.length) {
      const cx = Math.round(xOfSlice(hoverIdx)) + 0.5;
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx, topPad);
      ctx.lineTo(cx, H - bottomAxisH);
      ctx.stroke();
      if (hoverY !== null && hoverY >= topPad && hoverY <= topPad + mainHeight) {
        const hy = Math.round(hoverY) + 0.5;
        ctx.beginPath();
        ctx.moveTo(0, hy);
        ctx.lineTo(plotW, hy);
        ctx.stroke();

        const hp = maxP - ((hoverY - topPad) / mainHeight) * priceRange;
        ctx.fillStyle = '#334155';
        ctx.fillRect(plotW + 1, hy - 8, rightAxisW - 2, 16);
        ctx.fillStyle = '#F8FAFC';
        ctx.font = '500 9px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(hp.toFixed(instrument.decimals), plotW + rightAxisW / 2, hy);
      }
      ctx.restore();
    }
  }, [showOverlay, safeCandles, dims, visibleCount, panOffset, hoverIdx, hoverY, showEma, showBb, showSmc, showLevels, subPane, activeSignal, activePos, indicators, instrument, timeframe]);

  // Compute hovered candle OHLC readout
  const count = Math.max(2, Math.min(visibleCount, safeCandles.length));
  const maxOffset = Math.max(0, safeCandles.length - count);
  const safeOffset = Math.min(panOffset, maxOffset);
  const endIdx = safeCandles.length - safeOffset;
  const startIdx = Math.max(0, endIdx - count);
  const inspectedCandle =
    hoverIdx !== null && safeCandles[startIdx + hoverIdx]
      ? safeCandles[startIdx + hoverIdx]
      : safeCandles[safeCandles.length - 1];

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const currentW = rect.width || dims.width;
    const rightAxisW = currentW < 540 ? 64 : 78;
    const plotW = Math.max(1, currentW - rightAxisW);

    if (dragRef.current.active) {
      const dx = e.clientX - dragRef.current.startX;
      const barPx = plotW / Math.max(24, visibleCount);
      const shift = Math.round(dx / Math.max(2, barPx));
      setPanOffset(Math.max(0, Math.min(maxOffset, dragRef.current.startOffset + shift)));
      return;
    }

    if (x >= 0 && x <= plotW) {
      const futureSpace = safeOffset === 0 ? 5 : 0;
      const slotW = plotW / Math.max(1, count + futureSpace);
      const idx = Math.floor(x / slotW);
      setHoverIdx(idx >= 0 && idx < count ? idx : null);
      setHoverY(y);
    } else {
      setHoverIdx(null);
      setHoverY(null);
    }
  };

  return (
    <div ref={containerRef} className="w-full rounded-xl border border-[#2a2e39] bg-[#131722] overflow-hidden">
      {/* Chart toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-[#2a2e39] bg-[#1e222d]">
        <div className="flex items-center gap-2.5 text-[11px] font-mono tabular-nums text-[#9db2bd] overflow-x-auto">
          <div className="inline-flex items-center p-0.5 rounded-md bg-[#131722] border border-[#2a2e39] font-sans shrink-0">
            <button
              onClick={() => setChartEngine('tradingview')}
              className={`px-2 py-0.5 text-[11px] font-semibold rounded transition-colors whitespace-nowrap ${
                chartEngine === 'tradingview' ? 'bg-[#2962ff] text-white' : 'text-[#9db2bd] hover:text-[#d1d4dc]'
              }`}
            >
              TradingView
            </button>
            <button
              onClick={() => setChartEngine('overlay')}
              className={`px-2 py-0.5 text-[11px] font-semibold rounded transition-colors whitespace-nowrap ${
                chartEngine === 'overlay' ? 'bg-[#2962ff] text-white' : 'text-[#9db2bd] hover:text-[#d1d4dc]'
              }`}
            >
              AI Overlay
            </button>
            <button
              onClick={() => setChartEngine('split')}
              className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded transition-colors whitespace-nowrap ${
                chartEngine === 'split' ? 'bg-[#2962ff] text-white' : 'text-[#9db2bd] hover:text-[#d1d4dc]'
              }`}
              title="Show TradingView and AI Overlay synced together"
            >
              <Columns2 className="w-3 h-3" />
              Split Sync
            </button>
          </div>
          {instruments && onSelectSymbol ? (
            <select
              aria-label="Change market to analyze"
              value={instrument.symbol}
              onChange={(e) => onSelectSymbol(e.target.value)}
              className="rounded-md border border-[#363c4e] bg-[#131722] px-2 py-0.5 text-[11px] font-sans font-semibold text-[#d1d4dc] focus:outline-none focus:border-[#2962ff] shrink-0"
              title="Change which market to analyze"
            >
              {MARKET_CATEGORIES.filter((c) => c !== 'All').map((cat) => (
                <optgroup key={cat} label={cat}>
                  {instruments
                    .filter((m) => m.category === cat)
                    .map((m) => (
                      <option key={m.symbol} value={m.symbol}>
                        {m.symbol}
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
          ) : (
            <span className="font-semibold text-[#d1d4dc] whitespace-nowrap shrink-0">
              {instrument.symbol}
            </span>
          )}
          {onSelectTimeframe ? (
            <select
              aria-label="Change chart timeframe"
              value={timeframe}
              onChange={(e) => onSelectTimeframe(e.target.value as Timeframe)}
              className="rounded-md border border-[#363c4e] bg-[#131722] px-2 py-0.5 text-[11px] font-mono font-semibold text-[#90bff9] focus:outline-none focus:border-[#2962ff] shrink-0"
              title="Change analysis timeframe"
            >
              {TIMEFRAMES.map((tf) => (
                <option key={tf.id} value={tf.id}>
                  TF: {tf.label}
                </option>
              ))}
            </select>
          ) : (
            <span className="font-semibold text-[#d1d4dc] whitespace-nowrap shrink-0">
              {timeframe}
            </span>
          )}
          <span
            className={`px-1.5 py-0.5 rounded text-[10px] font-sans font-medium whitespace-nowrap shrink-0 ${
              candleSource !== 'unavailable'
                ? 'bg-[#26a69a]/15 text-[#26a69a] border border-[#26a69a]/35'
                : 'bg-[#2a2e39] text-[#9db2bd] border border-[#363c4e]'
            }`}
          >
            {candleSource === 'live_twelvedata'
              ? 'Live Twelve Data OHLC'
              : candleSource === 'live_yahoo'
                ? 'Live Yahoo Finance OHLC'
                : candleSource === 'live_binance'
                  ? 'Live Binance OHLC'
                  : 'Loading Live Feed…'}
          </span>
          {showOverlay && inspectedCandle && (
            <>
              <span className="whitespace-nowrap shrink-0">
                O <span className="text-[#d1d4dc]">{inspectedCandle.open.toFixed(instrument.decimals)}</span>
              </span>
              <span className="whitespace-nowrap shrink-0">
                H <span className="text-[#26a69a]">{inspectedCandle.high.toFixed(instrument.decimals)}</span>
              </span>
              <span className="whitespace-nowrap shrink-0">
                L <span className="text-[#ef5350]">{inspectedCandle.low.toFixed(instrument.decimals)}</span>
              </span>
              <span className="whitespace-nowrap shrink-0">
                C{' '}
                <span className={inspectedCandle.close >= inspectedCandle.open ? 'text-[#26a69a]' : 'text-[#ef5350]'}>
                  {inspectedCandle.close.toFixed(instrument.decimals)}
                </span>
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto">
          {showOverlay && (
            <>
              {[
                { active: showEma, label: 'EMA', toggle: () => setShowEma((v) => !v) },
                { active: showBb, label: 'BB', toggle: () => setShowBb((v) => !v) },
                { active: showSmc, label: 'SMC', toggle: () => setShowSmc((v) => !v) },
                { active: showLevels, label: 'SL/TP', toggle: () => setShowLevels((v) => !v) },
              ].map((btn) => (
                <button
                  key={btn.label}
                  onClick={btn.toggle}
                  className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    btn.active
                      ? 'bg-[#2962ff]/20 text-[#90bff9] border border-[#2962ff]/50'
                      : 'text-[#9db2bd] hover:text-[#d1d4dc] border border-transparent'
                  }`}
                >
                  {btn.label}
                </button>
              ))}
              <span className="mx-0.5 h-4 w-px bg-[#2a2e39] shrink-0" />
              {(['rsi', 'macd', 'volume', 'none'] as SubPaneMode[]).map((mode) => (
                <button
                  key={mode}
                  onClick={() => setSubPane(mode)}
                  className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 uppercase ${
                    subPane === mode
                      ? 'bg-[#2a2e39] text-[#d1d4dc]'
                      : 'text-[#9db2bd] hover:text-[#d1d4dc]'
                  }`}
                >
                  {mode === 'none' ? 'Off' : mode}
                </button>
              ))}
              <span className="mx-0.5 h-4 w-px bg-[#2a2e39] shrink-0" />
              <button
                onClick={() => setVisibleCount((v) => Math.max(26, v - 14))}
                title="Zoom in"
                className="p-1 text-[#9db2bd] hover:text-[#d1d4dc] rounded hover:bg-[#2a2e39] shrink-0"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setVisibleCount((v) => Math.min(candles.length, v + 14))}
                title="Zoom out"
                className="p-1 text-[#9db2bd] hover:text-[#d1d4dc] rounded hover:bg-[#2a2e39] shrink-0"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => {
                  setPanOffset(0);
                  setVisibleCount(86);
                }}
                title="Reset view"
                className="p-1 text-[#9db2bd] hover:text-[#d1d4dc] rounded hover:bg-[#2a2e39] shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>

        {onAnalyzeChart && (
          <button
            onClick={onAnalyzeChart}
            disabled={analyzingChart}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#26a69a] hover:bg-[#2bbbad] disabled:opacity-60 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            title="Refresh live candles and run top-down AI analysis (1W-4H bias, 1H-1m entry)"
          >
            {analyzingChart ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            {analyzingChart ? 'Analyzing…' : 'Analyze Chart'}
          </button>
        )}
      </div>

      {chartEngine === 'tradingview' && (
        <TradingViewWidget
          symbol={instrument.symbol}
          timeframe={timeframe}
          height={dims.width < 640 ? 380 : 480}
          compact={dims.width < 640}
        />
      )}

      {chartEngine === 'overlay' && (
        <>
          <div ref={canvasWrapRef} className="w-full min-w-0 bg-[#131722] relative" style={{ height: `${dims.height}px` }}>
            {safeCandles.length < 2 ? (
              <div className="absolute inset-0 flex items-center justify-center text-xs text-[#9db2bd]">
                Loading chart candles for {instrument.symbol}…
              </div>
            ) : (
              <canvas
                ref={canvasRef}
                onPointerDown={(e) => {
                  dragRef.current = { active: true, startX: e.clientX, startOffset: panOffset };
                  e.currentTarget.setPointerCapture(e.pointerId);
                }}
                onPointerMove={handlePointerMove}
                onPointerUp={() => {
                  dragRef.current.active = false;
                }}
                onPointerLeave={() => {
                  dragRef.current.active = false;
                  setHoverIdx(null);
                }}
                className="block w-full h-full cursor-crosshair touch-none"
              />
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 border-t border-[#2a2e39] bg-[#1e222d] text-[11px] text-[#9db2bd]">
            <div className="flex flex-wrap items-center gap-3">
              <span>EMA 21 <span className="text-sky-400">━</span></span>
              <span>EMA 50 <span className="text-amber-400">━</span></span>
              <span>EMA 200 <span className="text-violet-400">━</span></span>
              <span>SMC zones: Order Blocks &amp; FVG</span>
            </div>
            <span className="text-[#787b86]">TradingView palette · Drag to pan · Scroll to zoom</span>
          </div>
        </>
      )}

      {chartEngine === 'split' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-[#2a2e39] bg-[#131722]">
          <div className="min-w-0">
            <div className="flex items-center justify-between px-3 py-1 bg-[#1e222d] border-b border-[#2a2e39] text-[10px] font-medium text-[#9db2bd]">
              <span>TradingView Live Chart</span>
              <span className="text-[#787b86]">
                {['1s', '5s', '15s'].includes(timeframe) ? '1m min interval' : `${instrument.symbol} · ${timeframe}`}
              </span>
            </div>
            <TradingViewWidget
              symbol={instrument.symbol}
              timeframe={timeframe}
              height={dims.height}
              compact={true}
            />
          </div>

          <div className="min-w-0 flex flex-col">
            <div className="flex items-center justify-between px-3 py-1 bg-[#1e222d] border-b border-[#2a2e39] text-[10px] font-medium text-[#9db2bd]">
              <span>AI Overlay (Entry / SL / TP / SMC)</span>
              <span className={candleSource !== 'unavailable' ? 'text-[#26a69a]' : 'text-[#787b86]'}>
                {candleSource === 'live_twelvedata'
                  ? 'Synced Twelve Data candles'
                  : candleSource === 'live_yahoo'
                    ? 'Synced Yahoo Finance candles'
                    : candleSource === 'live_binance'
                      ? 'Synced Binance candles'
                      : 'Loading live candles…'}
              </span>
            </div>
            <div ref={canvasWrapRef} className="w-full min-w-0 bg-[#131722] relative" style={{ height: `${dims.height}px` }}>
              {safeCandles.length < 2 ? (
                <div className="absolute inset-0 flex items-center justify-center text-xs text-[#9db2bd]">
                  Loading chart candles for {instrument.symbol}…
                </div>
              ) : (
                <canvas
                  ref={canvasRef}
                  onPointerDown={(e) => {
                    dragRef.current = { active: true, startX: e.clientX, startOffset: panOffset };
                    e.currentTarget.setPointerCapture(e.pointerId);
                  }}
                  onPointerMove={handlePointerMove}
                  onPointerUp={() => {
                    dragRef.current.active = false;
                  }}
                  onPointerLeave={() => {
                    dragRef.current.active = false;
                    setHoverIdx(null);
                  }}
                  className="block w-full h-full cursor-crosshair touch-none"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Honest one-line sync note when TradingView is visible */}
      {(chartEngine === 'tradingview' || chartEngine === 'split') && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 border-t border-[#2a2e39] bg-[#1e222d] text-[11px] text-[#787b86]">
          <span>
            AI reads the live market candle feed behind both charts ({candleSource === 'live_twelvedata' ? 'Twelve Data OHLC' : candleSource === 'live_yahoo' ? 'Yahoo Finance OHLC' : candleSource === 'live_binance' ? 'Binance OHLC matched to TradingView' : 'connecting to live feed'}), not pixels inside TradingView&apos;s embed.
          </span>
          {['1s', '5s', '15s'].includes(timeframe) && (
            <span className="text-amber-400">TradingView minimum interval is 1m</span>
          )}
        </div>
      )}
    </div>
  );
};
