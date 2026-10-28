import { Module } from '@nestjs/common';
import { OpenLearningModule } from '../open/open.module';
import { MarketController } from './market.controller';
import { MarketService } from './market.service';

/** The signed-out marketplace catalogue (S4-API-17, ADR-0020). */
@Module({
  imports: [OpenLearningModule],
  controllers: [MarketController],
  providers: [MarketService],
})
export class MarketModule {}
