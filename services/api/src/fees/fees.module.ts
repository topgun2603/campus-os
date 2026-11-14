import { Module } from '@nestjs/common';
import { FeesController } from './fees.controller';
import { FeesService } from './fees.service';
import { FeeSchemesService } from './fees.extra';
import { IssueController, IssueService } from './issue';

@Module({
  controllers: [FeesController, IssueController],
  providers: [FeesService, FeeSchemesService, IssueService],
  exports: [FeesService, FeeSchemesService],
})
export class FeesModule {}
