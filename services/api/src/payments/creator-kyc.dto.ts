import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsEmail,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export const CREATOR_KYC_STATES = ['draft', 'submitted', 'active', 'needs_info', 'rejected', 'suspended'] as const;
export type CreatorKycState = (typeof CREATOR_KYC_STATES)[number];

export const CREATOR_KYC_DECISIONS = ['approve', 'ask_for_info', 'reject', 'suspend'] as const;
export type CreatorKycDecisionKind = (typeof CREATOR_KYC_DECISIONS)[number];

export class CreatorKycAddress {
  @ApiProperty({ example: '12, 4th Cross, Jayanagar' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  street!: string;

  @ApiProperty({ example: 'Bengaluru' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  city!: string;

  @ApiProperty({ example: '560041' })
  @Matches(/^[1-9][0-9]{5}$/, { message: 'postalCode is a six-digit PIN code.' })
  postalCode!: string;
}

/**
 * What a creator submits. Screens show only the PAN's last four, the account's
 * last four and the IFSC. The whole details are kept sealed (0275), never
 * plain and never logged, and sent to Route.
 */
export class SubmitCreatorKyc {
  @ApiProperty({ example: 'Meera Krishnan', description: 'The name on the PAN and the bank account.' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  legalName!: string;

  @ApiProperty({ example: 'ABCPK1234F', description: 'Kept sealed and sent to Route; screens show XXXXXX1234F.' })
  @IsString()
  @Matches(/^[A-Za-z]{5}[0-9]{4}[A-Za-z]$/, { message: 'pan is ten characters: five letters, four digits, a letter.' })
  pan!: string;

  @ApiProperty({ example: '50100123456789', description: 'Kept sealed and sent to Route; screens show the last four digits.' })
  @Matches(/^[0-9]{9,18}$/, { message: 'accountNumber is 9 to 18 digits.' })
  accountNumber!: string;

  @ApiProperty({ example: 'HDFC0001234' })
  @IsString()
  @Matches(/^[A-Za-z]{4}0[A-Za-z0-9]{6}$/, { message: 'ifsc is eleven characters, the fifth a zero.' })
  ifsc!: string;

  @ApiProperty({ example: 'meera@example.com', description: 'Route writes to the creator here. Kept sealed.' })
  @IsEmail()
  @MaxLength(200)
  email!: string;

  @ApiProperty({ type: CreatorKycAddress, description: 'Route’s registered address for the account. Kept sealed.' })
  @ValidateNested()
  @Type(() => CreatorKycAddress)
  address!: CreatorKycAddress;
}

/** A creator's whole details, for a platform reviewer; every reading is audited. */
export class CreatorKycDetails {
  @ApiProperty({ description: 'The submission these details are.' })
  revision!: number;

  @ApiProperty()
  legalName!: string;

  @ApiProperty({ example: 'ABCPK1234F' })
  pan!: string;

  @ApiProperty({ example: '50100123456789' })
  accountNumber!: string;

  @ApiProperty({ example: 'HDFC0001234' })
  ifsc!: string;

  @ApiProperty()
  email!: string;

  @ApiProperty({ type: CreatorKycAddress })
  address!: CreatorKycAddress;
}

export class CreatorKyc {
  @ApiProperty({ enum: CREATOR_KYC_STATES })
  state!: CreatorKycState;

  @ApiProperty({ description: 'Whether this creator may sell now: their KYC is active.' })
  canSell!: boolean;

  @ApiProperty({ description: 'Bumped by each submission. A platform decision names the one it read.' })
  revision!: number;

  @ApiProperty({ nullable: true, type: String })
  legalName!: string | null;

  @ApiProperty({ nullable: true, type: String, example: 'XXXXXX234F' })
  panMasked!: string | null;

  @ApiProperty({ nullable: true, type: String, example: 'HDFC0001234' })
  bankIfsc!: string | null;

  @ApiProperty({ nullable: true, type: String, example: '6789' })
  bankAccountLast4!: string | null;

  @ApiProperty({ nullable: true, type: String, example: 'acc_Hn3lK8fZ2q1aBc' })
  routeAccountId!: string | null;

  @ApiProperty({ nullable: true, type: String, description: 'Route’s own word for the account, e.g. activated.' })
  routeStatus!: string | null;

  @ApiProperty({
    nullable: true,
    type: String,
    description: 'What Route said the last time it refused or did not answer. Submitting again retries.',
  })
  routeError!: string | null;

  @ApiProperty({ description: 'Whether every Route step is done: account, stakeholder, product, settlement account.' })
  routeSetUp!: boolean;

  @ApiProperty({ nullable: true, type: String, description: 'Why it needs information, was rejected or suspended.' })
  reason!: string | null;

  @ApiProperty({ nullable: true, type: String, format: 'date-time' })
  submittedAt!: string | null;

  @ApiProperty({ nullable: true, type: String, format: 'date-time' })
  activatedAt!: string | null;

  @ApiProperty({ nullable: true, type: String, format: 'date-time' })
  stateChangedAt!: string | null;
}

export class CreatorKycReview {
  @ApiProperty({ format: 'uuid', description: 'The queue entry.' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  creatorTenantId!: string;

  @ApiProperty()
  displayName!: string;

  @ApiProperty({ nullable: true, type: String })
  legalName!: string | null;

  @ApiProperty({ nullable: true, type: String, example: '29' })
  stateCode!: string | null;

  @ApiProperty({ enum: CREATOR_KYC_STATES })
  state!: CreatorKycState;

  @ApiProperty()
  revision!: number;

  @ApiProperty({ nullable: true, type: String, example: 'XXXXXX234F' })
  panMasked!: string | null;

  @ApiProperty({ nullable: true, type: String })
  bankIfsc!: string | null;

  @ApiProperty({ nullable: true, type: String })
  bankAccountLast4!: string | null;

  @ApiProperty({ nullable: true, type: String })
  routeAccountId!: string | null;

  @ApiProperty({ nullable: true, type: String })
  routeStatus!: string | null;

  @ApiProperty({ nullable: true, type: String })
  routeError!: string | null;

  @ApiProperty({ nullable: true, type: String })
  reason!: string | null;

  @ApiProperty({ nullable: true, type: String, format: 'date-time' })
  submittedAt!: string | null;

  @ApiProperty({ nullable: true, type: String, format: 'date-time' })
  stateChangedAt!: string | null;
}

export class CreatorKycQueueQuery {
  @ApiPropertyOptional({ enum: CREATOR_KYC_STATES, description: 'Defaults to submitted: the work waiting.' })
  @IsOptional()
  @IsIn(CREATOR_KYC_STATES)
  state?: CreatorKycState;
}

export class CreatorKycDecision {
  @ApiProperty({ enum: CREATOR_KYC_DECISIONS })
  @IsIn(CREATOR_KYC_DECISIONS)
  decision!: CreatorKycDecisionKind;

  @ApiPropertyOptional({
    description:
      'The revision the operator read. Required to approve, ask for information or reject, so a decision ' +
      'is about the submission that was looked at; a newer one is refused as stale.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  revision?: number;

  @ApiPropertyOptional({ description: 'Required to ask for information, reject or suspend. The creator reads it.' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;
}
