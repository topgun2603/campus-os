import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';

export const LEVELS = ['R', 'W', 'A'] as const;

export class RolePermissionDto {
  @ApiProperty({ example: 'attendance', description: 'A module key from the permission matrix.' })
  @Matches(/^[a-z][a-z0-9_]{1,47}$/, { message: 'module must be a lower-case key' })
  module!: string;

  @ApiProperty({
    enum: LEVELS,
    description:
      'R, W or A. There is no N: a level of none is the absence of a row, so a matrix ' +
      'cannot grant by accident through a value nobody read.',
  })
  @IsIn(LEVELS)
  level!: (typeof LEVELS)[number];

  @ApiPropertyOptional({
    type: [String],
    example: ['medical_notes', 'counsellor_notes'],
    description:
      'Fields this role may not see. Absent means all of them. A deny list rather than an ' +
      'allow list, so a column added next month is visible to whoever could see its ' +
      'neighbours until somebody decides otherwise.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  deny?: string[];
}

export class RoleDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'class_teacher' })
  key!: string;

  @ApiProperty({ example: 'Class teacher' })
  name!: string;

  @ApiProperty({
    example: 4,
    description: 'How many people hold this role. A role held by nobody is safe to change.',
  })
  grantCount!: number;

  @ApiProperty({ type: [RolePermissionDto] })
  permissions!: RolePermissionDto[];
}

export class RoleList {
  @ApiProperty({ type: [RoleDto] })
  items!: RoleDto[];

  @ApiProperty({
    type: [String],
    example: ['student_records', 'attendance'],
    description:
      'Every module this school has switched on. The columns of the matrix - a designer ' +
      'that offered a module the school has not bought would be offering a permission ' +
      'that does nothing.',
  })
  modules!: string[];
}

export class UpdateRoleDto {
  @ApiPropertyOptional({ example: 'Class teacher' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  name?: string;

  @ApiProperty({
    type: [RolePermissionDto],
    description:
      'The role’s whole matrix row, not a patch. A module absent from this list is set to ' +
      'none - which is the only way to say "take this away" without a separate delete, and ' +
      'the only shape a designer can send without knowing what it is replacing.',
  })
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => RolePermissionDto)
  permissions!: RolePermissionDto[];

  @ApiPropertyOptional({
    example: 'Heads of year need to see attendance across their whole form',
    description: 'Why. Recorded on the audit event, because widening access is a judgement.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
