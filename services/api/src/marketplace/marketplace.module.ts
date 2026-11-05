import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from '../auth/auth.module';
import { OpenLearningModule } from '../open/open.module';
import { PlatformPermissionGuard } from '../platform/platform-permission';
import { BankChangesService } from './bank-changes.service';
import { PaymentsModule } from '../payments/payments.module';
import { CheckoutController } from './checkout.controller';
import { CheckoutService } from './checkout.service';
import { UploadScanner, createScanner } from '../chat/files/scanner';
import { OrderExpiryService } from './order-expiry.service';
import { PickupRefundsController } from './pickup-refunds.controller';
import { PickupRefundsService } from './pickup-refunds.service';
import { PrintFilesService } from './print-files.service';
import { MarketFeeController, PlatformMarketFeeController } from './market-fee.controller';
import { MarketFeeService } from './market-fee.service';
import { MarketShopController } from './market-shop.controller';
import { PlatformSellerChargesController, VendorPlanController } from './seller-charges.controller';
import { SellerChargesService } from './seller-charges.service';
import { MarketShopService } from './market-shop.service';
import { SHOP_LIMIT, SHOP_WINDOW_MS, ShopController } from './shop.controller';
import { ShopService } from './shop.service';
import { SkuDetailService } from './sku-detail.service';
import { StoreController } from './store.controller';
import { StoreService } from './store.service';
import { VendorPortalController } from './vendor-portal.controller';
import { VendorPortalService } from './vendor-portal.service';
import { VendorSignUpController } from './vendor-signup.controller';
import { VendorSignUpService } from './vendor-signup.service';
import { VendorBankChangesController, VendorsController } from './vendors.controller';
import { VendorsService } from './vendors.service';

/**
 * The vendor marketplace (S4-MKT-01, ADR-0022): the platform's vendors and
 * their KYC, a school's store, and the vendor portal - its KYC, SKUs, orders,
 * payouts and bank changes (S4-MKT-02). A SKU's photographs, variants, stock
 * and bulk tiers, and the open storefront's catalogue (S4-MKT-05). Checkout
 * and the Route split are S4-MKT-03.
 *
 * The throttler is configured here, as in the LMS catalogue's module, for the
 * storefront's open routes; nothing else here uses it.
 */
@Module({
  imports: [AuthModule, OpenLearningModule, PaymentsModule, ThrottlerModule.forRoot([{ ttl: SHOP_WINDOW_MS, limit: SHOP_LIMIT }])],
  controllers: [
    VendorsController,
    VendorBankChangesController,
    StoreController,
    VendorPortalController,
    ShopController,
    VendorSignUpController,
    MarketShopController,
    MarketFeeController,
    PlatformSellerChargesController,
    VendorPlanController,
    PlatformMarketFeeController,
    CheckoutController,
    PickupRefundsController,
  ],
  providers: [
    VendorsService,
    BankChangesService,
    StoreService,
    VendorPortalService,
    PrintFilesService,
    OrderExpiryService,
    PickupRefundsService,
    { provide: UploadScanner, useFactory: () => createScanner() },
    SkuDetailService,
    ShopService,
    VendorSignUpService,
    MarketShopService,
    CheckoutService,
    MarketFeeService,
    SellerChargesService,
    PlatformPermissionGuard,
  ],
})
export class MarketplaceModule {}
