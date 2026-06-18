import { IncomingHttpHeaders } from 'http';
import { GatewayConfig, RouteConfig, RequestContext } from '../types';

export interface RouteMatchResult {
  route: RouteConfig;
  targetPath: string;
}

function normalizePrefix(prefix: string): string {
  if (!prefix.startsWith('/')) prefix = '/' + prefix;
  if (prefix.length > 1 && prefix.endsWith('/')) prefix = prefix.slice(0, -1);
  return prefix;
}

export function matchRoute(
  config: GatewayConfig,
  method: string,
  pathname: string
): RouteMatchResult | undefined {
  const upperMethod = method.toUpperCase();
  for (const route of config.routes) {
    const prefix = normalizePrefix(route.match.pathPrefix);
    const isPathMatch =
      pathname === prefix ||
      pathname.startsWith(prefix + '/') ||
      pathname === prefix + '/';

    if (!isPathMatch) continue;

    if (
      route.match.methods &&
      route.match.methods.length > 0 &&
      !route.match.methods.map((m) => m.toUpperCase()).includes(upperMethod)
    ) {
      continue;
    }

    return { route, targetPath: computeTargetPath(route, pathname, prefix) };
  }
  return undefined;
}

export function computeTargetPath(
  route: RouteConfig,
  pathname: string,
  prefix: string
): string {
  let p = pathname;
  if (route.upstream.stripPrefix) {
    if (p === prefix || p === prefix + '/') {
      p = '/';
    } else if (p.startsWith(prefix + '/')) {
      p = p.slice(prefix.length);
    } else if (p === prefix) {
      p = '/';
    }
  }
  if (!p.startsWith('/')) p = '/' + p;
  return p;
}

const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailers',
  'transfer-encoding',
  'upgrade',
  'host',
  'content-length',
]);

export function buildProxyHeaders(
  route: RouteConfig,
  ctx: RequestContext,
  clientHeaders: IncomingHttpHeaders
): Record<string, string | string[]> {
  const headers: Record<string, string | string[]> = {};

  for (const [key, value] of Object.entries(clientHeaders)) {
    if (value === undefined) continue;
    if (HOP_BY_HOP.has(key.toLowerCase())) continue;
    headers[key] = value as string | string[];
  }

  if (route.injectHeaders) {
    for (const [key, template] of Object.entries(route.injectHeaders)) {
      headers[key] = renderTemplate(template, ctx);
    }
  }

  const forwardedFor = (headers['x-forwarded-for'] as string) || ctx.clientIp;
  headers['x-forwarded-for'] = forwardedFor;
  headers['x-forwarded-proto'] = 'http';
  headers['x-forwarded-host'] = (clientHeaders.host as string) || '';
  headers['x-gateway-route'] = route.id;

  return headers;
}

export function renderTemplate(template: string, ctx: RequestContext): string {
  return template
    .replace(/\{\{caller\}\}/g, ctx.caller || 'anonymous')
    .replace(/\{\{requestId\}\}/g, ctx.requestId)
    .replace(/\{\{routeId\}\}/g, ctx.route?.id || '')
    .replace(/\{\{clientIp\}\}/g, ctx.clientIp);
}
