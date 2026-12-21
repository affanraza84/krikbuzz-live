import { Router, type Response } from "express";
import type { MatchSummary } from "@krikbuzz/shared";
import type { MatchRepository } from "../repositories/types.js";

export interface MatchesRouterOptions {
  matches: MatchRepository;
}

export function createMatchesRouter(options: MatchesRouterOptions): Router {
  const router = Router();

  router.get("/", async (_req, res: Response<MatchSummary[]>, next) => {
    try {
      const list = await options.matches.listMatches();
      res.status(200).json(list);
    } catch (error) {
      next(error);
    }
  });

  return router;
}
