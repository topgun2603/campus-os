import { Module } from '@nestjs/common';
import { HealthModule } from './health/health.module';

/**
 * The composition root. Feature modules are registered here and nowhere else,
 * so the shape of the service is readable from one file.
 *
 * Deliberately empty of infrastructure for now. The database module arrives
 * with S1-DAT-01 and brings the per-request tenant context with it; auth
 * arrives with S1-API-02. Adding either early would mean guessing at a
 * contract that item has not settled yet.
 */
@Module({
  imports: [HealthModule],
})
export class AppModule {}
