export interface ServerConfig {
  host: string;
  port: number;
  maxBodyBytes: number;
}

export interface AdminConfig {
  enabled: boolean;
  host: string;
  port: number;
  basePath: string;
  token?: string;
}

export interface AuthGlobalConfig {
  apiKeyHeader: string;
}

export interface RouteMatch {
  pathPrefix: string;
  methods?: string[];
}

export interface RouteUpstream {
  url: string;
  stripPrefix: boolean;
  timeoutMs?: number;
}

export interface RouteAuth {
  required: boolean;
}

export interface RouteRateLimit {
  enabled: boolean;
  requestsPerMinute: number;
}

export interface RouteCache {
  enabled: boolean;
  ttlSeconds: number;
  methods?: string[];
}

export interface RouteConfig {
  id: string;
  match: RouteMatch;
  upstream: RouteUpstream;
  injectHeaders?: Record<string, string>;
  auth: RouteAuth;
  rateLimit: RouteRateLimit;
  cache: RouteCache;
}

export interface ApiKeyConfig {
  key: string;
  caller: string;
  revoked: boolean;
}

export interface GatewayConfig {
  server: ServerConfig;
  admin: AdminConfig;
  auth: AuthGlobalConfig;
  routes: RouteConfig[];
  apiKeys: ApiKeyConfig[];
}

export interface RequestContext {
  requestId: string;
  method: string;
  pathname: string;
  query: string;
  clientIp: string;
  apiKey?: string;
  caller?: string;
  route?: RouteConfig;
  startedAt: number;
  cacheStatus?: 'HIT' | 'MISS' | 'BYPASS' | 'STORE';
  rateLimited?: boolean;
  authenticated?: boolean;
}

export type LogLevel = 'info' | 'warn' | 'error';

export interface LogEntry {
  timestamp: string;
  requestId: string;
  caller: string;
  method: string;
  path: string;
  routeId: string | null;
  upstream: string | null;
  status: number;
  durationMs: number;
  cacheStatus: string;
  message?: string;
  level: LogLevel;
}
