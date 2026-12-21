"use client";

import { useEffect, useRef } from "react";
import type { WsServerMessage } from "@krikbuzz/shared";
import { api } from "@/lib/api";
import { WS_BASE_URL } from "@/lib/config";
import { useMatchStore } from "@/store/useMatchStore";

/**
 * Native WebSocket hook with authenticated handshake, lastSeq replay,
 * deduplication, periodic ping heartbeat, and exponential backoff reconnect.
 */
export function useMatchSocket(matchId: string, token: string | null) {
  const applyBallEvent = useMatchStore((s) => s.applyBallEvent);
  const applyCommentaryEvent = useMatchStore((s) => s.applyCommentaryEvent);
  const setLeaderboard = useMatchStore((s) => s.setLeaderboard);
  const appendChatMessage = useMatchStore((s) => s.appendChatMessage);
  const setMatch = useMatchStore((s) => s.setMatch);
  const setConnectionStatus = useMatchStore((s) => s.setConnectionStatus);

  const retryCountRef = useRef(0);

  useEffect(() => {
    if (!matchId) return;
    if (!token) {
      setConnectionStatus(
        "auth_required",
        "Sign in to connect to the live WebSocket stream."
      );
      return;
    }

    let disposed = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;

    async function refreshAuthoritativeMatch() {
      try {
        const list = await api.getMatches();
        const found = list.find((m) => m.id === matchId);
        if (found && !disposed) {
          setMatch(found);
        }
      } catch {
        // Keep current authoritative state if background refresh briefly fails.
      }
    }

    function connect(isReconnect: boolean) {
      if (disposed) return;

      const since = useMatchStore.getState().lastSeq;
      setConnectionStatus(isReconnect ? "reconnecting" : "connecting", null);

      const url = `${WS_BASE_URL}?matchId=${encodeURIComponent(
        matchId
      )}&since=${since}&token=${encodeURIComponent(token ?? "")}`;

      ws = new WebSocket(url);

      ws.onopen = () => {
        if (disposed) return;
        retryCountRef.current = 0;
        setConnectionStatus("live", null);

        pingTimer = setInterval(() => {
          if (ws?.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "ping" }));
          }
        }, 25_000);
      };

      ws.onmessage = (event) => {
        if (disposed) return;
        try {
          const msg = JSON.parse(String(event.data)) as WsServerMessage;
          switch (msg.type) {
            case "ball":
              applyBallEvent(msg);
              void refreshAuthoritativeMatch();
              break;
            case "commentary":
              applyCommentaryEvent(msg);
              break;
            case "leaderboard":
              setLeaderboard(msg.data);
              break;
            case "chat":
              appendChatMessage(msg.data);
              break;
            case "match_status":
              setMatch(msg.data);
              break;
            case "error":
              setConnectionStatus("error", msg.message);
              break;
            default:
              break;
          }
        } catch {
          // Ignore malformed frames safely.
        }
      };

      ws.onerror = () => {
        if (disposed) return;
        setConnectionStatus("error", "WebSocket connection interrupted.");
      };

      ws.onclose = (closeEvent) => {
        if (pingTimer) {
          clearInterval(pingTimer);
          pingTimer = null;
        }
        if (disposed) return;

        // Do not tight-loop on auth failures.
        if (closeEvent.code === 1008) {
          setConnectionStatus(
            "auth_required",
            "Session expired or unauthorized for live stream."
          );
          return;
        }

        retryCountRef.current += 1;
        const delayMs = Math.min(10_000, 500 * 2 ** Math.min(retryCountRef.current, 4));
        setConnectionStatus("reconnecting", `Reconnecting in ${Math.round(delayMs / 1000)}s…`);
        reconnectTimer = setTimeout(() => connect(true), delayMs);
      };
    }

    connect(false);

    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pingTimer) clearInterval(pingTimer);
      ws?.close();
    };
  }, [
    matchId,
    token,
    applyBallEvent,
    applyCommentaryEvent,
    setLeaderboard,
    appendChatMessage,
    setMatch,
    setConnectionStatus,
  ]);
}
