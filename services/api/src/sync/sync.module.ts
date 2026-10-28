import { Module } from '@nestjs/common';
import { ChatModule } from '../chat/chat.module';
import { EventsModule } from '../events/events.module';
import { SyncController } from './sync.controller';
import { SyncService } from './sync.service';

/** The change feed the mobile apps sync through. ADR 0011; S3-MOB-03, S3-MOB-13. */
@Module({
  imports: [ChatModule, EventsModule],
  controllers: [SyncController],
  providers: [SyncService],
})
export class SyncModule {}
