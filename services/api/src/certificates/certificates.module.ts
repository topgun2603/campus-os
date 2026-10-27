import { Module } from '@nestjs/common';
import { CertificatesController } from './certificates.controller';
import { CertificatesService } from './certificates.service';
import { CertificateRenderer } from './certificate-renderer';

@Module({
  controllers: [CertificatesController],
  providers: [CertificatesService, CertificateRenderer],
  exports: [CertificatesService, CertificateRenderer],
})
export class CertificatesModule {}
