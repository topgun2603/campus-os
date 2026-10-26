import { Module } from '@nestjs/common';
import { MyDayController } from './my-day.controller';
import { MyDayService } from './my-day.service';
import { ProposalsService } from './proposals.service';
import { SolverClient } from './solver.client';
import { SubstitutionsService } from './substitutions.service';
import { TimetableController } from './timetable.controller';
import { TimetableService } from './timetable.service';

@Module({
  controllers: [TimetableController, MyDayController],
  providers: [TimetableService, SubstitutionsService, ProposalsService, SolverClient, MyDayService],
})
export class TimetableModule {}
