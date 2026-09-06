import { Global, Module } from '@nestjs/common';
import { DatabaseService } from './database.service';

/**
 * Global, because every feature module needs the database and re-importing it
 * in each one is ceremony that adds nothing. The tenant scoping that matters is
 * enforced by the service's API and by Postgres, not by who can inject it.
 */
@Global()
@Module({
  providers: [DatabaseService],
  exports: [DatabaseService],
})
export class DatabaseModule {}
