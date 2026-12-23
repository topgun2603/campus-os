import { ApiPropertyOptional } from '@nestjs/swagger';
import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsOptional, Matches } from 'class-validator';
import { PAPER_COPIES, PAPER_LANGUAGES, type PaperCopies, type PaperLanguage } from './invoice-paper';

export class InvoiceDocumentQuery {
  @ApiPropertyOptional({ enum: PAPER_LANGUAGES, default: 'en', description: 'The language of the labels.' })
  @IsOptional()
  @IsIn(PAPER_LANGUAGES)
  lang?: PaperLanguage;

  @ApiPropertyOptional({
    enum: ['html', 'pdf'],
    default: 'html',
    description:
      'PDF needs a browser, which this image does not ship - it answers 501 with a sentence ' +
      'rather than pretending. The HTML is the same document and prints.',
  })
  @IsOptional()
  @IsIn(['html', 'pdf'])
  format?: 'html' | 'pdf';
}

/** Copies, for a fee bill (S4-API-132). A course purchase prints one. */
export class FeeBillDocumentQuery extends InvoiceDocumentQuery {
  @ApiPropertyOptional({
    enum: PAPER_COPIES,
    default: 'one',
    description:
      "one: a single unlabelled copy. parent or school: one copy, labelled. both: the parent's " +
      'copy and the school copy, each on its own page.',
  })
  @IsOptional()
  @IsIn(PAPER_COPIES)
  copies?: PaperCopies;
}

/** A pupil's year of bills. */
export class StudentBillsDocumentQuery extends FeeBillDocumentQuery {
  @ApiProperty({ example: '2023-24' })
  @Matches(/^\d{4}-\d{2}$/)
  academicYear!: string;
}
