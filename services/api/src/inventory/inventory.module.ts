import { Module } from '@nestjs/common';
import { InventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';
import { KitHandoutsController } from './kit-handouts.controller';
import { KitHandoutsService } from './kit-handouts.service';
import { KitsController } from './kits.controller';
import { KitsService } from './kits.service';

/** Inventory: stock, suppliers, receipts, issue and return, write-offs (S4-API-46), kits (S4-API-85) and handing them out (S4-API-86). */
@Module({
  controllers: [InventoryController, KitsController, KitHandoutsController],
  providers: [InventoryService, KitsService, KitHandoutsService],
  exports: [InventoryService, KitsService, KitHandoutsService],
})
export class InventoryModule {}
