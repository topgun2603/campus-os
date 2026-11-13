import { Module } from '@nestjs/common';
import { InventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';
import { KitsController } from './kits.controller';
import { KitsService } from './kits.service';

/** Inventory: stock, suppliers, receipts, issue and return, write-offs (S4-API-46), and kits (S4-API-85). */
@Module({
  controllers: [InventoryController, KitsController],
  providers: [InventoryService, KitsService],
  exports: [InventoryService, KitsService],
})
export class InventoryModule {}
