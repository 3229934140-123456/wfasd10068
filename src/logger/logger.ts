import { LogEntry, LogLevel } from '../types';

export interface LogInput {
  level?: LogLevel;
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
}

export class RequestLogger {
  private ring: LogEntry[] = [];
  private readonly capacity = 500;

  log(input: LogInput): void {
    const entry: LogEntry = {
      timestamp: new Date().toISOString(),
      level: input.level ?? 'info',
      requestId: input.requestId,
      caller: input.caller,
      method: input.method,
      path: input.path,
      routeId: input.routeId,
      upstream: input.upstream,
      status: input.status,
      durationMs: input.durationMs,
      cacheStatus: input.cacheStatus,
      message: input.message,
    };

    this.ring.push(entry);
    if (this.ring.length > this.capacity) {
      this.ring.shift();
    }

    try {
      process.stdout.write(JSON.stringify(entry) + '\n');
    } catch {
      // ignore write errors
    }
  }

  recent(limit = 100): LogEntry[] {
    const slice = this.ring.slice(-limit);
    return slice.reverse();
  }
}
