import { Module } from '@nestjs/common';
import { AppAccessModule } from '../app-access/app-access.module';
import { RosterController } from './roster.controller';
import { RosterService } from './roster.service';

@Module({
  imports: [AppAccessModule],
  controllers: [RosterController],
  providers: [RosterService],
})
export class RosterModule {}
