import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';

/**
 * The columns a caller may order by.
 *
 * A closed list, and it is closed for two reasons. One is that a sort column
 * reaches an ORDER BY, and anything a caller can put there is something a
 * caller can put there. The other is that a screen offering to sort by
 * something the database cannot order cheaply is a screen that gets slower the
 * larger the school.
 */
export const SORTS = ['name', 'admissionNo', 'class'] as const;

/**
 * The chips the handoff specifies: `?q=&class=&risk=&page=`.
 *
 * `risk` is absent. It filters on a score the student risk model produces
 * (S4-AI-03), and there is no model yet - accepting the parameter and ignoring
 * it would mean a filter chip that silently does nothing, which is worse than
 * one that is not offered. It arrives with S4-WEB-01, the screen that shows it.
 */
export class ListStudentsQuery {
  @ApiPropertyOptional({
    description: 'Free text over name and admission number.',
    example: 'asha',
  })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  q?: string;

  @ApiPropertyOptional({ description: 'Restrict to one class.', format: 'uuid' })
  @IsOptional()
  @IsUUID()
  class?: string;

  @ApiPropertyOptional({
    description: 'Restrict to one section. Narrower than class; both may be given.',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID()
  section?: string;

  @ApiPropertyOptional({ description: 'One-based.', example: 1, default: 1 })
  @IsOptional()
  // Query strings are text; without this the validator sees "2" and rejects it.
  @Transform(({ value }) => (value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({
    enum: SORTS,
    description:
      'Ordered by the database, not by the page. Sorting the rows a client already holds ' +
      'would order ten students out of nineteen hundred and look exactly like a sort.',
  })
  @IsOptional()
  @IsIn(SORTS)
  sort?: (typeof SORTS)[number];

  @ApiPropertyOptional({ description: 'Descending. Ascending is the default and the useful one.' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  desc?: boolean;

  @ApiPropertyOptional({ example: 50, default: 50, maximum: 200 })
  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  // Capped, because the page size is a number a caller chooses and the
  // database is the one that pays for it.
  @Max(200)
  pageSize?: number;
}

export class StudentSummary {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'ADM-0042' })
  admissionNo!: string;

  @ApiProperty({ example: 'Asha Menon' })
  fullName!: string;

  @ApiProperty({ example: 'enrolled', enum: ['enrolled', 'suspended', 'withdrawn', 'alumni'] })
  status!: string;

  @ApiPropertyOptional({ example: 'Grade 8', description: 'Null for a student not yet placed.' })
  className?: string | null;

  @ApiPropertyOptional({ example: 'A' })
  sectionName?: string | null;

  @ApiPropertyOptional({
    description:
      'Present only when the caller may see it. A role whose field mask denies a field ' +
      'gets the record without it, rather than being refused the record.',
  })
  medicalNotes?: string | null;

  @ApiPropertyOptional({ description: 'Subject to the same field mask as medicalNotes.' })
  counsellorNotes?: string | null;
}

export class StudentPage {
  @ApiProperty({ type: [StudentSummary] })
  items!: StudentSummary[];

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 50 })
  pageSize!: number;

  @ApiProperty({
    example: 156,
    description: 'Total within this caller’s reach and filters, not the school roll.',
  })
  total!: number;

  @ApiProperty({
    type: [String],
    example: ['medicalNotes'],
    description:
      'Fields withheld from this caller by their role. Given so a client can show that ' +
      'something is hidden rather than that it is empty.',
  })
  withheldFields!: string[];
}
