import { Module } from '@nestjs/common';
import { FeesController } from './fees.controller';
import { FeesService } from './fees.service';
import { FeeSchemesService } from './fees.extra';

@Module({
  controllers: [FeesController],
  providers: [FeesService, FeeSchemesService],
  exports: [FeesService, FeeSchemesService],
})
export class FeesModule {}
