import { Module } from '@nestjs/common';
import { FacilitiesController } from './facilities.controller';
import { FacilitiesService } from './facilities.service';
import { CampusReach } from './facilities.shared';
import { HostelController } from './hostel.controller';
import { HostelService } from './hostel.service';

/** Hostel (bed grid, allotment) and facilities (maintenance, bookable spaces) (S4-API-05). */
@Module({
  controllers: [HostelController, FacilitiesController],
  providers: [CampusReach, HostelService, FacilitiesService],
  exports: [HostelService, FacilitiesService],
})
export class FacilitiesModule {}
