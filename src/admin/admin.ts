import { createServer, IncomingMessage, ServerResponse } from 'http';
import { ConfigStore } from '../config/store';
import { RateLimiter } from '../ratelimit/limiter';
import { ResponseCache } from '../cache/cache';
import { RequestLogger } from '../logger/logger';
import { ADMIN_UI_HTML } from './ui';
import { ApiKeyConfig, RouteConfig } from '../types';

export interface AdminDeps {
  store: ConfigStore;
  limiter: RateLimiter;
  cache: ResponseCache;
  logger: RequestLogger;
  startedAt: number;
}

function readJsonBody(req: IncomingMessage, maxBytes = 1 * 1024 * 1024): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = Buffer.from(JSON.stringify(body), 'utf8');
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': String(payload.length),
  });
  res.end(payload);
}

function decodeParam(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export class AdminServer {
  private server: ReturnType<typeof createServer> | null = null;

  constructor(private deps: AdminDeps) {}

  start(host: string, port: number): Promise<void> {
    return new Promise((resolve) => {
      this.server = createServer((req, res) => this.handle(req, res));
      this.server.listen(port, host, () => {
        this.deps.logger.log({
          requestId: '-',
          caller: 'system',
          method: 'ADMIN',
          path: `http://${host}:${port}`,
          routeId: null,
          upstream: null,
          status: 0,
          durationMs: 0,
          cacheStatus: 'BYPASS',
          message: `Admin server listening on http://${host}:${port}`,
          level: 'info',
        });
        resolve();
      });
    });
  }

  stop(): Promise<void> {
    return new Promise((resolve) => {
      if (this.server) this.server.close(() => resolve());
      else resolve();
    });
  }

  private isAdminAuthorized(req: IncomingMessage): boolean {
    const token = this.deps.store.get().admin.token;
    if (!token) return true;
    const auth = req.headers.authorization || '';
    return auth === `Bearer ${token}`;
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const basePath = this.deps.store.get().admin.basePath || '/admin';
    const url = new URL(req.url || '/', 'http://localhost');
    const pathname = url.pathname;
    const method = (req.method || 'GET').toUpperCase();

    if (!pathname.startsWith(basePath)) {
      return sendJson(res, 404, { error: 'not found' });
    }

    const rel = pathname.slice(basePath.length) || '/';

    if (rel === '/' || rel === '') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(ADMIN_UI_HTML);
      return;
    }

    if (!rel.startsWith('/api')) {
      return sendJson(res, 404, { error: 'not found' });
    }

    if (!this.isAdminAuthorized(req)) {
      return sendJson(res, 401, { error: 'unauthorized', message: 'admin token required' });
    }

    try {
      await this.routeApi(rel, method, url, req, res);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const status = message.includes('requires') || message.includes('must') ? 400 : 500;
      sendJson(res, status, { error: message });
    }
  }

  private async routeApi(
    rel: string,
    method: string,
    url: URL,
    req: IncomingMessage,
    res: ServerResponse
  ): Promise<void> {
    const store = this.deps.store;

    // GET /api/config
    if (rel === '/api/config' && method === 'GET') {
      return sendJson(res, 200, store.get());
    }

    // /api/routes
    if (rel === '/api/routes') {
      if (method === 'GET') return sendJson(res, 200, store.get().routes);
      if (method === 'POST') {
        const body = (await readJsonBody(req)) as Partial<RouteConfig>;
        const created = store.upsertRoute(body);
        this.deps.cache.invalidateRoute(created.id);
        return sendJson(res, 201, created);
      }
      if (method === 'PUT') {
        const body = (await readJsonBody(req)) as Partial<RouteConfig>;
        const updated = store.upsertRoute(body);
        this.deps.cache.invalidateRoute(updated.id);
        return sendJson(res, 200, updated);
      }
    }

    // /api/routes/:id
    const routeMatch = rel.match(/^\/api\/routes\/([^/]+)$/);
    if (routeMatch) {
      const id = decodeParam(routeMatch[1]);
      if (method === 'PUT') {
        const body = (await readJsonBody(req)) as Partial<RouteConfig>;
        if (body.id && body.id !== id) {
          return sendJson(res, 400, { error: 'id in path and body do not match' });
        }
        body.id = id;
        const updated = store.upsertRoute(body);
        this.deps.cache.invalidateRoute(updated.id);
        return sendJson(res, 200, updated);
      }
      if (method === 'DELETE') {
        const ok = store.deleteRoute(id);
        this.deps.cache.invalidateRoute(id);
        return sendJson(res, ok ? 200 : 404, { ok, routeId: id });
      }
    }

    // /api/keys
    if (rel === '/api/keys') {
      if (method === 'GET') return sendJson(res, 200, store.get().apiKeys);
      if (method === 'POST') {
        const body = (await readJsonBody(req)) as Partial<ApiKeyConfig>;
        const created = store.upsertApiKey(body);
        return sendJson(res, 201, created);
      }
    }

    // /api/keys/:key
    const keyMatch = rel.match(/^\/api\/keys\/([^/]+)$/);
    if (keyMatch) {
      const key = decodeParam(keyMatch[1]);
      if (method === 'PUT') {
        const existing = store.get().apiKeys.find((k) => k.key === key);
        if (!existing) return sendJson(res, 404, { error: 'key not found' });
        const body = (await readJsonBody(req)) as Partial<ApiKeyConfig>;
        const merged: Partial<ApiKeyConfig> = {
          key: existing.key,
          caller: body.caller ?? existing.caller,
          revoked: body.revoked ?? existing.revoked,
        };
        const updated = store.upsertApiKey(merged);
        return sendJson(res, 200, updated);
      }
      if (method === 'DELETE') {
        const ok = store.deleteApiKey(key);
        return sendJson(res, ok ? 200 : 404, { ok, key });
      }
    }

    // /api/keys/:key/revoke | restore
    const actionMatch = rel.match(/^\/api\/keys\/([^/]+)\/(revoke|restore)$/);
    if (actionMatch && method === 'POST') {
      const key = decodeParam(actionMatch[1]);
      const action = actionMatch[2];
      const ok = action === 'revoke' ? store.revokeApiKey(key) : store.restoreApiKey(key);
      return sendJson(res, ok ? 200 : 404, { ok, key, action });
    }

    // /api/logs
    if (rel === '/api/logs' && method === 'GET') {
      const limit = Math.min(500, parseInt(url.searchParams.get('limit') || '100', 10) || 100);
      return sendJson(res, 200, this.deps.logger.recent(limit));
    }

    // /api/limits
    if (rel === '/api/limits' && method === 'GET') {
      return sendJson(res, 200, this.deps.limiter.stats());
    }

    // /api/cache
    if (rel === '/api/cache') {
      if (method === 'GET') return sendJson(res, 200, this.deps.cache.stats());
      if (method === 'DELETE') {
        this.deps.cache.clear();
        return sendJson(res, 200, { ok: true });
      }
    }

    // /api/stats
    if (rel === '/api/stats' && method === 'GET') {
      const cfg = store.get();
      return sendJson(res, 200, {
        uptimeSeconds: Math.floor((Date.now() - this.deps.startedAt) / 1000),
        routes: cfg.routes.length,
        apiKeys: cfg.apiKeys.length,
        activeKeys: cfg.apiKeys.filter((k) => !k.revoked).length,
        cache: this.deps.cache.stats(),
        rateLimitBuckets: this.deps.limiter.stats().length,
      });
    }

    return sendJson(res, 404, { error: 'not found', path: rel, method });
  }
}
