import crypto from "node:crypto";
import type { BallEventType, WsBallMessage } from "@krikbuzz/shared";
import type { BallCommentaryService } from "../ai/commentary.js";
import type { SimulatorLock } from "../lib/coordinator.js";
import { AppError } from "../lib/errors.js";
import type { MatchEventPublisher } from "../lib/publisher.js";
import type {
  MatchRepository,
  PersistDeliveryResult,
  PredictionRepository,
} from "../repositories/types.js";

export const DEFAULT_SIMULATION_INTERVAL_MS = 2500;
export const MAX_SIMULATION_INTERVAL_MS = 3000;
export const MIN_SIMULATION_INTERVAL_MS = 200;

interface ActiveLoop {
  timer: NodeJS.Timeout;
  intervalMs: number;
  lockKey: string;
}

export interface SimulatorStatus {
  matchId: string;
  running: boolean;
  intervalMs: number | null;
  ownerId: string;
}

export interface MatchSimulatorOptions {
  matches: MatchRepository;
  lock: SimulatorLock;
  publisher: MatchEventPublisher;
  predictions?: PredictionRepository;
  commentary?: BallCommentaryService;
  ownerId?: string;
  lockTtlMs?: number;
  loopOnComplete?: boolean;
}

export class MatchSimulator {
  private readonly ownerId: string;
  private readonly lockTtlMs: number;
  private readonly loopOnComplete: boolean;
  private readonly activeLoops = new Map<string, ActiveLoop>();
  private readonly inFlightSteps = new Map<string, Promise<PersistDeliveryResult>>();

  constructor(private readonly options: MatchSimulatorOptions) {
    this.ownerId = options.ownerId ?? `sim-${crypto.randomUUID()}`;
    this.lockTtlMs = options.lockTtlMs ?? 10_000;
    this.loopOnComplete = options.loopOnComplete ?? true;
  }

  private getLockKey(matchId: string): string {
    return `simulator:lock:${matchId}`;
  }

  getStatus(matchId: string): SimulatorStatus {
    const loop = this.activeLoops.get(matchId);
    return {
      matchId,
      running: Boolean(loop),
      intervalMs: loop?.intervalMs ?? null,
      ownerId: this.ownerId,
    };
  }

  /**
   * Executes one atomic delivery step:
   * 1. Persist Ball + EventOutbox + Match score in DB transaction.
   * 2. Publish WsBallMessage only AFTER persistence commits.
   * 3. Mark EventOutbox record PUBLISHED.
   */
  async step(
    matchId: string,
    eventTypeOverride?: BallEventType
  ): Promise<PersistDeliveryResult> {
    const pending = this.inFlightSteps.get(matchId);
    if (pending) {
      return pending;
    }

    const work = (async () => {
      const result = await this.options.matches.persistNextDelivery(matchId, {
        eventTypeOverride,
        loopOnComplete: this.loopOnComplete,
      });

      const message: WsBallMessage = {
        type: "ball",
        seq: result.ball.seq,
        matchId: result.ball.matchId,
        data: result.ball,
      };

      await this.options.publisher.publishBall(message);
      await this.options.matches.markOutboxPublished(result.outboxId);

      // Fire-and-forget async AI commentary strictly AFTER ball persistence & broadcast.
      if (this.options.commentary) {
        this.options.commentary.enqueue(result.match, result.ball);
      }

      // Settle predictions idempotently after the 6th legal delivery of an over.
      if (
        this.options.predictions &&
        result.ball.isLegalDelivery &&
        result.ball.ballInOver === 6
      ) {
        const settled = await this.options.predictions.settleOver(
          matchId,
          result.ball.innings,
          result.ball.overNumber
        );
        if (settled.settledCount > 0 && this.options.publisher.publishEvent) {
          await this.options.publisher.publishEvent({
            type: "leaderboard",
            matchId,
            data: settled.leaderboard,
          });
        }
      }

      return result;
    })();

    this.inFlightSteps.set(matchId, work);
    try {
      return await work;
    } finally {
      this.inFlightSteps.delete(matchId);
    }
  }

  async start(
    matchId: string,
    requestedIntervalMs: number = DEFAULT_SIMULATION_INTERVAL_MS
  ): Promise<SimulatorStatus> {
    const intervalMs = Math.min(
      MAX_SIMULATION_INTERVAL_MS,
      Math.max(MIN_SIMULATION_INTERVAL_MS, requestedIntervalMs)
    );

    if (this.activeLoops.has(matchId)) {
      return this.getStatus(matchId);
    }

    const match = await this.options.matches.findById(matchId);
    if (!match) {
      throw new AppError(404, "MATCH_NOT_FOUND", `Match "${matchId}" not found`);
    }

    const lockKey = this.getLockKey(matchId);
    const acquired = await this.options.lock.acquire(
      lockKey,
      this.ownerId,
      Math.max(this.lockTtlMs, intervalMs * 3)
    );
    if (!acquired) {
      throw new AppError(
        409,
        "SIMULATOR_ALREADY_RUNNING",
        `Another simulator instance already holds the lock for match "${matchId}"`
      );
    }

    const tick = async () => {
      const renewed = await this.options.lock.renew(
        lockKey,
        this.ownerId,
        Math.max(this.lockTtlMs, intervalMs * 3)
      );
      if (!renewed) {
        await this.stop(matchId);
        return;
      }

      try {
        await this.step(matchId);
      } catch (error) {
        console.error(`[simulator:${matchId}] tick failed:`, error);
      }
    };

    // Unref timer so tests/CLI processes can exit cleanly when stopped.
    const timer = setInterval(() => {
      void tick();
    }, intervalMs);
    timer.unref?.();

    this.activeLoops.set(matchId, { timer, intervalMs, lockKey });
    return this.getStatus(matchId);
  }

  async stop(matchId: string): Promise<SimulatorStatus> {
    const loop = this.activeLoops.get(matchId);
    if (loop) {
      clearInterval(loop.timer);
      this.activeLoops.delete(matchId);
      await this.options.lock.release(loop.lockKey, this.ownerId);
    }
    return this.getStatus(matchId);
  }

  async stopAll(): Promise<void> {
    const matchIds = [...this.activeLoops.keys()];
    await Promise.all(matchIds.map((id) => this.stop(id)));
  }
}
