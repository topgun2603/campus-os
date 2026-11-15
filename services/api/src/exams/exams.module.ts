import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { ClassComparisonModule } from '../class-comparison/class-comparison.module';
import { ConsentModule } from '../consent/consent.module';
import { AnswerSheetsController } from './answer-sheets.controller';
import { AnswerSheetsService } from './answer-sheets.service';
import { AssessmentSchemesController } from './assessment-schemes.controller';
import { AssessmentSchemesService } from './assessment-schemes.service';
import { ExamPlansController } from './exam-plans.controller';
import { InternalAssessmentController } from './internal-assessment.controller';
import { InternalAssessmentService } from './internal-assessment.service';
import { ExamPlansService } from './exam-plans.service';
import { ExamsController } from './exams.controller';
import { PapersController } from './papers.controller';
import { GradingScalesController } from './grading-scales.controller';
import { ExamsService } from './exams.service';
import { MarksService } from './marks.service';
import { GradingScalesService } from './grading-scales.service';
import { OcrMarksApplier } from './ocr-marks.applier';
import { PaperDraftApplier } from './paper-draft.applier';
import { LessonQuizApplier } from './lesson-quiz.applier';
import { PaperGenerationService } from './paper-generation.service';
import { QuestionEmbeddingService } from './question-embedding.service';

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
  // AiModule so an answer-sheet read is confirmed into a mark through MarksService (S4-AI-02),
  // a drafted paper onto its paper through ExamsService, and a draft asked of the gateway (S4-AI-04).
  // ConsentModule so a read of a pupil's sheet becomes a mark only while consent is in force (S4-API-06).
  imports: [ClassComparisonModule, AiModule, ConsentModule],
  controllers: [
    ExamsController,
    ExamPlansController,
    AssessmentSchemesController,
    InternalAssessmentController,
    PapersController,
    GradingScalesController,
    AnswerSheetsController,
  ],
  providers: [
    AnswerSheetsService,
    ExamPlansService,
    AssessmentSchemesService,
    InternalAssessmentService,
    ExamsService,
    MarksService,
    GradingScalesService,
    OcrMarksApplier,
    PaperDraftApplier,
    LessonQuizApplier,
    PaperGenerationService,
    QuestionEmbeddingService,
  ],
  exports: [ExamsService, MarksService, QuestionEmbeddingService],
})
export class ExamsModule {}
