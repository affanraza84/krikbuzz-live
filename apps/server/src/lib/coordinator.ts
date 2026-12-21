export interface SimulatorLock {
  acquire(key: string, ownerId: string, ttlMs: number): Promise<boolean>;
  renew(key: string, ownerId: string, ttlMs: number): Promise<boolean>;
  release(key: string, ownerId: string): Promise<void>;
}

interface LockEntry {
  ownerId: string;
  expiresAt: number;
}

/**
 * Single-node in-memory lock implementing TTL leases for local dev & unit tests.
 */
export class InMemorySimulatorLock implements SimulatorLock {
  private readonly locks = new Map<string, LockEntry>();

  constructor(private readonly now: () => number = () => Date.now()) {}

  async acquire(
    key: string,
    ownerId: string,
    ttlMs: number
  ): Promise<boolean> {
    const currentTime = this.now();
    const existing = this.locks.get(key);
    if (!existing || existing.expiresAt <= currentTime || existing.ownerId === ownerId) {
      this.locks.set(key, { ownerId, expiresAt: currentTime + ttlMs });
      return true;
    }
    return false;
  }

  async renew(key: string, ownerId: string, ttlMs: number): Promise<boolean> {
    const currentTime = this.now();
    const existing = this.locks.get(key);
    if (!existing || existing.expiresAt <= currentTime || existing.ownerId !== ownerId) {
      return false;
    }
    this.locks.set(key, { ownerId, expiresAt: currentTime + ttlMs });
    return true;
  }

  async release(key: string, ownerId: string): Promise<void> {
    const existing = this.locks.get(key);
    if (existing && existing.ownerId === ownerId) {
      this.locks.delete(key);
    }
  }
}

export interface RedisLockClient {
  set(
    key: string,
    value: string,
    pxFlag: "PX",
    ttlMs: number,
    nxFlag: "NX"
  ): Promise<"OK" | null>;
  eval(
    script: string,
    numKeys: number,
    ...args: string[]
  ): Promise<number | string | null>;
}

const RELEASE_IF_OWNER_SCRIPT = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
else
  return 0
end
`;

const RENEW_IF_OWNER_SCRIPT = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("pexpire", KEYS[1], ARGV[2])
else
  return 0
end
`;

/**
 * Distributed Redis lock using SET NX PX + Lua compare-and-delete/pexpire
 * so duplicate simulator loops cannot run concurrently across server instances.
 */
export class RedisSimulatorLock implements SimulatorLock {
  constructor(private readonly client: RedisLockClient) {}

  async acquire(
    key: string,
    ownerId: string,
    ttlMs: number
  ): Promise<boolean> {
    const result = await this.client.set(key, ownerId, "PX", ttlMs, "NX");
    return result === "OK";
  }

  async renew(key: string, ownerId: string, ttlMs: number): Promise<boolean> {
    const result = await this.client.eval(
      RENEW_IF_OWNER_SCRIPT,
      1,
      key,
      ownerId,
      String(ttlMs)
    );
    return Number(result) === 1;
  }

  async release(key: string, ownerId: string): Promise<void> {
    await this.client.eval(RELEASE_IF_OWNER_SCRIPT, 1, key, ownerId);
  }
}
