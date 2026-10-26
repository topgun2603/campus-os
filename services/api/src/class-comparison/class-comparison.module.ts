import { Module } from '@nestjs/common';
import { ClassComparisonService } from './class-comparison.service';

/**
 * The child against their class (S3-API-33). No controller of its own: the
 * attendance comparison is served beside the register and the exam one beside
 * the results, under the permission each of those already needs.
 */
@Module({
  providers: [ClassComparisonService],
  exports: [ClassComparisonService],
})
export class ClassComparisonModule {}
