import { Module } from '@nestjs/common';
import { ProposalsService } from './proposals.service';
import { SolverClient } from './solver.client';
import { SubstitutionsService } from './substitutions.service';
import { TimetableController } from './timetable.controller';
import { TimetableService } from './timetable.service';

@Module({
  controllers: [TimetableController],
  providers: [TimetableService, SubstitutionsService, ProposalsService, SolverClient],
})
export class TimetableModule {}
