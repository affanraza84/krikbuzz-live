"use client";

import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useMatchSocket } from "@/hooks/useMatchSocket";
import { useAuthStore } from "@/store/useAuthStore";
import { useMatchStore } from "@/store/useMatchStore";
import { BallTimeline } from "@/components/match/BallTimeline";
import { ChatAndAskRail } from "@/components/match/ChatAndAskRail";
import { PredictionsWidget } from "@/components/match/PredictionsWidget";
import { Scorecard } from "@/components/match/Scorecard";
import { Scoreboard } from "@/components/match/Scoreboard";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";

type CenterTab = "feed" | "scorecard" | "predictions";

export default function MatchCentrePage() {
  const params = useParams<{ id: string }>();
  const matchId = params.id ?? "demo";

  const token = useAuthStore((s) => s.token);
  const hydrate = useAuthStore((s) => s.hydrate);

  const match = useMatchStore((s) => s.match);
  const balls = useMatchStore((s) => s.balls);
  const lastSeq = useMatchStore((s) => s.lastSeq);
  const leaderboard = useMatchStore((s) => s.leaderboard);
  const chatMessages = useMatchStore((s) => s.chatMessages);
  const connectionStatus = useMatchStore((s) => s.connectionStatus);
  const wsError = useMatchStore((s) => s.wsError);

  const resetForMatch = useMatchStore((s) => s.resetForMatch);
  const setMatch = useMatchStore((s) => s.setMatch);
  const setBallsSnapshot = useMatchStore((s) => s.setBallsSnapshot);
  const setLeaderboard = useMatchStore((s) => s.setLeaderboard);
  const appendChatMessage = useMatchStore((s) => s.appendChatMessage);

  const [tab, setTab] = useState<CenterTab>("feed");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  const loadSnapshot = useCallback(async () => {
    setLoading(true);
    setError(null);
    resetForMatch(matchId);

    try {
      const [matchList, ballsRes, lbRes] = await Promise.all([
        api.getMatches(),
        api.getBallsSince(matchId, 0),
        api.getLeaderboard(matchId),
      ]);

      const found = matchList.find((m) => m.id === matchId) ?? null;
      if (!found) {
        setError(`Match "${matchId}" was not found.`);
        return;
      }

      setMatch(found);
      setBallsSnapshot(ballsRes.balls, ballsRes.lastSeq);
      setLeaderboard(lbRes);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load match centre."
      );
    } finally {
      setLoading(false);
    }
  }, [matchId, resetForMatch, setMatch, setBallsSnapshot, setLeaderboard]);

  useEffect(() => {
    void loadSnapshot();
  }, [loadSnapshot]);

  useMatchSocket(matchId, token);

  const refreshLeaderboard = useCallback(async () => {
    const lb = await api.getLeaderboard(matchId);
    setLeaderboard(lb);
  }, [matchId, setLeaderboard]);

  if (loading) {
    return (
      <main className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
        <div className="h-44 animate-pulse rounded-2xl border border-slate-800 bg-slate-900/50" />
        <div className="h-80 animate-pulse rounded-2xl border border-slate-800 bg-slate-900/50" />
      </main>
    );
  }

  if (error || !match) {
    return (
      <main className="mx-auto max-w-xl px-4 py-16">
        <Card className="p-8 text-center">
          <p className="text-sm font-semibold text-rose-400">
            {error ?? "Match unavailable"}
          </p>
          <Button variant="secondary" onClick={loadSnapshot} className="mt-4">
            Retry
          </Button>
        </Card>
      </main>
    );
  }

  const tabs: Array<{ id: CenterTab; label: string }> = [
    { id: "feed", label: "Live Feed" },
    { id: "scorecard", label: "Scorecard" },
    { id: "predictions", label: "Predictions" },
  ];

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <Scoreboard
        match={match}
        lastSeq={lastSeq}
        connectionStatus={connectionStatus}
        wsError={wsError}
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <div
            role="tablist"
            aria-label="Match centre sections"
            className="flex gap-2 rounded-xl border border-slate-800 bg-slate-900/60 p-1.5"
          >
            {tabs.map((item) => (
              <button
                key={item.id}
                role="tab"
                type="button"
                aria-selected={tab === item.id}
                onClick={() => setTab(item.id)}
                className={`flex-1 rounded-lg px-3 py-2 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                  tab === item.id
                    ? "bg-emerald-500 text-slate-950"
                    : "text-slate-300 hover:bg-slate-800/80 hover:text-white"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <Card className="p-5 sm:p-6">
            {tab === "feed" ? <BallTimeline balls={balls} /> : null}
            {tab === "scorecard" ? <Scorecard balls={balls} /> : null}
            {tab === "predictions" ? (
              <PredictionsWidget
                match={match}
                leaderboard={leaderboard}
                onRefreshLeaderboard={refreshLeaderboard}
              />
            ) : null}
          </Card>
        </div>

        <aside aria-label="Chat and AI assistant">
          <ChatAndAskRail
            matchId={matchId}
            messages={chatMessages}
            onLocalMessage={appendChatMessage}
          />
        </aside>
      </div>
    </main>
  );
}
