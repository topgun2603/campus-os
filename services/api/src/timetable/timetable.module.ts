import { Module } from '@nestjs/common';
import { MyDayController } from './my-day.controller';
import { MyDayService } from './my-day.service';
import { ProposalsService } from './proposals.service';
import { SolverClient } from './solver.client';
import { SubstitutionsService } from './substitutions.service';
import { CurriculumController, CurriculumService } from './curriculum';
import { TeacherLoadController, TeacherLoadService } from './teachers';
import { TimetableController } from './timetable.controller';
import { TimetableService } from './timetable.service';

@Module({
  controllers: [TimetableController, MyDayController, TeacherLoadController, CurriculumController],
  providers: [TimetableService, SubstitutionsService, ProposalsService, SolverClient, MyDayService, TeacherLoadService, CurriculumService],
})
export class TimetableModule {}
