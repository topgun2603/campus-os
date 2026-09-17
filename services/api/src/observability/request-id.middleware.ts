import { randomUUID } from 'node:crypto';
import type { LoggerService } from '@nestjs/common';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { JsonLogger } from './logger';
import { runWithRequestTrace } from './request-context';
import { currentTraceId, tagActiveSpan } from './telemetry';

export const REQUEST_ID_HEADER = 'x-request-id';

/**
 * What an inbound request id is allowed to look like.
 *
 * This value is echoed in a response header and written into every log line
 * and audit row the request produces, so it is entirely caller-controlled text
 * arriving on three trusted surfaces. A newline in it splits one log line into
 * two - the second one forged, and indistinguishable from a real one. A CR
 * splits a response header. 128 characters is far more than any tracing system
 * needs and is short enough that a caller cannot write an essay into the audit
 * trail.
 *
 * Anything that does not match is not rejected: the request proceeds with an
 * id we generated. A malformed correlation header is not worth failing a
 * parent's fee payment over.
 */
const ACCEPTABLE = /^[A-Za-z0-9._:-]{1,128}$/;

/** Probes are not events. They would be almost every line in the access log. */
const UNLOGGED = new Set(['/healthz', '/readyz', '/favicon.ico']);

/**
 * Gives every request an id, before anything else runs.
 *
 * Mounted with app.use() rather than registered as Nest middleware, and the
 * difference matters. Nest middleware ordering depends on the order modules
 * are imported, which makes "runs before the auth middleware" a property of a
 * list in app.module.ts that nobody would think to protect. At the Express
 * level it is simply first.
 *
 * The id is the OpenTelemetry trace id whenever tracing is running, which is
 * the whole point of the arrangement: the value in the response header, the
 * value on the log lines, the value in audit_event.request_id and the value
 * identifying the trace are one value. Nobody has to join anything.
 *
 * Before this existed, audit_event.request_id came from an inbound header and
 * only on authenticated requests - which in practice meant it was always null,
 * despite the column's comment promising it correlates with logs and traces.
 */
export function requestIdMiddleware(logger: LoggerService): RequestHandler {
  return function requestId(request: Request, response: Response, next: NextFunction): void {
    const supplied = request.headers[REQUEST_ID_HEADER];
    const inbound = typeof supplied === 'string' && ACCEPTABLE.test(supplied) ? supplied : undefined;

    const traceId = currentTraceId();
    const id = inbound ?? traceId ?? randomUUID();

    // So the caller can quote it, and so a client that generated its own can
    // confirm the server kept it.
    response.setHeader(REQUEST_ID_HEADER, id);

    // Only useful when a caller supplied their own id, because otherwise this
    // is the trace's own id - but a span attribute is how you search a trace
    // backend for the id in a bug report.
    if (inbound) tagActiveSpan('app.request_id', inbound);

    // request.path has the query string already removed. Using originalUrl
    // here would put "?q=<a child's name>" into the access log.
    const path = request.path;

    const trace = {
      requestId: id,
      traceId,
      method: request.method,
      path,
      startedAt: Date.now(),
    };

    runWithRequestTrace(trace, () => {
      if (!UNLOGGED.has(path)) {
        /*
         * One line per completed request, on finish rather than on arrival.
         *
         * Arrival cannot report a status or a duration, so it would need a
         * second line to be useful, and two lines per request is how a
         * CloudWatch bill doubles for no information. `finish` fires when the
         * response has been handed to the socket; `close` fires as well for a
         * client that hung up, which is the case worth seeing, so both are
         * listened for and the first one wins.
         */
        let done = false;
        const settle = (): void => {
          if (done) return;
          done = true;
          /*
           * Re-entered explicitly rather than relied upon.
           *
           * EventEmitter does not bind AsyncLocalStorage: a listener runs in
           * whatever context emit() was called from, not the one it was
           * registered in. Today that happens to be the request's context, so
           * the line comes out correlated - but it is correlated by accident
           * of where Node emits 'finish', and the day that changes the access
           * log quietly loses the id that makes it worth keeping. Entering
           * the store here makes it true by construction.
           */
          runWithRequestTrace(trace, () => record(logger, trace, response));
        };
        response.once('finish', settle);
        response.once('close', settle);
      }

      next();
    });
  };
}

function record(
  logger: LoggerService,
  trace: { requestId: string; method: string; path: string; startedAt: number },
  response: Response,
): void {
  const ms = Date.now() - trace.startedAt;
  const status = response.statusCode;
  // A 4xx is the caller's problem and ordinary; a 5xx is ours.
  const level = status >= 500 ? 'error' : 'log';

  if (logger instanceof JsonLogger) {
    logger.event(level, `${trace.method} ${trace.path} ${String(status)}`, {
      http: { method: trace.method, path: trace.path, status, durationMs: ms },
    });
    return;
  }

  const line = `${trace.method} ${trace.path} ${String(status)} ${String(ms)}ms`;
  if (level === 'error') logger.error(line, undefined, 'http');
  else logger.log(line, 'http');
}
