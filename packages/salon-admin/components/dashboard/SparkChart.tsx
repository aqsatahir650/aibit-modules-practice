'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface SparkBarData {
  value: number;
  color: string;
  label: string;
  formattedValue?: string;
}

interface SparkChartProps {
  bars: SparkBarData[];
  loading?: boolean;
}

type TooltipPos = { top: number; left: number };

export function SparkChart({ bars, loading }: SparkChartProps) {
  const [hovered, setHovered] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [pos, setPos] = useState<TooltipPos | null>(null);
  const triggerRef = useRef<HTMLDivElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useLayoutEffect(() => {
    if (!hovered || !triggerRef.current) {
      setPos(null);
      return;
    }

    const update = () => {
      const trigger = triggerRef.current;
      const tip = tooltipRef.current;
      if (!trigger) return;

      const rect = trigger.getBoundingClientRect();
      const tipWidth = tip?.offsetWidth ?? 168;
      const tipHeight = tip?.offsetHeight ?? 120;
      const gap = 8;
      const pad = 8;

      let top = rect.bottom + gap;
      let left = rect.right - tipWidth;

      if (left < pad) left = pad;
      if (left + tipWidth > window.innerWidth - pad) {
        left = Math.max(pad, window.innerWidth - tipWidth - pad);
      }
      if (top + tipHeight > window.innerHeight - pad) {
        top = Math.max(pad, rect.top - tipHeight - gap);
      }

      setPos({ top, left });
    };

    update();
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, [hovered, bars]);

  if (loading) {
    return (
      <div className="w-5 h-5 rounded bg-slate-200 animate-pulse flex-shrink-0" />
    );
  }

  const max = Math.max(...bars.map((b) => b.value), 1);

  // Mini chart dimensions (matches icon size)
  const W = 20;
  const H = 20;
  const gap = 2;
  const bw = (W - gap * (bars.length - 1)) / bars.length;

  // Expanded chart dimensions
  const EW = 120;
  const EH = 52;
  const eGap = 5;
  const ebw = (EW - eGap * (bars.length - 1)) / bars.length;

  const tooltip =
    mounted &&
    hovered &&
    createPortal(
      <div
        ref={tooltipRef}
        role="tooltip"
        className="pointer-events-none fixed z-[200] rounded-xl border border-slate-200 bg-white p-3 shadow-2xl"
        style={{
          top: pos?.top ?? -9999,
          left: pos?.left ?? -9999,
          minWidth: 156,
          visibility: pos ? 'visible' : 'hidden',
        }}
      >
        <svg width={EW} height={EH} className="mb-2 block">
          {bars.map((bar, i) => {
            const bh = Math.max(3, (bar.value / max) * (EH - 4));
            const x = i * (ebw + eGap);
            return (
              <rect
                key={i}
                x={x}
                y={EH - bh}
                width={ebw}
                height={bh}
                fill={bar.color}
                rx={3}
                opacity={0.9}
              />
            );
          })}
        </svg>

        <div className="space-y-0.5">
          {bars.map((bar, i) => (
            <div
              key={i}
              className="flex items-center justify-between gap-3 text-[11px]"
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <span
                  className="h-2 w-2 flex-shrink-0 rounded-full"
                  style={{ backgroundColor: bar.color }}
                />
                <span className="truncate text-slate-500">{bar.label}</span>
              </span>
              <span className="flex-shrink-0 font-semibold text-slate-800">
                {bar.formattedValue ?? bar.value.toLocaleString()}
              </span>
            </div>
          ))}
        </div>
      </div>,
      document.body
    );

  return (
    <div
      ref={triggerRef}
      className="relative flex-shrink-0"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setHovered(true)}
      onBlur={() => setHovered(false)}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <svg
        width={W}
        height={H}
        className="cursor-default overflow-visible"
        aria-hidden="true"
      >
        {bars.map((bar, i) => {
          const bh = Math.max(2, (bar.value / max) * (H - 2));
          const x = i * (bw + gap);
          return (
            <rect
              key={i}
              x={x}
              y={H - bh}
              width={bw}
              height={bh}
              fill={bar.color}
              rx={1.5}
              opacity={0.82}
            />
          );
        })}
      </svg>
      {tooltip}
    </div>
  );
}
