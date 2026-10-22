import { Module } from '@nestjs/common';
import { CoursesController } from './courses.controller';
import { CoursesService } from './courses.service';
import { LibraryController } from './library.controller';
import { LibraryService } from './library.service';
import { PlaybackController } from './playback.controller';
import { ProgressController } from './progress.controller';
import { ProgressService } from './progress.service';
import { PaymentsModule } from '../payments/payments.module';
import { ChatModule } from '../chat/chat.module';
import { PurchasesController } from './purchases.controller';
import { PurchasesService } from './purchases.service';
import { StoreController } from './store.controller';
import { StoreService } from './store.service';

/**
 * Smart LMS: the library, the courses, the progress and the transcript.
 *
 * Four controllers rather than one, split along the lines that matter when
 * something goes wrong: the library and its review gates, the courses and their
 * playlists, the progress a phone sends, and - in a file of its own - the one
 * @Public route in the module, where a signed playback URL is redeemed.
 *
 * No FileStore provider here. StorageModule is global and binds it once, so
 * which implementation serves a two hundred megabyte lesson is the same
 * decision as which one serves a forty kilobyte photograph, made in one place.
 */
@Module({
  // PaymentsModule because a course is bought through the same order, webhook
  // and settlement path a fee is (S3-API-11). One direction only: payments
  // knows nothing of the LMS beyond the course_order rows it follows.
  //
  // ChatModule because a course's discussion is a chat channel (S3-API-17),
  // opened from the course and governed by every rule chat already has.
  imports: [PaymentsModule, ChatModule],
  controllers: [
    LibraryController,
    PlaybackController,
    CoursesController,
    ProgressController,
    PurchasesController,
    // The store's shelf (S3-API-18): what is on sale, priced and named, in one call.
    StoreController,
  ],
  providers: [LibraryService, CoursesService, ProgressService, PurchasesService, StoreService],
  exports: [LibraryService, CoursesService, ProgressService, PurchasesService, StoreService],
})
export class LearningModule {}
