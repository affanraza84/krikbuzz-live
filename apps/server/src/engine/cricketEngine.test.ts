import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { BallEvent, BallsSinceResponse, MatchSummary } from "@krikbuzz/shared";
import {
  applyBallDelivery,
  pickOutcomeBySeq,
  prepareMatchForNextDelivery,
  type EngineMatchState,
  type EnginePlayer,
} from "./cricketEngine.js";
import { MatchSimulator } from "./simulator.js";
import { InMemorySimulatorLock } from "../lib/coordinator.js";
import { calculateRunRate, formatOvers } from "../lib/format.js";
import { InMemoryEventPublisher } from "../lib/publisher.js";
import type {
  MatchRepository,
  PersistDeliveryOptions,
  PersistDeliveryResult,
} from "../repositories/types.js";

const SAMPLE_PLAYERS: EnginePlayer[] = [
  { id: "p1", name: "Rohit Sharma", team: "India", role: "BATTER", battingOrder: 1 },
  { id: "p2", name: "Virat Kohli", team: "India", role: "BATTER", battingOrder: 2 },
  { id: "p3", name: "Pat Cummins", team: "Australia", role: "BOWLER", battingOrder: 5 },
  { id: "p4", name: "Mitchell Starc", team: "Australia", role: "BOWLER", battingOrder: 6 },
];

function createBaseState(overrides: Partial<EngineMatchState> = {}): EngineMatchState {
  return {
    id: "demo",
    teamA: "India",
    teamB: "Australia",
    oversLimit: 1,
    status: "LIVE",
    currentInnings: 1,
    battingTeam: "India",
    bowlingTeam: "Australia",
    runs: 0,
    wickets: 0,
    ballsBowled: 0,
    targetRuns: null,
    lastSeq: 0,
    ...overrides,
  };
}

class FakePersistStore implements MatchRepository {
  public callOrder: string[] = [];
  public summary: MatchSummary;
  public balls: BallEvent[] = [];

  constructor(initialSeq = 0) {
    this.summary = {
      id: "demo",
      title: "Demo Match",
      teamA: "India",
      teamB: "Australia",
      venue: "Wankhede",
      oversLimit: 1,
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
      lastSeq: initialSeq,
      updatedAt: new Date().toISOString(),
    };
  }

  async listMatches(): Promise<MatchSummary[]> {
    return [this.summary];
  }

  async findById(matchId: string): Promise<MatchSummary | null> {
    return matchId === "demo" ? this.summary : null;
  }

  async getBallsSince(matchId: string, since: number): Promise<BallsSinceResponse | null> {
    if (matchId !== "demo") return null;
    return {
      matchId,
      since,
      lastSeq: this.summary.lastSeq,
      balls: this.balls.filter((b) => b.seq > since),
    };
  }

  async persistNextDelivery(
    matchId: string,
    options: PersistDeliveryOptions = {}
  ): Promise<PersistDeliveryResult> {
    const seq = this.summary.lastSeq + 1;
    const state: EngineMatchState = {
      id: this.summary.id,
      teamA: this.summary.teamA,
      teamB: this.summary.teamB,
      oversLimit: this.summary.oversLimit,
      status: this.summary.status,
      currentInnings: this.summary.currentInnings,
      battingTeam: this.summary.battingTeam,
      bowlingTeam: this.summary.bowlingTeam,
      runs: this.summary.runs,
      wickets: this.summary.wickets,
      ballsBowled: this.summary.ballsBowled,
      targetRuns: this.summary.targetRuns,
      lastSeq: seq,
    };

    const prepared = prepareMatchForNextDelivery(state, {
      loopOnComplete: options.loopOnComplete ?? true,
    });
    const active = prepared ? { ...state, ...prepared } : state;
    const eventType = options.eventTypeOverride ?? pickOutcomeBySeq(matchId, seq);
    const { delivery, nextMatch } = applyBallDelivery(
      active,
      SAMPLE_PLAYERS,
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

    this.summary = {
      ...this.summary,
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
    this.balls.push(ball);
    this.callOrder.push(`persist:${seq}`);

    return { match: this.summary, ball, outboxId: `outbox-${seq}` };
  }

  async markOutboxPublished(outboxId: string): Promise<void> {
    this.callOrder.push(`markPublished:${outboxId}`);
  }
}

describe("cricketEngine scoring rules", () => {
  it("produces deterministic outcomes for identical (matchId, seq)", () => {
    const run1 = Array.from({ length: 10 }, (_, i) => pickOutcomeBySeq("demo", i + 1));
    const run2 = Array.from({ length: 10 }, (_, i) => pickOutcomeBySeq("demo", i + 1));
    assert.deepEqual(run1, run2);
  });

  it("handles dot, single, four, six, and wicket accurately", () => {
    let state = createBaseState();

    const dot = applyBallDelivery(state, SAMPLE_PLAYERS, "DOT");
    assert.equal(dot.nextMatch.runs, 0);
    assert.equal(dot.nextMatch.ballsBowled, 1);
    assert.equal(dot.delivery.isLegalDelivery, true);
    state = { ...state, ...dot.nextMatch };

    const single = applyBallDelivery(state, SAMPLE_PLAYERS, "SINGLE");
    assert.equal(single.nextMatch.runs, 1);
    assert.equal(single.nextMatch.ballsBowled, 2);
    state = { ...state, ...single.nextMatch };

    const four = applyBallDelivery(state, SAMPLE_PLAYERS, "FOUR");
    assert.equal(four.nextMatch.runs, 5);
    assert.equal(four.nextMatch.ballsBowled, 3);
    state = { ...state, ...four.nextMatch };

    const six = applyBallDelivery(state, SAMPLE_PLAYERS, "SIX");
    assert.equal(six.nextMatch.runs, 11);
    assert.equal(six.nextMatch.ballsBowled, 4);
    state = { ...state, ...six.nextMatch };

    const wicket = applyBallDelivery(state, SAMPLE_PLAYERS, "WICKET");
    assert.equal(wicket.nextMatch.runs, 11);
    assert.equal(wicket.nextMatch.wickets, 1);
    assert.equal(wicket.nextMatch.ballsBowled, 5);
    assert.equal(wicket.delivery.isWicket, true);
  });

  it("does NOT increment legal ball count for WIDE or NO_BALL", () => {
    let state = createBaseState({ runs: 10, ballsBowled: 2 });

    const wide = applyBallDelivery(state, SAMPLE_PLAYERS, "WIDE");
    assert.equal(wide.delivery.isLegalDelivery, false);
    assert.equal(wide.delivery.extras, 1);
    assert.equal(wide.nextMatch.runs, 11);
    assert.equal(wide.nextMatch.ballsBowled, 2);
    state = { ...state, ...wide.nextMatch };

    const noBall = applyBallDelivery(state, SAMPLE_PLAYERS, "NO_BALL");
    assert.equal(noBall.delivery.isLegalDelivery, false);
    assert.equal(noBall.delivery.extras, 1);
    assert.equal(noBall.nextMatch.runs, 12);
    assert.equal(noBall.nextMatch.ballsBowled, 2);
  });

  it("handles BYE and LEG_BYE as legal deliveries with extras and 0 batter runs", () => {
    let state = createBaseState({ runs: 10, ballsBowled: 2 });

    const bye = applyBallDelivery(state, SAMPLE_PLAYERS, "BYE");
    assert.equal(bye.delivery.runs, 0);
    assert.equal(bye.delivery.extras, 1);
    assert.equal(bye.delivery.isLegalDelivery, true);
    assert.equal(bye.nextMatch.runs, 11);
    assert.equal(bye.nextMatch.ballsBowled, 3);
    state = { ...state, ...bye.nextMatch };

    const legBye = applyBallDelivery(state, SAMPLE_PLAYERS, "LEG_BYE");
    assert.equal(legBye.delivery.runs, 0);
    assert.equal(legBye.delivery.extras, 1);
    assert.equal(legBye.delivery.isLegalDelivery, true);
    assert.equal(legBye.nextMatch.runs, 12);
    assert.equal(legBye.nextMatch.ballsBowled, 4);
  });

  it("calculates run rate deterministically", () => {
    assert.equal(calculateRunRate(0, 0), 0);
    assert.equal(calculateRunRate(12, 6), 12);
    assert.equal(calculateRunRate(42, 27), 9.33);
  });

  it("transitions across overs, innings break, completion, and loop without resetting seq", () => {
    let state = createBaseState({ oversLimit: 1, lastSeq: 10 });

    // Complete 1-over 1st innings (6 legal deliveries)
    for (let i = 0; i < 6; i += 1) {
      const res = applyBallDelivery(state, SAMPLE_PLAYERS, "SINGLE");
      state = { ...state, ...res.nextMatch, lastSeq: state.lastSeq + 1 };
    }
    assert.equal(state.status, "INNINGS_BREAK");
    assert.equal(state.targetRuns, 7);
    assert.equal(state.lastSeq, 16);

    // Prepare innings 2
    const innings2 = prepareMatchForNextDelivery(state, { loopOnComplete: true });
    assert.ok(innings2);
    assert.equal(innings2.currentInnings, 2);
    assert.equal(innings2.battingTeam, "Australia");
    assert.equal(innings2.bowlingTeam, "India");
    assert.equal(innings2.targetRuns, 7);
    state = { ...state, ...innings2 };

    // Chase target with 4 + 4
    const ball1 = applyBallDelivery(state, SAMPLE_PLAYERS, "FOUR");
    state = { ...state, ...ball1.nextMatch, lastSeq: state.lastSeq + 1 };
    assert.equal(state.status, "LIVE");

    const ball2 = applyBallDelivery(state, SAMPLE_PLAYERS, "FOUR");
    state = { ...state, ...ball2.nextMatch, lastSeq: state.lastSeq + 1 };
    assert.equal(state.status, "COMPLETED");
    assert.equal(state.lastSeq, 18);

    // Loop back to fresh match WITHOUT touching lastSeq
    const looped = prepareMatchForNextDelivery(state, { loopOnComplete: true });
    assert.ok(looped);
    assert.equal(looped.status, "LIVE");
    assert.equal(looped.currentInnings, 1);
    assert.equal(looped.runs, 0);
    assert.equal(state.lastSeq, 18);
  });
});

describe("MatchSimulator lifecycle, locking, and restart resilience", () => {
  it("persists ball BEFORE publishing and marks outbox published", async () => {
    const store = new FakePersistStore(0);
    const lock = new InMemorySimulatorLock();
    const publisher = {
      published: [] as number[],
      async publishBall(msg: { seq: number }) {
        store.callOrder.push(`publish:${msg.seq}`);
        this.published.push(msg.seq);
      },
    };

    const sim = new MatchSimulator({ matches: store, lock, publisher });
    await sim.step("demo", "FOUR");

    assert.deepEqual(store.callOrder, [
      "persist:1",
      "publish:1",
      "markPublished:outbox-1",
    ]);
  });

  it("prevents duplicate simulator instances via distributed lock", async () => {
    const store = new FakePersistStore(0);
    const sharedLock = new InMemorySimulatorLock();
    const publisher = new InMemoryEventPublisher();

    const simA = new MatchSimulator({
      matches: store,
      lock: sharedLock,
      publisher,
      ownerId: "node-a",
    });
    const simB = new MatchSimulator({
      matches: store,
      lock: sharedLock,
      publisher,
      ownerId: "node-b",
    });

    await simA.start("demo", 1000);
    await assert.rejects(
      () => simB.start("demo", 1000),
      /already holds the lock/
    );

    await simA.stop("demo");
    // Once node A releases the lock, node B can acquire and start.
    const statusB = await simB.start("demo", 1000);
    assert.equal(statusB.running, true);
    await simB.stop("demo");
  });

  it("preserves monotonic sequence across simulated server restart", async () => {
    const sharedDb = new FakePersistStore(0);
    const lock = new InMemorySimulatorLock();
    const pub1 = new InMemoryEventPublisher();
    const simBeforeRestart = new MatchSimulator({
      matches: sharedDb,
      lock,
      publisher: pub1,
    });

    await simBeforeRestart.step("demo", "SINGLE");
    await simBeforeRestart.step("demo", "FOUR");
    assert.equal(sharedDb.summary.lastSeq, 2);

    // Simulate process restart with a brand new simulator instance reading same DB
    const pub2 = new InMemoryEventPublisher();
    const simAfterRestart = new MatchSimulator({
      matches: sharedDb,
      lock: new InMemorySimulatorLock(),
      publisher: pub2,
    });

    const resumed = await simAfterRestart.step("demo", "SIX");
    assert.equal(resumed.ball.seq, 3);
    assert.equal(sharedDb.summary.lastSeq, 3);
    assert.deepEqual(
      sharedDb.balls.map((b) => b.seq),
      [1, 2, 3]
    );
  });
});
