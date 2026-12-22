import { Redis } from "ioredis";
import { RedisSimulatorLock, type RedisLockClient } from "./coordinator.js";
import { RedisEventBus, type RedisPubSubClient } from "./eventBus.js";
import { RedisRateLimiter, type RedisRateLimitClient } from "./rateLimiter.js";

export interface RedisRuntime {
  eventBus: RedisEventBus;
  simulatorLock: RedisSimulatorLock;
  rateLimiter: RedisRateLimiter;
  checkHealth(): Promise<"up" | "down">;
  close(): Promise<void>;
}

/**
 * Creates dedicated Redis connections for:
 * - commands (locking, rate limiting, health check)
 * - pub/sub publisher
 * - pub/sub subscriber
 *
 * Uses lazyConnect + capped retries so startup remains predictable when Redis
 * is momentarily restarting or unreachable.
 */
export function createRedisRuntime(redisUrl: string): RedisRuntime {
  const options = {
    maxRetriesPerRequest: 3,
    enableReadyCheck: true,
    lazyConnect: false,
  };

  const commandClient = new Redis(redisUrl, options);
  const pubClient = new Redis(redisUrl, options);
  const subClient = new Redis(redisUrl, options);

  const attachErrorLogger = (label: string, client: Redis) => {
    let lastLoggedAt = 0;
    client.on("error", (err) => {
      const now = Date.now();
      if (now - lastLoggedAt < 10_000) return;
      lastLoggedAt = now;
      const detail =
        (err as { code?: string }).code || err.message || String(err);
      console.error(`[redis:${label}] ${detail}`);
    });
  };

  attachErrorLogger("cmd", commandClient);
  attachErrorLogger("pub", pubClient);
  attachErrorLogger("sub", subClient);

  const lockAdapter: RedisLockClient = {
    set: (key, value, pxFlag, ttlMs, nxFlag) =>
      commandClient.set(key, value, pxFlag, ttlMs, nxFlag),
    eval: (script, numKeys, ...args) =>
      commandClient.eval(script, numKeys, ...args) as Promise<
        number | string | null
      >,
  };

  const rateLimitAdapter: RedisRateLimitClient = {
    incr: (key) => commandClient.incr(key),
    expire: (key, seconds) => commandClient.expire(key, seconds),
    ttl: (key) => commandClient.ttl(key),
  };

  const pubAdapter: RedisPubSubClient = {
    publish: (channel, message) => pubClient.publish(channel, message),
    subscribe: (channel) => pubClient.subscribe(channel),
    unsubscribe: (channel) => pubClient.unsubscribe(channel),
    on: (event, listener) => pubClient.on(event, listener),
    quit: () => pubClient.quit(),
  };

  const subAdapter: RedisPubSubClient = {
    publish: (channel, message) => subClient.publish(channel, message),
    subscribe: (channel) => subClient.subscribe(channel),
    unsubscribe: (channel) => subClient.unsubscribe(channel),
    on: (event, listener) => subClient.on(event, listener),
    quit: () => subClient.quit(),
  };

  const eventBus = new RedisEventBus(pubAdapter, subAdapter);
  const simulatorLock = new RedisSimulatorLock(lockAdapter);
  const rateLimiter = new RedisRateLimiter(rateLimitAdapter);

  return {
    eventBus,
    simulatorLock,
    rateLimiter,
    async checkHealth() {
      if (commandClient.status !== "ready") {
        return "down";
      }
      let timer: NodeJS.Timeout | undefined;
      try {
        const pong = await Promise.race([
          commandClient.ping(),
          new Promise<string>((_, reject) => {
            timer = setTimeout(() => reject(new Error("timeout")), 1500);
          }),
        ]);
        return pong === "PONG" ? "up" : "down";
      } catch {
        return "down";
      } finally {
        if (timer) clearTimeout(timer);
      }
    },
    async close() {
      await eventBus.close();
      await commandClient.quit().catch(() => undefined);
    },
  };
}
