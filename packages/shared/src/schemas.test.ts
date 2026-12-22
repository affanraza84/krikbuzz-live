import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  createChatMessageSchema,
  createPredictionSchema,
  signupSchema,
  sinceQuerySchema,
  wsQuerySchema,
} from "./schemas.js";

describe("shared validation schemas", () => {
  it("validates signup payload with displayName or official name alias", () => {
    const parsed = signupSchema.parse({
      email: "  fan@example.com ",
      password: "strong-password-123",
      displayName: "  Cricket Fan ",
    });
    assert.equal(parsed.email, "fan@example.com");
    assert.equal(parsed.displayName, "Cricket Fan");

    const alias = signupSchema.parse({
      email: "alias@example.com",
      password: "strong-password-123",
      name: "  Evaluator Fan ",
    });
    assert.equal(alias.displayName, "Evaluator Fan");
  });

  it("rejects negative sequence numbers in since query", () => {
    const result = sinceQuerySchema.safeParse({ since: "-1" });
    assert.equal(result.success, false);
  });

  it("defaults ws since query parameter to 0", () => {
    const parsed = wsQuerySchema.parse({ matchId: "match-1" });
    assert.equal(parsed.since, 0);
  });

  it("validates both internal option and official { over, bucket } prediction payloads", () => {
    const internal = createPredictionSchema.parse({
      innings: 1,
      overNumber: 3,
      option: "RUNS_6_10",
    });
    assert.equal(internal.overNumber, 3);
    assert.equal(internal.option, "RUNS_6_10");

    const official = createPredictionSchema.parse({
      innings: 1,
      over: 4,
      bucket: "11+",
    });
    assert.equal(official.overNumber, 4);
    assert.equal(official.option, "RUNS_11_PLUS");
  });

  it("validates both content and official text chat payloads and rejects empty", () => {
    const result = createChatMessageSchema.safeParse({ content: "   " });
    assert.equal(result.success, false);

    const official = createChatMessageSchema.parse({ text: "  What a shot! " });
    assert.equal(official.content, "What a shot!");
  });
});
