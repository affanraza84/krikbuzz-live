import http from "node:http";
import { WebSocket } from "ws";
import type {
  BallEvent,
  BallsSinceResponse,
  MatchSummary,
  WsBallMessage,
} from "@krikbuzz/shared";
import {
  applyBallDelivery,
  pickOutcomeBySeq,
  prepareMatchForNextDelivery,
  type EngineMatchState,
} from "../src/engine/cricketEngine.js";
import { MatchSimulator } from "../src/engine/simulator.js";
import { signAccessToken } from "../src/lib/auth.js";
import { InMemorySimulatorLock } from "../src/lib/coordinator.js";
import { InMemoryEventBus } from "../src/lib/eventBus.js";
import { calculateRunRate, formatOvers } from "../src/lib/format.js";
import type {
  MatchRepository,
  PersistDeliveryOptions,
  PersistDeliveryResult,
} from "../src/repositories/types.js";
import { MatchWsHub } from "../src/ws/wsHub.js";

const CLIENT_COUNT = Number(process.env.WS_LOAD_CLIENTS ?? 50);
const BALL_COUNT = Number(process.env.WS_LOAD_BALLS ?? 20);
const JWT_SECRET = "load-test-ephemeral-secret-at-least-32-chars";

class LoadTestStore implements MatchRepository {
  public summary: MatchSummary = {
    id: "demo",
    title: "Load Test Match",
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

  async markOutboxPublished(): Promise<void> {}
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.ceil((p / 100) * sorted.length) - 1
  );
  return sorted[idx] ?? 0;
}

async function main() {
  const store = new LoadTestStore();
  const bus = new InMemoryEventBus();
  const sim = new MatchSimulator({
    matches: store,
    lock: new InMemorySimulatorLock(),
    publisher: bus,
  });

  const server = http.createServer();
  const hub = new MatchWsHub({
    server,
    path: "/ws",
    jwtSecret: JWT_SECRET,
    matches: store,
    eventBus: bus,
  });

  await new Promise<void>((resolve) => server.listen(0, resolve));
  const address = server.address();
  if (!address || typeof address !== "object") {
    throw new Error("Failed to bind load test server");
  }
  const wsUrl = `ws://127.0.0.1:${address.port}/ws`;

  const publishTimestamps = new Map<number, number>();
  const latenciesMs: number[] = [];
  const receivedPerClient: number[][] = Array.from(
    { length: CLIENT_COUNT },
    () => []
  );

  const clients: WebSocket[] = [];
  const allDonePromises: Promise<void>[] = [];

  for (let i = 0; i < CLIENT_COUNT; i += 1) {
    const token = signAccessToken(
      {
        sub: `load-client-${i}`,
        email: `client${i}@example.com`,
        role: "FAN",
        displayName: `Client ${i}`,
      },
      JWT_SECRET,
      "1h"
    );

    const ws = new WebSocket(`${wsUrl}?matchId=demo&since=0&token=${token}`);
    clients.push(ws);

    const done = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(
          new Error(
            `Client ${i} timed out: got ${receivedPerClient[i]?.length ?? 0}/${BALL_COUNT}`
          )
        );
      }, 10_000);

      ws.on("message", (raw) => {
        const msg = JSON.parse(raw.toString()) as WsBallMessage;
        if (msg.type !== "ball") return;

        const now = performance.now();
        const sentAt = publishTimestamps.get(msg.seq);
        if (sentAt !== undefined) {
          latenciesMs.push(now - sentAt);
        }

        const bucket = receivedPerClient[i]!;
        bucket.push(msg.seq);
        if (bucket.length === BALL_COUNT) {
          clearTimeout(timer);
          resolve();
        }
      });
      ws.on("error", reject);
    });
    allDonePromises.push(done);
  }

  await Promise.all(
    clients.map(
      (ws) =>
        new Promise<void>((resolve, reject) => {
          ws.once("open", resolve);
          ws.once("error", reject);
        })
    )
  );

  for (let b = 1; b <= BALL_COUNT; b += 1) {
    publishTimestamps.set(b, performance.now());
    await sim.step("demo");
    await new Promise((resolve) => setTimeout(resolve, 15));
  }

  await Promise.all(allDonePromises);

  // Verify strict ascending order, zero gaps, zero duplicates for every client
  for (let i = 0; i < CLIENT_COUNT; i += 1) {
    const seqs = receivedPerClient[i]!;
    const expected = Array.from({ length: BALL_COUNT }, (_, idx) => idx + 1);
    if (seqs.length !== expected.length || seqs.some((s, idx) => s !== expected[idx])) {
      throw new Error(`Client ${i} sequence mismatch: ${JSON.stringify(seqs)}`);
    }
  }

  latenciesMs.sort((a, b) => a - b);
  console.log("=== Krikbuzz Live WS Load Test Results ===");
  console.log(`Clients:          ${CLIENT_COUNT}`);
  console.log(`Balls broadcast:  ${BALL_COUNT}`);
  console.log(`Total deliveries: ${CLIENT_COUNT * BALL_COUNT} (0 missed, 0 duplicate)`);
  console.log(`Latency min:      ${latenciesMs[0]?.toFixed(2)} ms`);
  console.log(`Latency p50:      ${percentile(latenciesMs, 50).toFixed(2)} ms`);
  console.log(`Latency p95:      ${percentile(latenciesMs, 95).toFixed(2)} ms`);
  console.log(`Latency p99:      ${percentile(latenciesMs, 99).toFixed(2)} ms`);
  console.log(`Latency max:      ${latenciesMs[latenciesMs.length - 1]?.toFixed(2)} ms`);

  for (const ws of clients) ws.close();
  await hub.close();
  await bus.close();
  await new Promise<void>((resolve) => server.close(() => resolve()));
}

main().catch((err) => {
  console.error("[ws-load-test] Failed:", err);
  process.exit(1);
});
