/*
 * learn-api: the LMS as its own service (S4-API-30, ADR-0025).
 *
 * The service name is set before the tracer starts, so learn-api's spans are
 * not filed under the school api's name. Then instrument, first, for the same
 * reason main.ts gives.
 */
import './observability/learn-service-name';
import './observability/instrument';
import 'reflect-metadata';
import { LearnAppModule } from './learn-app.module';
import { serve } from './serve';

/*
 * LEARN_API_PORT first, then PORT, then 3001.
 *
 * Its own default so a developer can run both services side by side; PORT
 * still wins in a container, where the platform sets it.
 */
const PORT = Number(process.env['LEARN_API_PORT'] ?? process.env['PORT'] ?? 3001);

void serve({ service: 'learn-api', title: 'Realtime Schools learn-api', root: LearnAppModule, port: PORT });
