import { IncomingHttpHeaders } from 'http';
import { GatewayConfig } from '../types';

export type AuthRejectReason = 'missing' | 'invalid' | 'revoked';

export interface AuthResult {
  ok: boolean;
  apiKey?: string;
  caller?: string;
  reason?: AuthRejectReason;
}

export function extractApiKey(
  config: GatewayConfig,
  headers: IncomingHttpHeaders
): string | undefined {
  const headerName = (config.auth?.apiKeyHeader || 'X-API-Key').toLowerCase();
  const direct = headers[headerName];
  if (direct) {
    return Array.isArray(direct) ? direct[0] : direct;
  }
  const authHeader = headers.authorization;
  if (typeof authHeader === 'string' && /^bearer\s+/i.test(authHeader)) {
    return authHeader.replace(/^bearer\s+/i, '').trim();
  }
  return undefined;
}

export function authenticate(
  config: GatewayConfig,
  headers: IncomingHttpHeaders
): AuthResult {
  const key = extractApiKey(config, headers);
  if (!key) {
    return { ok: false, reason: 'missing' };
  }
  const found = config.apiKeys.find((k) => k.key === key);
  if (!found) {
    return { ok: false, apiKey: key, reason: 'invalid' };
  }
  if (found.revoked) {
    return { ok: false, apiKey: key, caller: found.caller, reason: 'revoked' };
  }
  return { ok: true, apiKey: key, caller: found.caller };
}

export function authReasonToStatus(reason?: AuthRejectReason): number {
  switch (reason) {
    case 'revoked':
      return 401;
    case 'invalid':
      return 401;
    case 'missing':
    default:
      return 401;
  }
}

export function authReasonToMessage(reason?: AuthRejectReason): string {
  switch (reason) {
    case 'revoked':
      return 'API key has been revoked';
    case 'invalid':
      return 'Invalid API key';
    case 'missing':
    default:
      return 'API key is required';
  }
}
