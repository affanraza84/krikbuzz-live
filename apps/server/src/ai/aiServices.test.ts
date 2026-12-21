import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { BallEvent, MatchSummary } from "@krikbuzz/shared";
import { AskMatchService, classifyQuestion, computeVerifiedStats } from "./askMatch.js";
import {
  BallCommentaryService,
  buildFallbackCommentary,
  GeminiCommentaryGenerator,
  validateCommentaryOutput,
} from "./commentary.js";
import { GeminiModerationService } from "../lib/moderation.js";
import { InMemoryEventPublisher } from "../lib/publisher.js";
import type {
  CommentaryRecord,
  CommentaryRepository,
  CreateCommentaryData,
} from "../repositories/types.js";

const SAMPLE_MATCH: MatchSummary = {
  id: "demo",
  title: "India vs Australia — 1st T20I",
  teamA: "India",
  teamB: "Australia",
  venue: "Wankhede",
  oversLimit: 20,
  status: "LIVE",
  currentInnings: 1,
  battingTeam: "India",
  bowlingTeam: "Australia",
  runs: 11,
  wickets: 1,
  overs: "0.3",
  ballsBowled: 3,
  runRate: 22,
  targetRuns: null,
  lastSeq: 3,
  updatedAt: new Date().toISOString(),
};

const SAMPLE_BALLS: BallEvent[] = [
  {
    id: "ball-1",
    matchId: "demo",
    seq: 1,
    innings: 1,
    overNumber: 1,
    ballInOver: 1,
    runs: 4,
    extras: 0,
    isWicket: false,
    isLegalDelivery: true,
    eventType: "FOUR",
    batsmanName: "Rohit Sharma",
    bowlerName: "Mitchell Starc",
    commentary: null,
    createdAt: new Date().toISOString(),
  },
  {
    id: "ball-2",
    matchId: "demo",
    seq: 2,
    innings: 1,
    overNumber: 1,
    ballInOver: 2,
    runs: 6,
    extras: 0,
    isWicket: false,
    isLegalDelivery: true,
    eventType: "SIX",
    batsmanName: "Rohit Sharma",
    bowlerName: "Mitchell Starc",
    commentary: null,
    createdAt: new Date().toISOString(),
  },
  {
    id: "ball-3",
    matchId: "demo",
    seq: 3,
    innings: 1,
    overNumber: 1,
    ballInOver: 3,
    runs: 0,
    extras: 1,
    isWicket: true,
    isLegalDelivery: true,
    eventType: "WICKET",
    batsmanName: "Virat Kohli",
    bowlerName: "Pat Cummins",
    commentary: null,
    createdAt: new Date().toISOString(),
  },
];

class InMemoryCommentaryRepo implements CommentaryRepository {
  public byBallId = new Map<string, CommentaryRecord>();
  private nextId = 1;

  async findByBallId(ballId: string): Promise<CommentaryRecord | null> {
    return this.byBallId.get(ballId) ?? null;
  }

  async saveIfAbsent(
    data: CreateCommentaryData
  ): Promise<{ record: CommentaryRecord; created: boolean }> {
    const existing = this.byBallId.get(data.ballId);
    if (existing) return { record: existing, created: false };

    const record: CommentaryRecord = {
      id: `comm-${this.nextId++}`,
      ...data,
      createdAt: new Date().toISOString(),
    };
    this.byBallId.set(data.ballId, record);
    return { record, created: true };
  }
}

describe("BallCommentaryService", () => {
  it("validates AI commentary output safely", () => {
    assert.equal(validateCommentaryOutput(""), null);
    assert.equal(validateCommentaryOutput("bad\x00output"), null);
    assert.equal(
      validateCommentaryOutput('  "Huge   six\nover long-on!"  '),
      "Huge six over long-on!"
    );
    const tooLong = validateCommentaryOutput("A".repeat(250));
    assert.ok(tooLong && tooLong.length <= 200);
  });

  it("generates fallback commentary for every event type", () => {
    const line = buildFallbackCommentary(SAMPLE_BALLS[1]!, SAMPLE_MATCH);
    assert.ok(line.includes("SIX!"));
    assert.ok(line.includes("Rohit Sharma"));
  });

  it("avoids duplicate generation across concurrent calls and retries", async () => {
    const repo = new InMemoryCommentaryRepo();
    const publisher = new InMemoryEventPublisher();
    let generatorCalls = 0;

    const service = new BallCommentaryService({
      repository: repo,
      publisher,
      generator: {
        async generateLine() {
          generatorCalls += 1;
          await new Promise((resolve) => setTimeout(resolve, 25));
          return {
            text: "Cracking boundary through extra cover!",
            source: "AI",
            model: "gemini-2.0-flash",
          };
        },
      },
    });

    const ball = SAMPLE_BALLS[0]!;
    const [r1, r2] = await Promise.all([
      service.generateForBall(SAMPLE_MATCH, ball),
      service.generateForBall(SAMPLE_MATCH, ball),
    ]);
    const r3 = await service.generateForBall(SAMPLE_MATCH, ball);

    assert.equal(generatorCalls, 1);
    assert.equal(r1.id, r2.id);
    assert.equal(r1.id, r3.id);
    assert.equal(
      publisher.events.filter((e) => e.type === "commentary").length,
      1
    );
  });

  it("enqueue is non-blocking even when AI generator is slow", async () => {
    const repo = new InMemoryCommentaryRepo();
    const publisher = new InMemoryEventPublisher();
    const service = new BallCommentaryService({
      repository: repo,
      publisher,
      generator: {
        async generateLine() {
          await new Promise((resolve) => setTimeout(resolve, 80));
          return {
            text: "Delayed commentary line.",
            source: "AI",
            model: "gemini-2.0-flash",
          };
        },
      },
    });

    const start = performance.now();
    service.enqueue(SAMPLE_MATCH, SAMPLE_BALLS[0]!);
    const elapsed = performance.now() - start;

    assert.ok(elapsed < 20, `enqueue should not block (took ${elapsed}ms)`);
    await new Promise((resolve) => setTimeout(resolve, 120));
    assert.ok(repo.byBallId.has("ball-1"));
  });
});

describe("AskMatchService grounded Q&A", () => {
  it("classifies supported vs unsupported/prediction questions accurately", () => {
    assert.equal(classifyQuestion("Who is the top scorer?"), "TOP_SCORER");
    assert.equal(
      classifyQuestion("Who has the most wickets?"),
      "TOP_WICKET_TAKER"
    );
    assert.equal(classifyQuestion("What is the current run rate?"), "RUN_RATE");
    assert.equal(classifyQuestion("What is the score?"), "SCORE_SUMMARY");
    assert.equal(classifyQuestion("Who will win the match?"), "UNSUPPORTED");
    assert.equal(
      classifyQuestion("Predict next year's World Cup winner"),
      "UNSUPPORTED"
    );
  });

  it("computes verified stats strictly from persisted balls", () => {
    const stats = computeVerifiedStats(SAMPLE_MATCH, SAMPLE_BALLS);
    assert.equal(stats.topScorer?.name, "Rohit Sharma");
    assert.equal(stats.topScorer?.runs, 10);
    assert.equal(stats.topWicketTaker?.name, "Pat Cummins");
    assert.equal(stats.topWicketTaker?.wickets, 1);
  });

  it("answers supported questions with grounded stats and refuses unsupported questions", async () => {
    const service = new AskMatchService();

    const topScorer = await service.answerQuestion(
      SAMPLE_MATCH,
      SAMPLE_BALLS,
      "Who is the top scorer?"
    );
    assert.ok(topScorer.answer.includes("Rohit Sharma"));
    assert.ok(topScorer.answer.includes("10 runs"));
    assert.equal(topScorer.groundedOnSeq, 3);

    const refused = await service.answerQuestion(
      SAMPLE_MATCH,
      SAMPLE_BALLS,
      "Who will win this match?"
    );
    assert.ok(refused.answer.includes("cannot answer speculative"));
    assert.deepEqual(refused.sources, ["match:demo:policy"]);
  });

  it("handles Gemini moderation API failure/timeout with safe fallback", async () => {
    const mod = new GeminiModerationService({
      apiKey: "invalid-key-for-test",
      timeoutMs: 50,
    });

    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      throw new Error("Simulated network timeout");
    }) as typeof fetch;

    try {
      const blocked = await mod.moderate("You are a complete idiot!");
      assert.equal(blocked.allowed, false);
      assert.equal(blocked.provider, "fallback");

      const allowed = await mod.moderate("Brilliant bowling spell!");
      assert.equal(allowed.allowed, true);
      assert.equal(allowed.provider, "fallback");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("parses valid Gemini API responses for commentary, moderation, and Ask the Match", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (_url, init) => {
      const bodyStr = String(init?.body ?? "");
      if (bodyStr.includes("Classify whether")) {
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    { text: JSON.stringify({ allowed: false, reason: "Abusive tone" }) },
                  ],
                },
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (bodyStr.includes("VerifiedFacts")) {
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [{ text: "Rohit Sharma leads with 10 runs off 2 balls." }],
                },
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: "Explosive six by Rohit Sharma over long-on!" }],
              },
            },
          ],
        }),
        { status: 200 }
      );
    }) as typeof fetch;

    try {
      const commentary = await new GeminiCommentaryGenerator({
        apiKey: "test-key",
        model: "gemini-2.0-flash",
      }).generateLine(SAMPLE_BALLS[1]!, SAMPLE_MATCH);
      assert.equal(commentary.source, "AI");
      assert.equal(commentary.text, "Explosive six by Rohit Sharma over long-on!");

      const moderation = await new GeminiModerationService({
        apiKey: "test-key",
      }).moderate("Hostile phrase");
      assert.equal(moderation.provider, "gemini");
      assert.equal(moderation.allowed, false);
      assert.equal(moderation.reason, "Abusive tone");

      const ask = await new AskMatchService({
        apiKey: "test-key",
      }).answerQuestion(SAMPLE_MATCH, SAMPLE_BALLS, "Who is the top scorer?");
      assert.equal(ask.answer, "Rohit Sharma leads with 10 runs off 2 balls.");
      assert.equal(ask.groundedOnSeq, 3);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
