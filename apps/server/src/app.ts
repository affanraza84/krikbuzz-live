import cors from "cors";
import express, { type Express, type Request, type Response } from "express";
import type { HealthResponse } from "@krikbuzz/shared";
import type { MatchSimulator } from "./engine/simulator.js";
import { errorHandler, notFoundHandler } from "./lib/errors.js";
import type {
  HealthProbe,
  MatchRepository,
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
  simulator: MatchSimulator;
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
      const status = database === "down" ? "degraded" : "ok";
      const statusCode = database === "down" ? 503 : 200;

      res.status(statusCode).json({
        status,
        service: "krikbuzz-server",
        timestamp: new Date().toISOString(),
        uptimeSeconds: Math.floor(process.uptime()),
        checks: {
          database,
          redis: "unconfigured",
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
    })
  );

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
