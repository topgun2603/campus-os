import { Module } from '@nestjs/common';
import { GroupBenchmarkController } from './group-benchmark.controller';
import { GroupBenchmarkService } from './group-benchmark.service';
import { GroupFinanceController } from './group-finance.controller';
import { GroupFinanceService } from './group-finance.service';

/**
 * The group / franchise console: benchmarking campuses (S4-API-12) and
 * consolidated finance (S4-GRP-02).
 */
@Module({
  controllers: [GroupBenchmarkController, GroupFinanceController],
  providers: [GroupBenchmarkService, GroupFinanceService],
  exports: [GroupBenchmarkService, GroupFinanceService],
})
export class GroupModule {}
