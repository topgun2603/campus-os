import { Module } from '@nestjs/common';
import { InventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';
import { KitHandoutsController } from './kit-handouts.controller';
import { KitHandoutsService } from './kit-handouts.service';
import { KitSelfController } from './kit-self.controller';
import { KitSelfService } from './kit-self.service';
import { KitsController } from './kits.controller';
import { KitsService } from './kits.service';

/** Inventory: stock, suppliers, receipts, issue and return, write-offs (S4-API-46), kits (S4-API-85), handing them out (S4-API-86), and a person's own (S4-MOB-29). */
@Module({
  controllers: [InventoryController, KitsController, KitHandoutsController, KitSelfController],
  providers: [InventoryService, KitsService, KitHandoutsService, KitSelfService],
  exports: [InventoryService, KitsService, KitHandoutsService],
})
export class InventoryModule {}
