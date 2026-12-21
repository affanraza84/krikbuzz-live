export interface RateLimitResult {
  allowed: boolean;
  count: number;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
}

export interface RateLimiter {
  consume(
    key: string,
    limit: number,
    windowSeconds: number
  ): Promise<RateLimitResult>;
}

/**
 * Sliding-window in-memory rate limiter for local dev & tests.
 */
export class InMemoryRateLimiter implements RateLimiter {
  private readonly buckets = new Map<string, number[]>();

  constructor(private readonly now: () => number = () => Date.now()) {}

  async consume(
    key: string,
    limit: number,
    windowSeconds: number
  ): Promise<RateLimitResult> {
    const currentMs = this.now();
    const windowMs = windowSeconds * 1000;
    const cutoff = currentMs - windowMs;

    const timestamps = (this.buckets.get(key) ?? []).filter(
      (ts) => ts > cutoff
    );

    if (timestamps.length >= limit) {
      const oldest = timestamps[0] ?? currentMs;
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((oldest + windowMs - currentMs) / 1000)
      );
      this.buckets.set(key, timestamps);
      return {
        allowed: false,
        count: timestamps.length,
        limit,
        remaining: 0,
        retryAfterSeconds,
      };
    }

    timestamps.push(currentMs);
    this.buckets.set(key, timestamps);

    return {
      allowed: true,
      count: timestamps.length,
      limit,
      remaining: Math.max(0, limit - timestamps.length),
      retryAfterSeconds: 0,
    };
  }
}

export interface RedisRateLimitClient {
  incr(key: string): Promise<number>;
  expire(key: string, seconds: number): Promise<number>;
  ttl(key: string): Promise<number>;
}

/**
 * Distributed fixed-window Redis rate limiter using INCR + EXPIRE.
 * Enforces the 5-messages-per-10-seconds limit across all apps/server instances.
 */
export class RedisRateLimiter implements RateLimiter {
  constructor(private readonly client: RedisRateLimitClient) {}

  async consume(
    key: string,
    limit: number,
    windowSeconds: number
  ): Promise<RateLimitResult> {
    const count = await this.client.incr(key);
    if (count === 1) {
      await this.client.expire(key, windowSeconds);
    }

    if (count > limit) {
      const ttl = await this.client.ttl(key);
      return {
        allowed: false,
        count,
        limit,
        remaining: 0,
        retryAfterSeconds: ttl > 0 ? ttl : windowSeconds,
      };
    }

    return {
      allowed: true,
      count,
      limit,
      remaining: Math.max(0, limit - count),
      retryAfterSeconds: 0,
    };
  }
}
