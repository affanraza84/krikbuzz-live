import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type {
  ApiErrorBody,
  AuthResponse,
  AuthUser,
  BallEvent,
  BallsSinceResponse,
  HealthResponse,
  MatchSummary,
  SimulateResponse,
} from "@krikbuzz/shared";
import { createApp } from "./app.js";
import {
  applyBallDelivery,
  pickOutcomeBySeq,
  prepareMatchForNextDelivery,
  type EngineMatchState,
} from "./engine/cricketEngine.js";
import { MatchSimulator } from "./engine/simulator.js";
import { hashPassword, signAccessToken } from "./lib/auth.js";
import { InMemorySimulatorLock } from "./lib/coordinator.js";
import { AppError } from "./lib/errors.js";
import { calculateRunRate, formatOvers } from "./lib/format.js";
import { InMemoryEventPublisher } from "./lib/publisher.js";
import type {
  CreateUserData,
  HealthProbe,
  MatchRepository,
  PersistDeliveryOptions,
  PersistDeliveryResult,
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

describe("Phase 1 & 2 API integration", () => {
  const users = new InMemoryUserRepository();
  const matches = new InMemoryMatchRepository();
  const lock = new InMemorySimulatorLock();
  const publisher = new InMemoryEventPublisher();
  const simulator = new MatchSimulator({ matches, lock, publisher });

  let dbStatus: "up" | "down" | "unconfigured" = "up";
  const healthProbe: HealthProbe = {
    async checkDatabase() {
      return dbStatus;
    },
  };

  const app = createApp({
    corsOrigin: "http://localhost:3000",
    jwtSecret: TEST_JWT_SECRET,
    jwtExpiresIn: "1h",
    users,
    matches,
    simulator,
    healthProbe,
  });

  const server = http.createServer(app);
  let baseUrl = "";

  const fanToken = signAccessToken(
    {
      sub: "fan-1",
      email: "fan@example.com",
      role: "FAN",
      displayName: "Fan",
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
    publisher.published.length = 0;
    dbStatus = "up";
  });

  it("GET /api/health returns 200 ok when database is up", async () => {
    const response = await fetch(`${baseUrl}/api/health`);
    assert.equal(response.status, 200);

    const body = (await response.json()) as HealthResponse;
    assert.equal(body.status, "ok");
    assert.equal(body.service, "krikbuzz-server");
    assert.equal(body.checks?.database, "up");
  });

  it("GET /api/health returns 503 degraded when database is down", async () => {
    dbStatus = "down";
    const response = await fetch(`${baseUrl}/api/health`);
    assert.equal(response.status, 503);

    const body = (await response.json()) as HealthResponse;
    assert.equal(body.status, "degraded");
    assert.equal(body.checks?.database, "down");
  });

  it("GET /api/matches returns demo match with deterministic runRate", async () => {
    const response = await fetch(`${baseUrl}/api/matches`);
    assert.equal(response.status, 200);

    const body = (await response.json()) as MatchSummary[];
    assert.equal(body.length, 1);
    assert.equal(body[0]?.id, "demo");
    assert.equal(body[0]?.overs, "0.0");
    assert.equal(body[0]?.runRate, 0);
  });

  it("POST /api/matches/:id/simulate requires ADMIN role and persists before publishing", async () => {
    const unauth = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "step" }),
    });
    assert.equal(unauth.status, 401);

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
    assert.equal(body.action, "step");
    assert.equal(body.lastSeq, 1);
    assert.equal(body.ball?.seq, 1);
    assert.equal(publisher.published.length, 1);
    assert.equal(publisher.published[0]?.type, "ball");
    assert.equal(publisher.published[0]?.seq, 1);
  });

  it("GET /api/matches/:id/balls?since=:seq replays missed deliveries in order", async () => {
    await simulator.step("demo", "FOUR");
    await simulator.step("demo", "SINGLE");
    await simulator.step("demo", "SIX");

    const response = await fetch(`${baseUrl}/api/matches/demo/balls?since=1`);
    assert.equal(response.status, 200);
    const body = (await response.json()) as BallsSinceResponse;
    assert.equal(body.matchId, "demo");
    assert.equal(body.since, 1);
    assert.equal(body.lastSeq, 3);
    assert.deepEqual(
      body.balls.map((b) => b.seq),
      [2, 3]
    );
  });

  it("GET /api/matches/:id/balls validates since and returns 404 for unknown match", async () => {
    const badSince = await fetch(`${baseUrl}/api/matches/demo/balls?since=-5`);
    assert.equal(badSince.status, 400);

    const missing = await fetch(`${baseUrl}/api/matches/nope/balls?since=0`);
    assert.equal(missing.status, 404);
  });

  it("POST /api/auth/signup always assigns FAN role and never exposes passwordHash", async () => {
    const response = await fetch(`${baseUrl}/api/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "Fan@Example.com",
        password: "StrongPassword123!",
        displayName: "Rohit Fan",
        role: "ADMIN",
      }),
    });

    assert.equal(response.status, 201);
    const body = (await response.json()) as AuthResponse & {
      user: Record<string, unknown>;
    };
    assert.equal(body.user.email, "fan@example.com");
    assert.equal(body.user.role, "FAN");
    assert.equal("passwordHash" in body.user, false);
  });

  it("POST /api/auth/signup rejects duplicate email with 409", async () => {
    const payload = {
      email: "dup@example.com",
      password: "StrongPassword123!",
      displayName: "First User",
    };

    const first = await fetch(`${baseUrl}/api/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    assert.equal(first.status, 201);

    const second = await fetch(`${baseUrl}/api/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    assert.equal(second.status, 409);

    const errorBody = (await second.json()) as ApiErrorBody;
    assert.equal(errorBody.error.code, "EMAIL_ALREADY_EXISTS");
  });

  it("POST /api/auth/signup returns 400 on invalid input", async () => {
    const response = await fetch(`${baseUrl}/api/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "not-an-email",
        password: "short",
        displayName: "A",
      }),
    });
    assert.equal(response.status, 400);
  });

  it("POST /api/auth/login succeeds with valid credentials and rejects wrong password", async () => {
    const passwordHash = await hashPassword("CorrectHorseBatteryStaple!");
    await users.create({
      email: "player@example.com",
      passwordHash,
      displayName: "Player One",
      role: "FAN",
    });

    const badRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "player@example.com",
        password: "wrong-password",
      }),
    });
    assert.equal(badRes.status, 401);

    const okRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "player@example.com",
        password: "CorrectHorseBatteryStaple!",
      }),
    });
    assert.equal(okRes.status, 200);
  });

  it("returns 404 JSON for unknown routes", async () => {
    const response = await fetch(`${baseUrl}/api/does-not-exist`);
    assert.equal(response.status, 404);
  });
});
