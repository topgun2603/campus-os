import { Module } from '@nestjs/common';
import { ExamsController } from './exams.controller';
import { PapersController } from './papers.controller';
import { ExamsService } from './exams.service';
import { MarksService } from './marks.service';

/**
 * Exams and grading: exams, papers, the question bank, marks, and the HOD
 * sign-off that stands between a teacher's marks and a parent's screen.
 *
 * Two controllers: the exam and everything keyed by it, and the paper and
 * everything keyed by that - its questions and its marks.
 */
@Module({
  controllers: [ExamsController, PapersController],
  providers: [ExamsService, MarksService],
  exports: [ExamsService, MarksService],
})
export class ExamsModule {}
