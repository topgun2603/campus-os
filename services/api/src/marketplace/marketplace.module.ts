import { Module } from '@nestjs/common';
import { PlatformPermissionGuard } from '../platform/platform-permission';
import { BankChangesService } from './bank-changes.service';
import { StoreController } from './store.controller';
import { StoreService } from './store.service';
import { VendorPortalController } from './vendor-portal.controller';
import { VendorPortalService } from './vendor-portal.service';
import { VendorBankChangesController, VendorsController } from './vendors.controller';
import { VendorsService } from './vendors.service';

/**
 * The vendor marketplace (S4-MKT-01, ADR-0022): the platform's vendors and
 * their KYC, a school's store, and the vendor portal - its KYC, SKUs, orders,
 * payouts and bank changes (S4-MKT-02). Checkout and the Route split are
 * S4-MKT-03.
 */
@Module({
  controllers: [VendorsController, VendorBankChangesController, StoreController, VendorPortalController],
  providers: [VendorsService, BankChangesService, StoreService, VendorPortalService, PlatformPermissionGuard],
})
export class MarketplaceModule {}
