import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type {
  ApiErrorBody,
  AuthResponse,
  AuthUser,
  HealthResponse,
  MatchSummary,
} from "@krikbuzz/shared";
import { createApp } from "./app.js";
import { hashPassword } from "./lib/auth.js";
import type {
  CreateUserData,
  HealthProbe,
  MatchRepository,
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
  public items: MatchSummary[] = [
    {
      id: "match-1",
      title: "India vs Australia — 1st T20I",
      teamA: "India",
      teamB: "Australia",
      venue: "Wankhede Stadium, Mumbai",
      oversLimit: 20,
      status: "LIVE",
      currentInnings: 1,
      battingTeam: "India",
      bowlingTeam: "Australia",
      runs: 42,
      wickets: 1,
      overs: "4.3",
      ballsBowled: 27,
      targetRuns: null,
      lastSeq: 27,
      updatedAt: new Date("2026-12-21T10:00:00.000Z").toISOString(),
    },
  ];

  async listMatches(): Promise<MatchSummary[]> {
    return this.items;
  }
}

describe("Phase 1 API integration", () => {
  const users = new InMemoryUserRepository();
  const matches = new InMemoryMatchRepository();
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
    healthProbe,
  });

  const server = http.createServer(app);
  let baseUrl = "";

  before(async () => {
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address();
    assert.ok(address && typeof address === "object");
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  after(() => {
    server.close();
  });

  beforeEach(() => {
    users.byEmail.clear();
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

  it("GET /api/matches returns seeded match summaries", async () => {
    const response = await fetch(`${baseUrl}/api/matches`);
    assert.equal(response.status, 200);

    const body = (await response.json()) as MatchSummary[];
    assert.equal(body.length, 1);
    assert.equal(body[0]?.id, "match-1");
    assert.equal(body[0]?.overs, "4.3");
  });

  it("POST /api/auth/signup always assigns FAN role and never exposes passwordHash", async () => {
    const response = await fetch(`${baseUrl}/api/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "Fan@Example.com",
        password: "StrongPassword123!",
        displayName: "Rohit Fan",
        role: "ADMIN", // must be ignored
      }),
    });

    assert.equal(response.status, 201);
    const body = (await response.json()) as AuthResponse & {
      user: Record<string, unknown>;
    };
    assert.equal(typeof body.token, "string");
    assert.equal(body.user.email, "fan@example.com");
    assert.equal(body.user.role, "FAN");
    assert.equal("passwordHash" in body.user, false);

    const stored = users.byEmail.get("fan@example.com");
    assert.ok(stored);
    assert.notEqual(stored.passwordHash, "StrongPassword123!");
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
    const errorBody = (await response.json()) as ApiErrorBody;
    assert.equal(errorBody.error.code, "VALIDATION_ERROR");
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
    const body = (await okRes.json()) as AuthResponse & {
      user: Record<string, unknown>;
    };
    assert.equal(typeof body.token, "string");
    assert.equal(body.user.email, "player@example.com");
    assert.equal("passwordHash" in body.user, false);
  });

  it("returns 404 JSON for unknown routes", async () => {
    const response = await fetch(`${baseUrl}/api/does-not-exist`);
    assert.equal(response.status, 404);
  });
});
