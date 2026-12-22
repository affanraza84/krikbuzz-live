"use client";

import type { BallEvent } from "@krikbuzz/shared";

interface RecentBallsStripProps {
  balls: BallEvent[];
}

export function deliveryStyle(eventType: BallEvent["eventType"]): {
  label: string;
  description: string;
  className: string;
} {
  switch (eventType) {
    case "SIX":
      return {
        label: "6",
        description: "Six runs",
        className: "bg-[#B7F34A] text-[#07111F] font-black",
      };
    case "FOUR":
      return {
        label: "4",
        description: "Four runs boundary",
        className: "bg-emerald-500 text-[#07111F] font-black",
      };
    case "WICKET":
      return {
        label: "W",
        description: "Wicket",
        className: "bg-[#F05252] text-white font-black",
      };
    case "WIDE":
      return {
        label: "WD",
        description: "Wide extra",
        className: "bg-amber-500 text-[#07111F] font-bold",
      };
    case "NO_BALL":
      return {
        label: "NB",
        description: "No ball extra",
        className: "bg-amber-500 text-[#07111F] font-bold",
      };
    case "BYE":
      return {
        label: "B",
        description: "Bye extra",
        className: "bg-sky-500 text-[#07111F] font-bold",
      };
    case "LEG_BYE":
      return {
        label: "LB",
        description: "Leg bye extra",
        className: "bg-sky-400 text-[#07111F] font-bold",
      };
    case "DOUBLE":
      return {
        label: "2",
        description: "Two runs",
        className: "bg-[#17263A] text-sky-300 border border-sky-500/40 font-bold",
      };
    case "TRIPLE":
      return {
        label: "3",
        description: "Three runs",
        className: "bg-[#17263A] text-sky-200 border border-sky-400/40 font-bold",
      };
    case "SINGLE":
      return {
        label: "1",
        description: "Single run",
        className: "bg-[#17263A] text-slate-100 border border-slate-600/60 font-bold",
      };
    case "DOT":
    default:
      return {
        label: "•",
        description: "Dot ball",
        className: "bg-[#07111F] text-slate-400 border border-slate-700/70 font-bold",
      };
  }
}

export function RecentBallsStrip({ balls }: RecentBallsStripProps) {
  const recent = [...balls].sort((a, b) => a.seq - b.seq).slice(-12);

  if (recent.length === 0) {
    return (
      <div className="flex items-center gap-2 text-xs text-slate-500">
        <span className="uppercase tracking-[0.14em] font-bold text-slate-400">
          Recent
        </span>
        <span>No deliveries bowled yet.</span>
      </div>
    );
  }

  return (
    <div
      aria-label="Recent deliveries strip"
      className="flex items-center gap-2 overflow-x-auto pb-1"
    >
      <span className="shrink-0 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
        Recent
      </span>
      <div className="flex items-center gap-1.5">
        {recent.map((ball) => {
          const style = deliveryStyle(ball.eventType);
          const overLabel = `${Math.max(0, ball.overNumber - 1)}.${ball.ballInOver}`;
          return (
            <span
              key={ball.seq}
              title={`Ball #${ball.seq} (${overLabel}) — ${style.description}`}
              aria-label={`Over ${overLabel}, ${style.description}`}
              className={`inline-flex h-7 min-w-[28px] shrink-0 items-center justify-center rounded-full px-1.5 text-[11px] tabular-nums ${style.className}`}
            >
              {style.label}
            </span>
          );
        })}
      </div>
    </div>
  );
}
