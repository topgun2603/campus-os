import { Module } from '@nestjs/common';
import { VideoModule } from '../video/video.module';
import { CoursesController } from './courses.controller';
import { CoursesService } from './courses.service';
import { LessonVideoController } from './lesson-video.controller';
import { LessonVideoService } from './lesson-video.service';
import { LibraryController } from './library.controller';
import { LibraryService } from './library.service';
import { PlaybackController } from './playback.controller';
import { ProgressController } from './progress.controller';
import { ProgressService } from './progress.service';
import { VideoWebhookController } from './video-webhook.controller';
import { PracticeController } from './practice.controller';
import { PracticeService } from './practice.service';
import { PracticeSuggestionApplier } from './practice-suggestion.applier';
import { LessonNotesApplier } from './lesson-notes.applier';
import { LessonNotesService } from './lesson-notes.service';
import { AiModule } from '../ai/ai.module';
import { OpenLearningModule } from '../open/open.module';
import { AssignmentsController } from './assignments.controller';
import { AssignmentsService } from './assignments.service';
import { QuizzesController } from './quizzes.controller';
import { QuizzesService } from './quizzes.service';
import { PaymentsModule } from '../payments/payments.module';
import { ChatModule } from '../chat/chat.module';
import { PurchasesController } from './purchases.controller';
import { PurchasesService } from './purchases.service';
import { StoreController } from './store.controller';
import { StoreService } from './store.service';
import { HomeworkController } from './homework.controller';
import { HomeworkService } from './homework.service';
import { HomeworkFilesService } from './homework-files.service';

/**
 * Smart LMS: the library, the courses, the progress and the transcript.
 *
 * Controllers split along the lines that matter when something goes wrong:
 * the library and its review gates, the courses and their playlists, the
 * progress a phone sends, the upload to the video service - and, in files of
 * their own, the two @Public routes in the module: where a signed playback URL
 * is redeemed, and where Mux's webhooks land.
 *
 * No FileStore provider here. StorageModule is global and binds it once, so
 * which implementation serves a two hundred megabyte lesson is the same
 * decision as which one serves a forty kilobyte photograph, made in one place.
 * VideoModule binds which video service hosts lessons, ADR-0013's Mux.
 */
@Module({
  // PaymentsModule because a course is bought through the same order, webhook
  // and settlement path a fee is (S3-API-11). One direction only: payments
  // knows nothing of the LMS beyond the course_order rows it follows.
  //
  // ChatModule because a course's discussion is a chat channel (S3-API-17),
  // opened from the course and governed by every rule chat already has.
  //
  // VideoModule because a lesson can be hosted on Mux (S3-OPS-01).
  //
  // AiModule because a practice suggestion is accepted through the one
  // route that commits a model's output (S4-AI-02).
  imports: [PaymentsModule, ChatModule, VideoModule, AiModule, OpenLearningModule],
  providers: [
    LibraryService,
    QuizzesService,
    AssignmentsService,
    LessonVideoService,
    CoursesService,
    ProgressService,
    PurchasesService,
    StoreService,
    HomeworkService,
    HomeworkFilesService,
    PracticeService,
    PracticeSuggestionApplier,
    LessonNotesService,
    LessonNotesApplier,
  ],
  exports: [
    LibraryService,
    LessonVideoService,
    CoursesService,
    ProgressService,
    PurchasesService,
    StoreService,
    HomeworkService,
    HomeworkFilesService,
    PracticeService,
    QuizzesService,
    AssignmentsService,
    LessonNotesService,
    // Re-exported so the route modules below resolve what the controllers
    // inject from them - a course's discussion channel, a payment - without
    // repeating this list.
    PaymentsModule,
    ChatModule,
    VideoModule,
    AiModule,
    OpenLearningModule,
  ],
})
export class LearningModule {}

/**
 * Authoring and playback: the routes both APIs serve (S4-API-30).
 *
 * A school's teacher builds a course in the console against the school api; a
 * creator builds one in the creator studio against learn-api. It is the same
 * library, the same courses and the same listing in either case, scoped by the
 * tenant in the token, so these are registered by both entrypoints rather
 * than moved.
 */
@Module({
  imports: [LearningModule],
  controllers: [
    LibraryController,
    LessonVideoController,
    QuizzesController,
    AssignmentsController,
    CoursesController,
    PurchasesController,
    PlaybackController,
  ],
})
export class LearningSharedRoutesModule {}

/**
 * The school's own learning routes: homework, practice, a pupil's progress,
 * the school store and Mux's webhook. Never on learn-api.
 *
 * The webhook stays with the school api because Mux delivers to one URL, and
 * what it updates is a row the database shares - whichever service receives
 * it, both see the result.
 */
@Module({
  imports: [LearningModule],
  controllers: [VideoWebhookController, ProgressController, StoreController, HomeworkController, PracticeController],
})
export class LearningRoutesModule {}
