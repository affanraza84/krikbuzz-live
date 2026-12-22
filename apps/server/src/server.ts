import http from "node:http";
import { AskMatchService } from "./ai/askMatch.js";
import {
  BallCommentaryService,
  GeminiCommentaryGenerator,
} from "./ai/commentary.js";
import { createApp } from "./app.js";
import { loadEnv, requireJwtSecret } from "./config/env.js";
import { MatchSimulator } from "./engine/simulator.js";
import { InMemorySimulatorLock } from "./lib/coordinator.js";
import { InMemoryEventBus } from "./lib/eventBus.js";
import { GeminiModerationService } from "./lib/moderation.js";
import { disconnectPrisma, getPrisma } from "./lib/prisma.js";
import { InMemoryRateLimiter } from "./lib/rateLimiter.js";
import { createRedisRuntime } from "./lib/redis.js";
import {
  PrismaChatRepository,
  PrismaCommentaryRepository,
  PrismaHealthProbe,
  PrismaMatchRepository,
  PrismaPredictionRepository,
  PrismaUserRepository,
} from "./repositories/prisma.js";
import { MatchWsHub } from "./ws/wsHub.js";

const env = loadEnv();
const jwtSecret = requireJwtSecret(env);
const prismaClient = getPrisma();
const matchRepository = new PrismaMatchRepository(prismaClient);
const predictionRepository = new PrismaPredictionRepository(prismaClient);
const chatRepository = new PrismaChatRepository(prismaClient);
const commentaryRepository = new PrismaCommentaryRepository(prismaClient);

const redisRuntime = env.REDIS_URL ? createRedisRuntime(env.REDIS_URL) : null;
const eventBus = redisRuntime?.eventBus ?? new InMemoryEventBus();
const simulatorLock = redisRuntime?.simulatorLock ?? new InMemorySimulatorLock();
const rateLimiter = redisRuntime?.rateLimiter ?? new InMemoryRateLimiter();

const allowedOrigins = env.CORS_ORIGIN.split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const commentaryService = new BallCommentaryService({
  repository: commentaryRepository,
  generator: new GeminiCommentaryGenerator({
    apiKey: env.GEMINI_API_KEY,
    model: env.GEMINI_MODEL,
  }),
  publisher: eventBus,
});

const askMatchService = new AskMatchService({
  apiKey: env.GEMINI_API_KEY,
  model: env.GEMINI_MODEL,
});

const simulator = new MatchSimulator({
  matches: matchRepository,
  predictions: predictionRepository,
  commentary: commentaryService,
  lock: simulatorLock,
  publisher: eventBus,
  loopOnComplete: true,
});

const app = createApp({
  corsOrigin: env.CORS_ORIGIN,
  jwtSecret,
  jwtExpiresIn: env.JWT_EXPIRES_IN,
  users: new PrismaUserRepository(prismaClient),
  matches: matchRepository,
  predictions: predictionRepository,
  chat: chatRepository,
  simulator,
  rateLimiter,
  moderation: new GeminiModerationService({
    apiKey: env.GEMINI_API_KEY,
    model: env.GEMINI_MODEL,
  }),
  askMatch: askMatchService,
  publisher: eventBus,
  healthProbe: new PrismaHealthProbe(
    env.DATABASE_URL ? prismaClient : null,
    redisRuntime ? () => redisRuntime.checkHealth() : undefined
  ),
});

const server = http.createServer(app);
const wsHub = new MatchWsHub({
  server,
  path: "/ws",
  jwtSecret,
  matches: matchRepository,
  eventBus,
  allowedOrigins,
});

server.listen(env.PORT, "0.0.0.0", () => {
  const mode = redisRuntime ? "redis" : "in-memory";
  const aiMode = env.GEMINI_API_KEY ? env.GEMINI_MODEL : "deterministic-fallback";
  console.log(
    `Krikbuzz server listening on http://0.0.0.0:${env.PORT} (coordination=${mode}, ai=${aiMode})`
  );
});

function shutdown(signal: string) {
  console.log(`Received ${signal}, shutting down gracefully...`);
  void simulator
    .stopAll()
    .then(() => wsHub.close())
    .then(() => (redisRuntime ? redisRuntime.close() : eventBus.close()))
    .finally(() => {
      server.close(async () => {
        await disconnectPrisma();
        process.exit(0);
      });
    });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
