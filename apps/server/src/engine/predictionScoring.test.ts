import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  bucketForRuns,
  isOverLocked,
  scorePrediction,
} from "./predictionScoring.js";
import { InMemoryRateLimiter } from "../lib/rateLimiter.js";
import { DeterministicModerationService } from "../lib/moderation.js";

describe("prediction scoring boundaries & locking", () => {
  it("maps run totals into exact buckets", () => {
    assert.equal(bucketForRuns(0), "RUNS_0_5");
    assert.equal(bucketForRuns(5), "RUNS_0_5");
    assert.equal(bucketForRuns(6), "RUNS_6_10");
    assert.equal(bucketForRuns(10), "RUNS_6_10");
    assert.equal(bucketForRuns(11), "RUNS_11_PLUS");
    assert.equal(bucketForRuns(24), "RUNS_11_PLUS");
  });

  it("awards 10 exact, 3 adjacent, and 0 otherwise", () => {
    assert.deepEqual(scorePrediction("RUNS_0_5", 4), {
      actualBucket: "RUNS_0_5",
      isCorrect: true,
      pointsAwarded: 10,
    });
    assert.deepEqual(scorePrediction("RUNS_0_5", 8), {
      actualBucket: "RUNS_6_10",
      isCorrect: false,
      pointsAwarded: 3,
    });
    assert.deepEqual(scorePrediction("RUNS_0_5", 14), {
      actualBucket: "RUNS_11_PLUS",
      isCorrect: false,
      pointsAwarded: 0,
    });
    assert.deepEqual(scorePrediction("RUNS_6_10", 12), {
      actualBucket: "RUNS_11_PLUS",
      isCorrect: false,
      pointsAwarded: 3,
    });
    assert.deepEqual(scorePrediction("RUNS_11_PLUS", 3), {
      actualBucket: "RUNS_0_5",
      isCorrect: false,
      pointsAwarded: 0,
    });
  });

  it("locks overs immediately once the over starts or completes", () => {
    // Before over 1 starts (0 legal balls, no wide/no-ball)
    assert.equal(
      isOverLocked(
        { status: "SCHEDULED", currentInnings: 1, ballsBowled: 0, oversLimit: 20 },
        1,
        1,
        false
      ),
      false
    );

    // Wide bowled in over 1 (still 0 legal balls, but over has started)
    assert.equal(
      isOverLocked(
        { status: "LIVE", currentInnings: 1, ballsBowled: 0, oversLimit: 20 },
        1,
        1,
        true
      ),
      true
    );

    // 1 legal ball bowled in over 1 -> over 1 locked, over 2 open
    assert.equal(
      isOverLocked(
        { status: "LIVE", currentInnings: 1, ballsBowled: 1, oversLimit: 20 },
        1,
        1,
        true
      ),
      true
    );
    assert.equal(
      isOverLocked(
        { status: "LIVE", currentInnings: 1, ballsBowled: 1, oversLimit: 20 },
        1,
        2,
        false
      ),
      false
    );

    // Completed match locks all overs
    assert.equal(
      isOverLocked(
        { status: "COMPLETED", currentInnings: 2, ballsBowled: 12, oversLimit: 20 },
        2,
        5,
        false
      ),
      true
    );
  });
});

describe("chat rate limiter & AI moderation fallback", () => {
  it("allows 5 messages within 10 seconds and blocks the 6th", async () => {
    let fakeNow = 1_000_000;
    const limiter = new InMemoryRateLimiter(() => fakeNow);

    for (let i = 1; i <= 5; i += 1) {
      const res = await limiter.consume("user-1", 5, 10);
      assert.equal(res.allowed, true);
      assert.equal(res.count, i);
    }

    const sixth = await limiter.consume("user-1", 5, 10);
    assert.equal(sixth.allowed, false);
    assert.ok(sixth.retryAfterSeconds >= 1);

    // Advance 10.1 seconds -> window resets
    fakeNow += 10_100;
    const afterWindow = await limiter.consume("user-1", 5, 10);
    assert.equal(afterWindow.allowed, true);
  });

  it("blocks abusive messages and allows normal cricket chatter", async () => {
    const mod = new DeterministicModerationService();
    const ok = await mod.moderate("What a cracking cover drive by Kohli!");
    assert.equal(ok.allowed, true);

    const blocked = await mod.moderate("You are a complete idiot!");
    assert.equal(blocked.allowed, false);
    assert.ok(blocked.reason);
  });
});
