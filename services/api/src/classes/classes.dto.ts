import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export class ListClassesQuery {
  @ApiPropertyOptional({
    example: '2026-27',
    description: 'One academic year. Omitted means every year this person reaches.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  academicYear?: string;
}

export class SectionSummary {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'A' })
  name!: string;

  @ApiProperty({
    example: 'Grade 8 A',
    description: 'What a filter chip shows: the class and the section, as the school says it.',
  })
  label!: string;

  @ApiProperty({
    example: 12,
    description: 'Students in this section that this person reaches, not the section roll.',
  })
  studentCount!: number;
}

export class ClassSummary {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Grade 8' })
  name!: string;

  @ApiProperty({ example: '2026-27' })
  academicYear!: string;

  @ApiProperty({
    example: 8,
    description: 'The sort order the school chose, because Grade 10 sorts before Grade 2.',
  })
  ordinal!: number;

  @ApiProperty({ format: 'uuid' })
  branchId!: string;

  @ApiProperty({ type: [SectionSummary] })
  sections!: SectionSummary[];
}

export class ClassList {
  @ApiProperty({ type: [ClassSummary] })
  items!: ClassSummary[];
}
