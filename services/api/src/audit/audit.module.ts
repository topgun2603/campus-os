import { Module } from '@nestjs/common';
import { AuditController } from './audit.controller';
import { AuditDetailController } from './audit-detail.controller';
import { AuditDetailService } from './audit-detail.service';
import { AuditService } from './audit.service';

@Module({
  controllers: [AuditController, AuditDetailController],
  providers: [AuditService, AuditDetailService],
})
export class AuditModule {}
