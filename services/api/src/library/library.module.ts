import { Module } from '@nestjs/common';
import { LibraryController } from './library.controller';
import { LibraryService } from './library.service';
import { LibraryReportsController } from './library-reports.controller';
import { LibraryReportsService } from './library-reports.service';

/** Library and inventory: catalogue, issue and return, fines, non-book stock (S4-API-01). */
@Module({
  controllers: [LibraryController, LibraryReportsController],
  providers: [LibraryService, LibraryReportsService],
  exports: [LibraryService],
})
export class LibraryModule {}
