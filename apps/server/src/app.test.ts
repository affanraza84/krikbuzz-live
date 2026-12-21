import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { HealthResponse } from "@krikbuzz/shared";
import { createApp } from "./app.js";

describe("GET /api/health", () => {
  const app = createApp({ corsOrigin: "http://localhost:3000" });
  const server = http.createServer(app);

  after(() => {
    server.close();
  });

  it("returns 200 OK with expected health payload", async () => {
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address();
    assert.ok(address && typeof address === "object");

    const response = await fetch(`http://127.0.0.1:${address.port}/api/health`);
    assert.equal(response.status, 200);

    const body = (await response.json()) as HealthResponse;
    assert.equal(body.status, "ok");
    assert.equal(body.service, "krikbuzz-server");
    assert.equal(typeof body.timestamp, "string");
    assert.equal(typeof body.uptimeSeconds, "number");
  });

  it("returns 404 JSON for unknown routes", async () => {
    if (!server.listening) {
      await new Promise<void>((resolve) => server.listen(0, resolve));
    }
    const address = server.address();
    assert.ok(address && typeof address === "object");

    const response = await fetch(
      `http://127.0.0.1:${address.port}/api/does-not-exist`
    );
    assert.equal(response.status, 404);
  });
});
