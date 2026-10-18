import { Module } from '@nestjs/common';
import { AcademicController } from './academic.controller';
import { AcademicService } from './academic.service';

/**
 * Separate from ClassesModule on purpose.
 *
 * That one is a read narrowed by the caller's scope, for the roster's filter
 * chips. This one is the structure a school authors, and is written by an
 * administrator rather than read by everybody. Folding them together would put
 * a roles_audit write and a student_records read behind one module and make the
 * next person choose between them.
 */
@Module({
  controllers: [AcademicController],
  providers: [AcademicService],
  exports: [AcademicService],
})
export class AcademicModule {}
