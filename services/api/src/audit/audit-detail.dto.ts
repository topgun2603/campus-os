import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AuditEntry } from './audit.dto';

export class FieldChange {
  @ApiProperty({ example: 'fullName' })
  field!: string;

  @ApiPropertyOptional({ description: 'Absent on a creation.' })
  before?: unknown;

  @ApiPropertyOptional({ description: 'Absent on a deletion.' })
  after?: unknown;
}

export class AuditDetail extends AuditEntry {
  @ApiProperty({
    type: [FieldChange],
    description:
      'What changed, as far as this reader may see. A field their role is masked from is ' +
      'not here and not in withheldFields either way round - see the endpoint description.',
  })
  changes!: FieldChange[];

  @ApiProperty({
    type: [String],
    example: ['medicalNotes'],
    description:
      'Fields removed from this diff by the reader’s role. Named so a screen can say the ' +
      'record is partly hidden rather than appear to show all of it.',
  })
  withheldFields!: string[];

  @ApiProperty({
    example: true,
    description:
      'Whether the values could be read at all. False when the entity type has no ' +
      'registered mask, or the reader holds nothing on the module it belongs to - the ' +
      'event is still shown, its contents are not.',
  })
  valuesVisible!: boolean;

  @ApiPropertyOptional({
    example: 'no_permission',
    enum: ['no_permission', 'unknown_entity'],
    description: 'Why the values are withheld entirely, when they are.',
  })
  withheldReason?: 'no_permission' | 'unknown_entity' | null;
}
