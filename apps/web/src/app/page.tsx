"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { motion } from "framer-motion";
import type { LeaderboardEntry, MatchSummary } from "@krikbuzz/shared";
import { api } from "@/lib/api";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";

function teamInitials(name: string): string {
  return name
    .split(/\s+/)
    .map((word) => word[0] ?? "")
    .join("")
    .slice(0, 3)
    .toUpperCase();
}

function MatchCard({ match }: { match: MatchSummary }) {
  const statusVariant =
    match.status === "LIVE"
      ? "live"
      : match.status === "COMPLETED"
        ? "neutral"
        : "warning";

  return (
    <Link
      href={`/matches/${encodeURIComponent(match.id)}`}
      className="group block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B7F34A]"
    >
      <Card className="h-full p-5 transition duration-200 hover:-translate-y-0.5 hover:border-[#B7F34A]/45">
        <div className="flex items-center justify-between gap-2">
          <Badge variant={statusVariant}>
            {match.status === "LIVE" ? (
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#F05252]"
              />
            ) : null}
            {match.status}
          </Badge>
          <span className="truncate text-[11px] font-medium text-slate-400">
            {match.venue}
          </span>
        </div>

        <h3 className="mt-4 text-base font-bold text-white transition group-hover:text-[#B7F34A]">
          {match.title}
        </h3>

        <div className="mt-4 space-y-2.5 border-t border-slate-400/12 pt-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#17263A] text-[10px] font-black text-slate-100">
                {teamInitials(match.battingTeam)}
              </span>
              <span className="text-sm font-semibold text-white">
                {match.battingTeam}
              </span>
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#B7F34A]">
                Bat
              </span>
            </div>
            <p className="text-lg font-extrabold tabular-nums text-white">
              {match.runs}/{match.wickets}
              <span className="ml-1.5 text-xs font-medium text-slate-400">
                ({match.overs})
              </span>
            </p>
          </div>

          <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
            <div className="flex items-center gap-2.5">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#07111F] text-[10px] font-bold text-slate-300">
                {teamInitials(match.bowlingTeam)}
              </span>
              <span>{match.bowlingTeam}</span>
            </div>
            <span className="tabular-nums">
              CRR {match.runRate.toFixed(2)}
              {match.targetRuns !== null ? ` · Target ${match.targetRuns}` : ""}
            </span>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between text-[11px] font-semibold">
          <span className="font-mono text-slate-500">seq #{match.lastSeq}</span>
          <span className="text-[#B7F34A] group-hover:underline">
            Open Match Centre →
          </span>
        </div>
      </Card>
    </Link>
  );
}

export default function HomePage() {
  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await api.getMatches();
      setMatches(list);
      const featured =
        list.find((m) => m.status === "LIVE") ?? list[0] ?? null;
      if (featured) {
        try {
          const lb = await api.getLeaderboard(featured.id);
          setLeaderboard(lb.slice(0, 5));
        } catch {
          setLeaderboard([]);
        }
      } else {
        setLeaderboard([]);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load live matches."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const featured =
    matches.find((m) => m.status === "LIVE") ?? matches[0] ?? null;

  return (
    <main className="mx-auto max-w-7xl space-y-10 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      {/* Featured Live Match Hero */}
      <motion.section
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
        className="broadcast-surface relative overflow-hidden rounded-3xl border border-slate-400/15 bg-[#101D2D] p-6 sm:p-10"
      >
        <div className="flex flex-col gap-8 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-2xl space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              {featured?.status === "LIVE" ? (
                <Badge variant="live">
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#F05252]"
                  />
                  LIVE NOW
                </Badge>
              ) : (
                <Badge variant="lime">India AI Open · Round 2</Badge>
              )}
              <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                Real-Time Cricket Broadcast
              </span>
            </div>

            {featured ? (
              <>
                <h1 className="text-3xl font-extrabold tracking-tight text-white sm:text-5xl">
                  {featured.title}
                </h1>
                <p className="text-sm text-slate-300 sm:text-base">
                  {featured.venue} · Innings {featured.currentInnings} ·{" "}
                  {featured.oversLimit} overs match
                </p>

                <div className="flex flex-wrap items-center gap-4 pt-1">
                  <div className="rounded-2xl border border-slate-400/15 bg-[#07111F]/90 px-5 py-3">
                    <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                      {featured.battingTeam} Batting
                    </p>
                    <p className="mt-0.5 text-3xl font-black tabular-nums text-white sm:text-4xl">
                      {featured.runs}/{featured.wickets}
                      <span className="ml-2 text-base font-semibold text-slate-400">
                        ({featured.overs} ov)
                      </span>
                    </p>
                  </div>

                  <div className="rounded-2xl border border-slate-400/15 bg-[#07111F]/90 px-5 py-3">
                    <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                      Run Rate
                    </p>
                    <p className="mt-0.5 text-3xl font-black tabular-nums text-[#B7F34A]">
                      {featured.runRate.toFixed(2)}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-3 pt-2">
                  <Link
                    href={`/matches/${encodeURIComponent(featured.id)}`}
                    className="inline-flex min-h-[44px] items-center rounded-xl bg-[#B7F34A] px-6 py-2.5 text-sm font-extrabold text-[#07111F] transition hover:bg-[#c8f76c] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B7F34A]"
                  >
                    Enter Live Match Centre
                  </Link>
                  <Link
                    href={`/matches/${encodeURIComponent(featured.id)}?tab=predictions`}
                    className="inline-flex min-h-[44px] items-center rounded-xl border border-[#22344D] bg-[#17263A] px-5 py-2.5 text-sm font-semibold text-slate-100 transition hover:border-[#B7F34A]/50"
                  >
                    Predict Next Over
                  </Link>
                </div>
              </>
            ) : (
              <>
                <h1 className="text-3xl font-extrabold tracking-tight text-white sm:text-5xl">
                  Precision Cricket.{" "}
                  <span className="text-[#B7F34A]">Every Ball Live.</span>
                </h1>
                <p className="text-sm text-slate-300 sm:text-base">
                  Deterministic scoring, sequence-replayed WebSockets, over
                  predictions, AI-moderated stadium chat, and grounded match Q&amp;A.
                </p>
                <div className="flex flex-wrap gap-3 pt-2">
                  <Link
                    href="/matches/demo"
                    className="inline-flex min-h-[44px] items-center rounded-xl bg-[#B7F34A] px-6 py-2.5 text-sm font-extrabold text-[#07111F] transition hover:bg-[#c8f76c]"
                  >
                    Open Match Centre
                  </Link>
                  <Link
                    href="/signup"
                    className="inline-flex min-h-[44px] items-center rounded-xl border border-[#22344D] bg-[#17263A] px-5 py-2.5 text-sm font-semibold text-slate-100 transition hover:border-[#B7F34A]/50"
                  >
                    Create Fan Account
                  </Link>
                </div>
              </>
            )}
          </div>

          {/* Right-side compact match intel */}
          {featured ? (
            <div className="w-full rounded-2xl border border-slate-400/15 bg-[#07111F]/80 p-5 lg:max-w-xs">
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#B7F34A]">
                Broadcast Telemetry
              </p>
              <dl className="mt-4 space-y-3 text-sm">
                <div className="flex items-center justify-between border-b border-slate-400/10 pb-2">
                  <dt className="text-slate-400">Sequence</dt>
                  <dd className="font-mono font-bold text-white">
                    #{featured.lastSeq}
                  </dd>
                </div>
                <div className="flex items-center justify-between border-b border-slate-400/10 pb-2">
                  <dt className="text-slate-400">Bowling</dt>
                  <dd className="font-semibold text-slate-200">
                    {featured.bowlingTeam}
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-slate-400">Target</dt>
                  <dd className="font-bold tabular-nums text-white">
                    {featured.targetRuns !== null
                      ? featured.targetRuns
                      : "1st Innings"}
                  </dd>
                </div>
              </dl>
            </div>
          ) : null}
        </div>
      </motion.section>

      {/* Match Discovery + Leaderboard Preview */}
      <div className="grid gap-6 lg:grid-cols-3">
        <section
          aria-labelledby="matches-heading"
          className="space-y-4 lg:col-span-2"
        >
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">
                Match Discovery
              </p>
              <h2
                id="matches-heading"
                className="text-xl font-bold tracking-tight text-white"
              >
                Active &amp; Scheduled Matches
              </h2>
            </div>
            <Button variant="secondary" onClick={loadData} disabled={loading}>
              Refresh
            </Button>
          </div>

          {loading ? (
            <div className="grid gap-4 sm:grid-cols-2">
              {[1, 2].map((key) => (
                <div
                  key={key}
                  className="h-48 animate-pulse rounded-2xl border border-slate-400/12 bg-[#101D2D]"
                />
              ))}
            </div>
          ) : error ? (
            <Card className="p-8 text-center">
              <p className="text-sm font-semibold text-red-400">{error}</p>
              <Button variant="secondary" onClick={loadData} className="mt-4">
                Try again
              </Button>
            </Card>
          ) : matches.length === 0 ? (
            <Card className="p-10 text-center">
              <p className="text-sm font-bold text-slate-200">
                No matches available yet
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Seed the production database to initialize the demo match.
              </p>
            </Card>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {matches.map((match) => (
                <MatchCard key={match.id} match={match} />
              ))}
            </div>
          )}
        </section>

        {/* Leaderboard Preview */}
        <aside aria-labelledby="lb-preview-heading" className="space-y-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">
              Predictions
            </p>
            <h2
              id="lb-preview-heading"
              className="text-xl font-bold tracking-tight text-white"
            >
              Top Predictors
            </h2>
          </div>

          <Card className="p-5">
            {loading ? (
              <div className="space-y-3">
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-10 animate-pulse rounded-xl bg-[#17263A]"
                  />
                ))}
              </div>
            ) : leaderboard.length === 0 ? (
              <div className="py-6 text-center">
                <p className="text-sm font-semibold text-slate-200">
                  Leaderboard awaits first settled over
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Score 10 pts for exact run bucket, 3 pts for adjacent.
                </p>
                <Link
                  href={`/matches/${encodeURIComponent(featured?.id ?? "demo")}?tab=predictions`}
                  className="mt-4 inline-flex text-xs font-bold text-[#B7F34A] hover:underline"
                >
                  Make a prediction →
                </Link>
              </div>
            ) : (
              <ul className="space-y-2">
                {leaderboard.map((entry) => (
                  <li
                    key={entry.userId}
                    className="flex items-center justify-between rounded-xl border border-slate-400/12 bg-[#07111F]/70 px-3.5 py-2.5 text-xs"
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`flex h-6 w-6 items-center justify-center rounded-md font-mono text-[11px] font-bold ${
                          entry.rank === 1
                            ? "bg-[#B7F34A] text-[#07111F]"
                            : "bg-[#17263A] text-slate-300"
                        }`}
                      >
                        {entry.rank}
                      </span>
                      <span className="font-semibold text-slate-100">
                        {entry.displayName}
                      </span>
                    </div>
                    <span className="font-bold tabular-nums text-[#B7F34A]">
                      {entry.totalPoints} pts
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </aside>
      </div>
    </main>
  );
}
