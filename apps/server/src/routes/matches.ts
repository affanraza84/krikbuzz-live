import { Router, type Response } from "express";
import {
  simulateRequestSchema,
  sinceQuerySchema,
  type BallsSinceResponse,
  type MatchSummary,
  type SimulateRequestInput,
  type SimulateResponse,
} from "@krikbuzz/shared";
import type { MatchSimulator } from "../engine/simulator.js";
import { AppError } from "../lib/errors.js";
import {
  createAuthenticateMiddleware,
  requireRole,
} from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";
import type { MatchRepository } from "../repositories/types.js";

export interface MatchesRouterOptions {
  matches: MatchRepository;
  simulator: MatchSimulator;
  jwtSecret: string;
}

function readMatchId(raw: string | string[] | undefined): string {
  const value = Array.isArray(raw) ? raw[0] : raw;
  const trimmed = value?.trim();
  if (!trimmed) {
    throw new AppError(400, "INVALID_MATCH_ID", "Match id is required");
  }
  return trimmed;
}

export function createMatchesRouter(options: MatchesRouterOptions): Router {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(options.jwtSecret);

  router.get("/", async (_req, res: Response<MatchSummary[]>, next) => {
    try {
      const list = await options.matches.listMatches();
      res.status(200).json(list);
    } catch (error) {
      next(error);
    }
  });

  router.get(
    "/:id/balls",
    async (req, res: Response<BallsSinceResponse>, next) => {
      try {
        const matchId = readMatchId(req.params.id);

        const parsedQuery = sinceQuerySchema.safeParse(req.query);
        if (!parsedQuery.success) {
          next(parsedQuery.error);
          return;
        }

        const result = await options.matches.getBallsSince(
          matchId,
          parsedQuery.data.since
        );
        if (!result) {
          throw new AppError(
            404,
            "MATCH_NOT_FOUND",
            `Match "${matchId}" not found`
          );
        }

        res.status(200).json(result);
      } catch (error) {
        next(error);
      }
    }
  );

  router.post(
    "/:id/simulate",
    authenticate,
    requireRole("ADMIN"),
    validateBody(simulateRequestSchema),
    async (req, res: Response<SimulateResponse>, next) => {
      try {
        const matchId = readMatchId(req.params.id);

        const input = req.body as SimulateRequestInput;

        if (input.action === "start") {
          const status = await options.simulator.start(
            matchId,
            input.intervalMs
          );
          const match = await options.matches.findById(matchId);
          res.status(200).json({
            matchId,
            action: "start",
            running: status.running,
            intervalMs: status.intervalMs,
            lastSeq: match?.lastSeq ?? 0,
            ...(match ? { match } : {}),
          });
          return;
        }

        if (input.action === "stop") {
          const status = await options.simulator.stop(matchId);
          const match = await options.matches.findById(matchId);
          res.status(200).json({
            matchId,
            action: "stop",
            running: status.running,
            intervalMs: status.intervalMs,
            lastSeq: match?.lastSeq ?? 0,
            ...(match ? { match } : {}),
          });
          return;
        }

        const existing = await options.matches.findById(matchId);
        if (!existing) {
          throw new AppError(
            404,
            "MATCH_NOT_FOUND",
            `Match "${matchId}" not found`
          );
        }

        const stepResult = await options.simulator.step(matchId);
        const status = options.simulator.getStatus(matchId);
        res.status(200).json({
          matchId,
          action: "step",
          running: status.running,
          intervalMs: status.intervalMs,
          lastSeq: stepResult.match.lastSeq,
          ball: stepResult.ball,
          match: stepResult.match,
        });
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}
