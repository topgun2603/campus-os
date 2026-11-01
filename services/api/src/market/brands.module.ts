import { Module } from '@nestjs/common';
import { OpenLearningModule } from '../open/open.module';
import { BrandsService, dnsTxtLookup, TXT_LOOKUP } from './brands.service';

/**
 * White-label brands as a provider only (S4-PUB-24, S4-API-40): the brand on a
 * host, and the scope it puts on a catalogue read. Its own module, holding no
 * routes, so the marketplace, the open learner's store and the shorts feed
 * can all ask it without importing each other's controllers (the S4-API-30
 * split). The routes are MarketModule's.
 */
@Module({
  imports: [OpenLearningModule],
  // The TXT lookup is the real resolver here; a test takes it from the app
  // and answers for DNS.
  providers: [BrandsService, { provide: TXT_LOOKUP, useFactory: dnsTxtLookup }],
  exports: [BrandsService, TXT_LOOKUP],
})
export class BrandsModule {}
