import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

/*
 * Every class here starts with "CourseStore", a word the contract did not have
 * before, for the reason at the top of learning.dto.ts: @nestjs/swagger keys
 * schemas by class name, and two DTOs with one name collapse into one schema.
 */

/**
 * A query parameter that may be sent once or several times.
 *
 * Express hands `?classId=a` over as a string and `?classId=a&classId=b` as an
 * array. The store filters by the name on a chip, and one name is a class on
 * each campus - "Grade 8" at two campuses is two ids - so one chip is
 * several ids, and the parameter takes either.
 */
const oneOrMany = ({ value }: { value: unknown }): unknown =>
  value === undefined ? undefined : Array.isArray(value) ? value : [value];

export class CourseStoreQuery {
  @ApiPropertyOptional({
    type: [String],
    format: 'uuid',
    description:
      'Only courses for these classes. Repeat the parameter for several - a chip is a ' +
      'class name, and the same name is a different class on each campus.',
  })
  @IsOptional()
  @Transform(oneOrMany)
  @IsArray()
  @ArrayMaxSize(50)
  // No version pinned: ids are uuid_generate_v7 and IsUUID('4') refuses them.
  @IsUUID(undefined, { each: true })
  classId?: string[];

  @ApiPropertyOptional({
    type: [String],
    format: 'uuid',
    description: 'Only courses for these subjects. Repeat the parameter for several.',
  })
  @IsOptional()
  @Transform(oneOrMany)
  @IsArray()
  @ArrayMaxSize(50)
  @IsUUID(undefined, { each: true })
  subjectId?: string[];

  @ApiPropertyOptional({
    example: 'quadratic grade 10',
    description:
      'Words to look for, in any order and any case. Every word has to appear somewhere in ' +
      'the course’s title, its summary, its class name or its subject name.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'The child the store is being browsed for. `held` then says whether that child already ' +
      'has each course; omitted, it says whether the caller does. The child must be one the ' +
      'caller reaches - a guardian their own, a class teacher their section’s.',
  })
  @IsOptional()
  @IsUUID()
  studentId?: string;

  @ApiPropertyOptional({ example: 1, default: 1 })
  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ example: 50, default: 50, maximum: 200 })
  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  @Max(200)
  pageSize?: number;
}

/** One course on the shelf: what it is, what it is for, and what it costs. */
export class CourseStoreEntry {
  @ApiProperty({ format: 'uuid', description: 'The course.' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  branchId!: string;

  @ApiProperty({ example: 'Quadratics masterclass' })
  title!: string;

  @ApiPropertyOptional({ nullable: true })
  summary!: string | null;

  @ApiProperty({ example: '2026-27' })
  academicYear!: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  classId!: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'Grade 10' })
  className!: string | null;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  subjectId!: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'Mathematics' })
  subjectName!: string | null;

  @ApiPropertyOptional({ nullable: true })
  publishedAt!: string | null;

  @ApiProperty({ example: 12, description: 'Lessons in the playlist.' })
  itemCount!: number;

  @ApiProperty({ example: 49900, description: 'The taxable value of one seat, in paise.' })
  pricePaise!: number;

  @ApiProperty({ example: 1800, description: 'GST in basis points: 1800 is 18%.' })
  gstRateBp!: number;

  @ApiProperty({ example: 8982, description: 'GST on one seat, rounded half up.' })
  taxPaise!: number;

  @ApiProperty({
    example: 58882,
    description: 'What one seat costs, tax included - the amount a checkout will ask for.',
  })
  totalPaise!: number;

  @ApiPropertyOptional({ nullable: true, example: 'Meera Pillai', description: 'Who made it.' })
  creatorName!: string | null;

  @ApiProperty({
    description:
      'Whether the seat is already held - by the child named in the query, or by the caller ' +
      'when none is. True means buying it again would be refused.',
  })
  held!: boolean;
}

/** One chip: a class or subject name, and every id it stands for. */
export class CourseStoreFacet {
  @ApiProperty({ example: 'Grade 10' })
  name!: string;

  @ApiProperty({
    type: [String],
    format: 'uuid',
    description: 'Every class (or subject) by this name - one per campus and year.',
  })
  ids!: string[];

  @ApiProperty({ example: 4, description: 'Courses on sale under this name.' })
  courses!: number;
}

export class CourseStorePage {
  @ApiProperty({ type: [CourseStoreEntry] })
  items!: CourseStoreEntry[];

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 50 })
  pageSize!: number;

  @ApiProperty({ example: 12, description: 'Courses matching the filters, across every page.' })
  total!: number;

  @ApiProperty({
    type: [CourseStoreFacet],
    description:
      'The class chips: every class name with something on sale to this caller, in the ' +
      'school’s order. Independent of the filters, so choosing one does not hide the others.',
  })
  classes!: CourseStoreFacet[];

  @ApiProperty({ type: [CourseStoreFacet], description: 'The subject chips, likewise.' })
  subjects!: CourseStoreFacet[];
}
