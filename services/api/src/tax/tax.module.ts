import { Module } from '@nestjs/common';
import { CertificatesModule } from '../certificates/certificates.module';
import { InvoiceDocumentsController } from './invoice-documents.controller';
import { InvoiceDocumentsService } from './invoice-documents.service';
import { GstRegistrationController } from './gst-registration.controller';
import { GstRegistrationService } from './gst-registration.service';
import { InvoiceSeriesController } from './invoice-series.controller';
import { InvoiceSeriesService } from './invoice-series.service';

/**
 * Who the school is in GST's terms (S3-API-19, ADR-0012), and how its tax
 * invoices are numbered (S2-API-22).
 *
 * The registration lives here; the invoices that carry it do not. A sale reads
 * a campus's GSTIN through `campusGst()` in gstin.ts, a plain function over the
 * transaction it is already in, so nothing that issues an invoice has to
 * depend on this module.
 */
@Module({
  imports: [CertificatesModule],
  controllers: [GstRegistrationController, InvoiceSeriesController, InvoiceDocumentsController],
  providers: [GstRegistrationService, InvoiceSeriesService, InvoiceDocumentsService],
})
export class TaxModule {}
