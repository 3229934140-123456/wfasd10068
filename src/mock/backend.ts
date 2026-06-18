import { createServer, IncomingMessage, ServerResponse } from 'http';

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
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

function makeBackend(name: string, port: number): void {
  const server = createServer(async (req, res) => {
    const start = Date.now();
    const method = req.method || 'GET';
    const url = new URL(req.url || '/', 'http://localhost');
    const rawBody = method === 'GET' || method === 'HEAD' ? '' : await readBody(req);

    let parsedBody: unknown = null;
    if (rawBody) {
      try {
        parsedBody = JSON.parse(rawBody);
      } catch {
        parsedBody = rawBody;
      }
    }

    const segments = url.pathname.split('/').filter(Boolean);
    const resourceId = segments.length > 0 ? segments[segments.length - 1] : null;

    const payload = {
      service: name,
      method,
      path: url.pathname,
      query: Object.fromEntries(url.searchParams.entries()),
      resourceId,
      echoedCaller: req.headers['x-gateway-caller'] || null,
      requestId: req.headers['x-request-id'] || null,
      receivedApiKey: req.headers['x-api-key'] || null,
      nonce: Math.random(),
      body: parsedBody,
      delayMs: Date.now() - start,
    };

    sendJson(res, method === 'POST' ? 201 : 200, payload);
  });

  server.listen(port, () => {
    console.log('[mock] ' + name + ' backend listening on http://localhost:' + port);
  });
}

makeBackend('users', 9001);
makeBackend('orders', 9002);

console.log('[mock] starting mock backends on ports 9001 (users) and 9002 (orders)');
