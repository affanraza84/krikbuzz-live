"use client";

import { create } from "zustand";
import type {
  BallEvent,
  ChatMessage,
  LeaderboardEntry,
  MatchSummary,
  WsBallMessage,
  WsCommentaryMessage,
} from "@krikbuzz/shared";

export type ConnectionStatus =
  | "idle"
  | "connecting"
  | "live"
  | "reconnecting"
  | "auth_required"
  | "error";

interface MatchStoreState {
  matchId: string | null;
  match: MatchSummary | null;
  balls: BallEvent[];
  seenSeqs: Set<number>;
  lastSeq: number;
  leaderboard: LeaderboardEntry[];
  chatMessages: ChatMessage[];
  connectionStatus: ConnectionStatus;
  wsError: string | null;

  resetForMatch: (matchId: string) => void;
  setMatch: (match: MatchSummary | null) => void;
  setBallsSnapshot: (balls: BallEvent[], serverLastSeq?: number) => void;
  applyBallEvent: (msg: WsBallMessage) => void;
  applyCommentaryEvent: (msg: WsCommentaryMessage) => void;
  setLeaderboard: (entries: LeaderboardEntry[]) => void;
  appendChatMessage: (msg: ChatMessage) => void;
  setConnectionStatus: (status: ConnectionStatus, error?: string | null) => void;
}

export const useMatchStore = create<MatchStoreState>((set) => ({
  matchId: null,
  match: null,
  balls: [],
  seenSeqs: new Set<number>(),
  lastSeq: 0,
  leaderboard: [],
  chatMessages: [],
  connectionStatus: "idle",
  wsError: null,

  resetForMatch: (matchId) =>
    set({
      matchId,
      match: null,
      balls: [],
      seenSeqs: new Set<number>(),
      lastSeq: 0,
      leaderboard: [],
      chatMessages: [],
      connectionStatus: "idle",
      wsError: null,
    }),

  setMatch: (match) =>
    set((state) => ({
      match,
      lastSeq: match ? Math.max(state.lastSeq, match.lastSeq) : state.lastSeq,
    })),

  setBallsSnapshot: (incoming, serverLastSeq) =>
    set((state) => {
      const nextSeen = new Set(state.seenSeqs);
      const merged = [...state.balls];
      let maxSeq = Math.max(state.lastSeq, serverLastSeq ?? 0);

      for (const ball of incoming) {
        if (!nextSeen.has(ball.seq)) {
          nextSeen.add(ball.seq);
          merged.push(ball);
        }
        if (ball.seq > maxSeq) maxSeq = ball.seq;
      }

      merged.sort((a, b) => a.seq - b.seq);
      return { balls: merged, seenSeqs: nextSeen, lastSeq: maxSeq };
    }),

  applyBallEvent: (msg) =>
    set((state) => {
      if (state.seenSeqs.has(msg.seq)) {
        return state;
      }

      const nextSeen = new Set(state.seenSeqs);
      nextSeen.add(msg.seq);
      const nextBalls = [...state.balls, msg.data].sort((a, b) => a.seq - b.seq);

      return {
        balls: nextBalls,
        seenSeqs: nextSeen,
        lastSeq: Math.max(state.lastSeq, msg.seq),
      };
    }),

  applyCommentaryEvent: (msg) =>
    set((state) => ({
      balls: state.balls.map((ball) =>
        ball.seq === msg.seq
          ? { ...ball, commentary: msg.data.commentary }
          : ball
      ),
    })),

  setLeaderboard: (leaderboard) => set({ leaderboard }),

  appendChatMessage: (msg) =>
    set((state) => {
      if (state.chatMessages.some((existing) => existing.id === msg.id)) {
        return state;
      }
      return {
        chatMessages: [...state.chatMessages.slice(-99), msg],
      };
    }),

  setConnectionStatus: (connectionStatus, wsError = null) =>
    set({ connectionStatus, wsError }),
}));
