import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { ClassComparisonModule } from '../class-comparison/class-comparison.module';
import { ExamsController } from './exams.controller';
import { PapersController } from './papers.controller';
import { GradingScalesController } from './grading-scales.controller';
import { ExamsService } from './exams.service';
import { MarksService } from './marks.service';
import { GradingScalesService } from './grading-scales.service';
import { OcrMarksApplier } from './ocr-marks.applier';

/**
 * Exams and grading: exams, papers, the question bank, marks, the HOD
 * sign-off that stands between a teacher's marks and a parent's screen, and
 * the school's grading scale that names what the marks are worth.
 *
 * Three controllers: the exam and everything keyed by it, the paper and
 * everything keyed by that - its questions and its marks - and the grading
 * scales, which are a school setting.
 */
@Module({
  // AiModule so an answer-sheet read is confirmed into a mark through MarksService (S4-AI-02).
  imports: [ClassComparisonModule, AiModule],
  controllers: [ExamsController, PapersController, GradingScalesController],
  providers: [ExamsService, MarksService, GradingScalesService, OcrMarksApplier],
  exports: [ExamsService, MarksService],
})
export class ExamsModule {}
