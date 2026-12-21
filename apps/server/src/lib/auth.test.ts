import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import {
  hashPassword,
  signAccessToken,
  verifyAccessToken,
  verifyPassword,
} from "./auth.js";
import { errorHandler } from "./errors.js";
import { formatOvers } from "./format.js";
import {
  createAuthenticateMiddleware,
  requireRole,
} from "../middleware/auth.js";

const TEST_SECRET = "unit-test-jwt-secret-at-least-32-chars-long";

describe("auth utilities & formatters", () => {
  it("hashes and verifies passwords using bcrypt", async () => {
    const hash = await hashPassword("SuperSecretPass#2026");
    assert.notEqual(hash, "SuperSecretPass#2026");
    assert.ok(hash.startsWith("$2"));
    assert.equal(await verifyPassword("SuperSecretPass#2026", hash), true);
    assert.equal(await verifyPassword("WrongPassword", hash), false);
  });

  it("signs and verifies JWT claims", () => {
    const token = signAccessToken(
      {
        sub: "u-1",
        email: "admin@example.com",
        role: "ADMIN",
        displayName: "Admin",
      },
      TEST_SECRET,
      "1h"
    );

    const claims = verifyAccessToken(token, TEST_SECRET);
    assert.equal(claims.sub, "u-1");
    assert.equal(claims.email, "admin@example.com");
    assert.equal(claims.role, "ADMIN");
  });

  it("rejects JWT signed with a different secret", () => {
    const token = signAccessToken(
      {
        sub: "u-1",
        email: "fan@example.com",
        role: "FAN",
        displayName: "Fan",
      },
      TEST_SECRET,
      "1h"
    );

    assert.throws(() =>
      verifyAccessToken(token, "completely-different-secret-key-123456")
    );
  });

  it("formats cricket overs deterministically from legal balls bowled", () => {
    assert.equal(formatOvers(0), "0.0");
    assert.equal(formatOvers(5), "0.5");
    assert.equal(formatOvers(6), "1.0");
    assert.equal(formatOvers(27), "4.3");
    assert.equal(formatOvers(120), "20.0");
  });
});

describe("authenticate & requireRole middleware", () => {
  const testApp = express();
  const authenticate = createAuthenticateMiddleware(TEST_SECRET);

  testApp.get("/fan", authenticate, requireRole("FAN", "ADMIN"), (_req, res) => {
    res.status(200).json({ access: "fan-allowed" });
  });
  testApp.post("/admin", authenticate, requireRole("ADMIN"), (_req, res) => {
    res.status(200).json({ access: "admin-allowed" });
  });
  testApp.use(errorHandler);

  const server = http.createServer(testApp);

  after(() => {
    server.close();
  });

  it("returns 401 without token, 403 for FAN on ADMIN route, and 200 for ADMIN", async () => {
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const baseUrl = `http://127.0.0.1:${address.port}`;

    const fanToken = signAccessToken(
      {
        sub: "fan-1",
        email: "fan@example.com",
        role: "FAN",
        displayName: "Fan",
      },
      TEST_SECRET,
      "1h"
    );
    const adminToken = signAccessToken(
      {
        sub: "admin-1",
        email: "admin@example.com",
        role: "ADMIN",
        displayName: "Admin",
      },
      TEST_SECRET,
      "1h"
    );

    const missingAuth = await fetch(`${baseUrl}/admin`, { method: "POST" });
    assert.equal(missingAuth.status, 401);

    const invalidAuth = await fetch(`${baseUrl}/admin`, {
      method: "POST",
      headers: { Authorization: "Bearer not-a-real-jwt" },
    });
    assert.equal(invalidAuth.status, 401);

    const fanOnFan = await fetch(`${baseUrl}/fan`, {
      headers: { Authorization: `Bearer ${fanToken}` },
    });
    assert.equal(fanOnFan.status, 200);

    const fanOnAdmin = await fetch(`${baseUrl}/admin`, {
      method: "POST",
      headers: { Authorization: `Bearer ${fanToken}` },
    });
    assert.equal(fanOnAdmin.status, 403);

    const adminOnAdmin = await fetch(`${baseUrl}/admin`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(adminOnAdmin.status, 200);
  });
});
