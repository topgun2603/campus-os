import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

/** Matches `lookup_option_value_shape` in 0026, so a refusal is a message. */
const VALUE_SHAPE = /^[a-z0-9][a-z0-9_-]{0,48}$/;

export class LookupOption {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'female', description: 'What is stored on the record.' })
  value!: string;

  @ApiProperty({ example: 'Female', description: 'What a person reads.' })
  label!: string;

  @ApiProperty({ example: 1 })
  ordinal!: number;

  @ApiProperty({
    description:
      'A retired option stays on the records that already hold it and leaves the dropdown.',
  })
  active!: boolean;
}

export class LookupList {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'gender', description: 'What the application asks for it by.' })
  key!: string;

  @ApiProperty({ example: 'Gender' })
  name!: string;

  @ApiPropertyOptional({ example: 'Offered on the student and staff forms.' })
  description?: string | null;

  @ApiProperty({
    description:
      'Shipped with the product. A system list may be relabelled, reordered and have options ' +
      'retired, but not deleted: a screen asks for it by key.',
  })
  system!: boolean;

  @ApiProperty({ type: [LookupOption] })
  options!: LookupOption[];
}

export class LookupListPage {
  @ApiProperty({ type: [LookupList] })
  items!: LookupList[];
}

export class CreateLookupList {
  @ApiProperty({ example: 'transport_stop_type' })
  @IsString()
  @Matches(/^[a-z][a-z0-9_]{1,48}$/, {
    message: 'A key is lowercase letters, digits and underscores, starting with a letter.',
  })
  key!: string;

  @ApiProperty({ example: 'Stop type' })
  @IsString()
  @MaxLength(80)
  name!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(240)
  description?: string;
}

export class UpsertOption {
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Absent for a new option. Present to amend the one it names.',
  })
  @IsOptional()
  @IsUUID()
  id?: string;

  @ApiProperty({ example: 'female' })
  @IsString()
  @Matches(VALUE_SHAPE, {
    message: 'A value is lowercase letters, digits, hyphen and underscore.',
  })
  value!: string;

  @ApiProperty({ example: 'Female' })
  @IsString()
  @MaxLength(80)
  label!: string;

  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  @IsInt()
  @Min(0)
  ordinal?: number;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

/**
 * The whole list, as the screen holds it.
 *
 * A PUT of every option rather than a POST, PATCH and DELETE per row. The
 * settings screen edits a list as one thing - adding a row, renaming another
 * and dragging a third - and sending that as three requests means a browser
 * that closes halfway leaves the list in a state nobody chose.
 *
 * Options absent from the body are retired, never deleted: there are records
 * holding those values, and `lookup_option` is referenced by data rather than
 * by foreign key precisely so a school cannot orphan a student's category by
 * tidying a list.
 */
export class ReplaceOptions {
  @ApiProperty({ type: [UpsertOption] })
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  // Without Type the nested rules never run and the array is stripped by
  // whitelist, which is the standard class-validator trap.
  @Type(() => UpsertOption)
  options!: UpsertOption[];
}
