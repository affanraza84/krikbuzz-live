import type http from "node:http";
import { WebSocket, WebSocketServer } from "ws";
import {
  wsQuerySchema,
  type WsBallMessage,
  type WsErrorMessage,
  type WsPongMessage,
} from "@krikbuzz/shared";
import { verifyAccessToken, type JwtClaims } from "../lib/auth.js";
import type { EventBus } from "../lib/eventBus.js";
import type { BroadcastEvent } from "../lib/publisher.js";
import type { MatchRepository } from "../repositories/types.js";

export const DEFAULT_HEARTBEAT_INTERVAL_MS = 30_000;
export const DEFAULT_MAX_BUFFERED_BYTES = 1024 * 1024; // 1 MiB
export const DEFAULT_MAX_REPLAY_BUFFER = 500;

export interface WsHubOptions {
  server: http.Server;
  path?: string;
  jwtSecret: string;
  matches: MatchRepository;
  eventBus: EventBus;
  allowedOrigins?: string[];
  heartbeatIntervalMs?: number;
  maxBufferedBytes?: number;
  maxReplayBuffer?: number;
}

interface ClientSession {
  ws: WebSocket;
  user: JwtClaims;
  matchId: string;
  isAlive: boolean;
  replaying: boolean;
  lastSentSeq: number;
  replayBuffer: WsBallMessage[];
  writeQueue: Promise<void>;
  closed: boolean;
}

function extractToken(req: http.IncomingMessage, url: URL): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    const token = authHeader.slice("Bearer ".length).trim();
    if (token) return token;
  }
  const queryToken = url.searchParams.get("token")?.trim();
  return queryToken || null;
}

function sendImmediate(
  ws: WebSocket,
  payload: WsErrorMessage | WsPongMessage
): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

export class MatchWsHub {
  public readonly wss: WebSocketServer;
  private readonly clientsByMatch = new Map<string, Set<ClientSession>>();
  private readonly unsubByMatch = new Map<string, () => Promise<void>>();
  private readonly subscribingByMatch = new Map<string, Promise<void>>();
  private readonly heartbeatTimer: NodeJS.Timeout;
  private readonly maxBufferedBytes: number;
  private readonly maxReplayBuffer: number;

  constructor(private readonly options: WsHubOptions) {
    this.maxBufferedBytes =
      options.maxBufferedBytes ?? DEFAULT_MAX_BUFFERED_BYTES;
    this.maxReplayBuffer =
      options.maxReplayBuffer ?? DEFAULT_MAX_REPLAY_BUFFER;

    this.wss = new WebSocketServer({
      server: options.server,
      path: options.path ?? "/ws",
    });

    this.wss.on("connection", (ws, req) => {
      void this.handleConnection(ws, req);
    });

    const intervalMs =
      options.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_INTERVAL_MS;
    this.heartbeatTimer = setInterval(() => {
      this.runHeartbeat();
    }, intervalMs);
    this.heartbeatTimer.unref?.();
  }

  getClientCount(matchId?: string): number {
    if (matchId) {
      return this.clientsByMatch.get(matchId)?.size ?? 0;
    }
    let total = 0;
    for (const set of this.clientsByMatch.values()) {
      total += set.size;
    }
    return total;
  }

  private runHeartbeat(): void {
    for (const set of this.clientsByMatch.values()) {
      for (const client of [...set]) {
        if (!client.isAlive) {
          this.cleanupClient(client);
          client.ws.terminate();
          continue;
        }
        client.isAlive = false;
        if (client.ws.readyState === WebSocket.OPEN) {
          client.ws.ping();
        }
      }
    }
  }

  private enqueueBall(client: ClientSession, message: WsBallMessage): void {
    if (client.closed) return;
    if (message.seq <= client.lastSentSeq) {
      return;
    }

    // Reserve sequence immediately before async send to guarantee strict dedup & ordering.
    client.lastSentSeq = message.seq;

    client.writeQueue = client.writeQueue
      .then(
        () =>
          new Promise<void>((resolve) => {
            if (client.closed || client.ws.readyState !== WebSocket.OPEN) {
              resolve();
              return;
            }

            if (client.ws.bufferedAmount > this.maxBufferedBytes) {
              sendImmediate(client.ws, {
                type: "error",
                code: "SLOW_CONSUMER",
                message: "WebSocket buffer exceeded; closing slow connection",
              });
              this.cleanupClient(client);
              client.ws.close(1013, "Slow consumer");
              resolve();
              return;
            }

            client.ws.send(JSON.stringify(message), () => {
              resolve();
            });
          })
      )
      .catch(() => {
        // Keep queue chain healthy even if a send fails during disconnect.
      });
  }

  private async ensureSubscribed(matchId: string): Promise<void> {
    if (this.unsubByMatch.has(matchId)) return;
    const inflight = this.subscribingByMatch.get(matchId);
    if (inflight) {
      await inflight;
      return;
    }

    const promise = (async () => {
      const unsub = await this.options.eventBus.subscribe(matchId, (msg) => {
        this.handleLiveEvent(matchId, msg);
      });
      this.unsubByMatch.set(matchId, unsub);
    })();

    this.subscribingByMatch.set(matchId, promise);
    try {
      await promise;
    } finally {
      this.subscribingByMatch.delete(matchId);
    }
  }

  private enqueueRawEvent(client: ClientSession, message: BroadcastEvent): void {
    if (client.closed) return;
    client.writeQueue = client.writeQueue
      .then(
        () =>
          new Promise<void>((resolve) => {
            if (client.closed || client.ws.readyState !== WebSocket.OPEN) {
              resolve();
              return;
            }
            if (client.ws.bufferedAmount > this.maxBufferedBytes) {
              sendImmediate(client.ws, {
                type: "error",
                code: "SLOW_CONSUMER",
                message: "WebSocket buffer exceeded; closing slow connection",
              });
              this.cleanupClient(client);
              client.ws.close(1013, "Slow consumer");
              resolve();
              return;
            }
            client.ws.send(JSON.stringify(message), () => {
              resolve();
            });
          })
      )
      .catch(() => {
        // Keep queue chain healthy even if a send fails during disconnect.
      });
  }

  private handleLiveEvent(matchId: string, message: BroadcastEvent): void {
    const clients = this.clientsByMatch.get(matchId);
    if (!clients || clients.size === 0) return;

    for (const client of [...clients]) {
      if (client.closed) continue;

      if (message.type !== "ball") {
        this.enqueueRawEvent(client, message);
        continue;
      }

      if (client.replaying) {
        if (client.replayBuffer.length >= this.maxReplayBuffer) {
          sendImmediate(client.ws, {
            type: "error",
            code: "REPLAY_BUFFER_OVERFLOW",
            message: "Replay buffer overflow; please reconnect with latest seq",
          });
          this.cleanupClient(client);
          client.ws.close(1013, "Replay buffer overflow");
          continue;
        }
        client.replayBuffer.push(message);
        continue;
      }

      this.enqueueBall(client, message);
    }
  }

  private cleanupClient(client: ClientSession): void {
    if (client.closed) return;
    client.closed = true;
    client.replayBuffer.length = 0;

    const set = this.clientsByMatch.get(client.matchId);
    if (!set) return;
    set.delete(client);

    if (set.size === 0) {
      this.clientsByMatch.delete(client.matchId);
      const unsub = this.unsubByMatch.get(client.matchId);
      if (unsub) {
        this.unsubByMatch.delete(client.matchId);
        void unsub();
      }
    }
  }

  private async handleConnection(
    ws: WebSocket,
    req: http.IncomingMessage
  ): Promise<void> {
    const allowedOrigins = this.options.allowedOrigins;
    const originHeader = req.headers.origin;
    if (
      allowedOrigins &&
      allowedOrigins.length > 0 &&
      originHeader &&
      !allowedOrigins.includes(originHeader)
    ) {
      sendImmediate(ws, {
        type: "error",
        code: "ORIGIN_NOT_ALLOWED",
        message: "WebSocket origin is not allowed",
      });
      ws.close(1008, "Origin not allowed");
      return;
    }

    const url = new URL(
      req.url ?? "/ws",
      `http://${req.headers.host ?? "localhost"}`
    );

    const token = extractToken(req, url);
    if (!token) {
      sendImmediate(ws, {
        type: "error",
        code: "UNAUTHORIZED",
        message: "Authentication token is required",
      });
      ws.close(1008, "Unauthorized");
      return;
    }

    let user: JwtClaims;
    try {
      user = verifyAccessToken(token, this.options.jwtSecret);
    } catch {
      sendImmediate(ws, {
        type: "error",
        code: "INVALID_TOKEN",
        message: "Invalid or expired authentication token",
      });
      ws.close(1008, "Invalid token");
      return;
    }

    const parsed = wsQuerySchema.safeParse({
      matchId: url.searchParams.get("matchId"),
      since: url.searchParams.get("since") ?? undefined,
    });

    if (!parsed.success) {
      sendImmediate(ws, {
        type: "error",
        code: "INVALID_WS_QUERY",
        message: "Query parameter matchId is required and since must be >= 0",
      });
      ws.close(1008, "Invalid query parameters");
      return;
    }

    const { matchId, since } = parsed.data;
    const client: ClientSession = {
      ws,
      user,
      matchId,
      isAlive: true,
      replaying: true,
      lastSentSeq: since,
      replayBuffer: [],
      writeQueue: Promise.resolve(),
      closed: false,
    };

    ws.on("pong", () => {
      client.isAlive = true;
    });

    ws.on("close", () => {
      this.cleanupClient(client);
    });

    ws.on("error", () => {
      this.cleanupClient(client);
    });

    ws.on("message", (raw) => {
      client.isAlive = true;
      try {
        const message = JSON.parse(raw.toString()) as { type?: string };
        if (message.type === "ping") {
          sendImmediate(ws, {
            type: "pong",
            timestamp: new Date().toISOString(),
          });
        }
      } catch {
        sendImmediate(ws, {
          type: "error",
          code: "INVALID_MESSAGE",
          message: "WebSocket messages must be valid JSON",
        });
      }
    });

    // Register client and subscribe BEFORE reading historical replay from DB
    // so live events published during replay are captured in replayBuffer.
    let set = this.clientsByMatch.get(matchId);
    if (!set) {
      set = new Set();
      this.clientsByMatch.set(matchId, set);
    }
    set.add(client);

    try {
      await this.ensureSubscribed(matchId);
      const history = await this.options.matches.getBallsSince(matchId, since);
      if (!history) {
        sendImmediate(ws, {
          type: "error",
          code: "MATCH_NOT_FOUND",
          message: `Match "${matchId}" not found`,
        });
        this.cleanupClient(client);
        ws.close(1008, "Match not found");
        return;
      }

      if (client.closed) return;

      const sortedHistory = [...history.balls].sort((a, b) => a.seq - b.seq);
      for (const ball of sortedHistory) {
        this.enqueueBall(client, {
          type: "ball",
          seq: ball.seq,
          matchId: ball.matchId,
          data: ball,
        });
      }

      const buffered = [...client.replayBuffer].sort((a, b) => a.seq - b.seq);
      client.replayBuffer.length = 0;
      for (const msg of buffered) {
        this.enqueueBall(client, msg);
      }

      client.replaying = false;
    } catch (error) {
      console.error(`[ws-hub:${matchId}] Replay failed:`, error);
      sendImmediate(ws, {
        type: "error",
        code: "REPLAY_FAILED",
        message: "Failed to replay match events",
      });
      this.cleanupClient(client);
      ws.close(1011, "Replay failed");
    }
  }

  async close(): Promise<void> {
    clearInterval(this.heartbeatTimer);
    for (const set of this.clientsByMatch.values()) {
      for (const client of [...set]) {
        this.cleanupClient(client);
        client.ws.close(1001, "Server shutting down");
      }
    }
    for (const unsub of this.unsubByMatch.values()) {
      await unsub();
    }
    this.unsubByMatch.clear();

    await new Promise<void>((resolve) => {
      this.wss.close(() => resolve());
    });
  }
}
