import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';

/** A host name as a browser sends it: lowercase labels, no scheme, port or path. */
export const HOST_RE = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const HEX_RE = /^#[0-9A-Fa-f]{6}$/;
const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export const BRAND_STATES = ['active', 'paused'] as const;

/** The four colours a brand chooses; the site mixes every other shade from them. */
export class BrandColours {
  @ApiProperty({ example: '#1F6FEB', description: 'Buttons, links, the selected state.' })
  @Matches(HEX_RE)
  primary!: string;

  @ApiProperty({ example: '#123E7A', description: 'The hero and the footer: a darker shade of primary.' })
  @Matches(HEX_RE)
  deep!: string;

  @ApiProperty({ example: '#FFB020', description: 'The call to action (Enrol, Buy). Text on it is chosen for contrast.' })
  @Matches(HEX_RE)
  cta!: string;

  @ApiProperty({ example: '#0F172A', description: 'Body text. Must read on white at 4.5:1 or better.' })
  @Matches(HEX_RE)
  ink!: string;
}

/** The query a branded page adds to a catalogue read: the host it was asked on. */
export class BrandScopeQuery {
  @ApiPropertyOptional({
    description:
      'The host the LMS site was asked on (S4-PUB-24). A verified, active brand on it limits the read to the ' +
      "brand's own courses unless it shows the marketplace. Any other host, or none, is the marketplace itself.",
    example: 'learn.coaching.example',
  })
  @IsOptional()
  @IsString()
  @MaxLength(253)
  brand?: string;
}

export class BrandHostQuery {
  @ApiProperty({ example: 'learn.coaching.example' })
  @IsString()
  @MaxLength(253)
  host!: string;
}

/** What the public site needs to dress a page in a brand: nothing private. */
export class PublicBrand {
  @ApiProperty() name!: string;
  @ApiPropertyOptional({ nullable: true, type: String }) logoUrl!: string | null;
  @ApiProperty({ type: BrandColours }) colours!: BrandColours;
  @ApiProperty({ description: 'Text colour on the call to action, chosen for contrast: #000000 or #FFFFFF.' })
  ctaInk!: string;
  @ApiProperty({ description: 'Text colour on primary and deep: #000000 or #FFFFFF.' })
  primaryInk!: string;
  @ApiProperty() showMarketplace!: boolean;
  @ApiProperty({ description: "The customer's seller page on the site." }) sellerSlug!: string;
}

export class BrandSeller {
  @ApiProperty({ format: 'uuid' }) tenantId!: string;
  @ApiProperty() name!: string;
  @ApiProperty() slug!: string;
}

export class BrandVerification {
  @ApiPropertyOptional({ nullable: true, type: String, example: '_ai-school.learn.coaching.example' })
  recordName!: string | null;
  @ApiProperty({ example: 'ai-school-verify=3f9c...' }) recordValue!: string;
}

export class Brand {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
  @ApiPropertyOptional({ nullable: true, type: String }) logoUrl!: string | null;
  @ApiProperty({ type: BrandColours }) colours!: BrandColours;
  @ApiPropertyOptional({ nullable: true, type: String }) domain!: string | null;
  @ApiProperty({
    description: 'The TXT record that proves the customer controls the domain: its name and value.',
  })
  verification!: BrandVerification;
  @ApiPropertyOptional({ nullable: true, type: String, format: 'date-time' }) domainVerifiedAt!: string | null;
  @ApiProperty() showMarketplace!: boolean;
  @ApiProperty({ enum: BRAND_STATES }) state!: (typeof BRAND_STATES)[number];
  @ApiProperty({ description: 'The customer, as the marketplace names them.' }) seller!: BrandSeller;
  @ApiProperty({ description: 'Whether the site serves this brand right now: active, with a verified domain.' })
  live!: boolean;
  @ApiProperty({ format: 'date-time' }) updatedAt!: string;
}

export class BrandList {
  @ApiProperty({ type: [Brand] }) items!: Brand[];
}

export class CreateBrand {
  @ApiProperty({ description: "The customer: a seller's slug on the marketplace.", example: 'bright-coaching' })
  @IsString()
  @Matches(SLUG_RE)
  @MaxLength(90)
  sellerSlug!: string;

  @ApiProperty({ minLength: 1, maxLength: 80 })
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name!: string;

  @ApiPropertyOptional({ nullable: true, type: String, description: 'An https image address.' })
  @IsOptional()
  @IsString()
  @Matches(/^https:\/\/\S{1,500}$/)
  logoUrl?: string | null;

  @ApiProperty({ type: BrandColours })
  @ValidateNested()
  @Type(() => BrandColours)
  colours!: BrandColours;

  @ApiPropertyOptional({ nullable: true, type: String, example: 'learn.coaching.example' })
  @IsOptional()
  @IsString()
  @MaxLength(253)
  domain?: string | null;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  showMarketplace?: boolean;
}

export class UpdateBrand {
  @ApiPropertyOptional({ minLength: 1, maxLength: 80 })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name?: string;

  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @IsString()
  @Matches(/^https:\/\/\S{1,500}$/)
  logoUrl?: string | null;

  @ApiPropertyOptional({ type: BrandColours })
  @IsOptional()
  @ValidateNested()
  @Type(() => BrandColours)
  colours?: BrandColours;

  @ApiPropertyOptional({ nullable: true, type: String, description: 'Changing it clears the proof.' })
  @IsOptional()
  @IsString()
  @MaxLength(253)
  domain?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  showMarketplace?: boolean;

  @ApiPropertyOptional({ enum: BRAND_STATES })
  @IsOptional()
  @IsIn(BRAND_STATES)
  state?: (typeof BRAND_STATES)[number];
}
