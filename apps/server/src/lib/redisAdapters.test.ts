import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { RedisSimulatorLock, type RedisLockClient } from "./coordinator.js";
import { RedisEventBus, type RedisPubSubClient } from "./eventBus.js";
import { RedisRateLimiter, type RedisRateLimitClient } from "./rateLimiter.js";

function createFakeRedisLockClient(): RedisLockClient {
  const store = new Map<string, string>();
  return {
    async set(key, value, _px, _ttlMs, nx) {
      if (nx === "NX" && store.has(key)) return null;
      store.set(key, value);
      return "OK";
    },
    async eval(script, _numKeys, key = "", owner = "", _ttl = "") {
      if (script.includes("del")) {
        if (store.get(key) === owner) {
          store.delete(key);
          return 1;
        }
        return 0;
      }
      if (script.includes("pexpire")) {
        return store.get(key) === owner ? 1 : 0;
      }
      return 0;
    },
  };
}

function createFakeRedisRateLimitClient(): RedisRateLimitClient {
  const counts = new Map<string, number>();
  const ttls = new Map<string, number>();
  return {
    async incr(key) {
      const next = (counts.get(key) ?? 0) + 1;
      counts.set(key, next);
      return next;
    },
    async expire(key, seconds) {
      ttls.set(key, seconds);
      return 1;
    },
    async ttl(key) {
      return ttls.get(key) ?? -1;
    },
  };
}

function createFakeRedisBroker() {
  const listeners = new Set<(channel: string, message: string) => void>();
  const makeClient = (): RedisPubSubClient => ({
    async publish(channel, message) {
      for (const listener of listeners) {
        listener(channel, message);
      }
      return listeners.size;
    },
    async subscribe() {
      return 1;
    },
    async unsubscribe() {
      return 1;
    },
    on(event, listener) {
      if (event === "message") listeners.add(listener);
      return this;
    },
    async quit() {
      return "OK";
    },
  });
  return {
    createPair: (): [RedisPubSubClient, RedisPubSubClient] => [
      makeClient(),
      makeClient(),
    ],
  };
}

describe("Redis runtime adapters", () => {
  it("RedisSimulatorLock prevents concurrent ownership and enforces owner-only release/renew", async () => {
    const lock = new RedisSimulatorLock(createFakeRedisLockClient());

    assert.equal(await lock.acquire("sim:demo", "node-a", 10_000), true);
    assert.equal(await lock.acquire("sim:demo", "node-b", 10_000), false);
    assert.equal(await lock.renew("sim:demo", "node-b", 10_000), false);
    assert.equal(await lock.renew("sim:demo", "node-a", 10_000), true);

    // node-b cannot release node-a's lock
    await lock.release("sim:demo", "node-b");
    assert.equal(await lock.acquire("sim:demo", "node-b", 10_000), false);

    await lock.release("sim:demo", "node-a");
    assert.equal(await lock.acquire("sim:demo", "node-b", 10_000), true);
  });

  it("RedisRateLimiter allows 5 messages in 10s window and blocks the 6th", async () => {
    const limiter = new RedisRateLimiter(createFakeRedisRateLimitClient());
    for (let i = 1; i <= 5; i += 1) {
      const res = await limiter.consume("chat:rl:demo:u1", 5, 10);
      assert.equal(res.allowed, true);
      assert.equal(res.count, i);
    }
    const sixth = await limiter.consume("chat:rl:demo:u1", 5, 10);
    assert.equal(sixth.allowed, false);
    assert.equal(sixth.retryAfterSeconds, 10);
  });

  it("RedisEventBus fans out ball, chat, and leaderboard messages across instances", async () => {
    const broker = createFakeRedisBroker();
    const [pubA, subA] = broker.createPair();
    const [pubB, subB] = broker.createPair();

    const busA = new RedisEventBus(pubA, subA);
    const busB = new RedisEventBus(pubB, subB);

    const received: string[] = [];
    await busB.subscribe("demo", (msg) => {
      received.push(msg.type);
    });

    await busA.publishEvent({
      type: "ball",
      seq: 1,
      matchId: "demo",
      data: {
        id: "b1",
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
        bowlerName: "Pat Cummins",
        commentary: null,
        createdAt: new Date().toISOString(),
      },
    });
    await busA.publishEvent({
      type: "chat",
      matchId: "demo",
      data: {
        id: "c1",
        matchId: "demo",
        userId: "u1",
        displayName: "Fan",
        content: "What a shot!",
        createdAt: new Date().toISOString(),
      },
    });
    await busA.publishEvent({
      type: "leaderboard",
      matchId: "demo",
      data: [],
    });

    assert.deepEqual(received, ["ball", "chat", "leaderboard"]);
  });
});
