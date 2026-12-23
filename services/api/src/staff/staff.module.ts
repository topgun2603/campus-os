import { Module } from '@nestjs/common';
import { CertificatesModule } from '../certificates/certificates.module';
import { PayslipDocumentsController, PayslipDocumentsService } from './payslip-documents';
import { StaffController } from './staff.controller';
import { StaffFilesController } from './staff-files.controller';
import { StaffFilesService } from './staff-files.service';
import { SalaryComponentsController, SalaryComponentsService } from './salary-components';
import { StaffImportService } from './staff-import';
import { StaffService } from './staff.service';

@Module({
  imports: [CertificatesModule],
  // The files controller first: its /staff/form-options must be matched
  // before the register's bare /staff/:id reads it as an id.
  controllers: [StaffFilesController, SalaryComponentsController, PayslipDocumentsController, StaffController],
  providers: [PayslipDocumentsService, StaffService, StaffImportService, StaffFilesService, SalaryComponentsService],
  exports: [StaffService, StaffImportService],
})
export class StaffModule {}
