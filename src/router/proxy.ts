import { request as httpRequest, IncomingMessage } from 'http';
import { request as httpsRequest } from 'https';
import { RouteConfig, RequestContext } from '../types';
import { buildProxyHeaders } from './router';

export interface ProxyResult {
  status: number;
  headers: Record<string, string | string[]>;
  body: Buffer;
}

export class PayloadTooLargeError extends Error {}
export class UpstreamTimeoutError extends Error {}
export class UpstreamError extends Error {}

const RESPONSE_HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailers',
  'transfer-encoding',
  'upgrade',
  'content-length',
]);

function readStream(stream: IncomingMessage, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let aborted = false;
    stream.on('data', (chunk: Buffer) => {
      if (aborted) return;
      size += chunk.length;
      if (size > maxBytes) {
        aborted = true;
        reject(new PayloadTooLargeError('payload exceeds maxBodyBytes'));
        stream.destroy();
        return;
      }
      chunks.push(chunk);
    });
    stream.on('end', () => {
      if (!aborted) resolve(Buffer.concat(chunks));
    });
    stream.on('error', (err) => {
      if (!aborted) reject(err);
    });
  });
}

export async function proxyRequest(
  route: RouteConfig,
  targetPath: string,
  ctx: RequestContext,
  inbound: IncomingMessage,
  query: string,
  maxBodyBytes: number
): Promise<ProxyResult> {
  const inboundBody = await readStream(inbound, maxBodyBytes);
  const upstreamUrl = new URL(route.upstream.url);
  const isHttps = upstreamUrl.protocol === 'https:';
  const path = targetPath + (query ? `?${query}` : '');

  const headers = buildProxyHeaders(route, ctx, inbound.headers);
  headers['host'] = upstreamUrl.host;
  if (inboundBody.length > 0 || inbound.method === 'POST' || inbound.method === 'PUT' || inbound.method === 'PATCH') {
    headers['content-length'] = String(inboundBody.length);
  }

  const options = {
    method: inbound.method,
    hostname: upstreamUrl.hostname,
    port: upstreamUrl.port || (isHttps ? 443 : 80),
    path,
    headers,
    timeout: route.upstream.timeoutMs ?? 10000,
  };

  return new Promise<ProxyResult>((resolve, reject) => {
    const req = isHttps ? httpsRequest(options) : httpRequest(options);

    req.on('timeout', () => {
      req.destroy(new UpstreamTimeoutError(`upstream timeout after ${route.upstream.timeoutMs ?? 10000}ms`));
    });

    req.on('error', (err) => {
      if (err instanceof UpstreamTimeoutError) reject(err);
      else reject(new UpstreamError(err.message));
    });

    req.on('response', (upstream: IncomingMessage) => {
      const responseHeaders: Record<string, string | string[]> = {};
      for (const [key, value] of Object.entries(upstream.headers)) {
        if (value === undefined) continue;
        if (RESPONSE_HOP_BY_HOP.has(key.toLowerCase())) continue;
        responseHeaders[key] = value as string | string[];
      }

      const collect = readStream(upstream, maxBodyBytes);
      collect
        .then((body) => {
          resolve({
            status: upstream.statusCode ?? 502,
            headers: responseHeaders,
            body,
          });
        })
        .catch((err) => {
          if (err instanceof PayloadTooLargeError) {
            reject(new UpstreamError('upstream response exceeds maxBodyBytes'));
          } else {
            reject(new UpstreamError(err.message));
          }
        });
    });

    if (inboundBody.length > 0) {
      req.write(inboundBody);
    }
    req.end();
  });
}
