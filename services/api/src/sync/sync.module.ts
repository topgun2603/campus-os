import { Module } from '@nestjs/common';
import { SyncController } from './sync.controller';
import { SyncService } from './sync.service';

/** The change feed the mobile apps sync through. ADR 0011; S3-MOB-03. */
@Module({
  controllers: [SyncController],
  providers: [SyncService],
})
export class SyncModule {}
