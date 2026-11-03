import { Module } from '@nestjs/common';
import { MyDayController } from './my-day.controller';
import { MyDayService } from './my-day.service';
import { ProposalsService } from './proposals.service';
import { SolverClient } from './solver.client';
import { SubstitutionsService } from './substitutions.service';
import { BellScheduleController, BellScheduleService } from './bell-schedule';
import { CurriculumController, CurriculumService } from './curriculum';
import { TeacherLoadController, TeacherLoadService } from './teachers';
import { TimetableController } from './timetable.controller';
import { TimetableService } from './timetable.service';

@Module({
  controllers: [TimetableController, MyDayController, TeacherLoadController, CurriculumController, BellScheduleController],
  providers: [TimetableService, SubstitutionsService, ProposalsService, SolverClient, MyDayService, TeacherLoadService, CurriculumService, BellScheduleService],
})
export class TimetableModule {}
