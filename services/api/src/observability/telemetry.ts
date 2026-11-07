import { diag, DiagConsoleLogger, DiagLogLevel, trace } from '@opentelemetry/api';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';
import { resourceFromAttributes } from '@opentelemetry/resources';
import {
  ATTR_SERVICE_NAME,
  ATTR_SERVICE_VERSION,
} from '@opentelemetry/semantic-conventions';

/**
 * Tracing, and the reason it exports nowhere by default.
 *
 * There is no collector, no Honeycomb account and no Grafana. Wiring an
 * exporter to an endpoint that does not exist would mean every request paying
 * for a connection attempt that always fails, and a dashboard nobody can open
 * being described as "observability".
 *
 * So the instrumentation is real and always on - spans are created, the trace
 * id exists, and every log line and audit row carries it - and the exporter is
 * attached only when OTEL_EXPORTER_OTLP_ENDPOINT says where to send them. That
 * is the same rule the rest of this repository follows: a control that
 * silently does nothing is worse than one that is not offered, and the control
 * here is an environment variable rather than a button.
 *
 * What that buys before any backend exists is the part that matters most. A
 * request, the log lines it produced and the audit_event rows it wrote all
 * carry one id, so "what happened when this parent says their payment
 * vanished" is one search rather than three.
 */

/**
 * Must be called before anything else is imported.
 *
 * Auto-instrumentation works by patching modules as they load - http, express,
 * pg. A module already imported is a module already captured by reference, and
 * patching it afterwards changes nothing: the traces come out empty and
 * nothing says why. This is why main.ts imports this file first and why that
 * import has a comment on it.
 */
export function startTelemetry(): void {
  const endpoint = process.env['OTEL_EXPORTER_OTLP_ENDPOINT'];

  // Opt-in and loud. Diagnosing "why are there no spans" without it means
  // guessing; leaving it on in production means the exporter's own logs
  // compete with the application's.
  if (process.env['OTEL_DIAG'] === 'true') {
    diag.setLogger(new DiagConsoleLogger(), DiagLogLevel.INFO);
  }

  const sdk = new NodeSDK({
    resource: resourceFromAttributes({
      [ATTR_SERVICE_NAME]: process.env['OTEL_SERVICE_NAME'] ?? 'campus-os-api',
      [ATTR_SERVICE_VERSION]: process.env['APP_VERSION'] ?? 'dev',
      'deployment.environment.name': process.env['NODE_ENV'] ?? 'development',
    }),

    // No exporter, no export. The SDK still runs, still creates spans, and
    // still gives every request a trace id - which is the half that is useful
    // without a backend.
    ...(endpoint ? { traceExporter: new OTLPTraceExporter({ url: `${endpoint}/v1/traces` }) } : {}),

    instrumentations: [
      getNodeAutoInstrumentations({
        /*
         * Two turned off on purpose.
         *
         * fs instruments every file read the process makes, which in a Node
         * service is thousands of spans describing module loading and none of
         * them describing anything anybody wants to know.
         *
         * dns is the same shape of noise for a service that talks to two
         * hosts.
         */
        '@opentelemetry/instrumentation-fs': { enabled: false },
        '@opentelemetry/instrumentation-dns': { enabled: false },

        '@opentelemetry/instrumentation-http': {
          /*
           * The health check is not a trace.
           *
           * A load balancer polls it every few seconds forever. Kept, it is
           * the overwhelming majority of every trace list and the thing a
           * person has to filter out before they can see the request they
           * came to look at.
           *
           * One visible consequence: with no span there is no trace id, so a
           * probe's x-request-id is a uuid rather than a 32-character hex
           * trace id. That is why health check ids look different from every
           * other id in the logs, and it is correct - there is no trace for
           * them to point at.
           */
          ignoreIncomingRequestHook: (request) => {
            const url = request.url ?? '';
            return url.startsWith('/healthz') || url === '/favicon.ico';
          },
        },

        '@opentelemetry/instrumentation-pg': {
          /*
           * Statements, never their parameters.
           *
           * The SQL text is the useful half - it says which query was slow.
           * The parameters are a student's name, a guardian's phone number and
           * the contents of a medical note, and a trace backend is a third
           * party that has no business holding any of them. This is off by
           * default in the instrumentation and is set here so that nobody
           * turns it on without reading this.
           */
          enhancedDatabaseReporting: false,
        },
      }),
    ],
  });

  sdk.start();

  /*
   * Flush on the way down.
   *
   * Spans are batched, so a process that exits immediately loses the last few
   * seconds - which are the ones describing whatever killed it. ECS sends
   * SIGTERM and waits thirty seconds, so there is room to do this properly.
   */
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      void sdk.shutdown().finally(() => process.exit(0));
    });
  }
}

/**
 * The current trace id, or nothing.
 *
 * Nothing when tracing has not started - in a test, or before the SDK is up.
 * Callers treat the absence as ordinary rather than as an error, because a log
 * line without a trace id is still a log line.
 */
export function currentTraceId(): string | undefined {
  const span = trace.getActiveSpan();
  if (!span) return undefined;
  const { traceId } = span.spanContext();
  // All-zero is what the API returns for an invalid or non-recording context,
  // and writing it into a log line is worse than writing nothing.
  return traceId && traceId !== '00000000000000000000000000000000' ? traceId : undefined;
}

/**
 * Puts one attribute on the request's span, if there is one.
 *
 * A no-op without tracing, which is the common case in tests and in a
 * development run with no collector. Callers should not have to ask first.
 */
export function tagActiveSpan(key: string, value: string): void {
  trace.getActiveSpan()?.setAttribute(key, value);
}
