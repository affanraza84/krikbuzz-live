"use client";

import { AnimatePresence, motion } from "framer-motion";
import type { BallEvent, MatchSummary } from "@krikbuzz/shared";
import type { ConnectionStatus } from "@/store/useMatchStore";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { RecentBallsStrip } from "./RecentBallsStrip";

interface ScoreboardProps {
  match: MatchSummary;
  balls: BallEvent[];
  lastSeq: number;
  connectionStatus: ConnectionStatus;
  wsError: string | null;
}

const WS_LABELS: Record<
  ConnectionStatus,
  { text: string; variant: "lime" | "warning" | "danger" | "neutral" }
> = {
  live: { text: "WS LIVE", variant: "lime" },
  connecting: { text: "CONNECTING", variant: "warning" },
  reconnecting: { text: "RECONNECTING", variant: "warning" },
  auth_required: { text: "SIGN IN FOR LIVE WS", variant: "neutral" },
  error: { text: "WS ERROR", variant: "danger" },
  idle: { text: "IDLE", variant: "neutral" },
};

function teamCode(name: string): string {
  return name
    .split(/\s+/)
    .map((w) => w[0] ?? "")
    .join("")
    .slice(0, 3)
    .toUpperCase();
}

export function Scoreboard({
  match,
  balls,
  lastSeq,
  connectionStatus,
  wsError,
}: ScoreboardProps) {
  const wsMeta = WS_LABELS[connectionStatus];
  const latestBall =
    balls.length > 0 ? balls[balls.length - 1] ?? null : null;

  const ballsRemaining = Math.max(0, match.oversLimit * 6 - match.ballsBowled);
  const runsNeeded =
    match.targetRuns !== null ? Math.max(0, match.targetRuns - match.runs) : null;
  const requiredRunRate =
    runsNeeded !== null && ballsRemaining > 0
      ? ((runsNeeded / ballsRemaining) * 6).toFixed(2)
      : null;

  return (
    <Card className="broadcast-surface overflow-hidden border-slate-400/15 bg-[#101D2D] p-5 sm:p-7">
      {/* Top Status Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-400/12 pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={match.status === "LIVE" ? "live" : "warning"}>
            {match.status === "LIVE" ? (
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#F05252]"
              />
            ) : null}
            {match.status}
          </Badge>
          <Badge variant={wsMeta.variant}>{wsMeta.text}</Badge>
          <span className="text-[11px] font-medium text-slate-400">
            {match.venue}
          </span>
        </div>

        <span className="font-mono text-xs text-slate-400">
          seq <strong className="text-[#B7F34A]">#{lastSeq}</strong>
        </span>
      </div>

      {/* Main Broadcast Score Focal Area */}
      <div className="mt-5 flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-slate-400">
            {match.title} · Innings {match.currentInnings} of 2
          </p>

          <div className="mt-2.5 flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#B7F34A] text-xs font-black text-[#07111F]">
              {teamCode(match.battingTeam)}
            </span>
            <div>
              <h1 className="text-lg font-extrabold text-white sm:text-xl">
                {match.battingTeam}{" "}
                <span className="font-normal text-slate-400">
                  vs {match.bowlingTeam}
                </span>
              </h1>
              {runsNeeded !== null ? (
                <p className="text-xs font-medium text-[#B7F34A]">
                  Need {runsNeeded} run{runsNeeded === 1 ? "" : "s"} from{" "}
                  {ballsRemaining} ball{ballsRemaining === 1 ? "" : "s"}
                </p>
              ) : null}
            </div>
          </div>

          <div
            aria-live="polite"
            aria-atomic="true"
            className="mt-4 flex flex-wrap items-baseline gap-3"
          >
            <AnimatePresence mode="popLayout">
              <motion.span
                key={`${match.runs}-${match.wickets}`}
                initial={{ opacity: 0.4, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 6 }}
                transition={{ duration: 0.2 }}
                className="text-5xl font-black leading-none tracking-tight tabular-nums text-white sm:text-6xl"
              >
                {match.runs}/{match.wickets}
              </motion.span>
            </AnimatePresence>
            <span className="text-xl font-bold tabular-nums text-slate-300">
              ({match.overs} ov)
            </span>
            {latestBall?.eventType === "WICKET" ? (
              <Badge variant="danger">Wicket</Badge>
            ) : null}
            {latestBall?.eventType === "SIX" ? (
              <Badge variant="lime">Maximum</Badge>
            ) : null}
          </div>
        </div>

        {/* Metrics Grid */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:min-w-[300px]">
          <div className="rounded-xl border border-slate-400/12 bg-[#07111F]/80 px-4 py-3 text-center">
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
              CRR
            </p>
            <p className="mt-0.5 text-xl font-extrabold tabular-nums text-[#B7F34A]">
              {match.runRate.toFixed(2)}
            </p>
          </div>
          <div className="rounded-xl border border-slate-400/12 bg-[#07111F]/80 px-4 py-3 text-center">
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
              {match.targetRuns !== null ? "Target" : "Overs"}
            </p>
            <p className="mt-0.5 text-xl font-extrabold tabular-nums text-white">
              {match.targetRuns !== null ? match.targetRuns : match.oversLimit}
            </p>
          </div>
          <div className="col-span-2 rounded-xl border border-slate-400/12 bg-[#07111F]/80 px-4 py-3 text-center sm:col-span-1">
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
              {requiredRunRate !== null ? "RRR" : "Status"}
            </p>
            <p className="mt-0.5 truncate text-xl font-extrabold tabular-nums text-slate-100">
              {requiredRunRate !== null ? requiredRunRate : match.overs}
            </p>
          </div>
        </div>
      </div>

      {/* On-field context + Recent Balls Strip */}
      <div className="mt-5 flex flex-col gap-3 border-t border-slate-400/12 pt-4">
        {latestBall ? (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-300">
            <span>
              <span className="text-slate-500">Batter:</span>{" "}
              <strong className="text-white">{latestBall.batsmanName}</strong>
            </span>
            <span>
              <span className="text-slate-500">Bowler:</span>{" "}
              <strong className="text-white">{latestBall.bowlerName}</strong>
            </span>
          </div>
        ) : null}
        <RecentBallsStrip balls={balls} />
      </div>

      {wsError ? (
        <p
          role="status"
          className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
        >
          {wsError}
        </p>
      ) : null}
    </Card>
  );
}
