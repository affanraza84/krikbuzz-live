import http from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import {
  wsQuerySchema,
  type WsErrorMessage,
  type WsPongMessage,
} from "@krikbuzz/shared";
import { createApp } from "./app.js";
import { loadEnv, requireJwtSecret } from "./config/env.js";
import { disconnectPrisma, getPrisma } from "./lib/prisma.js";
import {
  PrismaHealthProbe,
  PrismaMatchRepository,
  PrismaUserRepository,
} from "./repositories/prisma.js";

const env = loadEnv();
const jwtSecret = requireJwtSecret(env);
const prisma = env.DATABASE_URL ? getPrisma() : null;

const app = createApp({
  corsOrigin: env.CORS_ORIGIN,
  jwtSecret,
  jwtExpiresIn: env.JWT_EXPIRES_IN,
  users: new PrismaUserRepository(getPrisma()),
  matches: new PrismaMatchRepository(getPrisma()),
  healthProbe: new PrismaHealthProbe(prisma),
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: "/ws" });

function sendJson(ws: WebSocket, payload: WsErrorMessage | WsPongMessage) {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

wss.on("connection", (ws, req) => {
  const url = new URL(
    req.url ?? "/ws",
    `http://${req.headers.host ?? "localhost"}`
  );
  const parsed = wsQuerySchema.safeParse({
    matchId: url.searchParams.get("matchId"),
    since: url.searchParams.get("since") ?? undefined,
  });

  if (!parsed.success) {
    sendJson(ws, {
      type: "error",
      code: "INVALID_WS_QUERY",
      message: "Query parameter matchId is required and since must be >= 0",
    });
    ws.close(1008, "Invalid query parameters");
    return;
  }

  ws.on("message", (raw) => {
    try {
      const text = raw.toString();
      const message = JSON.parse(text) as { type?: string };
      if (message.type === "ping") {
        sendJson(ws, { type: "pong", timestamp: new Date().toISOString() });
      }
    } catch {
      sendJson(ws, {
        type: "error",
        code: "INVALID_MESSAGE",
        message: "WebSocket messages must be valid JSON",
      });
    }
  });
});

server.listen(env.PORT, () => {
  console.log(`Krikbuzz server listening on http://localhost:${env.PORT}`);
});

function shutdown(signal: string) {
  console.log(`Received ${signal}, shutting down gracefully...`);
  wss.close(() => {
    server.close(async () => {
      await disconnectPrisma();
      process.exit(0);
    });
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
