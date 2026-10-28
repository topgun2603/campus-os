import { Module } from '@nestjs/common';
import { LearningModule } from '../learning/learning.module';
import { OpenLearningModule } from '../open/open.module';
import { ShortsController } from './shorts.controller';
import { ShortsService } from './shorts.service';

/** Shorts (ADR-0024): a creator's free vertical clips, on the lesson video pipeline. */
@Module({
  imports: [LearningModule, OpenLearningModule],
  controllers: [ShortsController],
  providers: [ShortsService],
  exports: [ShortsService],
})
export class ShortsModule {}
