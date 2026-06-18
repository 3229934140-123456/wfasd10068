export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
  limit: number;
}

export interface BucketStats {
  routeId: string;
  identifier: string;
  tokens: number;
  capacity: number;
  lastAccess: number;
}

interface Bucket {
  routeId: string;
  identifier: string;
  tokens: number;
  capacity: number;
  refillPerSecond: number;
  lastRefill: number;
  lastAccess: number;
}

const STALE_MS = 10 * 60 * 1000;

export class RateLimiter {
  private buckets = new Map<string, Bucket>();
  private cleanupTimer: NodeJS.Timeout;

  constructor() {
    this.cleanupTimer = setInterval(() => this.cleanup(), 60_000);
    this.cleanupTimer.unref?.();
  }

  check(
    routeId: string,
    identifier: string,
    requestsPerMinute: number
  ): RateLimitResult {
    if (requestsPerMinute <= 0) {
      return { allowed: false, remaining: 0, retryAfterSeconds: 60, limit: 0 };
    }

    const key = `${routeId}::${identifier}`;
    const now = Date.now();
    const refillPerSecond = requestsPerMinute / 60;

    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = {
        routeId,
        identifier,
        tokens: requestsPerMinute,
        capacity: requestsPerMinute,
        refillPerSecond,
        lastRefill: now,
        lastAccess: now,
      };
      this.buckets.set(key, bucket);
    } else {
      bucket.lastAccess = now;
      if (bucket.capacity !== requestsPerMinute) {
        bucket.capacity = requestsPerMinute;
        bucket.refillPerSecond = refillPerSecond;
        if (bucket.tokens > bucket.capacity) bucket.tokens = bucket.capacity;
      }
      const elapsedSec = (now - bucket.lastRefill) / 1000;
      bucket.tokens = Math.min(
        bucket.capacity,
        bucket.tokens + elapsedSec * bucket.refillPerSecond
      );
      bucket.lastRefill = now;
    }

    if (bucket.tokens >= 1) {
      bucket.tokens -= 1;
      return {
        allowed: true,
        remaining: Math.floor(bucket.tokens),
        retryAfterSeconds: 0,
        limit: requestsPerMinute,
      };
    }

    const needed = 1 - bucket.tokens;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil(needed / bucket.refillPerSecond)
    );
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds,
      limit: requestsPerMinute,
    };
  }

  private cleanup(): void {
    const now = Date.now();
    for (const [key, bucket] of this.buckets) {
      if (now - bucket.lastAccess > STALE_MS) {
        this.buckets.delete(key);
      }
    }
  }

  stats(): BucketStats[] {
    const now = Date.now();
    const out: BucketStats[] = [];
    for (const bucket of this.buckets.values()) {
      const elapsedSec = (now - bucket.lastRefill) / 1000;
      const tokens = Math.min(
        bucket.capacity,
        bucket.tokens + elapsedSec * bucket.refillPerSecond
      );
      out.push({
        routeId: bucket.routeId,
        identifier: bucket.identifier,
        tokens: Math.floor(tokens),
        capacity: bucket.capacity,
        lastAccess: bucket.lastAccess,
      });
    }
    return out;
  }

  close(): void {
    clearInterval(this.cleanupTimer);
  }
}
