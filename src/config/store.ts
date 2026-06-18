import { EventEmitter } from 'events';
import { readFileSync, writeFileSync, existsSync, watch, statSync, mkdirSync } from 'fs';
import { dirname, resolve } from 'path';
import { createHash } from 'crypto';
import { parse, stringify } from 'yaml';
import {
  GatewayConfig,
  RouteConfig,
  ApiKeyConfig,
} from '../types';

export interface ConfigChangeEvent {
  source: 'file' | 'admin' | 'init';
}

const DEFAULTS: GatewayConfig = {
  server: { host: '0.0.0.0', port: 8080, maxBodyBytes: 10 * 1024 * 1024 },
  admin: { enabled: true, host: '0.0.0.0', port: 8081, basePath: '/admin' },
  auth: { apiKeyHeader: 'X-API-Key' },
  routes: [],
  apiKeys: [],
};

function deepFreeze<T>(obj: T): T {
  if (obj && typeof obj === 'object') {
    Object.freeze(obj);
    for (const key of Object.keys(obj as Record<string, unknown>)) {
      deepFreeze((obj as Record<string, unknown>)[key]);
    }
  }
  return obj;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export class ConfigStore extends EventEmitter {
  private config: GatewayConfig;
  private lastFileHash = '';
  private readonly filePath: string;
  private watcher: ReturnType<typeof watch> | null = null;
  private pollTimer: NodeJS.Timeout | null = null;
  private lastMtime = 0;
  private debounceTimer: NodeJS.Timeout | null = null;

  constructor(filePath: string) {
    super();
    this.filePath = resolve(filePath);
    this.config = deepFreeze(clone(DEFAULTS));
  }

  get(): GatewayConfig {
    return this.config;
  }

  async init(): Promise<void> {
    this.config = this.normalize(this.loadFromDisk());
    this.lastFileHash = this.hash(this.serialize(this.config));
    this.lastMtime = this.statMtime();
    this.startWatching();
    this.emit('change', { source: 'init' } as ConfigChangeEvent);
  }

  private loadFromDisk(): GatewayConfig {
    if (!existsSync(this.filePath)) {
      return clone(DEFAULTS);
    }
    const raw = readFileSync(this.filePath, 'utf8');
    const parsed = parse(raw) || {};
    return parsed as GatewayConfig;
  }

  private statMtime(): number {
    try {
      return statSync(this.filePath).mtimeMs;
    } catch {
      return 0;
    }
  }

  private normalize(raw: GatewayConfig): GatewayConfig {
    const cfg: GatewayConfig = {
      server: { ...DEFAULTS.server, ...raw?.server },
      admin: { ...DEFAULTS.admin, ...raw?.admin },
      auth: { ...DEFAULTS.auth, ...raw?.auth },
      routes: Array.isArray(raw?.routes) ? raw.routes.map(this.normalizeRoute) : [],
      apiKeys: Array.isArray(raw?.apiKeys) ? raw.apiKeys.map(this.normalizeKey) : [],
    };
    return deepFreeze(cfg);
  }

  private normalizeRoute = (r: Partial<RouteConfig>): RouteConfig => {
    if (!r.id || typeof r.id !== 'string') {
      throw new Error('Route must have a non-empty string "id"');
    }
    if (!r.match?.pathPrefix) {
      throw new Error(`Route "${r.id}" requires match.pathPrefix`);
    }
    if (!r.upstream?.url) {
      throw new Error(`Route "${r.id}" requires upstream.url`);
    }
    return {
      id: r.id,
      match: {
        pathPrefix: r.match.pathPrefix,
        methods: r.match.methods?.map((m) => m.toUpperCase()),
      },
      upstream: {
        url: r.upstream.url.replace(/\/+$/, ''),
        stripPrefix: r.upstream.stripPrefix ?? false,
        timeoutMs: r.upstream.timeoutMs ?? 10000,
      },
      injectHeaders: r.injectHeaders ?? {},
      auth: { required: r.auth?.required ?? false },
      rateLimit: {
        enabled: r.rateLimit?.enabled ?? false,
        requestsPerMinute:
          r.rateLimit && r.rateLimit.requestsPerMinute != null
            ? r.rateLimit.requestsPerMinute
            : 60,
      },
      cache: {
        enabled: r.cache?.enabled ?? false,
        ttlSeconds: r.cache?.ttlSeconds ?? 30,
        methods: r.cache?.methods?.map((m) => m.toUpperCase()) ?? ['GET'],
      },
    };
  };

  private normalizeKey = (k: Partial<ApiKeyConfig>): ApiKeyConfig => {
    if (!k.key || typeof k.key !== 'string') {
      throw new Error('API key must have a non-empty string "key"');
    }
    if (!k.caller || typeof k.caller !== 'string') {
      throw new Error(`API key "${k.key}" requires a "caller"`);
    }
    return { key: k.key, caller: k.caller, revoked: k.revoked ?? false };
  };

  private hash(content: string): string {
    return createHash('sha256').update(content).digest('hex');
  }

  private serialize(cfg: GatewayConfig): string {
    return stringify(cfg, { sortMapEntries: false });
  }

  private apply(next: GatewayConfig, source: ConfigChangeEvent['source']): void {
    const frozen = deepFreeze(clone(next));
    this.config = frozen;
    this.emit('change', { source } as ConfigChangeEvent);
  }

  reload(): void {
    try {
      const raw = this.loadFromDisk();
      const normalized = this.normalize(raw);
      const contentHash = this.hash(this.serialize(normalized));
      if (contentHash === this.lastFileHash) {
        return;
      }
      this.lastFileHash = contentHash;
      this.lastMtime = this.statMtime();
      this.apply(normalized, 'file');
    } catch (err) {
      this.emit('error', err);
    }
  }

  persist(): void {
    try {
      const content = this.serialize(this.config);
      const contentHash = this.hash(content);
      if (contentHash === this.lastFileHash) {
        return;
      }
      const dir = dirname(this.filePath);
      if (!existsSync(dir)) {
        mkdirSync(dir, { recursive: true });
      }
      writeFileSync(this.filePath, content, 'utf8');
      this.lastFileHash = contentHash;
      this.lastMtime = this.statMtime();
    } catch (err) {
      this.emit('error', err);
    }
  }

  private startWatching(): void {
    try {
      this.watcher = watch(this.filePath, () => this.scheduleReload());
    } catch {
      this.watcher = null;
    }
    this.pollTimer = setInterval(() => {
      const mtime = this.statMtime();
      if (mtime && mtime !== this.lastMtime) {
        this.scheduleReload();
      }
    }, 2000);
  }

  private scheduleReload(): void {
    if (this.debounceTimer) return;
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      this.reload();
    }, 250);
  }

  close(): void {
    if (this.watcher) this.watcher.close();
    if (this.pollTimer) clearInterval(this.pollTimer);
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
  }

  // ---- Runtime mutations (admin) ------------------------------------

  private mutate(fn: (cfg: GatewayConfig) => void): void {
    const next = clone(this.config);
    fn(next);
    const normalized = this.normalize(next);
    this.apply(normalized, 'admin');
    this.persist();
  }

  upsertRoute(route: Partial<RouteConfig>): RouteConfig {
    const normalized = this.normalizeRoute(route);
    this.mutate((cfg) => {
      const idx = cfg.routes.findIndex((r) => r.id === normalized.id);
      if (idx >= 0) cfg.routes[idx] = normalized;
      else cfg.routes.push(normalized);
    });
    return normalized;
  }

  deleteRoute(routeId: string): boolean {
    const existed = this.config.routes.some((r) => r.id === routeId);
    if (!existed) return false;
    this.mutate((cfg) => {
      cfg.routes = cfg.routes.filter((r) => r.id !== routeId);
    });
    return true;
  }

  setRoutes(routes: Partial<RouteConfig>[]): RouteConfig[] {
    const normalized = routes.map(this.normalizeRoute);
    this.mutate((cfg) => {
      cfg.routes = normalized;
    });
    return normalized;
  }

  upsertApiKey(key: Partial<ApiKeyConfig>): ApiKeyConfig {
    const normalized = this.normalizeKey(key);
    this.mutate((cfg) => {
      const idx = cfg.apiKeys.findIndex((k) => k.key === normalized.key);
      if (idx >= 0) cfg.apiKeys[idx] = normalized;
      else cfg.apiKeys.push(normalized);
    });
    return normalized;
  }

  deleteApiKey(key: string): boolean {
    const existed = this.config.apiKeys.some((k) => k.key === key);
    if (!existed) return false;
    this.mutate((cfg) => {
      cfg.apiKeys = cfg.apiKeys.filter((k) => k.key !== key);
    });
    return true;
  }

  revokeApiKey(key: string): boolean {
    const found = this.config.apiKeys.find((k) => k.key === key);
    if (!found) return false;
    this.mutate((cfg) => {
      const target = cfg.apiKeys.find((k) => k.key === key);
      if (target) target.revoked = true;
    });
    return true;
  }

  restoreApiKey(key: string): boolean {
    const found = this.config.apiKeys.find((k) => k.key === key);
    if (!found) return false;
    this.mutate((cfg) => {
      const target = cfg.apiKeys.find((k) => k.key === key);
      if (target) target.revoked = false;
    });
    return true;
  }
}
