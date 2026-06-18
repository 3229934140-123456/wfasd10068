import { createServer, IncomingMessage, ServerResponse, Server } from 'http';
import { randomUUID } from 'crypto';
import { ConfigStore } from './config/store';
import { RateLimiter } from './ratelimit/limiter';
import { ResponseCache } from './cache/cache';
import { RequestLogger } from './logger/logger';
import { matchRoute, RouteMatchResult } from './router/router';
import { proxyRequest, ProxyResult, UpstreamTimeoutError, UpstreamError, PayloadTooLargeError } from './router/proxy';
import { authenticate, authReasonToMessage } from './auth/auth';
import { RequestContext } from './types';

export interface GatewayDeps {
  store: ConfigStore;
  limiter: RateLimiter;
  cache: ResponseCache;
  logger: RequestLogger;
  startedAt: number;
}

function clientIp(req: IncomingMessage): string {
  const xff = req.headers['x-forwarded-for'];
  if (xff) {
    const first = Array.isArray(xff) ? xff[0] : xff;
    return first.split(',')[0].trim();
  }
  return (req.socket.remoteAddress || 'unknown').replace(/^::ffff:/, '');
}

function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  extraHeaders?: Record<string, string>
): void {
  const payload = Buffer.from(JSON.stringify(body), 'utf8');
  const headers: Record<string, string> = {
    'content-type': 'application/json; charset=utf-8',
    'content-length': String(payload.length),
    ...extraHeaders,
  };
  res.writeHead(status, headers);
  res.end(payload);
}

export class Gateway {
  private server: Server | null = null;

  constructor(private deps: GatewayDeps) {}

  start(host: string, port: number): Promise<void> {
    return new Promise((resolve) => {
      this.server = createServer((req, res) => {
        this.handle(req, res).catch((err) => {
          this.deps.logger.log({
            level: 'error',
            requestId: 'unknown',
            caller: 'unknown',
            method: req.method || 'GET',
            path: req.url || '',
            routeId: null,
            upstream: null,
            status: 500,
            durationMs: 0,
            cacheStatus: 'BYPASS',
            message: err instanceof Error ? err.message : String(err),
          });
          if (!res.headersSent) sendJson(res, 500, { error: 'internal error' });
        });
      });
      this.server.listen(port, host, () => resolve());
    });
  }

  stop(): Promise<void> {
    return new Promise((resolve) => {
      if (this.server) this.server.close(() => resolve());
      else resolve();
    });
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const startedAt = Date.now();
    const config = this.deps.store.get();
    const requestId = randomUUID();
    const url = new URL(req.url || '/', 'http://localhost');
    const pathname = url.pathname;
    const query = url.search.replace(/^\?/, '');
    const method = (req.method || 'GET').toUpperCase();

    const ctx: RequestContext = {
      requestId,
      method,
      pathname,
      query,
      clientIp: clientIp(req),
      startedAt,
    };

    const match: RouteMatchResult | undefined = matchRoute(config, method, pathname);
    if (!match) {
      req.resume();
      this.finalize(res, ctx, 404, 'BYPASS', null, null);
      return sendJson(res, 404, { error: 'no route matched', path: pathname });
    }

    ctx.route = match.route;

    // ---- Auth ----
    const authResult = authenticate(config, req.headers);
    if (match.route.auth.required && !authResult.ok) {
      req.resume();
      this.finalize(res, ctx, 401, 'BYPASS', match.route.upstream.url, null);
      return sendJson(res, 401, { error: authReasonToMessage(authResult.reason) });
    }
    if (authResult.ok) {
      ctx.apiKey = authResult.apiKey;
      ctx.caller = authResult.caller;
      ctx.authenticated = true;
    } else {
      ctx.caller = 'anonymous';
    }

    const identifier = authResult.apiKey || ctx.clientIp;

    // ---- Rate limit ----
    if (match.route.rateLimit.enabled) {
      const rl = this.deps.limiter.check(
        match.route.id,
        identifier,
        match.route.rateLimit.requestsPerMinute
      );
      if (!rl.allowed) {
        req.resume();
        this.finalize(res, ctx, 429, 'BYPASS', match.route.upstream.url, null);
        return sendJson(res, 429, {
          error: 'rate limit exceeded',
          retry_after_seconds: rl.retryAfterSeconds,
          limit: rl.limit,
        }, { 'retry-after': String(rl.retryAfterSeconds) });
      }
      res.setHeader('X-RateLimit-Limit', String(rl.limit));
      res.setHeader('X-RateLimit-Remaining', String(rl.remaining));
    }

    // ---- Cache (read) ----
    const cacheable =
      match.route.cache.enabled &&
      this.deps.cache.isCacheable(method, match.route.cache.methods);
    if (cacheable) {
      const cacheKey = pathname + (query ? '?' + query : '');
      const cached = this.deps.cache.get(match.route.id, method, cacheKey);
      if (cached) {
        req.resume();
        this.serveCached(res, cached, ctx);
        this.finalize(res, ctx, cached.status, 'HIT', match.route.upstream.url, null);
        return;
      }
    }
    ctx.cacheStatus = cacheable ? 'MISS' : 'BYPASS';

    // ---- Proxy ----
    let result: ProxyResult;
    try {
      result = await proxyRequest(
        match.route,
        match.targetPath,
        ctx,
        req,
        query,
        config.server.maxBodyBytes
      );
    } catch (err) {
      req.resume();
      if (err instanceof PayloadTooLargeError) {
        this.finalize(res, ctx, 413, ctx.cacheStatus || 'BYPASS', match.route.upstream.url, null);
        return sendJson(res, 413, { error: 'request entity too large' });
      }
      if (err instanceof UpstreamTimeoutError) {
        this.finalize(res, ctx, 504, ctx.cacheStatus || 'BYPASS', match.route.upstream.url, null);
        return sendJson(res, 504, { error: 'upstream timeout' });
      }
      const message = err instanceof Error ? err.message : String(err);
      this.finalize(res, ctx, 502, ctx.cacheStatus || 'BYPASS', match.route.upstream.url, message);
      return sendJson(res, 502, { error: 'bad gateway', detail: message });
    }

    // ---- Cache (write) ----
    if (cacheable && result.status >= 200 && result.status < 300) {
      const cacheKey = pathname + (query ? '?' + query : '');
      this.deps.cache.set(match.route.id, method, cacheKey, match.route.cache.ttlSeconds, {
        status: result.status,
        headers: result.headers,
        body: result.body,
      });
      ctx.cacheStatus = 'STORE';
    }

    this.serveProxyResult(res, result, ctx.cacheStatus || 'BYPASS', ctx);
    this.finalize(res, ctx, result.status, ctx.cacheStatus || 'BYPASS', match.route.upstream.url, null);
  }

  private serveCached(
    res: ServerResponse,
    cached: { status: number; headers: Record<string, string | string[]>; body: Buffer },
    ctx: RequestContext
  ): void {
    const headers: Record<string, string | string[]> = { ...cached.headers };
    headers['x-cache'] = 'HIT';
    headers['x-request-id'] = ctx.requestId;
    headers['content-length'] = String(cached.body.length);
    res.writeHead(cached.status, headers);
    res.end(cached.body);
  }

  private serveProxyResult(
    res: ServerResponse,
    result: ProxyResult,
    cacheStatus: string,
    ctx: RequestContext
  ): void {
    const headers: Record<string, string | string[]> = { ...result.headers };
    headers['x-cache'] = cacheStatus;
    headers['x-request-id'] = ctx.requestId;
    headers['content-length'] = String(result.body.length);
    res.writeHead(result.status, headers);
    res.end(result.body);
  }

  private finalize(
    res: ServerResponse,
    ctx: RequestContext,
    status: number,
    cacheStatus: string,
    upstream: string | null,
    message: string | null
  ): void {
    const durationMs = Date.now() - ctx.startedAt;
    this.deps.logger.log({
      requestId: ctx.requestId,
      caller: ctx.caller || 'anonymous',
      method: ctx.method,
      path: ctx.pathname + (ctx.query ? '?' + ctx.query : ''),
      routeId: ctx.route?.id || null,
      upstream,
      status,
      durationMs,
      cacheStatus,
      message: message || undefined,
      level: status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info',
    });
  }
}
