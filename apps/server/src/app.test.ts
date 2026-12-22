import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type {
  ApiErrorBody,
  AskResponse,
  AuthResponse,
  AuthUser,
  BallEvent,
  BallsSinceResponse,
  ChatMessage,
  HealthResponse,
  LeaderboardEntry,
  MatchSummary,
  PredictionRecord,
  SimulateResponse,
} from "@krikbuzz/shared";
import { AskMatchService } from "./ai/askMatch.js";
import { createApp } from "./app.js";
import {
  applyBallDelivery,
  pickOutcomeBySeq,
  prepareMatchForNextDelivery,
  type EngineMatchState,
} from "./engine/cricketEngine.js";
import { scorePrediction } from "./engine/predictionScoring.js";
import { MatchSimulator } from "./engine/simulator.js";
import { hashPassword, signAccessToken } from "./lib/auth.js";
import { InMemorySimulatorLock } from "./lib/coordinator.js";
import { AppError } from "./lib/errors.js";
import { calculateRunRate, formatOvers } from "./lib/format.js";
import { DeterministicModerationService } from "./lib/moderation.js";
import { InMemoryEventPublisher } from "./lib/publisher.js";
import { InMemoryRateLimiter } from "./lib/rateLimiter.js";
import type {
  ChatRepository,
  CreateChatMessageData,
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
} from "./repositories/types.js";

const TEST_JWT_SECRET = "test-only-jwt-secret-at-least-32-chars-long";

class InMemoryUserRepository implements UserRepository {
  public readonly byEmail = new Map<string, StoredUser>();
  private nextId = 1;

  async findByEmail(email: string): Promise<StoredUser | null> {
    return this.byEmail.get(email) ?? null;
  }

  async create(data: CreateUserData): Promise<AuthUser> {
    if (this.byEmail.has(data.email)) {
      const err = new Error("Unique constraint failed") as Error & {
        code: string;
      };
      err.code = "P2002";
      throw err;
    }

    const stored: StoredUser = {
      id: `user-${this.nextId++}`,
      email: data.email,
      passwordHash: data.passwordHash,
      displayName: data.displayName,
      role: data.role,
      createdAt: new Date().toISOString(),
    };
    this.byEmail.set(stored.email, stored);

    return {
      id: stored.id,
      email: stored.email,
      displayName: stored.displayName,
      role: stored.role,
      createdAt: stored.createdAt,
    };
  }
}

class InMemoryMatchRepository implements MatchRepository {
  public matches = new Map<string, MatchSummary>();
  public ballsByMatch = new Map<string, BallEvent[]>();
  public outbox = new Map<string, { status: "PENDING" | "PUBLISHED" }>();
  private nextOutboxId = 1;

  constructor() {
    this.reset();
  }

  reset() {
    this.matches.clear();
    this.ballsByMatch.clear();
    this.outbox.clear();
    this.matches.set("demo", {
      id: "demo",
      title: "India vs Australia — 1st T20I",
      teamA: "India",
      teamB: "Australia",
      venue: "Wankhede Stadium, Mumbai",
      oversLimit: 20,
      status: "SCHEDULED",
      currentInnings: 1,
      battingTeam: "India",
      bowlingTeam: "Australia",
      runs: 0,
      wickets: 0,
      overs: "0.0",
      ballsBowled: 0,
      runRate: 0,
      targetRuns: null,
      lastSeq: 0,
      updatedAt: new Date("2026-12-21T10:00:00.000Z").toISOString(),
    });
    this.ballsByMatch.set("demo", []);
  }

  async listMatches(): Promise<MatchSummary[]> {
    return [...this.matches.values()];
  }

  async findById(matchId: string): Promise<MatchSummary | null> {
    return this.matches.get(matchId) ?? null;
  }

  async hasAnyBallInOver(
    matchId: string,
    innings: number,
    overNumber: number
  ): Promise<boolean> {
    const balls = this.ballsByMatch.get(matchId) ?? [];
    return balls.some(
      (b) => b.innings === innings && b.overNumber === overNumber
    );
  }

  async getBallsSince(
    matchId: string,
    since: number
  ): Promise<BallsSinceResponse | null> {
    const match = this.matches.get(matchId);
    if (!match) return null;
    const allBalls = this.ballsByMatch.get(matchId) ?? [];
    return {
      matchId,
      since,
      lastSeq: match.lastSeq,
      balls: allBalls.filter((b) => b.seq > since),
    };
  }

  async persistNextDelivery(
    matchId: string,
    options: PersistDeliveryOptions = {}
  ): Promise<PersistDeliveryResult> {
    const current = this.matches.get(matchId);
    if (!current) {
      throw new AppError(404, "MATCH_NOT_FOUND", `Match "${matchId}" not found`);
    }

    const seq = current.lastSeq + 1;
    const baseState: EngineMatchState = {
      id: current.id,
      teamA: current.teamA,
      teamB: current.teamB,
      oversLimit: current.oversLimit,
      status: current.status,
      currentInnings: current.currentInnings,
      battingTeam: current.battingTeam,
      bowlingTeam: current.bowlingTeam,
      runs: current.runs,
      wickets: current.wickets,
      ballsBowled: current.ballsBowled,
      targetRuns: current.targetRuns,
      lastSeq: seq,
    };

    const prepared = prepareMatchForNextDelivery(baseState, {
      loopOnComplete: options.loopOnComplete ?? true,
    });
    const activeState = prepared ? { ...baseState, ...prepared } : baseState;
    const eventType =
      options.eventTypeOverride ?? pickOutcomeBySeq(matchId, seq);

    const { delivery, nextMatch } = applyBallDelivery(
      activeState,
      [],
      eventType
    );

    const ball: BallEvent = {
      id: `ball-${seq}`,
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
      batsmanName: delivery.batsmanName,
      bowlerName: delivery.bowlerName,
      commentary: null,
      createdAt: new Date().toISOString(),
    };

    const updated: MatchSummary = {
      ...current,
      status: nextMatch.status,
      currentInnings: nextMatch.currentInnings,
      battingTeam: nextMatch.battingTeam,
      bowlingTeam: nextMatch.bowlingTeam,
      runs: nextMatch.runs,
      wickets: nextMatch.wickets,
      ballsBowled: nextMatch.ballsBowled,
      overs: formatOvers(nextMatch.ballsBowled),
      runRate: calculateRunRate(nextMatch.runs, nextMatch.ballsBowled),
      targetRuns: nextMatch.targetRuns,
      lastSeq: seq,
      updatedAt: new Date().toISOString(),
    };

    this.matches.set(matchId, updated);
    const list = this.ballsByMatch.get(matchId) ?? [];
    list.push(ball);
    this.ballsByMatch.set(matchId, list);

    const outboxId = `outbox-${this.nextOutboxId++}`;
    this.outbox.set(outboxId, { status: "PENDING" });

    return { match: updated, ball, outboxId };
  }

  async markOutboxPublished(outboxId: string): Promise<void> {
    this.outbox.set(outboxId, { status: "PUBLISHED" });
  }
}

class InMemoryPredictionRepository implements PredictionRepository {
  public predictions: PredictionRecord[] = [];
  public settledIds = new Set<string>();
  public results: Array<{
    predictionId: string;
    matchId: string;
    userId: string;
    isCorrect: boolean;
    pointsAwarded: number;
  }> = [];
  private nextId = 1;

  constructor(private readonly matches: InMemoryMatchRepository) {}

  reset() {
    this.predictions = [];
    this.settledIds.clear();
    this.results = [];
  }

  async createPrediction(
    data: CreatePredictionData
  ): Promise<PredictionRecord> {
    const dup = this.predictions.find(
      (p) =>
        p.matchId === data.matchId &&
        p.innings === data.innings &&
        p.overNumber === data.overNumber &&
        p.userId === data.userId
    );
    if (dup) {
      throw new AppError(
        409,
        "DUPLICATE_PREDICTION",
        "You have already submitted a prediction for this over"
      );
    }

    const record: PredictionRecord = {
      id: `pred-${this.nextId++}`,
      matchId: data.matchId,
      userId: data.userId,
      innings: data.innings,
      overNumber: data.overNumber,
      option: data.option,
      isCorrect: null,
      pointsAwarded: 0,
      createdAt: new Date().toISOString(),
    };
    this.predictions.push(record);
    return record;
  }

  async settleOver(
    matchId: string,
    innings: number,
    overNumber: number
  ): Promise<SettleOverResult> {
    const balls = (this.matches.ballsByMatch.get(matchId) ?? []).filter(
      (b) => b.innings === innings && b.overNumber === overNumber
    );
    const legalBalls = balls.filter((b) => b.isLegalDelivery).length;
    const actualRuns = balls.reduce((sum, b) => sum + b.runs + b.extras, 0);
    const actualWickets = balls.filter((b) => b.isWicket).length;

    if (legalBalls < 6) {
      return {
        settledCount: 0,
        actualRuns,
        actualWickets,
        leaderboard: await this.getLeaderboard(matchId),
      };
    }

    const unsettled = this.predictions.filter(
      (p) =>
        p.matchId === matchId &&
        p.innings === innings &&
        p.overNumber === overNumber &&
        !this.settledIds.has(p.id)
    );

    for (const pred of unsettled) {
      const scored = scorePrediction(pred.option, actualRuns);
      pred.isCorrect = scored.isCorrect;
      pred.pointsAwarded = scored.pointsAwarded;
      this.settledIds.add(pred.id);
      this.results.push({
        predictionId: pred.id,
        matchId,
        userId: pred.userId,
        isCorrect: scored.isCorrect,
        pointsAwarded: scored.pointsAwarded,
      });
    }

    return {
      settledCount: unsettled.length,
      actualRuns,
      actualWickets,
      leaderboard: await this.getLeaderboard(matchId),
    };
  }

  async getLeaderboard(matchId: string): Promise<LeaderboardEntry[]> {
    const totals = new Map<string, LeaderboardEntry>();
    for (const r of this.results) {
      if (r.matchId !== matchId) continue;
      const entry = totals.get(r.userId) ?? {
        rank: 0,
        userId: r.userId,
        displayName: r.userId,
        totalPoints: 0,
        correctPredictions: 0,
        totalPredictions: 0,
      };
      entry.totalPoints += r.pointsAwarded;
      entry.correctPredictions += r.isCorrect ? 1 : 0;
      entry.totalPredictions += 1;
      totals.set(r.userId, entry);
    }

    return [...totals.values()]
      .sort((a, b) => b.totalPoints - a.totalPoints)
      .map((entry, idx) => ({ ...entry, rank: idx + 1 }));
  }
}

class InMemoryChatRepository implements ChatRepository {
  public messages: ChatMessage[] = [];
  private nextId = 1;

  reset() {
    this.messages = [];
  }

  async createApprovedMessage(
    data: CreateChatMessageData
  ): Promise<ChatMessage> {
    const saved: ChatMessage = {
      id: `chat-${this.nextId++}`,
      matchId: data.matchId,
      userId: data.userId,
      displayName: data.userId,
      content: data.content,
      createdAt: new Date().toISOString(),
    };
    this.messages.push(saved);
    return saved;
  }
}

describe("Phase 1–4 API integration", () => {
  const users = new InMemoryUserRepository();
  const matches = new InMemoryMatchRepository();
  const predictions = new InMemoryPredictionRepository(matches);
  const chat = new InMemoryChatRepository();
  const lock = new InMemorySimulatorLock();
  const publisher = new InMemoryEventPublisher();
  let rateLimiter = new InMemoryRateLimiter();
  const moderation = new DeterministicModerationService();
  const askMatch = new AskMatchService();
  const simulator = new MatchSimulator({
    matches,
    predictions,
    lock,
    publisher,
  });

  let dbStatus: "up" | "down" | "unconfigured" = "up";
  const healthProbe: HealthProbe = {
    async checkDatabase() {
      return dbStatus;
    },
  };

  let app = createApp({
    corsOrigin: "http://localhost:3000",
    jwtSecret: TEST_JWT_SECRET,
    jwtExpiresIn: "1h",
    users,
    matches,
    predictions,
    chat,
    simulator,
    rateLimiter,
    moderation,
    askMatch,
    publisher,
    healthProbe,
  });

  const server = http.createServer(app);
  let baseUrl = "";

  const fanToken = signAccessToken(
    {
      sub: "fan-1",
      email: "fan@example.com",
      role: "FAN",
      displayName: "Fan One",
    },
    TEST_JWT_SECRET,
    "1h"
  );

  const fan2Token = signAccessToken(
    {
      sub: "fan-2",
      email: "fan2@example.com",
      role: "FAN",
      displayName: "Fan Two",
    },
    TEST_JWT_SECRET,
    "1h"
  );

  const adminToken = signAccessToken(
    {
      sub: "admin-1",
      email: "admin@example.com",
      role: "ADMIN",
      displayName: "Admin",
    },
    TEST_JWT_SECRET,
    "1h"
  );

  before(async () => {
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address();
    assert.ok(address && typeof address === "object");
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  after(async () => {
    await simulator.stopAll();
    server.close();
  });

  beforeEach(async () => {
    await simulator.stopAll();
    users.byEmail.clear();
    matches.reset();
    predictions.reset();
    chat.reset();
    publisher.published.length = 0;
    publisher.events.length = 0;
    rateLimiter = new InMemoryRateLimiter();
    dbStatus = "up";

    app = createApp({
      corsOrigin: "http://localhost:3000",
      jwtSecret: TEST_JWT_SECRET,
      jwtExpiresIn: "1h",
      users,
      matches,
      predictions,
      chat,
      simulator,
      rateLimiter,
      moderation,
      askMatch,
      publisher,
      healthProbe,
    });
    server.removeAllListeners("request");
    server.on("request", app);
  });

  it("GET /api/health returns 200 ok when database is up and 503 when down", async () => {
    const ok = await fetch(`${baseUrl}/api/health`);
    assert.equal(ok.status, 200);
    const body = (await ok.json()) as HealthResponse;
    assert.equal(body.status, "ok");

    dbStatus = "down";
    const down = await fetch(`${baseUrl}/api/health`);
    assert.equal(down.status, 503);
  });

  it("GET /api/matches returns demo match with deterministic runRate", async () => {
    const response = await fetch(`${baseUrl}/api/matches`);
    assert.equal(response.status, 200);
    const body = (await response.json()) as MatchSummary[];
    assert.equal(body[0]?.id, "demo");
    assert.equal(body[0]?.runRate, 0);
  });

  it("POST /api/matches/:id/predictions prevents duplicates and rejects locked overs", async () => {
    // First prediction for over 1 succeeds before any delivery is bowled.
    const first = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${fanToken}`,
      },
      body: JSON.stringify({ innings: 1, overNumber: 1, option: "RUNS_6_10" }),
    });
    assert.equal(first.status, 201);

    // Duplicate prediction for same (match, innings, over, user) -> 409
    const dup = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${fanToken}`,
      },
      body: JSON.stringify({ innings: 1, overNumber: 1, option: "RUNS_0_5" }),
    });
    assert.equal(dup.status, 409);

    // Bowl 1 wide -> over 1 has now started and must be LOCKED even for fan 2
    await simulator.step("demo", "WIDE");
    const locked = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${fan2Token}`,
      },
      body: JSON.stringify({ innings: 1, overNumber: 1, option: "RUNS_6_10" }),
    });
    assert.equal(locked.status, 409);
    const err = (await locked.json()) as ApiErrorBody;
    assert.equal(err.error.code, "OVER_LOCKED");
  });

  it("settles predictions idempotently after 6 legal balls and broadcasts leaderboard", async () => {
    // Fan 1 predicts 6-10 (exact when 1+1+1+1+1+2 = 7 runs -> 10 pts)
    // Fan 2 predicts 0-5 (adjacent -> 3 pts)
    await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${fanToken}`,
      },
      body: JSON.stringify({ innings: 1, overNumber: 1, option: "RUNS_6_10" }),
    });
    await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${fan2Token}`,
      },
      body: JSON.stringify({ innings: 1, overNumber: 1, option: "RUNS_0_5" }),
    });

    await simulator.step("demo", "SINGLE");
    await simulator.step("demo", "SINGLE");
    await simulator.step("demo", "SINGLE");
    await simulator.step("demo", "SINGLE");
    await simulator.step("demo", "SINGLE");
    await simulator.step("demo", "DOUBLE"); // 6th legal ball -> settles over 1

    const lbRes = await fetch(`${baseUrl}/api/matches/demo/leaderboard`);
    assert.equal(lbRes.status, 200);
    const lb = (await lbRes.json()) as LeaderboardEntry[];
    assert.equal(lb.length, 2);
    assert.equal(lb[0]?.userId, "fan-1");
    assert.equal(lb[0]?.totalPoints, 10);
    assert.equal(lb[1]?.userId, "fan-2");
    assert.equal(lb[1]?.totalPoints, 3);

    // Retry settlement -> idempotent, zero additional points awarded
    const retry = await predictions.settleOver("demo", 1, 1);
    assert.equal(retry.settledCount, 0);
    assert.equal(retry.leaderboard[0]?.totalPoints, 10);

    // Leaderboard event was broadcast over publisher
    const lbEvent = publisher.events.find((e) => e.type === "leaderboard");
    assert.ok(lbEvent);
  });

  it("POST /api/matches/:id/chat enforces 5/10s rate limit and 422 AI moderation without persisting", async () => {
    // Abusive message -> 422, NOT persisted, NOT broadcast
    const blocked = await fetch(`${baseUrl}/api/matches/demo/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${fanToken}`,
      },
      body: JSON.stringify({ content: "You idiot!" }),
    });
    assert.equal(blocked.status, 422);
    assert.equal(chat.messages.length, 0);
    assert.equal(
      publisher.events.filter((e) => e.type === "chat").length,
      0
    );

    // First one counted toward rate limit, send 4 more allowed messages (total 5)
    for (let i = 0; i < 4; i += 1) {
      const ok = await fetch(`${baseUrl}/api/matches/demo/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${fanToken}`,
        },
        body: JSON.stringify({ content: `Great shot #${i + 1}!` }),
      });
      assert.equal(ok.status, 201);
    }
    assert.equal(chat.messages.length, 4);
    assert.equal(
      publisher.events.filter((e) => e.type === "chat").length,
      4
    );

    // 6th message within 10s -> 429
    const limited = await fetch(`${baseUrl}/api/matches/demo/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${fanToken}`,
      },
      body: JSON.stringify({ content: "One more!" }),
    });
    assert.equal(limited.status, 429);
  });

  it("POST /api/matches/:id/simulate requires ADMIN role", async () => {
    const fanAttempt = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${fanToken}`,
      },
      body: JSON.stringify({ action: "step" }),
    });
    assert.equal(fanAttempt.status, 403);

    const adminStep = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ action: "step" }),
    });
    assert.equal(adminStep.status, 200);
    const body = (await adminStep.json()) as SimulateResponse;
    assert.equal(body.lastSeq, 1);
  });

  it("POST /api/matches/:id/ask returns grounded stats and refuses speculative questions", async () => {
    await simulator.step("demo", "FOUR");
    await simulator.step("demo", "SINGLE");

    const grounded = await fetch(`${baseUrl}/api/matches/demo/ask`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: "What is the current score?" }),
    });
    assert.equal(grounded.status, 200);
    const body = (await grounded.json()) as AskResponse;
    assert.ok(body.answer.includes("5/0"));
    assert.equal(body.groundedOnSeq, 2);

    const unsupported = await fetch(`${baseUrl}/api/matches/demo/ask`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: "Predict who wins the match?" }),
    });
    assert.equal(unsupported.status, 200);
    const uBody = (await unsupported.json()) as AskResponse;
    assert.ok(uBody.answer.includes("cannot answer speculative"));
  });

  it("GET /api/matches/:id/balls and leaderboard return 200 empty arrays for an empty match and 404 for unknown match", async () => {
    const emptyBalls = await fetch(`${baseUrl}/api/matches/demo/balls?since=0`);
    assert.equal(emptyBalls.status, 200);
    const ballsBody = (await emptyBalls.json()) as BallsSinceResponse;
    assert.deepEqual(ballsBody.balls, []);
    assert.equal(ballsBody.lastSeq, 0);

    const emptyLb = await fetch(`${baseUrl}/api/matches/demo/leaderboard`);
    assert.equal(emptyLb.status, 200);
    const lbBody = (await emptyLb.json()) as LeaderboardEntry[];
    assert.deepEqual(lbBody, []);

    const missingBalls = await fetch(`${baseUrl}/api/matches/missing/balls?since=0`);
    assert.equal(missingBalls.status, 404);

    const missingLb = await fetch(`${baseUrl}/api/matches/missing/leaderboard`);
    assert.equal(missingLb.status, 404);
  });

  it("GET /api/matches/:id/balls?since=:seq replays missed deliveries", async () => {
    await simulator.step("demo", "FOUR");
    await simulator.step("demo", "SIX");
    const res = await fetch(`${baseUrl}/api/matches/demo/balls?since=1`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as BallsSinceResponse;
    assert.deepEqual(
      body.balls.map((b) => b.seq),
      [2]
    );
  });

  it("POST /api/auth/signup and login enforce FAN role and hide passwordHash", async () => {
    const signup = await fetch(`${baseUrl}/api/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "Fan@Example.com",
        password: "StrongPassword123!",
        displayName: "Rohit Fan",
        role: "ADMIN",
      }),
    });
    assert.equal(signup.status, 201);
    const sBody = (await signup.json()) as AuthResponse & {
      user: Record<string, unknown>;
    };
    assert.equal(sBody.user.role, "FAN");
    assert.equal("passwordHash" in sBody.user, false);

    const passwordHash = await hashPassword("CorrectHorseBatteryStaple!");
    await users.create({
      email: "player@example.com",
      passwordHash,
      displayName: "Player One",
      role: "FAN",
    });
    const login = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "player@example.com",
        password: "CorrectHorseBatteryStaple!",
      }),
    });
    assert.equal(login.status, 200);
  });
});
