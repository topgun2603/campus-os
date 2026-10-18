import { Module } from '@nestjs/common';
import { SettingsController } from './settings.controller';
import { SettingsService } from './settings.service';

@Module({
  controllers: [SettingsController],
  providers: [SettingsService],
  // Exported because the seed installs the defaults through it, and because
  // the screens that consume a list will validate against it rather than
  // against a copy of the same words.
  exports: [SettingsService],
})
export class SettingsModule {}
