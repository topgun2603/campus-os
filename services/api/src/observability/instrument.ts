/**
 * The first thing the process does.
 *
 * This module exists only so that `import './observability/instrument'` can be
 * the first line of main.ts and mean something. TypeScript compiles this
 * service to CommonJS, so imports become require() calls in source order -
 * which makes "first import" a real guarantee rather than a hope.
 *
 * It has to be first because auto-instrumentation patches modules as they are
 * loaded. http, express and pg captured before the patches are applied are
 * captured forever: the service runs, the SDK runs, and every trace is empty
 * with nothing anywhere saying why. That failure has no error message, which
 * is why it gets its own file and this comment.
 */
import { startTelemetry } from './telemetry';
import { startSentry } from './sentry';

startTelemetry();
startSentry();
