import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ChatController } from './chat.controller';
import { ChatGateway } from './chat.gateway';
import { ChatPush } from './chat-push';
import { ChatService } from './chat.service';
import { ChatContactsController } from './contacts.controller';
import { ChatContactsService } from './contacts.service';
import { ChatMediaController } from './media.controller';
import { ChatMediaService } from './media.service';
import { ChatFileRetention } from './files/retention';
import { UploadScanner, createScanner } from './files/scanner';
import { ChatDirectController } from './direct.controller';
import { ChatDirectService } from './direct.service';
import { DoubtsController } from './doubts.controller';
import { DoubtsService } from './doubts.service';

/**
 * Chat and doubts over the channel and message tables, over REST and, since
 * S3-API-25, a socket.
 *
 * PermissionService and ScopeService come from AuthzModule, which is global -
 * the same way every other feature module reaches them. FileStore comes from
 * StorageModule, global too. AuthModule is imported for the one thing the
 * socket needs from it: verifying the access token a connection presents,
 * exactly as the REST middleware does.
 *
 * DoubtsController is a teacher's unanswered doubts (S3-API-37): a query over
 * the same tables under the same read rules, asked once on the server rather
 * than worked out by every client from every channel's feed.
 */
@Module({
  imports: [AuthModule],
  controllers: [
    ChatController,
    ChatContactsController,
    ChatMediaController,
    ChatDirectController,
    DoubtsController,
  ],
  providers: [
    ChatService,
    ChatContactsService,
    ChatMediaService,
    ChatFileRetention,
    { provide: UploadScanner, useFactory: () => createScanner() },
    ChatDirectService,
    DoubtsService,
    ChatPush,
    ChatGateway,
  ],
  exports: [ChatService, ChatFileRetention],
})
export class ChatModule {}
