export interface CachedEntry {
  status: number;
  headers: Record<string, string | string[]>;
  body: Buffer;
}

interface CacheRecord extends CachedEntry {
  routeId: string;
  method: string;
  cacheKey: string;
  expiresAt: number;
  createdAt: number;
  lastAccess: number;
}

export interface CacheStats {
  entries: number;
  hits: number;
  misses: number;
  stored: number;
}

const MAX_ENTRIES = 1000;
const SWEEP_INTERVAL = 30_000;

export class ResponseCache {
  private records = new Map<string, CacheRecord>();
  private hits = 0;
  private misses = 0;
  private stored = 0;
  private sweepTimer: NodeJS.Timeout;

  constructor() {
    this.sweepTimer = setInterval(() => this.sweep(), SWEEP_INTERVAL);
    this.sweepTimer.unref?.();
  }

  private makeKey(routeId: string, method: string, cacheKey: string): string {
    return `${routeId}|${method}|${cacheKey}`;
  }

  get(
    routeId: string,
    method: string,
    cacheKey: string
  ): CachedEntry | undefined {
    const key = this.makeKey(routeId, method, cacheKey);
    const record = this.records.get(key);
    if (!record) {
      this.misses++;
      return undefined;
    }
    if (Date.now() > record.expiresAt) {
      this.records.delete(key);
      this.misses++;
      return undefined;
    }
    record.lastAccess = Date.now();
    this.hits++;
    return {
      status: record.status,
      headers: record.headers,
      body: record.body,
    };
  }

  set(
    routeId: string,
    method: string,
    cacheKey: string,
    ttlSeconds: number,
    entry: CachedEntry
  ): void {
    if (ttlSeconds <= 0) return;
    const key = this.makeKey(routeId, method, cacheKey);
    const now = Date.now();
    if (this.records.size >= MAX_ENTRIES && !this.records.has(key)) {
      this.evictOldest();
    }
    this.records.set(key, {
      ...entry,
      routeId,
      method,
      cacheKey,
      expiresAt: now + ttlSeconds * 1000,
      createdAt: now,
      lastAccess: now,
    });
    this.stored++;
  }

  isCacheable(method: string, methods?: string[]): boolean {
    const allowed = (methods && methods.length > 0 ? methods : ['GET']).map((m) =>
      m.toUpperCase()
    );
    return allowed.includes(method.toUpperCase());
  }

  invalidateRoute(routeId: string): void {
    for (const [key, record] of this.records) {
      if (record.routeId === routeId) {
        this.records.delete(key);
      }
    }
  }

  clear(): void {
    this.records.clear();
  }

  private evictOldest(): void {
    let oldestKey: string | null = null;
    let oldestTime = Infinity;
    for (const [key, record] of this.records) {
      if (record.lastAccess < oldestTime) {
        oldestTime = record.lastAccess;
        oldestKey = key;
      }
    }
    if (oldestKey) this.records.delete(oldestKey);
  }

  private sweep(): void {
    const now = Date.now();
    for (const [key, record] of this.records) {
      if (now > record.expiresAt) {
        this.records.delete(key);
      }
    }
  }

  stats(): CacheStats {
    return {
      entries: this.records.size,
      hits: this.hits,
      misses: this.misses,
      stored: this.stored,
    };
  }

  close(): void {
    clearInterval(this.sweepTimer);
  }
}
