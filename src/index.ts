import { resolve } from 'path';
import { ConfigStore } from './config/store';
import { RateLimiter } from './ratelimit/limiter';
import { ResponseCache } from './cache/cache';
import { RequestLogger } from './logger/logger';
import { Gateway } from './gateway';
import { AdminServer } from './admin/admin';

async function main(): Promise<void> {
  const configPath = resolve(process.env.GATEWAY_CONFIG || './config/gateway.yaml');
  const startedAt = Date.now();

  const logger = new RequestLogger();
  const store = new ConfigStore(configPath);
  const limiter = new RateLimiter();
  const cache = new ResponseCache();

  store.on('error', (err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    logger.log({
      level: 'error',
      requestId: '-',
      caller: 'system',
      method: 'CONFIG',
      path: configPath,
      routeId: null,
      upstream: null,
      status: 0,
      durationMs: 0,
      cacheStatus: 'BYPASS',
      message: 'config error: ' + message,
    });
  });
  store.on('change', (event: { source: string }) => {
    logger.log({
      requestId: '-',
      caller: 'system',
      method: 'CONFIG',
      path: configPath,
      routeId: null,
      upstream: null,
      status: 0,
      durationMs: 0,
      cacheStatus: 'BYPASS',
      message: 'configuration reloaded (source=' + event.source + ')',
    });
  });

  await store.init();

  const gateway = new Gateway({ store, limiter, cache, logger, startedAt });
  const admin = new AdminServer({ store, limiter, cache, logger, startedAt });

  const cfg = store.get();
  await gateway.start(cfg.server.host, cfg.server.port);
  logger.log({
    requestId: '-',
    caller: 'system',
    method: 'GATEWAY',
    path: 'http://' + cfg.server.host + ':' + cfg.server.port,
    routeId: null,
    upstream: null,
    status: 0,
    durationMs: 0,
    cacheStatus: 'BYPASS',
    message: 'Gateway listening on http://' + cfg.server.host + ':' + cfg.server.port,
  });

  if (cfg.admin.enabled) {
    await admin.start(cfg.admin.host, cfg.admin.port);
  }

  const shutdown = async (signal: string) => {
    logger.log({
      requestId: '-',
      caller: 'system',
      method: 'SHUTDOWN',
      path: signal,
      routeId: null,
      upstream: null,
      status: 0,
      durationMs: 0,
      cacheStatus: 'BYPASS',
      message: 'shutting down (' + signal + ')',
    });
    await gateway.stop();
    await admin.stop();
    limiter.close();
    cache.close();
    store.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('Fatal error during startup:', err);
  process.exit(1);
});
