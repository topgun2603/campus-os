import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';

export class InvoiceDocumentQuery {
  @ApiPropertyOptional({ enum: ['en', 'hi'], default: 'en', description: 'The language of the labels.' })
  @IsOptional()
  @IsIn(['en', 'hi'])
  lang?: 'en' | 'hi';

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
