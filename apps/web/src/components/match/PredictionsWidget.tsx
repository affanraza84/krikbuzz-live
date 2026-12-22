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
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";

interface PredictionsWidgetProps {
  match: MatchSummary;
  leaderboard: LeaderboardEntry[];
  onRefreshLeaderboard: () => Promise<void>;
  showForm?: boolean;
}

export function PredictionsWidget({
  match,
  leaderboard,
  onRefreshLeaderboard,
  showForm = true,
}: PredictionsWidgetProps) {
  const token = useAuthStore((s) => s.token);
  const currentUser = useAuthStore((s) => s.user);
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
    if (
      !Number.isInteger(parsedOver) ||
      parsedOver < 1 ||
      parsedOver > match.oversLimit
    ) {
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
        `Locked in ${PREDICTION_BUCKET_LABELS[option]} for Innings ${match.currentInnings}, Over ${parsedOver}.`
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
      {showForm ? (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-white">
                How many runs in the next over?
              </h3>
              <p className="mt-0.5 text-xs text-slate-400">
                10 pts exact bucket · 3 pts adjacent · Locked immediately when the over begins.
              </p>
            </div>
            <Badge variant="lime">Inn {match.currentInnings}</Badge>
          </div>

          <label className="block text-xs font-semibold text-slate-300">
            Target Over
            <Input
              type="number"
              min={1}
              max={match.oversLimit}
              value={overNumber}
              onChange={(e) => setOverNumber(e.target.value)}
              className="mt-1.5"
            />
          </label>

          <fieldset>
            <legend className="text-xs font-semibold text-slate-300">
              Select Run Bucket
            </legend>
            <div className="mt-2 grid grid-cols-3 gap-2.5">
              {PREDICTION_OPTIONS.map((item) => (
                <button
                  key={item}
                  type="button"
                  aria-pressed={option === item}
                  onClick={() => setOption(item)}
                  className={`min-h-[54px] rounded-xl border px-2 py-2.5 text-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B7F34A] ${
                    option === item
                      ? "border-[#B7F34A] bg-[#B7F34A]/15 text-[#B7F34A]"
                      : "border-[#22344D] bg-[#07111F] text-slate-200 hover:border-slate-500"
                  }`}
                >
                  <span className="block text-xs font-extrabold">
                    {PREDICTION_BUCKET_LABELS[item]}
                  </span>
                </button>
              ))}
            </div>
          </fieldset>

          {error ? (
            <p
              role="alert"
              className="rounded-lg border border-[#F05252]/35 bg-[#F05252]/10 px-3 py-2 text-xs text-red-300"
            >
              {error}
            </p>
          ) : null}
          {success ? (
            <p
              role="status"
              className="rounded-lg border border-[#B7F34A]/35 bg-[#B7F34A]/10 px-3 py-2 text-xs text-[#B7F34A]"
            >
              {success}
            </p>
          ) : null}

          <Button type="submit" disabled={submitting} className="w-full">
            {submitting ? "Confirming with server…" : "Lock Prediction"}
          </Button>
        </form>
      ) : null}

      <div className={showForm ? "border-t border-slate-400/12 pt-6" : ""}>
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#B7F34A]">
              Live Leaderboard
            </h3>
            <p className="mt-0.5 text-xs text-slate-400">
              Updates automatically after every 6 legal deliveries.
            </p>
          </div>
          <Button
            variant="subtle"
            onClick={onRefreshLeaderboard}
            className="px-3 py-1.5 text-xs"
          >
            Refresh
          </Button>
        </div>

        {leaderboard.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-slate-700 bg-[#07111F]/50 p-6 text-center text-xs text-slate-400">
            No settled predictions yet. Lock a prediction before an over begins to compete.
          </div>
        ) : (
          <ul className="mt-4 space-y-2">
            {leaderboard.map((entry) => {
              const isMe = currentUser?.id === entry.userId;
              return (
                <li
                  key={entry.userId}
                  className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-xs transition ${
                    isMe
                      ? "border-[#B7F34A]/60 bg-[#B7F34A]/10"
                      : "border-slate-400/12 bg-[#07111F]/70"
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span
                      className={`flex h-6 w-6 items-center justify-center rounded-md font-mono text-[11px] font-black ${
                        entry.rank === 1
                          ? "bg-[#B7F34A] text-[#07111F]"
                          : "bg-[#17263A] text-slate-300"
                      }`}
                    >
                      {entry.rank}
                    </span>
                    <div>
                      <p className="font-semibold text-white">
                        {entry.displayName}
                        {isMe ? (
                          <span className="ml-2 text-[10px] font-bold uppercase text-[#B7F34A]">
                            You
                          </span>
                        ) : null}
                      </p>
                      <p className="text-[10px] text-slate-400 tabular-nums">
                        {entry.correctPredictions}/{entry.totalPredictions} exact
                      </p>
                    </div>
                  </div>
                  <span className="text-sm font-black tabular-nums text-[#B7F34A]">
                    {entry.totalPoints} pts
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
