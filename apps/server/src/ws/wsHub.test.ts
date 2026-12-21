import { describe, it } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { WebSocket } from "ws";
import type {
  BallEvent,
  BallsSinceResponse,
  MatchSummary,
  WsBallMessage,
  WsErrorMessage,
} from "@krikbuzz/shared";
import {
  applyBallDelivery,
  pickOutcomeBySeq,
  prepareMatchForNextDelivery,
  type EngineMatchState,
} from "../engine/cricketEngine.js";
import { MatchSimulator } from "../engine/simulator.js";
import { signAccessToken } from "../lib/auth.js";
import { InMemorySimulatorLock } from "../lib/coordinator.js";
import { InMemoryEventBus } from "../lib/eventBus.js";
import { calculateRunRate, formatOvers } from "../lib/format.js";
import type {
  MatchRepository,
  PersistDeliveryOptions,
  PersistDeliveryResult,
} from "../repositories/types.js";
import { MatchWsHub } from "./wsHub.js";

const TEST_JWT_SECRET = "ws-test-jwt-secret-at-least-32-chars-long";

class TestMatchStore implements MatchRepository {
  public summary: MatchSummary = {
    id: "demo",
    title: "Demo Match",
    teamA: "India",
    teamB: "Australia",
    venue: "Wankhede",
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
    updatedAt: new Date().toISOString(),
  };
  public balls: BallEvent[] = [];
  public replayDelayMs = 0;

  async listMatches(): Promise<MatchSummary[]> {
    return [this.summary];
  }

  async findById(matchId: string): Promise<MatchSummary | null> {
    return matchId === "demo" ? this.summary : null;
  }

  async getBallsSince(
    matchId: string,
    since: number
  ): Promise<BallsSinceResponse | null> {
    if (matchId !== "demo") return null;
    if (this.replayDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, this.replayDelayMs));
    }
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
    const { delivery, nextMatch } = applyBallDelivery(active, [], eventType);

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

    return { match: this.summary, ball, outboxId: `outbox-${seq}` };
  }

  async markOutboxPublished(_outboxId: string): Promise<void> {}
}

function makeToken(): string {
  return signAccessToken(
    {
      sub: "fan-1",
      email: "fan@example.com",
      role: "FAN",
      displayName: "Fan",
    },
    TEST_JWT_SECRET,
    "1h"
  );
}

function waitForMessages(ws: WebSocket, count: number, timeoutMs = 3000): Promise<WsBallMessage[]> {
  return new Promise((resolve, reject) => {
    const received: WsBallMessage[] = [];
    const timer = setTimeout(() => {
      reject(
        new Error(
          `Timed out waiting for ${count} messages; received ${received.length}: ${JSON.stringify(
            received.map((m) => m.seq)
          )}`
        )
      );
    }, timeoutMs);

    ws.on("message", (raw) => {
      const parsed = JSON.parse(raw.toString()) as WsBallMessage | WsErrorMessage;
      if (parsed.type === "ball") {
        received.push(parsed);
        if (received.length >= count) {
          clearTimeout(timer);
          resolve(received);
        }
      }
    });
  });
}

async function createServerWithHub(
  matches: MatchRepository,
  eventBus: InMemoryEventBus,
  overrides: { maxReplayBuffer?: number; allowedOrigins?: string[] } = {}
) {
  const server = http.createServer();
  const hub = new MatchWsHub({
    server,
    path: "/ws",
    jwtSecret: TEST_JWT_SECRET,
    matches,
    eventBus,
    heartbeatIntervalMs: 60_000,
    ...overrides,
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  return {
    server,
    hub,
    wsUrl: `ws://127.0.0.1:${address.port}/ws`,
    async shutdown() {
      await hub.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

describe("MatchWsHub real-time delivery & replay", () => {
  it("rejects unauthorized browser Origin headers with code 1008", async () => {
    const store = new TestMatchStore();
    const bus = new InMemoryEventBus();
    const inst = await createServerWithHub(store, bus, {
      allowedOrigins: ["https://krikbuzz.example.com"],
    });
    const token = makeToken();

    try {
      const closeCode = await new Promise<number>((resolve) => {
        const ws = new WebSocket(
          `${inst.wsUrl}?matchId=demo&since=0&token=${token}`,
          { headers: { Origin: "https://evil.example.com" } }
        );
        ws.on("close", (code) => resolve(code));
      });
      assert.equal(closeCode, 1008);
    } finally {
      await inst.shutdown();
    }
  });

  it("rejects unauthenticated WebSocket connections with code 1008", async () => {
    const store = new TestMatchStore();
    const bus = new InMemoryEventBus();
    const inst = await createServerWithHub(store, bus);

    try {
      const closeCode = await new Promise<number>((resolve) => {
        const ws = new WebSocket(`${inst.wsUrl}?matchId=demo&since=0`);
        ws.on("close", (code) => resolve(code));
      });
      assert.equal(closeCode, 1008);
    } finally {
      await inst.shutdown();
    }
  });

  it("replays all missed balls in ascending order with zero duplicates after reconnect", async () => {
    const store = new TestMatchStore();
    const bus = new InMemoryEventBus();
    const sim = new MatchSimulator({
      matches: store,
      lock: new InMemorySimulatorLock(),
      publisher: bus,
    });
    const inst = await createServerWithHub(store, bus);
    const token = makeToken();

    try {
      // Connect client 1 and receive balls 1 and 2
      const ws1 = new WebSocket(
        `${inst.wsUrl}?matchId=demo&since=0&token=${token}`
      );
      const firstBatchPromise = waitForMessages(ws1, 2);
      await new Promise<void>((resolve) => ws1.once("open", resolve));
      await sim.step("demo", "SINGLE");
      await sim.step("demo", "FOUR");
      const firstBatch = await firstBatchPromise;
      assert.deepEqual(
        firstBatch.map((m) => m.seq),
        [1, 2]
      );

      // Disconnect client
      const lastSeq = firstBatch[firstBatch.length - 1]!.seq;
      await new Promise<void>((resolve) => {
        ws1.once("close", () => resolve());
        ws1.close();
      });

      // Generate balls 3, 4, 5 while disconnected
      await sim.step("demo", "DOT");
      await sim.step("demo", "SIX");
      await sim.step("demo", "WICKET");

      // Reconnect with since=2 and verify exact replay [3, 4, 5] + live ball 6
      const ws2 = new WebSocket(
        `${inst.wsUrl}?matchId=demo&since=${lastSeq}&token=${token}`
      );
      const replayedPromise = waitForMessages(ws2, 4);
      await new Promise<void>((resolve) => ws2.once("open", resolve));

      // Wait briefly for replay to complete, then emit live ball 6
      await new Promise((resolve) => setTimeout(resolve, 40));
      await sim.step("demo", "DOUBLE");

      const replayed = await replayedPromise;
      assert.deepEqual(
        replayed.map((m) => m.seq),
        [3, 4, 5, 6]
      );
      ws2.close();
    } finally {
      await inst.shutdown();
    }
  });

  it("buffers live events arriving DURING historical replay and deduplicates in ascending order", async () => {
    const store = new TestMatchStore();
    const bus = new InMemoryEventBus();
    const sim = new MatchSimulator({
      matches: store,
      lock: new InMemorySimulatorLock(),
      publisher: bus,
    });
    const inst = await createServerWithHub(store, bus);
    const token = makeToken();

    try {
      // Seed historical balls 1 and 2
      await sim.step("demo", "DOT");
      await sim.step("demo", "SINGLE");

      // Slow down DB replay so live balls 3 and 4 arrive DURING replay
      store.replayDelayMs = 120;

      const ws = new WebSocket(
        `${inst.wsUrl}?matchId=demo&since=0&token=${token}`
      );
      const allPromise = waitForMessages(ws, 4);
      await new Promise<void>((resolve) => ws.once("open", resolve));

      // Fire live balls 3 & 4 while getBallsSince is still awaiting its 120ms delay
      await new Promise((resolve) => setTimeout(resolve, 30));
      await sim.step("demo", "FOUR");
      await sim.step("demo", "SIX");

      const received = await allPromise;
      assert.deepEqual(
        received.map((m) => m.seq),
        [1, 2, 3, 4]
      );
      ws.close();
    } finally {
      await inst.shutdown();
    }
  });

  it("fans out events across multiple WsHub instances via shared EventBus", async () => {
    const store = new TestMatchStore();
    const sharedBus = new InMemoryEventBus();
    const sim = new MatchSimulator({
      matches: store,
      lock: new InMemorySimulatorLock(),
      publisher: sharedBus,
    });
    const nodeA = await createServerWithHub(store, sharedBus);
    const nodeB = await createServerWithHub(store, sharedBus);
    const token = makeToken();

    try {
      const wsB = new WebSocket(
        `${nodeB.wsUrl}?matchId=demo&since=0&token=${token}`
      );
      const msgPromise = waitForMessages(wsB, 1);
      await new Promise<void>((resolve) => wsB.once("open", resolve));

      // Publish via simulator/bus (as if triggered on Node A); client on Node B receives it
      await sim.step("demo", "SIX");
      const received = await msgPromise;
      assert.equal(received[0]?.seq, 1);
      wsB.close();
    } finally {
      await nodeA.shutdown();
      await nodeB.shutdown();
    }
  });

  it("closes slow/overflowing client when replay buffer limit is exceeded", async () => {
    const store = new TestMatchStore();
    store.replayDelayMs = 150;
    const bus = new InMemoryEventBus();
    const sim = new MatchSimulator({
      matches: store,
      lock: new InMemorySimulatorLock(),
      publisher: bus,
    });
    const inst = await createServerWithHub(store, bus, { maxReplayBuffer: 2 });
    const token = makeToken();

    try {
      const ws = new WebSocket(
        `${inst.wsUrl}?matchId=demo&since=0&token=${token}`
      );
      const closePromise = new Promise<number>((resolve) => {
        ws.on("close", (code) => resolve(code));
      });
      await new Promise<void>((resolve) => ws.once("open", resolve));

      // Flood 3 live events while replay is stalled (buffer max is 2)
      await new Promise((resolve) => setTimeout(resolve, 20));
      await sim.step("demo", "DOT");
      await sim.step("demo", "SINGLE");
      await sim.step("demo", "FOUR");

      const closeCode = await closePromise;
      assert.equal(closeCode, 1013);
    } finally {
      await inst.shutdown();
    }
  });
});
