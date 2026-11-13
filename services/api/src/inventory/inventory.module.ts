import { Module } from '@nestjs/common';
import { InventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';

/** Inventory: stock, suppliers, receipts, issue and return, write-offs (S4-API-46). Kits (S4-API-85) build on it. */
@Module({
  controllers: [InventoryController],
  providers: [InventoryService],
  exports: [InventoryService],
})
export class InventoryModule {}
