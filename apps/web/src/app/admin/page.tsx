"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { MatchSummary } from "@krikbuzz/shared";
import { api } from "@/lib/api";
import { useAuthStore } from "@/store/useAuthStore";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";

export default function AdminDashboardPage() {
  const user = useAuthStore((s) => s.user);
  const token = useAuthStore((s) => s.token);
  const hydrated = useAuthStore((s) => s.hydrated);
  const hydrate = useAuthStore((s) => s.hydrate);

  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyMatch, setBusyMatch] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  const loadMatches = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setMatches(await api.getMatches());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load matches.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMatches();
  }, [loadMatches]);

  async function runSimulation(
    matchId: string,
    action: "start" | "stop" | "step"
  ) {
    if (!token) return;
    setBusyMatch(matchId);
    setError(null);
    setMessage(null);
    try {
      const res = await api.simulate(
        matchId,
        action === "start" ? { action, intervalMs: 2500 } : { action },
        token
      );
      setMessage(
        `Match "${matchId}": ${action.toUpperCase()} confirmed · running=${String(res.running)} · seq #${res.lastSeq}`
      );
      await loadMatches();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Simulation command failed."
      );
    } finally {
      setBusyMatch(null);
    }
  }

  if (!hydrated) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-12">
        <div className="h-40 animate-pulse rounded-2xl border border-slate-400/12 bg-[#101D2D]" />
      </main>
    );
  }

  if (!user || !token) {
    return (
      <main className="mx-auto max-w-md px-4 py-16">
        <Card className="p-8 text-center">
          <Badge variant="warning">Authentication Required</Badge>
          <h1 className="mt-3 text-xl font-bold text-white">Sign in required</h1>
          <p className="mt-2 text-sm text-slate-400">
            Simulator controls require an authenticated administrator session.
          </p>
          <Link
            href="/login"
            className="mt-5 inline-flex min-h-[40px] items-center rounded-xl bg-[#B7F34A] px-5 py-2 text-sm font-bold text-[#07111F] hover:bg-[#c8f76c]"
          >
            Go to login
          </Link>
        </Card>
      </main>
    );
  }

  if (user.role !== "ADMIN") {
    return (
      <main className="mx-auto max-w-md px-4 py-16">
        <Card className="p-8 text-center">
          <Badge variant="danger">403 Forbidden</Badge>
          <h1 className="mt-3 text-xl font-bold text-white">
            Administrator access only
          </h1>
          <p className="mt-2 text-sm text-slate-400">
            Signed in as {user.email} ({user.role}). Match simulation is strictly
            enforced server-side for ADMIN accounts.
          </p>
          <Link
            href="/matches/demo"
            className="mt-5 inline-flex min-h-[40px] items-center rounded-xl border border-[#22344D] bg-[#17263A] px-5 py-2 text-sm font-semibold text-slate-200 hover:border-[#B7F34A]/50"
          >
            Return to Live Centre
          </Link>
        </Card>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Badge variant="warning">Broadcast Control Room</Badge>
          <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-white">
            Admin Simulator
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Control autonomous delivery loops (≤ 3s interval, monotonic sequence).
          </p>
        </div>
        <Button variant="secondary" onClick={loadMatches} disabled={loading}>
          Refresh Matches
        </Button>
      </div>

      {message ? (
        <p
          role="status"
          className="rounded-xl border border-[#B7F34A]/35 bg-[#B7F34A]/10 px-4 py-3 text-xs font-medium text-[#B7F34A]"
        >
          {message}
        </p>
      ) : null}
      {error ? (
        <p
          role="alert"
          className="rounded-xl border border-[#F05252]/35 bg-[#F05252]/10 px-4 py-3 text-xs font-medium text-red-300"
        >
          {error}
        </p>
      ) : null}

      {loading ? (
        <div className="h-44 animate-pulse rounded-2xl border border-slate-400/12 bg-[#101D2D]" />
      ) : matches.length === 0 ? (
        <Card className="p-10 text-center text-sm text-slate-400">
          No matches found in PostgreSQL. Run the seed script first.
        </Card>
      ) : (
        <div className="space-y-4">
          {matches.map((match) => (
            <Card key={match.id} className="p-6">
              <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={match.status === "LIVE" ? "live" : "neutral"}>
                      {match.status}
                    </Badge>
                    <span className="font-mono text-[11px] text-slate-400">
                      id: {match.id}
                    </span>
                  </div>
                  <h2 className="mt-2.5 text-lg font-bold text-white">
                    {match.title}
                  </h2>
                  <p className="mt-1 text-xs tabular-nums text-slate-300">
                    {match.battingTeam} {match.runs}/{match.wickets} ({match.overs} ov) ·
                    CRR {match.runRate.toFixed(2)} ·{" "}
                    <span className="font-mono text-[#B7F34A]">
                      seq #{match.lastSeq}
                    </span>
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button
                    disabled={busyMatch === match.id}
                    onClick={() => runSimulation(match.id, "start")}
                  >
                    Start Auto (2.5s)
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={busyMatch === match.id}
                    onClick={() => runSimulation(match.id, "step")}
                  >
                    Step 1 Ball
                  </Button>
                  <Button
                    variant="danger"
                    disabled={busyMatch === match.id}
                    onClick={() => runSimulation(match.id, "stop")}
                  >
                    Stop
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </main>
  );
}
