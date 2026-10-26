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
  controllers: [SchoolLinksController, FamilyLinksController],
  providers: [LinksService],
})
export class LinksModule {}
