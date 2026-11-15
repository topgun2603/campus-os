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
import { ChatClassGroupsController } from './class-groups.controller';
import { ChatClassGroupsService } from './class-groups.service';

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
 *
 * ChatClassGroupsController is a teacher's classes and their parents and
 * pupils groups (S4-API-111), whose rosters the database keeps (0306).
 */
@Module({
  imports: [AuthModule],
  providers: [
    ChatService,
    ChatContactsService,
    ChatMediaService,
    ChatFileRetention,
    { provide: UploadScanner, useFactory: () => createScanner() },
    ChatDirectService,
    DoubtsService,
    ChatClassGroupsService,
    ChatPush,
  ],
  exports: [
    ChatService,
    ChatContactsService,
    ChatMediaService,
    ChatFileRetention,
    UploadScanner,
    ChatDirectService,
    DoubtsService,
    ChatClassGroupsService,
    ChatPush,
    AuthModule,
  ],
})
export class ChatModule {}

/**
 * Chat's routes and its socket, apart from the services above (S4-API-30).
 *
 * LearningModule imports ChatModule for a course's discussion channel, and
 * learn-api imports LearningModule. With the routes and the gateway here, the
 * services come along without learn-api opening a school's chat to the world.
 */
@Module({
  imports: [ChatModule],
  controllers: [
    ChatController,
    ChatContactsController,
    ChatMediaController,
    ChatDirectController,
    DoubtsController,
    ChatClassGroupsController,
  ],
  providers: [ChatGateway],
})
export class ChatRoutesModule {}
