import { Module } from '@nestjs/common';
import { OpenLearningModule } from '../open/open.module';
import { FamilyLinksController, SchoolLinksController } from './links.controller';
import { LinksService } from './links.service';

/**
 * Linking an open learning family to their child's school (S3-API-10).
 *
 * The throttler the family's link route uses is the one OpenLearningModule
 * configures; ThrottlerModule is global, at the enquiry form's limits.
 */
@Module({
  imports: [OpenLearningModule],
  providers: [LinksService],
  exports: [LinksService, OpenLearningModule],
})
export class LinksModule {}

/** The school's side of the link: issuing a code and seeing who claimed it. */
@Module({
  imports: [LinksModule],
  controllers: [SchoolLinksController],
})
export class SchoolLinksRoutesModule {}

/**
 * The family's side of the link: an open learning family claiming a school's
 * code. It is called from the Learn app, so it is an LMS route (S4-API-30);
 * the school's side, issuing the code, stays on the school api.
 */
@Module({
  imports: [LinksModule],
  controllers: [FamilyLinksController],
})
export class FamilyLinksRoutesModule {}
