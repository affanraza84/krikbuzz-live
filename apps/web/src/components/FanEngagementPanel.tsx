"use client";

import { useState, type FormEvent } from "react";
import {
  PREDICTION_BUCKET_LABELS,
  PREDICTION_OPTIONS,
  type ApiErrorBody,
  type ChatMessage,
  type LeaderboardEntry,
  type PredictionOption,
} from "@krikbuzz/shared";

interface FanEngagementPanelProps {
  matchId: string;
  apiBaseUrl: string;
  authToken?: string;
}

export function FanEngagementPanel({
  matchId,
  apiBaseUrl,
  authToken,
}: FanEngagementPanelProps) {
  const [overNumber, setOverNumber] = useState("2");
  const [option, setOption] = useState<PredictionOption>("RUNS_6_10");
  const [predLoading, setPredLoading] = useState(false);
  const [predError, setPredError] = useState<string | null>(null);
  const [predSuccess, setPredSuccess] = useState<string | null>(null);

  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [lbLoading, setLbLoading] = useState(false);
  const [lbError, setLbError] = useState<string | null>(null);

  const [chatInput, setChatInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  async function submitPrediction(event: FormEvent) {
    event.preventDefault();
    setPredError(null);
    setPredSuccess(null);

    const parsedOver = Number(overNumber);
    if (!Number.isInteger(parsedOver) || parsedOver < 1 || parsedOver > 50) {
      setPredError("Enter a valid over number between 1 and 50.");
      return;
    }

    if (!authToken) {
      setPredError("Sign in as a fan to submit a prediction.");
      return;
    }

    setPredLoading(true);
    try {
      const response = await fetch(
        `${apiBaseUrl}/api/matches/${encodeURIComponent(matchId)}/predictions`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({
            innings: 1,
            overNumber: parsedOver,
            option,
          }),
        }
      );

      if (!response.ok) {
        const err = (await response.json().catch(() => null)) as ApiErrorBody | null;
        setPredError(err?.error.message ?? "Could not submit prediction.");
        return;
      }

      setPredSuccess(
        `Locked in ${PREDICTION_BUCKET_LABELS[option]} for over ${parsedOver}.`
      );
    } catch {
      setPredError("Network error while submitting prediction.");
    } finally {
      setPredLoading(false);
    }
  }

  async function loadLeaderboard() {
    setLbError(null);
    setLbLoading(true);
    try {
      const response = await fetch(
        `${apiBaseUrl}/api/matches/${encodeURIComponent(matchId)}/leaderboard`
      );
      if (!response.ok) {
        const err = (await response.json().catch(() => null)) as ApiErrorBody | null;
        setLbError(err?.error.message ?? "Failed to load leaderboard.");
        return;
      }
      const data = (await response.json()) as LeaderboardEntry[];
      setLeaderboard(data);
    } catch {
      setLbError("Network error while loading leaderboard.");
    } finally {
      setLbLoading(false);
    }
  }

  async function submitChat(event: FormEvent) {
    event.preventDefault();
    setChatError(null);

    const trimmed = chatInput.trim();
    if (!trimmed) {
      setChatError("Type a message before sending.");
      return;
    }
    if (trimmed.length > 500) {
      setChatError("Messages must be 500 characters or fewer.");
      return;
    }
    if (!authToken) {
      setChatError("Sign in as a fan to join the match chat.");
      return;
    }

    setChatLoading(true);
    try {
      const response = await fetch(
        `${apiBaseUrl}/api/matches/${encodeURIComponent(matchId)}/chat`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({ content: trimmed }),
        }
      );

      if (!response.ok) {
        const err = (await response.json().catch(() => null)) as ApiErrorBody | null;
        if (response.status === 422) {
          setChatError(
            err?.error.message ?? "Message blocked by AI moderation."
          );
          return;
        }
        if (response.status === 429) {
          setChatError("Slow down — limit is 5 messages every 10 seconds.");
          return;
        }
        setChatError(err?.error.message ?? "Failed to send message.");
        return;
      }

      const saved = (await response.json()) as ChatMessage;
      setMessages((prev) => [...prev, saved]);
      setChatInput("");
    } catch {
      setChatError("Network error while sending message.");
    } finally {
      setChatLoading(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
          Next-Over Prediction
        </h2>
        <p className="mt-1 text-xs text-slate-400">
          10 pts exact bucket · 3 pts adjacent · Locks as soon as the over begins.
        </p>

        <form onSubmit={submitPrediction} className="mt-4 space-y-4">
          <label className="block text-xs font-medium text-slate-300">
            Target Over
            <input
              type="number"
              min={1}
              max={50}
              value={overNumber}
              onChange={(e) => setOverNumber(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none"
            />
          </label>

          <div className="grid grid-cols-3 gap-2">
            {PREDICTION_OPTIONS.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setOption(item)}
                className={`rounded-lg border px-2 py-2 text-xs font-medium transition ${
                  option === item
                    ? "border-emerald-500 bg-emerald-500/20 text-emerald-200"
                    : "border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500"
                }`}
              >
                {PREDICTION_BUCKET_LABELS[item]}
              </button>
            ))}
          </div>

          {predError ? (
            <p role="alert" className="text-xs text-rose-400">
              {predError}
            </p>
          ) : null}
          {predSuccess ? (
            <p role="status" className="text-xs text-emerald-400">
              {predSuccess}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={predLoading}
            className="w-full rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {predLoading ? "Submitting..." : "Submit Prediction"}
          </button>
        </form>

        <div className="mt-6 border-t border-slate-800 pt-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Leaderboard
            </h3>
            <button
              type="button"
              onClick={loadLeaderboard}
              disabled={lbLoading}
              className="text-xs font-medium text-emerald-400 hover:text-emerald-300 disabled:opacity-60"
            >
              {lbLoading ? "Loading..." : "Refresh"}
            </button>
          </div>

          {lbError ? (
            <p role="alert" className="mt-3 text-xs text-rose-400">
              {lbError}
            </p>
          ) : null}

          {!lbLoading && leaderboard.length === 0 ? (
            <p className="mt-3 text-xs text-slate-500">
              No settled predictions yet. Scores appear after an over finishes.
            </p>
          ) : (
            <ul className="mt-3 space-y-2 text-xs">
              {leaderboard.map((entry) => (
                <li
                  key={entry.userId}
                  className="flex items-center justify-between rounded-lg bg-slate-950/70 px-3 py-2 text-slate-200"
                >
                  <span>
                    #{entry.rank} {entry.displayName}
                  </span>
                  <span className="font-semibold text-emerald-400">
                    {entry.totalPoints} pts
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="flex flex-col rounded-2xl border border-slate-800 bg-slate-900/60 p-6">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
          Live Fan Chat
        </h2>
        <p className="mt-1 text-xs text-slate-400">
          5 messages / 10s limit · AI moderated (abusive messages return 422).
        </p>

        <div className="mt-4 min-h-[180px] flex-1 space-y-2 overflow-y-auto rounded-lg border border-slate-800 bg-slate-950/60 p-3">
          {messages.length === 0 ? (
            <p className="text-xs text-slate-500">
              No chat messages yet. Start the conversation respectfully.
            </p>
          ) : (
            messages.map((msg) => (
              <div key={msg.id} className="text-xs text-slate-200">
                <span className="font-semibold text-emerald-400">
                  {msg.displayName}:
                </span>{" "}
                <span>{msg.content}</span>
              </div>
            ))
          )}
        </div>

        <form onSubmit={submitChat} className="mt-4 space-y-2">
          <div className="flex gap-2">
            <input
              type="text"
              value={chatInput}
              maxLength={500}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder="React to the latest ball..."
              className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={chatLoading}
              className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {chatLoading ? "Sending..." : "Send"}
            </button>
          </div>
          {chatError ? (
            <p role="alert" className="text-xs text-rose-400">
              {chatError}
            </p>
          ) : null}
        </form>
      </section>
    </div>
  );
}
