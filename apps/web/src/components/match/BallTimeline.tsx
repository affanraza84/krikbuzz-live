"use client";

import { motion } from "framer-motion";
import type { BallEvent } from "@krikbuzz/shared";

interface BallTimelineProps {
  balls: BallEvent[];
}

function eventBadgeStyle(eventType: BallEvent["eventType"]): {
  label: string;
  className: string;
} {
  switch (eventType) {
    case "SIX":
      return { label: "6", className: "bg-purple-500 text-white" };
    case "FOUR":
      return { label: "4", className: "bg-emerald-500 text-slate-950" };
    case "WICKET":
      return { label: "W", className: "bg-rose-500 text-white" };
    case "WIDE":
      return { label: "WD", className: "bg-amber-500/90 text-slate-950" };
    case "NO_BALL":
      return { label: "NB", className: "bg-amber-500/90 text-slate-950" };
    case "BYE":
      return { label: "B", className: "bg-cyan-600 text-white" };
    case "LEG_BYE":
      return { label: "LB", className: "bg-cyan-500 text-slate-950" };
    case "DOT":
      return { label: "•", className: "bg-slate-700 text-slate-200" };
    case "SINGLE":
      return { label: "1", className: "bg-slate-800 text-slate-100" };
    case "DOUBLE":
      return { label: "2", className: "bg-sky-600 text-white" };
    case "TRIPLE":
      return { label: "3", className: "bg-sky-500 text-white" };
    default:
      return { label: "?", className: "bg-slate-700 text-white" };
  }
}

export function BallTimeline({ balls }: BallTimelineProps) {
  const ordered = [...balls].sort((a, b) => b.seq - a.seq);

  if (ordered.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-800 p-8 text-center">
        <p className="text-sm font-medium text-slate-300">
          Waiting for the first delivery…
        </p>
        <p className="mt-1 text-xs text-slate-500">
          Balls appear here in strict sequence order as the simulator runs.
        </p>
      </div>
    );
  }

  return (
    <ol aria-label="Ball-by-ball timeline" className="space-y-3">
      {ordered.map((ball) => {
        const chip = eventBadgeStyle(ball.eventType);
        const overLabel = `${Math.max(0, ball.overNumber - 1)}.${ball.ballInOver}`;
        return (
          <motion.li
            key={ball.seq}
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2 }}
            className="flex items-start gap-4 rounded-xl border border-slate-800/80 bg-slate-950/60 p-4"
          >
            <div className="flex flex-col items-center gap-1">
              <span
                className={`inline-flex h-9 w-9 items-center justify-center rounded-full text-xs font-extrabold ${chip.className}`}
              >
                {chip.label}
              </span>
              <span className="font-mono text-[10px] text-slate-500">
                #{ball.seq}
              </span>
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-slate-100">
                  {ball.bowlerName} to {ball.batsmanName}
                </p>
                <span className="font-mono text-xs text-slate-400">
                  Inn {ball.innings} · {overLabel}
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-300">
                {ball.commentary ?? (
                  <span className="italic text-slate-500">
                    Generating AI commentary…
                  </span>
                )}
              </p>
            </div>
          </motion.li>
        );
      })}
    </ol>
  );
}
