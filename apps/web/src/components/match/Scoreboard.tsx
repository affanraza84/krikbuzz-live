"use client";

import { motion, AnimatePresence } from "framer-motion";
import type { MatchSummary } from "@krikbuzz/shared";
import type { ConnectionStatus } from "@/store/useMatchStore";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";

interface ScoreboardProps {
  match: MatchSummary;
  lastSeq: number;
  connectionStatus: ConnectionStatus;
  wsError: string | null;
}

const WS_LABELS: Record<ConnectionStatus, { text: string; variant: "success" | "warning" | "danger" | "neutral" }> = {
  live: { text: "WS LIVE", variant: "success" },
  connecting: { text: "CONNECTING", variant: "warning" },
  reconnecting: { text: "RECONNECTING", variant: "warning" },
  auth_required: { text: "SIGN IN FOR LIVE WS", variant: "neutral" },
  error: { text: "WS ERROR", variant: "danger" },
  idle: { text: "IDLE", variant: "neutral" },
};

export function Scoreboard({
  match,
  lastSeq,
  connectionStatus,
  wsError,
}: ScoreboardProps) {
  const wsMeta = WS_LABELS[connectionStatus];

  return (
    <Card className="overflow-hidden border-slate-800 bg-gradient-to-br from-[#0e1729] via-[#0b1220] to-emerald-950/30 p-6 sm:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={match.status === "LIVE" ? "live" : "warning"}>
            {match.status === "LIVE" ? (
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-rose-400" />
            ) : null}
            {match.status}
          </Badge>
          <Badge variant={wsMeta.variant}>{wsMeta.text}</Badge>
        </div>
        <span className="text-xs text-slate-400">
          seq <span className="font-mono font-semibold text-emerald-400">#{lastSeq}</span>
        </span>
      </div>

      <div className="mt-5 flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium uppercase tracking-widest text-slate-400">
            {match.title} · {match.venue}
          </p>
          <h1 className="mt-1 text-xl font-bold text-slate-100">
            {match.battingTeam}{" "}
            <span className="text-sm font-normal text-slate-400">
              vs {match.bowlingTeam} (Inn {match.currentInnings})
            </span>
          </h1>

          <div className="mt-3 flex items-baseline gap-3">
            <AnimatePresence mode="popLayout">
              <motion.span
                key={`${match.runs}-${match.wickets}`}
                initial={{ opacity: 0.4, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 6 }}
                transition={{ duration: 0.2 }}
                className="text-5xl font-black tracking-tight tabular-nums text-white sm:text-6xl"
              >
                {match.runs}/{match.wickets}
              </motion.span>
            </AnimatePresence>
            <span className="text-lg font-semibold tabular-nums text-slate-300">
              ({match.overs} ov)
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4 rounded-xl border border-slate-800/80 bg-slate-950/60 px-5 py-3 text-center sm:min-w-[220px]">
          <div>
            <p className="text-[11px] uppercase tracking-wider text-slate-400">
              CRR
            </p>
            <p className="mt-0.5 text-xl font-bold tabular-nums text-emerald-400">
              {match.runRate.toFixed(2)}
            </p>
          </div>
          <div>
            <p className="text-[11px] uppercase tracking-wider text-slate-400">
              {match.targetRuns !== null ? "Target" : "Overs Limit"}
            </p>
            <p className="mt-0.5 text-xl font-bold tabular-nums text-white">
              {match.targetRuns !== null ? match.targetRuns : match.oversLimit}
            </p>
          </div>
        </div>
      </div>

      {wsError ? (
        <p role="status" className="mt-4 text-xs text-amber-300">
          {wsError}
        </p>
      ) : null}
    </Card>
  );
}
