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
  it("validates signup payload and trims display name", () => {
    const parsed = signupSchema.parse({
      email: "  fan@example.com ",
      password: "strong-password-123",
      displayName: "  Cricket Fan ",
    });

    assert.equal(parsed.email, "fan@example.com");
    assert.equal(parsed.displayName, "Cricket Fan");
  });

  it("rejects negative sequence numbers in since query", () => {
    const result = sinceQuerySchema.safeParse({ since: "-1" });
    assert.equal(result.success, false);
  });

  it("defaults ws since query parameter to 0", () => {
    const parsed = wsQuerySchema.parse({ matchId: "match-1" });
    assert.equal(parsed.since, 0);
  });

  it("validates allowed prediction options", () => {
    const parsed = createPredictionSchema.parse({
      innings: 1,
      overNumber: 3,
      option: "RUNS_6_10",
    });
    assert.equal(parsed.innings, 1);
    assert.equal(parsed.overNumber, 3);
    assert.equal(parsed.option, "RUNS_6_10");
  });

  it("rejects empty or whitespace-only chat messages", () => {
    const result = createChatMessageSchema.safeParse({ content: "   " });
    assert.equal(result.success, false);
  });
});
