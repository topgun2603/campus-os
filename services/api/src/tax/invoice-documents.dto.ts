import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import { PAPER_LANGUAGES, type PaperLanguage } from './invoice-paper';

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
