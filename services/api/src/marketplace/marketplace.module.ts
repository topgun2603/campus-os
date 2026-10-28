import { Module } from '@nestjs/common';
import { PlatformPermissionGuard } from '../platform/platform-permission';
import { StoreController, VendorPortalController } from './store.controller';
import { StoreService } from './store.service';
import { VendorPortalService } from './vendor-portal.service';
import { VendorsController } from './vendors.controller';
import { VendorsService } from './vendors.service';

/**
 * The vendor marketplace (S4-MKT-01, ADR-0022): the platform's vendors and
 * their KYC, a school's store, and a vendor's view of its orders. Checkout and
 * the Route split are S4-MKT-03; the vendor portal's own writes are S4-MKT-02.
 */
@Module({
  controllers: [VendorsController, StoreController, VendorPortalController],
  providers: [VendorsService, StoreService, VendorPortalService, PlatformPermissionGuard],
})
export class MarketplaceModule {}
