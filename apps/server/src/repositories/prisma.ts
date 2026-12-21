import type { Prisma, PrismaClient } from "@prisma/client";
import type {
  AuthUser,
  BallEvent,
  BallsSinceResponse,
  ChatMessage,
  LeaderboardEntry,
  MatchSummary,
  PredictionRecord,
  WsBallMessage,
} from "@krikbuzz/shared";
import {
  applyBallDelivery,
  pickOutcomeBySeq,
  prepareMatchForNextDelivery,
  type EngineMatchState,
} from "../engine/cricketEngine.js";
import { scorePrediction } from "../engine/predictionScoring.js";
import { AppError } from "../lib/errors.js";
import { toMatchSummary } from "../lib/format.js";
import type {
  ChatRepository,
  CommentaryRecord,
  CommentaryRepository,
  CreateChatMessageData,
  CreateCommentaryData,
  CreatePredictionData,
  CreateUserData,
  HealthProbe,
  MatchRepository,
  PersistDeliveryOptions,
  PersistDeliveryResult,
  PredictionRepository,
  SettleOverResult,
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

  async hasAnyBallInOver(
    matchId: string,
    innings: number,
    overNumber: number
  ): Promise<boolean> {
    const found = await this.prisma.ball.findFirst({
      where: { matchId, innings, overNumber },
      select: { id: true },
    });
    return Boolean(found);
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

export class PrismaPredictionRepository implements PredictionRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async createPrediction(
    data: CreatePredictionData
  ): Promise<PredictionRecord> {
    try {
      const created = await this.prisma.prediction.create({
        data: {
          matchId: data.matchId,
          userId: data.userId,
          innings: data.innings,
          overNumber: data.overNumber,
          option: data.option,
        },
      });

      return {
        id: created.id,
        matchId: created.matchId,
        userId: created.userId,
        innings: created.innings,
        overNumber: created.overNumber,
        option: created.option,
        isCorrect: null,
        pointsAwarded: 0,
        createdAt: created.createdAt.toISOString(),
      };
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        (error as { code?: unknown }).code === "P2002"
      ) {
        throw new AppError(
          409,
          "DUPLICATE_PREDICTION",
          "You have already submitted a prediction for this over"
        );
      }
      throw error;
    }
  }

  /**
   * Transactional and idempotent settlement for a completed over (6 legal balls).
   * Re-running settlement safely skips predictions that already have a PredictionResult.
   */
  async settleOver(
    matchId: string,
    innings: number,
    overNumber: number
  ): Promise<SettleOverResult> {
    return this.prisma.$transaction(async (tx) => {
      const balls = await tx.ball.findMany({
        where: { matchId, innings, overNumber },
        select: {
          runs: true,
          extras: true,
          isWicket: true,
          isLegalDelivery: true,
        },
      });

      const legalBalls = balls.filter((b) => b.isLegalDelivery).length;
      if (legalBalls < 6) {
        const leaderboard = await this.computeLeaderboard(tx, matchId);
        return {
          settledCount: 0,
          actualRuns: balls.reduce((sum, b) => sum + b.runs + b.extras, 0),
          actualWickets: balls.filter((b) => b.isWicket).length,
          leaderboard,
        };
      }

      const actualRuns = balls.reduce((sum, b) => sum + b.runs + b.extras, 0);
      const actualWickets = balls.filter((b) => b.isWicket).length;

      const unsettled = await tx.prediction.findMany({
        where: {
          matchId,
          innings,
          overNumber,
          result: { is: null },
        },
        select: { id: true, userId: true, option: true },
      });

      if (unsettled.length > 0) {
        await tx.predictionResult.createMany({
          data: unsettled.map((pred) => {
            const scored = scorePrediction(pred.option, actualRuns);
            return {
              predictionId: pred.id,
              matchId,
              userId: pred.userId,
              innings,
              overNumber,
              isCorrect: scored.isCorrect,
              pointsAwarded: scored.pointsAwarded,
              actualRuns,
              actualWickets,
            };
          }),
          skipDuplicates: true,
        });
      }

      const leaderboard = await this.computeLeaderboard(tx, matchId);
      return {
        settledCount: unsettled.length,
        actualRuns,
        actualWickets,
        leaderboard,
      };
    });
  }

  async getLeaderboard(matchId: string): Promise<LeaderboardEntry[]> {
    return this.computeLeaderboard(this.prisma, matchId);
  }

  private async computeLeaderboard(
    client: Pick<PrismaClient, "predictionResult">,
    matchId: string
  ): Promise<LeaderboardEntry[]> {
    const results = await client.predictionResult.findMany({
      where: { matchId },
      select: {
        userId: true,
        isCorrect: true,
        pointsAwarded: true,
        user: { select: { displayName: true } },
      },
    });

    const totals = new Map<
      string,
      {
        userId: string;
        displayName: string;
        totalPoints: number;
        correctPredictions: number;
        totalPredictions: number;
      }
    >();

    for (const row of results) {
      const existing = totals.get(row.userId) ?? {
        userId: row.userId,
        displayName: row.user.displayName,
        totalPoints: 0,
        correctPredictions: 0,
        totalPredictions: 0,
      };
      existing.totalPoints += row.pointsAwarded;
      existing.correctPredictions += row.isCorrect ? 1 : 0;
      existing.totalPredictions += 1;
      totals.set(row.userId, existing);
    }

    return [...totals.values()]
      .sort(
        (a, b) =>
          b.totalPoints - a.totalPoints ||
          b.correctPredictions - a.correctPredictions ||
          a.displayName.localeCompare(b.displayName)
      )
      .map((entry, idx) => ({
        rank: idx + 1,
        ...entry,
      }));
  }
}

export class PrismaChatRepository implements ChatRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async createApprovedMessage(
    data: CreateChatMessageData
  ): Promise<ChatMessage> {
    const created = await this.prisma.chatMessage.create({
      data: {
        matchId: data.matchId,
        userId: data.userId,
        content: data.content,
        moderationStatus: "ALLOWED",
      },
      include: {
        user: { select: { displayName: true } },
      },
    });

    return {
      id: created.id,
      matchId: created.matchId,
      userId: created.userId,
      displayName: created.user.displayName,
      content: created.content,
      createdAt: created.createdAt.toISOString(),
    };
  }
}

export class PrismaCommentaryRepository implements CommentaryRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findByBallId(ballId: string): Promise<CommentaryRecord | null> {
    const row = await this.prisma.commentary.findUnique({
      where: { ballId },
    });
    if (!row) return null;
    return {
      id: row.id,
      matchId: row.matchId,
      ballId: row.ballId,
      seq: row.seq,
      text: row.text,
      source: row.source,
      model: row.model,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async saveIfAbsent(
    data: CreateCommentaryData
  ): Promise<{ record: CommentaryRecord; created: boolean }> {
    const existing = await this.findByBallId(data.ballId);
    if (existing) {
      return { record: existing, created: false };
    }

    try {
      const created = await this.prisma.commentary.create({
        data: {
          matchId: data.matchId,
          ballId: data.ballId,
          seq: data.seq,
          text: data.text,
          source: data.source,
          model: data.model,
        },
      });
      return {
        created: true,
        record: {
          id: created.id,
          matchId: created.matchId,
          ballId: created.ballId,
          seq: created.seq,
          text: created.text,
          source: created.source,
          model: created.model,
          createdAt: created.createdAt.toISOString(),
        },
      };
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        (error as { code?: unknown }).code === "P2002"
      ) {
        const racer = await this.findByBallId(data.ballId);
        if (racer) return { record: racer, created: false };
      }
      throw error;
    }
  }
}

export class PrismaHealthProbe implements HealthProbe {
  constructor(
    private readonly prisma: PrismaClient | null,
    private readonly redisCheck?: () => Promise<"up" | "down">
  ) {}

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

  async checkRedis(): Promise<"up" | "down" | "unconfigured"> {
    if (!this.redisCheck) {
      return "unconfigured";
    }
    return this.redisCheck();
  }
}
