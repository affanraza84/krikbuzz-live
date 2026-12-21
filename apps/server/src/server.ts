import http from "node:http";
import { createApp } from "./app.js";
import { loadEnv, requireJwtSecret } from "./config/env.js";
import { MatchSimulator } from "./engine/simulator.js";
import { InMemorySimulatorLock } from "./lib/coordinator.js";
import { InMemoryEventBus } from "./lib/eventBus.js";
import { disconnectPrisma, getPrisma } from "./lib/prisma.js";
import {
  PrismaHealthProbe,
  PrismaMatchRepository,
  PrismaUserRepository,
} from "./repositories/prisma.js";
import { MatchWsHub } from "./ws/wsHub.js";

const env = loadEnv();
const jwtSecret = requireJwtSecret(env);
const prismaClient = getPrisma();
const matchRepository = new PrismaMatchRepository(prismaClient);
const eventBus = new InMemoryEventBus();

const simulator = new MatchSimulator({
  matches: matchRepository,
  lock: new InMemorySimulatorLock(),
  publisher: eventBus,
  loopOnComplete: true,
});

const app = createApp({
  corsOrigin: env.CORS_ORIGIN,
  jwtSecret,
  jwtExpiresIn: env.JWT_EXPIRES_IN,
  users: new PrismaUserRepository(prismaClient),
  matches: matchRepository,
  simulator,
  healthProbe: new PrismaHealthProbe(env.DATABASE_URL ? prismaClient : null),
});

const server = http.createServer(app);
const wsHub = new MatchWsHub({
  server,
  path: "/ws",
  jwtSecret,
  matches: matchRepository,
  eventBus,
});

server.listen(env.PORT, () => {
  console.log(`Krikbuzz server listening on http://localhost:${env.PORT}`);
});

function shutdown(signal: string) {
  console.log(`Received ${signal}, shutting down gracefully...`);
  void simulator
    .stopAll()
    .then(() => wsHub.close())
    .then(() => eventBus.close())
    .finally(() => {
      server.close(async () => {
        await disconnectPrisma();
        process.exit(0);
      });
    });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
