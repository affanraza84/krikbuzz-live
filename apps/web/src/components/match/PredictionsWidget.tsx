"use client";

import { useState, type FormEvent } from "react";
import {
  PREDICTION_BUCKET_LABELS,
  PREDICTION_OPTIONS,
  type LeaderboardEntry,
  type MatchSummary,
  type PredictionOption,
} from "@krikbuzz/shared";
import { api } from "@/lib/api";
import { useAuthStore } from "@/store/useAuthStore";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";

interface PredictionsWidgetProps {
  match: MatchSummary;
  leaderboard: LeaderboardEntry[];
  onRefreshLeaderboard: () => Promise<void>;
}

export function PredictionsWidget({
  match,
  leaderboard,
  onRefreshLeaderboard,
}: PredictionsWidgetProps) {
  const token = useAuthStore((s) => s.token);
  const nextOpenOver = Math.floor(match.ballsBowled / 6) + 2;

  const [overNumber, setOverNumber] = useState(String(nextOpenOver));
  const [option, setOption] = useState<PredictionOption>("RUNS_6_10");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    if (!token) {
      setError("Please sign in to submit an over prediction.");
      return;
    }

    const parsedOver = Number(overNumber);
    if (!Number.isInteger(parsedOver) || parsedOver < 1 || parsedOver > match.oversLimit) {
      setError(`Enter an over number between 1 and ${match.oversLimit}.`);
      return;
    }

    setSubmitting(true);
    try {
      await api.submitPrediction(
        match.id,
        {
          innings: match.currentInnings,
          overNumber: parsedOver,
          option,
        },
        token
      );
      setSuccess(
        `Locked: ${PREDICTION_BUCKET_LABELS[option]} for Innings ${match.currentInnings}, Over ${parsedOver}.`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to submit prediction."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-white">Predict Next Over</h3>
          <p className="mt-0.5 text-xs text-slate-400">
            10 pts exact · 3 pts adjacent · Locked immediately when the over begins.
          </p>
        </div>

        <label className="block text-xs font-medium text-slate-300">
          Target Over (Innings {match.currentInnings})
          <Input
            type="number"
            min={1}
            max={match.oversLimit}
            value={overNumber}
            onChange={(e) => setOverNumber(e.target.value)}
            className="mt-1"
          />
        </label>

        <fieldset>
          <legend className="text-xs font-medium text-slate-300">
            Run Bucket
          </legend>
          <div className="mt-2 grid grid-cols-3 gap-2">
            {PREDICTION_OPTIONS.map((item) => (
              <button
                key={item}
                type="button"
                aria-pressed={option === item}
                onClick={() => setOption(item)}
                className={`rounded-lg border px-2 py-2.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                  option === item
                    ? "border-emerald-500 bg-emerald-500/20 text-emerald-200"
                    : "border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500"
                }`}
              >
                {PREDICTION_BUCKET_LABELS[item]}
              </button>
            ))}
          </div>
        </fieldset>

        {error ? (
          <p role="alert" className="text-xs text-rose-400">
            {error}
          </p>
        ) : null}
        {success ? (
          <p role="status" className="text-xs text-emerald-400">
            {success}
          </p>
        ) : null}

        <Button type="submit" disabled={submitting} className="w-full">
          {submitting ? "Submitting…" : "Lock Prediction"}
        </Button>
      </form>

      <div className="border-t border-slate-800 pt-5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
            Live Leaderboard
          </h3>
          <Button
            variant="ghost"
            onClick={onRefreshLeaderboard}
            className="px-2 py-1 text-xs"
          >
            Refresh
          </Button>
        </div>

        {leaderboard.length === 0 ? (
          <p className="mt-3 text-xs text-slate-500">
            No settled predictions yet. Rankings update automatically after each over.
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {leaderboard.map((entry) => (
              <li
                key={entry.userId}
                className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-slate-950/70 px-3 py-2 text-xs"
              >
                <span className="font-medium text-slate-200">
                  <span className="mr-2 font-mono text-slate-500">#{entry.rank}</span>
                  {entry.displayName}
                </span>
                <span className="font-bold tabular-nums text-emerald-400">
                  {entry.totalPoints} pts
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
