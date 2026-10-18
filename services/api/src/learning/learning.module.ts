import { Module } from '@nestjs/common';
import { CoursesController } from './courses.controller';
import { CoursesService } from './courses.service';
import { LibraryController } from './library.controller';
import { LibraryService } from './library.service';
import { PlaybackController } from './playback.controller';
import { ProgressController } from './progress.controller';
import { ProgressService } from './progress.service';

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
  controllers: [LibraryController, PlaybackController, CoursesController, ProgressController],
  providers: [LibraryService, CoursesService, ProgressService],
  exports: [LibraryService, CoursesService, ProgressService],
})
export class LearningModule {}
