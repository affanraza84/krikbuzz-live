"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { motion } from "framer-motion";
import type { MatchSummary } from "@krikbuzz/shared";
import { api } from "@/lib/api";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";

export default function HomePage() {
  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadMatches = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getMatches();
      setMatches(data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load live matches."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMatches();
  }, [loadMatches]);

  return (
    <main className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35 }}
        className="relative overflow-hidden rounded-3xl border border-slate-800/90 bg-gradient-to-br from-slate-900 via-[#0d1526] to-emerald-950/40 p-8 sm:p-12"
      >
        <Badge variant="success">India AI Open · Round 2</Badge>
        <h1 className="mt-4 max-w-2xl text-4xl font-extrabold tracking-tight text-white sm:text-5xl">
          Every ball. Every sequence.{" "}
          <span className="text-emerald-400">Zero drift.</span>
        </h1>
        <p className="mt-4 max-w-xl text-base text-slate-300">
          Real-time cricket broadcasting powered by deterministic scoring,
          native WebSocket sequence replay, live over predictions, AI-moderated
          fan chat, and grounded match Q&amp;A.
        </p>
        <div className="mt-7 flex flex-wrap gap-3">
          <Link
            href="/matches/demo"
            className="inline-flex items-center rounded-xl bg-emerald-500 px-5 py-3 text-sm font-bold text-slate-950 transition hover:bg-emerald-400"
          >
            Open Demo Match Centre
          </Link>
          <Link
            href="/signup"
            className="inline-flex items-center rounded-xl border border-slate-700 bg-slate-900/80 px-5 py-3 text-sm font-semibold text-slate-200 transition hover:border-slate-500 hover:text-white"
          >
            Create Fan Account
          </Link>
        </div>
      </motion.section>

      <section aria-labelledby="matches-heading" className="mt-12">
        <div className="flex items-center justify-between gap-4">
          <h2
            id="matches-heading"
            className="text-xl font-bold tracking-tight text-white"
          >
            Live &amp; Upcoming Matches
          </h2>
          <Button variant="secondary" onClick={loadMatches} disabled={loading}>
            Refresh
          </Button>
        </div>

        {loading ? (
          <div className="mt-6 grid gap-5 md:grid-cols-2">
            {[1, 2].map((key) => (
              <div
                key={key}
                className="h-44 animate-pulse rounded-2xl border border-slate-800 bg-slate-900/50"
              />
            ))}
          </div>
        ) : error ? (
          <Card className="mt-6 p-8 text-center">
            <p className="text-sm font-medium text-rose-400">{error}</p>
            <Button variant="secondary" onClick={loadMatches} className="mt-4">
              Try again
            </Button>
          </Card>
        ) : matches.length === 0 ? (
          <Card className="mt-6 p-10 text-center">
            <p className="text-sm font-semibold text-slate-200">
              No matches available yet
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Run the backend seed script to initialize the demo match.
            </p>
          </Card>
        ) : (
          <div className="mt-6 grid gap-5 md:grid-cols-2">
            {matches.map((match) => (
              <Link
                key={match.id}
                href={`/matches/${encodeURIComponent(match.id)}`}
                className="group block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                <Card className="p-6 transition group-hover:border-emerald-500/50">
                  <div className="flex items-center justify-between gap-2">
                    <Badge
                      variant={
                        match.status === "LIVE"
                          ? "live"
                          : match.status === "COMPLETED"
                            ? "neutral"
                            : "warning"
                      }
                    >
                      {match.status === "LIVE" ? (
                        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-rose-400" />
                      ) : null}
                      {match.status}
                    </Badge>
                    <span className="text-xs text-slate-400">
                      {match.venue}
                    </span>
                  </div>

                  <h3 className="mt-4 text-lg font-bold text-white group-hover:text-emerald-300">
                    {match.title}
                  </h3>

                  <div className="mt-4 flex items-end justify-between border-t border-slate-800/80 pt-4">
                    <div>
                      <p className="text-xs uppercase tracking-wider text-slate-400">
                        {match.battingTeam} Batting
                      </p>
                      <p className="mt-0.5 text-2xl font-extrabold tabular-nums text-white">
                        {match.runs}/{match.wickets}
                        <span className="ml-2 text-sm font-medium text-slate-400">
                          ({match.overs} ov)
                        </span>
                      </p>
                    </div>
                    <div className="text-right text-xs text-slate-400">
                      <p>CRR {match.runRate.toFixed(2)}</p>
                      <p className="mt-0.5 text-emerald-400">seq #{match.lastSeq}</p>
                    </div>
                  </div>
                </Card>
              </Link>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
