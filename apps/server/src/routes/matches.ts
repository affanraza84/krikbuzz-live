import { Router, type Response } from "express";
import {
  askQuestionSchema,
  CHAT_RATE_LIMIT,
  createChatMessageSchema,
  createPredictionSchema,
  simulateRequestSchema,
  sinceQuerySchema,
  type AskQuestionInput,
  type AskResponse,
  type BallsSinceResponse,
  type ChatMessage,
  type CreateChatMessageInput,
  type CreatePredictionInput,
  type LeaderboardEntry,
  type MatchSummary,
  type PredictionRecord,
  type SimulateRequestInput,
  type SimulateResponse,
} from "@krikbuzz/shared";
import type { AskMatchService } from "../ai/askMatch.js";
import { isOverLocked } from "../engine/predictionScoring.js";
import type { MatchSimulator } from "../engine/simulator.js";
import { AppError } from "../lib/errors.js";
import type { ModerationService } from "../lib/moderation.js";
import type { MatchEventPublisher } from "../lib/publisher.js";
import type { RateLimiter } from "../lib/rateLimiter.js";
import {
  createAuthenticateMiddleware,
  requireRole,
  type AuthenticatedRequest,
} from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";
import type {
  ChatRepository,
  MatchRepository,
  PredictionRepository,
} from "../repositories/types.js";

export interface MatchesRouterOptions {
  matches: MatchRepository;
  simulator: MatchSimulator;
  jwtSecret: string;
  predictions: PredictionRepository;
  chat: ChatRepository;
  rateLimiter: RateLimiter;
  moderation: ModerationService;
  askMatch: AskMatchService;
  publisher: MatchEventPublisher;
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
    "/:id/predictions",
    authenticate,
    requireRole("FAN", "ADMIN"),
    validateBody(createPredictionSchema),
    async (
      req: AuthenticatedRequest,
      res: Response<PredictionRecord>,
      next
    ) => {
      try {
        const matchId = readMatchId(req.params.id);
        const input = req.body as CreatePredictionInput;
        const userId = req.user!.sub;

        const match = await options.matches.findById(matchId);
        if (!match) {
          throw new AppError(
            404,
            "MATCH_NOT_FOUND",
            `Match "${matchId}" not found`
          );
        }

        const hasAnyBall = options.matches.hasAnyBallInOver
          ? await options.matches.hasAnyBallInOver(
              matchId,
              input.innings,
              input.overNumber
            )
          : false;

        if (isOverLocked(match, input.innings, input.overNumber, hasAnyBall)) {
          throw new AppError(
            409,
            "OVER_LOCKED",
            `Predictions for innings ${input.innings}, over ${input.overNumber} are locked`
          );
        }

        const prediction = await options.predictions.createPrediction({
          matchId,
          userId,
          innings: input.innings,
          overNumber: input.overNumber,
          option: input.option,
        });

        res.status(201).json(prediction);
      } catch (error) {
        next(error);
      }
    }
  );

  router.get(
    "/:id/leaderboard",
    async (req, res: Response<LeaderboardEntry[]>, next) => {
      try {
        const matchId = readMatchId(req.params.id);
        const match = await options.matches.findById(matchId);
        if (!match) {
          throw new AppError(
            404,
            "MATCH_NOT_FOUND",
            `Match "${matchId}" not found`
          );
        }

        const leaderboard = await options.predictions.getLeaderboard(matchId);
        res.status(200).json(leaderboard);
      } catch (error) {
        next(error);
      }
    }
  );

  router.post(
    "/:id/chat",
    authenticate,
    requireRole("FAN", "ADMIN"),
    validateBody(createChatMessageSchema),
    async (req: AuthenticatedRequest, res: Response<ChatMessage>, next) => {
      try {
        const matchId = readMatchId(req.params.id);
        const input = req.body as CreateChatMessageInput;
        const userId = req.user!.sub;

        const match = await options.matches.findById(matchId);
        if (!match) {
          throw new AppError(
            404,
            "MATCH_NOT_FOUND",
            `Match "${matchId}" not found`
          );
        }

        const limitResult = await options.rateLimiter.consume(
          `chat:rl:${matchId}:${userId}`,
          CHAT_RATE_LIMIT.MAX_MESSAGES,
          CHAT_RATE_LIMIT.WINDOW_SECONDS
        );
        if (!limitResult.allowed) {
          res.setHeader(
            "Retry-After",
            String(limitResult.retryAfterSeconds)
          );
          throw new AppError(
            429,
            "RATE_LIMITED",
            `Chat rate limit exceeded (${CHAT_RATE_LIMIT.MAX_MESSAGES} messages per ${CHAT_RATE_LIMIT.WINDOW_SECONDS} seconds)`
          );
        }

        const moderationResult = await options.moderation.moderate(
          input.content
        );
        if (!moderationResult.allowed) {
          // Security rule: rejected messages are NEVER persisted or broadcast.
          throw new AppError(
            422,
            "MODERATION_BLOCKED",
            moderationResult.reason ?? "Message blocked by AI moderation"
          );
        }

        const saved = await options.chat.createApprovedMessage({
          matchId,
          userId,
          content: input.content,
        });

        if (options.publisher.publishEvent) {
          await options.publisher.publishEvent({
            type: "chat",
            matchId,
            data: saved,
          });
        }

        res.status(201).json(saved);
      } catch (error) {
        next(error);
      }
    }
  );

  router.post(
    "/:id/ask",
    validateBody(askQuestionSchema),
    async (req, res: Response<AskResponse>, next) => {
      try {
        const matchId = readMatchId(req.params.id);
        const input = req.body as AskQuestionInput;

        const match = await options.matches.findById(matchId);
        if (!match) {
          throw new AppError(
            404,
            "MATCH_NOT_FOUND",
            `Match "${matchId}" not found`
          );
        }

        const history = await options.matches.getBallsSince(matchId, 0);
        const response = await options.askMatch.answerQuestion(
          match,
          history?.balls ?? [],
          input.question
        );
        res.status(200).json(response);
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
