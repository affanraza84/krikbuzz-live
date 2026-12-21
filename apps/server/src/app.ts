import cors from "cors";
import express, {
  type Express,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import type { ApiErrorBody, HealthResponse } from "@krikbuzz/shared";

export interface CreateAppOptions {
  corsOrigin: string;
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

  app.get("/api/health", (_req: Request, res: Response<HealthResponse>) => {
    res.status(200).json({
      status: "ok",
      service: "krikbuzz-server",
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
      checks: {
        database: "unconfigured",
        redis: "unconfigured",
      },
    });
  });

  app.use((_req: Request, res: Response<ApiErrorBody>) => {
    res.status(404).json({
      error: {
        code: "NOT_FOUND",
        message: "Route not found",
      },
    });
  });

  app.use(
    (
      err: Error,
      _req: Request,
      res: Response<ApiErrorBody>,
      _next: NextFunction
    ) => {
      console.error("[server:error]", err);
      res.status(500).json({
        error: {
          code: "INTERNAL_SERVER_ERROR",
          message: "An unexpected error occurred",
        },
      });
    }
  );

  return app;
}
