import { Module } from '@nestjs/common';
import { AwardsController } from './awards.controller';
import { AwardsService } from './awards.service';

/** A pupil's awards and achievements, on their student record (S4-API-98). */
@Module({
  controllers: [AwardsController],
  providers: [AwardsService],
})
export class AwardsModule {}
