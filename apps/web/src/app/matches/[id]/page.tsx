"use client";

import { useParams, useSearchParams } from "next/navigation";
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

type CenterTab =
  | "overview"
  | "scorecard"
  | "predictions"
  | "leaderboard"
  | "chat"
  | "ai";

export default function MatchCentrePage() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const matchId = params.id ?? "demo";

  const initialTab = (() => {
    const t = searchParams.get("tab");
    if (
      t === "scorecard" ||
      t === "predictions" ||
      t === "leaderboard" ||
      t === "chat" ||
      t === "ai"
    ) {
      return t;
    }
    return "overview";
  })();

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

  const [tab, setTab] = useState<CenterTab>(initialTab);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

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
      <main className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-6 lg:px-8">
        <div className="h-52 animate-pulse rounded-2xl border border-slate-400/12 bg-[#101D2D]" />
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="h-96 animate-pulse rounded-2xl border border-slate-400/12 bg-[#101D2D] lg:col-span-2" />
          <div className="h-96 animate-pulse rounded-2xl border border-slate-400/12 bg-[#101D2D]" />
        </div>
      </main>
    );
  }

  if (error || !match) {
    return (
      <main className="mx-auto max-w-xl px-4 py-16">
        <Card className="p-8 text-center">
          <p className="text-sm font-bold text-red-400">
            {error ?? "Match unavailable"}
          </p>
          <Button variant="secondary" onClick={loadSnapshot} className="mt-4">
            Retry
          </Button>
        </Card>
      </main>
    );
  }

  const tabs: Array<{ id: CenterTab; label: string; mobileOnly?: boolean }> = [
    { id: "overview", label: "Live Feed" },
    { id: "scorecard", label: "Scorecard" },
    { id: "predictions", label: "Predict" },
    { id: "leaderboard", label: "Leaderboard" },
    { id: "chat", label: "Chat", mobileOnly: true },
    { id: "ai", label: "Ask AI", mobileOnly: true },
  ];

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-5 sm:px-6 lg:px-8">
      <Scoreboard
        match={match}
        balls={balls}
        lastSeq={lastSeq}
        connectionStatus={connectionStatus}
        wsError={wsError}
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <div
            role="tablist"
            aria-label="Match centre sections"
            className="flex gap-1.5 overflow-x-auto rounded-2xl border border-slate-400/15 bg-[#101D2D] p-1.5"
          >
            {tabs.map((item) => (
              <button
                key={item.id}
                role="tab"
                type="button"
                aria-selected={tab === item.id}
                onClick={() => setTab(item.id)}
                className={`min-h-[36px] shrink-0 rounded-xl px-3.5 py-1.5 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B7F34A] ${
                  item.mobileOnly ? "lg:hidden" : ""
                } ${
                  tab === item.id
                    ? "bg-[#B7F34A] text-[#07111F]"
                    : "text-slate-300 hover:bg-[#17263A] hover:text-white"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {tab === "overview" ? (
            <Card className="p-4 sm:p-6">
              <BallTimeline balls={balls} />
            </Card>
          ) : null}

          {tab === "scorecard" ? (
            <Card className="p-4 sm:p-6">
              <Scorecard balls={balls} />
            </Card>
          ) : null}

          {tab === "predictions" ? (
            <Card className="p-4 sm:p-6">
              <PredictionsWidget
                match={match}
                leaderboard={leaderboard}
                onRefreshLeaderboard={refreshLeaderboard}
              />
            </Card>
          ) : null}

          {tab === "leaderboard" ? (
            <Card className="p-4 sm:p-6">
              <PredictionsWidget
                match={match}
                leaderboard={leaderboard}
                onRefreshLeaderboard={refreshLeaderboard}
                showForm={false}
              />
            </Card>
          ) : null}

          {tab === "chat" ? (
            <div className="lg:hidden">
              <ChatAndAskRail
                matchId={matchId}
                messages={chatMessages}
                onLocalMessage={appendChatMessage}
                mode="chat"
              />
            </div>
          ) : null}

          {tab === "ai" ? (
            <div className="lg:hidden">
              <ChatAndAskRail
                matchId={matchId}
                messages={chatMessages}
                onLocalMessage={appendChatMessage}
                mode="ai"
              />
            </div>
          ) : null}
        </div>

        {/* Sticky Desktop Rail */}
        <aside
          aria-label="Ask AI and fan chat"
          className="hidden lg:block"
        >
          <div className="sticky top-20">
            <ChatAndAskRail
              matchId={matchId}
              messages={chatMessages}
              onLocalMessage={appendChatMessage}
            />
          </div>
        </aside>
      </div>
    </main>
  );
}
