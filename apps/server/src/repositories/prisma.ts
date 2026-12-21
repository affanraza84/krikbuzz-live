import type { Prisma, PrismaClient } from "@prisma/client";
import type {
  AuthUser,
  BallEvent,
  BallsSinceResponse,
  MatchSummary,
  WsBallMessage,
} from "@krikbuzz/shared";
import {
  applyBallDelivery,
  pickOutcomeBySeq,
  prepareMatchForNextDelivery,
  type EngineMatchState,
} from "../engine/cricketEngine.js";
import { AppError } from "../lib/errors.js";
import { toMatchSummary } from "../lib/format.js";
import type {
  CreateUserData,
  HealthProbe,
  MatchRepository,
  PersistDeliveryOptions,
  PersistDeliveryResult,
  StoredUser,
  UserRepository,
} from "./types.js";

const MATCH_SELECT = {
  id: true,
  title: true,
  teamA: true,
  teamB: true,
  venue: true,
  oversLimit: true,
  status: true,
  currentInnings: true,
  battingTeam: true,
  bowlingTeam: true,
  runs: true,
  wickets: true,
  ballsBowled: true,
  targetRuns: true,
  lastSeq: true,
  updatedAt: true,
} as const;

export class PrismaUserRepository implements UserRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findByEmail(email: string): Promise<StoredUser | null> {
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        passwordHash: true,
        displayName: true,
        role: true,
        createdAt: true,
      },
    });
    if (!user) return null;

    return {
      id: user.id,
      email: user.email,
      passwordHash: user.passwordHash,
      displayName: user.displayName,
      role: user.role,
      createdAt: user.createdAt.toISOString(),
    };
  }

  async create(data: CreateUserData): Promise<AuthUser> {
    const user = await this.prisma.user.create({
      data: {
        email: data.email,
        passwordHash: data.passwordHash,
        displayName: data.displayName,
        role: data.role,
      },
      select: {
        id: true,
        email: true,
        displayName: true,
        role: true,
        createdAt: true,
      },
    });

    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      role: user.role,
      createdAt: user.createdAt.toISOString(),
    };
  }
}

export class PrismaMatchRepository implements MatchRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async listMatches(): Promise<MatchSummary[]> {
    const rows = await this.prisma.match.findMany({
      orderBy: [{ status: "asc" }, { updatedAt: "desc" }],
      select: MATCH_SELECT,
    });
    return rows.map(toMatchSummary);
  }

  async findById(matchId: string): Promise<MatchSummary | null> {
    const row = await this.prisma.match.findUnique({
      where: { id: matchId },
      select: MATCH_SELECT,
    });
    return row ? toMatchSummary(row) : null;
  }

  async getBallsSince(
    matchId: string,
    since: number
  ): Promise<BallsSinceResponse | null> {
    const match = await this.prisma.match.findUnique({
      where: { id: matchId },
      select: { id: true, lastSeq: true },
    });
    if (!match) return null;

    const rows = await this.prisma.ball.findMany({
      where: { matchId, seq: { gt: since } },
      orderBy: { seq: "asc" },
      include: { commentary: { select: { text: true } } },
    });

    const balls: BallEvent[] = rows.map((row) => ({
      id: row.id,
      matchId: row.matchId,
      seq: row.seq,
      innings: row.innings,
      overNumber: row.overNumber,
      ballInOver: row.ballInOver,
      runs: row.runs,
      extras: row.extras,
      isWicket: row.isWicket,
      isLegalDelivery: row.isLegalDelivery,
      eventType: row.eventType,
      batsmanName: row.batsmanName,
      bowlerName: row.bowlerName,
      commentary: row.commentary?.text ?? null,
      createdAt: row.createdAt.toISOString(),
    }));

    return {
      matchId: match.id,
      since,
      lastSeq: match.lastSeq,
      balls,
    };
  }

  /**
   * Atomically allocates the next monotonic seq inside a PostgreSQL transaction,
   * persists the Ball and EventOutbox rows, and updates the Match score/status.
   * Publishing happens ONLY after this transaction commits.
   */
  async persistNextDelivery(
    matchId: string,
    options: PersistDeliveryOptions = {}
  ): Promise<PersistDeliveryResult> {
    const now = options.now ?? new Date();
    const loopOnComplete = options.loopOnComplete ?? true;

    return this.prisma.$transaction(async (tx) => {
      // Atomic row-level lock + monotonic sequence increment.
      const bumped = await tx.match.update({
        where: { id: matchId },
        data: { lastSeq: { increment: 1 } },
        select: MATCH_SELECT,
      });

      const seq = bumped.lastSeq;
      const baseState: EngineMatchState = {
        id: bumped.id,
        teamA: bumped.teamA,
        teamB: bumped.teamB,
        oversLimit: bumped.oversLimit,
        status: bumped.status,
        currentInnings: bumped.currentInnings,
        battingTeam: bumped.battingTeam,
        bowlingTeam: bumped.bowlingTeam,
        runs: bumped.runs,
        wickets: bumped.wickets,
        ballsBowled: bumped.ballsBowled,
        targetRuns: bumped.targetRuns,
        lastSeq: seq,
      };

      const prepared = prepareMatchForNextDelivery(baseState, {
        loopOnComplete,
        now,
      });
      if (!prepared && baseState.status === "COMPLETED") {
        throw new AppError(
          409,
          "MATCH_COMPLETED",
          "Match has already completed and looping is disabled"
        );
      }

      const activeState: EngineMatchState = prepared
        ? { ...baseState, ...prepared }
        : baseState;

      const players = await tx.player.findMany({
        where: { matchId },
        select: {
          id: true,
          name: true,
          team: true,
          role: true,
          battingOrder: true,
        },
      });

      const eventType =
        options.eventTypeOverride ?? pickOutcomeBySeq(matchId, seq);

      const { delivery, nextMatch } = applyBallDelivery(
        activeState,
        players,
        eventType,
        now
      );

      const createdBall = await tx.ball.create({
        data: {
          matchId,
          seq,
          innings: delivery.innings,
          overNumber: delivery.overNumber,
          ballInOver: delivery.ballInOver,
          runs: delivery.runs,
          extras: delivery.extras,
          isWicket: delivery.isWicket,
          isLegalDelivery: delivery.isLegalDelivery,
          eventType: delivery.eventType,
          batsmanId: delivery.batsmanId,
          bowlerId: delivery.bowlerId,
          batsmanName: delivery.batsmanName,
          bowlerName: delivery.bowlerName,
          createdAt: now,
        },
      });

      const updatedMatch = await tx.match.update({
        where: { id: matchId },
        data: {
          status: nextMatch.status,
          currentInnings: nextMatch.currentInnings,
          battingTeam: nextMatch.battingTeam,
          bowlingTeam: nextMatch.bowlingTeam,
          runs: nextMatch.runs,
          wickets: nextMatch.wickets,
          ballsBowled: nextMatch.ballsBowled,
          targetRuns: nextMatch.targetRuns,
          ...(prepared?.startedAt ? { startedAt: prepared.startedAt } : {}),
          ...(nextMatch.completedAt !== undefined
            ? { completedAt: nextMatch.completedAt }
            : prepared?.completedAt !== undefined
              ? { completedAt: prepared.completedAt }
              : {}),
        },
        select: MATCH_SELECT,
      });

      const ballEvent: BallEvent = {
        id: createdBall.id,
        matchId: createdBall.matchId,
        seq: createdBall.seq,
        innings: createdBall.innings,
        overNumber: createdBall.overNumber,
        ballInOver: createdBall.ballInOver,
        runs: createdBall.runs,
        extras: createdBall.extras,
        isWicket: createdBall.isWicket,
        isLegalDelivery: createdBall.isLegalDelivery,
        eventType: createdBall.eventType,
        batsmanName: createdBall.batsmanName,
        bowlerName: createdBall.bowlerName,
        commentary: null,
        createdAt: createdBall.createdAt.toISOString(),
      };

      const wsMessage: WsBallMessage = {
        type: "ball",
        seq: ballEvent.seq,
        matchId: ballEvent.matchId,
        data: ballEvent,
      };

      const outbox = await tx.eventOutbox.create({
        data: {
          matchId,
          eventType: "ball",
          seq: ballEvent.seq,
          payload: wsMessage as unknown as Prisma.InputJsonValue,
          status: "PENDING",
        },
        select: { id: true },
      });

      return {
        match: toMatchSummary(updatedMatch),
        ball: ballEvent,
        outboxId: outbox.id,
      };
    });
  }

  async markOutboxPublished(outboxId: string): Promise<void> {
    await this.prisma.eventOutbox.update({
      where: { id: outboxId },
      data: {
        status: "PUBLISHED",
        publishedAt: new Date(),
        attempts: { increment: 1 },
      },
    });
  }
}

export class PrismaHealthProbe implements HealthProbe {
  constructor(private readonly prisma: PrismaClient | null) {}

  async checkDatabase(): Promise<"up" | "down" | "unconfigured"> {
    if (!this.prisma) {
      return "unconfigured";
    }
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return "up";
    } catch {
      return "down";
    }
  }
}
