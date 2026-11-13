import { Module } from '@nestjs/common';
import { MeController } from './me.controller';
import { MeService } from './me.service';
import { NoticeStream } from './notice-stream';

@Module({
  controllers: [MeController],
  providers: [MeService, NoticeStream],
})
export class MeModule {}
