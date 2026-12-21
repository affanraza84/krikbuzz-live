import cors from "cors";
import express, { type Express, type Request, type Response } from "express";
import type { HealthResponse } from "@krikbuzz/shared";
import type { AskMatchService } from "./ai/askMatch.js";
import type { MatchSimulator } from "./engine/simulator.js";
import { errorHandler, notFoundHandler } from "./lib/errors.js";
import type { ModerationService } from "./lib/moderation.js";
import type { MatchEventPublisher } from "./lib/publisher.js";
import type { RateLimiter } from "./lib/rateLimiter.js";
import type {
  ChatRepository,
  HealthProbe,
  MatchRepository,
  PredictionRepository,
  UserRepository,
} from "./repositories/types.js";
import { createAuthRouter } from "./routes/auth.js";
import { createMatchesRouter } from "./routes/matches.js";

export interface CreateAppOptions {
  corsOrigin: string;
  jwtSecret: string;
  jwtExpiresIn?: string;
  users: UserRepository;
  matches: MatchRepository;
  predictions: PredictionRepository;
  chat: ChatRepository;
  simulator: MatchSimulator;
  rateLimiter: RateLimiter;
  moderation: ModerationService;
  askMatch: AskMatchService;
  publisher: MatchEventPublisher;
  healthProbe: HealthProbe;
}

export function createApp(options: CreateAppOptions): Express {
  const app = express();

  app.disable("x-powered-by");
  app.use(
    cors({
      origin: options.corsOrigin.split(",").map((origin) => origin.trim()),
      credentials: true,
    })
  );
  app.use(express.json({ limit: "1mb" }));

  app.get(
    "/api/health",
    async (_req: Request, res: Response<HealthResponse>) => {
      const database = await options.healthProbe.checkDatabase();
      const redis = options.healthProbe.checkRedis
        ? await options.healthProbe.checkRedis()
        : "unconfigured";
      const degraded = database === "down" || redis === "down";
      const status = degraded ? "degraded" : "ok";
      const statusCode = degraded ? 503 : 200;

      res.status(statusCode).json({
        status,
        service: "krikbuzz-server",
        timestamp: new Date().toISOString(),
        uptimeSeconds: Math.floor(process.uptime()),
        checks: {
          database,
          redis,
        },
      });
    }
  );

  app.use(
    "/api/auth",
    createAuthRouter({
      users: options.users,
      jwtSecret: options.jwtSecret,
      jwtExpiresIn: options.jwtExpiresIn ?? "7d",
    })
  );

  app.use(
    "/api/matches",
    createMatchesRouter({
      matches: options.matches,
      simulator: options.simulator,
      jwtSecret: options.jwtSecret,
      predictions: options.predictions,
      chat: options.chat,
      rateLimiter: options.rateLimiter,
      moderation: options.moderation,
      askMatch: options.askMatch,
      publisher: options.publisher,
    })
  );

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
