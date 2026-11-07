/**
 * learn-api's traces and errors carry its own service name (S4-API-30).
 *
 * Imported by learn-main.ts ahead of instrument.ts, which reads
 * OTEL_SERVICE_NAME as it starts. An explicit value from the deployment wins.
 */
process.env['OTEL_SERVICE_NAME'] ??= 'campus-os-learn-api';

export {};
