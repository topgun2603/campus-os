import { ConsoleLogger } from '@nestjs/common';
import type { LoggerService, LogLevel } from '@nestjs/common';
import { currentContext } from '../database/tenant-context';
import { currentRequestTrace } from './request-context';

/**
 * Logs as JSON lines, and what deliberately never appears in them.
 *
 * "Log shipping" for this service is one line of JSON per event on stdout.
 * There is no agent, no sidecar and no Fluent Bit config, because the ECS task
 * already uses the awslogs driver: whatever the process writes to stdout is in
 * CloudWatch a second later, and CloudWatch Logs Insights parses JSON fields
 * natively. Adding a shipper would be a second thing to run, pay for and
 * debug, in exchange for what the container runtime already does.
 *
 * What a line carries is the correlation set and nothing more: requestId,
 * traceId, tenantId, userId. What it must never carry is a person - no
 * actorLabel, no student name, no guardian phone number, no request body, no
 * query string. The tenant context has actorLabel sitting right there and it
 * is not read here on purpose. Names belong in audit_event, which is inside
 * the database, under RLS, with a retention policy; a log line is a plaintext
 * copy in a third system with none of that, and under the DPDP Act it is the
 * copy nobody remembered to account for.
 */

const SEVERITY: Record<LogLevel, number> = {
  verbose: 10,
  debug: 20,
  log: 30,
  warn: 40,
  error: 50,
  fatal: 60,
};

/** Nest's level names are Nest's; the emitted names are the ones every log tool knows. */
const EMITTED: Record<LogLevel, string> = {
  verbose: 'trace',
  debug: 'debug',
  log: 'info',
  warn: 'warn',
  error: 'error',
  fatal: 'fatal',
};

/**
 * A stack, as opposed to a context name.
 *
 * Nest passes both as trailing string arguments and does not label which is
 * which, so they are told apart by shape. "    at " on its own line is what V8
 * emits and nothing else produces it.
 */
function looksLikeStack(value: unknown): value is string {
  return typeof value === 'string' && value.includes('\n    at ');
}

function render(message: unknown): string {
  if (typeof message === 'string') return message;
  if (message instanceof Error) return message.message;
  try {
    return JSON.stringify(message) ?? String(message);
  } catch {
    // A circular object in a log call is a bug, but it is not a bug worth
    // crashing the request over.
    return String(message);
  }
}

export class JsonLogger implements LoggerService {
  private threshold: number;

  constructor(levels: readonly LogLevel[]) {
    this.threshold = Math.min(...levels.map((level) => SEVERITY[level]));
  }

  setLogLevels(levels: LogLevel[]): void {
    this.threshold = Math.min(...levels.map((level) => SEVERITY[level]));
  }

  log(message: unknown, ...params: unknown[]): void {
    this.write('log', message, params);
  }

  error(message: unknown, ...params: unknown[]): void {
    this.write('error', message, params);
  }

  warn(message: unknown, ...params: unknown[]): void {
    this.write('warn', message, params);
  }

  debug(message: unknown, ...params: unknown[]): void {
    this.write('debug', message, params);
  }

  verbose(message: unknown, ...params: unknown[]): void {
    this.write('verbose', message, params);
  }

  fatal(message: unknown, ...params: unknown[]): void {
    this.write('fatal', message, params);
  }

  /**
   * A line with named fields of its own - the access log, and anything else
   * that has structure worth querying rather than a sentence worth reading.
   *
   * Callers own what they put in `fields`. The correlation and level keys are
   * written last so a caller cannot accidentally overwrite the requestId that
   * makes the line findable.
   */
  event(level: LogLevel, message: string, fields: Record<string, unknown>): void {
    this.write(level, message, [], fields);
  }

  private write(
    level: LogLevel,
    message: unknown,
    params: readonly unknown[],
    fields: Record<string, unknown> = {},
  ): void {
    if (SEVERITY[level] < this.threshold) return;

    const stack = params.find(looksLikeStack);
    const context = params.filter((p): p is string => typeof p === 'string' && !looksLikeStack(p)).pop();

    const trace = currentRequestTrace();
    const tenant = currentContext();

    const line = {
      ...fields,
      time: new Date().toISOString(),
      level: EMITTED[level],
      msg: render(message),
      ...(context === undefined ? {} : { context }),
      ...(trace ? { requestId: trace.requestId } : {}),
      ...(trace?.traceId ? { traceId: trace.traceId } : {}),
      // Pseudonymous identifiers, which is the line this logger draws: an id
      // says which tenant and which account to go and look at, and says
      // nothing about who they are.
      ...(tenant?.tenantId ? { tenantId: tenant.tenantId } : {}),
      ...(tenant?.userId ? { userId: tenant.userId } : {}),
      ...(stack === undefined ? {} : { stack }),
    };

    /*
     * Everything on stdout, including errors.
     *
     * Splitting across stdout and stderr means two pipes with independent
     * buffering, and the ordering between them at the far end is not
     * guaranteed - so the error and the line explaining what preceded it
     * arrive in whichever order the kernel felt like. One stream, ordered, and
     * `level` is how you filter.
     */
    process.stdout.write(`${JSON.stringify(line)}\n`);
  }
}

/**
 * Which levels are on.
 *
 * `log` by default: `debug` in production would include the token-rejection
 * lines from the auth middleware on every expired session, which is a lot of
 * noise for something entirely expected.
 */
function resolveLevels(): LogLevel[] {
  const wanted = (process.env['LOG_LEVEL'] ?? 'log') as LogLevel;
  const order: LogLevel[] = ['verbose', 'debug', 'log', 'warn', 'error', 'fatal'];
  const from = order.indexOf(wanted);
  return from === -1 ? ['log', 'warn', 'error', 'fatal'] : order.slice(from);
}

/**
 * JSON where something reads the logs, human-readable where a person does.
 *
 * Nest's ConsoleLogger in development is genuinely better than JSON for the
 * one reader it has, and switching on NODE_ENV rather than shipping one format
 * everywhere costs a single environment variable. LOG_FORMAT overrides it in
 * both directions, which is how you reproduce a production log locally.
 */
export function createLogger(): LoggerService {
  const levels = resolveLevels();
  const format =
    process.env['LOG_FORMAT'] ?? (process.env['NODE_ENV'] === 'production' ? 'json' : 'pretty');

  return format === 'json' ? new JsonLogger(levels) : new ConsoleLogger({ logLevels: levels });
}
