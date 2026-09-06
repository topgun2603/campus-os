import { Module } from '@nestjs/common';
import { DatabaseModule } from './database/database.module';
import { HealthModule } from './health/health.module';

/**
 * The composition root. Feature modules are registered here and nowhere else,
 * so the shape of the service is readable from one file.
 *
 * DatabaseModule is global: every feature needs it. What it does not offer is
 * an unscoped query method, so there is no path from a feature module to the
 * database that has not named a tenant.
 *
 * Authentication arrives with S1-API-02 and is what will populate the request
 * context. Until then nothing calls runInTenantContext() on the HTTP path, and
 * database access outside a context raises rather than defaulting to anything.
 */
@Module({
  imports: [DatabaseModule, HealthModule],
})
export class AppModule {}
