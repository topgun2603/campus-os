import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsObject, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class IssueCertificate {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  studentId!: string;

  @ApiProperty({ format: 'uuid', description: 'The certificate type, and so the series.' })
  @IsUUID()
  typeId!: string;

  @ApiProperty({
    example: '2026-27',
    description: 'The academic year whose series numbers this one.',
  })
  @IsString()
  @MaxLength(16)
  period!: string;

  @ApiPropertyOptional({
    description:
      'What the certificate says, snapshotted. A bonafide certificate states the class ' +
      'the child was in on the day it was issued; reading that from the student row ' +
      'later would reprint a different document, because the child has been promoted.',
    example: { class: 'Grade 8 A', purpose: 'Passport application' },
  })
  @IsOptional()
  @IsObject()
  particulars?: Record<string, unknown>;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'The certificate this one replaces, when a school reissues.',
  })
  @IsOptional()
  @IsUUID()
  supersedesId?: string;
}

export class CancelCertificate {
  @ApiProperty({ example: 'Issued to the wrong child' })
  @IsString()
  @MaxLength(500)
  reason!: string;
}

export class CertificateSummary {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'GPS/TC/2026-27/0042' })
  number!: string;

  @ApiProperty({ example: 42 })
  serial!: number;

  @ApiProperty({ example: 'Transfer certificate' })
  typeName!: string;

  @ApiProperty({ format: 'uuid' })
  studentId!: string;

  @ApiProperty({ example: 'Aarav Sharma' })
  studentName!: string;

  @ApiProperty({ example: '2026-04-18' })
  issuedOn!: string;

  @ApiPropertyOptional({ nullable: true })
  cancelledReason!: string | null;

  @ApiProperty({
    example: false,
    description:
      'A cancelled certificate keeps its number and is never deleted, so the paper ' +
      'somebody is holding still matches a row.',
  })
  cancelled!: boolean;
}

export class CertificateQuery {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  studentId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  typeId?: string;
}

export class RenderQuery {
  @ApiPropertyOptional({
    enum: ['html', 'pdf'],
    default: 'html',
    description:
      'PDF needs a browser, which this image does not ship - it answers 501 with a ' +
      'sentence rather than pretending. The HTML is the same document and prints.',
  })
  @IsOptional()
  @IsIn(['html', 'pdf'])
  format?: 'html' | 'pdf';
}
