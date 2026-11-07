import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { ENQUIRY_LIMIT, ENQUIRY_WINDOW_MS } from '../admissions/enquiry-limit';
import { UploadScanner, createScanner } from '../chat/files/scanner';
import { OpenLearningModule } from '../open/open.module';
import { PlatformPermissionGuard } from '../platform/platform-permission';
import { CareersCandidateService } from './careers-candidate.service';
import { CareersNetworkService } from './careers-network.service';
import { CareersOversightService } from './careers-oversight.service';
import { CareersSchoolService } from './careers-school.service';
import {
  CareersAuthController,
  CareersBoardController,
  CareersCandidateController,
  CareersOversightController,
  CareersReportController,
  CareersSchoolController,
} from './careers.controller';

/**
 * The careers network (S4-API-49, ADR-0026 as amended by META-90): the public
 * board, a candidate's own account in the open learning tenant, and a school's
 * postings and applicants. Migration 0267 says where each lives and why. Our
 * side of it is S4-PLT-04, migration 0269. PlatformPermissionGuard is provided
 * here because PlatformModule does not export it and it needs only the database.
 */
@Module({
  imports: [OpenLearningModule, ThrottlerModule.forRoot([{ ttl: ENQUIRY_WINDOW_MS, limit: ENQUIRY_LIMIT }])],
  controllers: [
    CareersBoardController,
    CareersAuthController,
    CareersCandidateController,
    CareersReportController,
    CareersSchoolController,
    CareersOversightController,
  ],
  providers: [
    CareersNetworkService,
    CareersCandidateService,
    CareersSchoolService,
    CareersOversightService,
    PlatformPermissionGuard,
    { provide: UploadScanner, useFactory: () => createScanner() },
  ],
})
export class CareersModule {}
