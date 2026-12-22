"use client";

import { motion } from "framer-motion";
import type { BallEvent } from "@krikbuzz/shared";
import { deliveryStyle } from "./RecentBallsStrip";

interface BallTimelineProps {
  balls: BallEvent[];
}

export function BallTimeline({ balls }: BallTimelineProps) {
  const ordered = [...balls].sort((a, b) => b.seq - a.seq);

  if (ordered.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-700 bg-[#07111F]/50 p-10 text-center">
        <p className="text-sm font-semibold text-slate-200">
          Waiting for the first delivery…
        </p>
        <p className="mt-1 text-xs text-slate-500">
          Every persisted ball streams here in strict sequence order with live AI commentary.
        </p>
      </div>
    );
  }

  return (
    <ol aria-label="Ball-by-ball timeline" className="space-y-2.5">
      {ordered.map((ball) => {
        const chip = deliveryStyle(ball.eventType);
        const overLabel = `${Math.max(0, ball.overNumber - 1)}.${ball.ballInOver}`;
        const highlight =
          ball.eventType === "WICKET"
            ? "border-[#F05252]/40 bg-[#F05252]/5"
            : ball.eventType === "SIX"
              ? "border-[#B7F34A]/35 bg-[#B7F34A]/5"
              : ball.eventType === "FOUR"
                ? "border-emerald-500/35 bg-emerald-500/5"
                : "border-slate-400/12 bg-[#07111F]/65";

        return (
          <motion.li
            key={ball.seq}
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18 }}
            className={`flex items-start gap-3.5 rounded-xl border p-3.5 ${highlight}`}
          >
            <div className="flex flex-col items-center gap-1 pt-0.5">
              <span
                aria-label={chip.description}
                className={`inline-flex h-9 min-w-[36px] items-center justify-center rounded-full px-1.5 text-xs tabular-nums ${chip.className}`}
              >
                {chip.label}
              </span>
              <span className="font-mono text-[10px] text-slate-500">
                #{ball.seq}
              </span>
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-white">
                  {ball.bowlerName}{" "}
                  <span className="font-normal text-slate-400">to</span>{" "}
                  {ball.batsmanName}
                </p>
                <div className="flex items-center gap-2 font-mono text-[11px] text-slate-400">
                  <span>Inn {ball.innings}</span>
                  <span>·</span>
                  <span className="font-bold text-slate-200">{overLabel}</span>
                </div>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                {ball.commentary ?? (
                  <span className="italic text-slate-500">
                    Generating AI commentary…
                  </span>
                )}
              </p>
              {ball.extras > 0 ? (
                <p className="mt-1 text-[10px] font-bold uppercase tracking-wider text-amber-300">
                  +{ball.extras} extra ({ball.eventType.replace("_", " ")})
                  {ball.isLegalDelivery ? " · Legal ball" : " · Re-bowl"}
                </p>
              ) : null}
            </div>
          </motion.li>
        );
      })}
    </ol>
  );
}
