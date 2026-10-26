import { Module } from '@nestjs/common';
import { ChatController } from './chat.controller';
import { ChatService } from './chat.service';
import { ChatContactsController } from './contacts.controller';
import { ChatContactsService } from './contacts.service';

/**
 * Chat and doubts over the channel and message tables.
 *
 * PermissionService and ScopeService come from AuthzModule, which is global -
 * the same way every other feature module reaches them.
 */
@Module({
  controllers: [ChatController, ChatContactsController],
  providers: [ChatService, ChatContactsService],
  exports: [ChatService],
})
export class ChatModule {}
