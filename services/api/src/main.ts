/*
 * This import is first and must stay first. It starts the OpenTelemetry SDK,
 * which patches http, express and pg as they load - so anything imported
 * ahead of it is a module the tracer never sees. See observability/instrument.ts.
 */
import './observability/instrument';
import 'reflect-metadata';
import { AppModule } from './app.module';
import { serve } from './serve';

/*
 * API_PORT first, then PORT, then 3000.
 *
 * PORT is what a deployment platform sets and is not ours to rename. API_PORT
 * is what a developer sets when something else on their machine has already
 * taken 3000 - which happens, and the console's dev proxy reads the same name
 * so the two cannot drift apart.
 */
const PORT = Number(process.env['API_PORT'] ?? process.env['PORT'] ?? 3000);

void serve({ service: 'api', title: 'Realtime Schools API', root: AppModule, port: PORT });
