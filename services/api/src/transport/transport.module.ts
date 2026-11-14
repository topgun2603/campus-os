import { Module } from '@nestjs/common';
import { LiveHub } from './live.hub';
import { TransportController } from './transport.controller';
import { TransportService } from './transport.service';
import { TripsController } from './trips.controller';
import { TripsService } from './trips.service';
import { PreTripController } from './pre-trip.controller';
import { PreTripService } from './pre-trip.service';
import { ComplianceController } from './compliance.controller';
import { ComplianceService } from './compliance.service';
import { RidingController } from './riding.controller';
import { RidingService } from './riding.service';
import { FaresController, FaresService } from './fares';

/** Routes, stops with geofences, vehicles, crew, assignments and boardings (S4-TRA-01); trips and live positions (S4-TRA-02). */
@Module({
  controllers: [FaresController, ComplianceController, PreTripController, RidingController, TransportController, TripsController],
  providers: [FaresService, ComplianceService, PreTripService, RidingService, TransportService, TripsService, LiveHub],
  exports: [TransportService, TripsService],
})
export class TransportModule {}
