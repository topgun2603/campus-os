import { Module } from '@nestjs/common';
import { GroupBenchmarkController } from './group-benchmark.controller';
import { GroupBenchmarkService } from './group-benchmark.service';

/** The group / franchise console: benchmarking campuses (S4-API-12). */
@Module({
  controllers: [GroupBenchmarkController],
  providers: [GroupBenchmarkService],
  exports: [GroupBenchmarkService],
})
export class GroupModule {}
