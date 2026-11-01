import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Matches,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { Type } from 'class-transformer';

/**
 * The tiers a school may choose (ADR 0016, ADR 0017). Exactly these: a choice
 * outside the list is refused by validation (400) and by the database's own
 * CHECK (0119) behind it.
 */
export const CLAUDE_TIERS = ['haiku', 'sonnet', 'opus', 'auto'] as const;
export type ClaudeTier = (typeof CLAUDE_TIERS)[number];

/**
 * The model each fixed tier names. Exact Anthropic model ids, the same table
 * as services/ai/ai_gateway/tiers.py, which is what actually calls them;
 * claude-addon-api.test.mjs reads that file and fails if the two disagree.
 * `auto` names no one model: the gateway picks per task (tiers.py).
 */
export const TIER_MODELS: Record<Exclude<ClaudeTier, 'auto'>, string> = {
  haiku: 'claude-haiku-5-5',
  sonnet: 'claude-sonnet-5-5',
  opus: 'claude-opus-5-5',
};

/** No tier chosen is Sonnet (ADR 0016). */
export const DEFAULT_TIER: ClaudeTier = 'sonnet';

/** More than any school will spend on drafting and reading in a month; a typo of a zero is refused. */
export const MAX_MONTHLY_CAP_USD = 100_000;

export class TierOption {
  @ApiProperty({ enum: CLAUDE_TIERS })
  key!: ClaudeTier;

  @ApiProperty({
    nullable: true,
    type: String,
    example: 'claude-sonnet-5-5',
    description: 'The model this tier calls; null for auto, which picks per task.',
  })
  model!: string | null;

  @ApiProperty({ example: 'Sonnet for everything.' })
  description!: string;
}

export class AddonSwitch {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  enabled!: boolean;

  @ApiProperty({ format: 'date-time' })
  effectiveFrom!: string;

  @ApiProperty()
  reason!: string;

  @ApiProperty({ example: 'Gowtham (platform)' })
  switchedBy!: string;

  @ApiProperty({ description: 'True once its moment has passed.' })
  inForce!: boolean;
}

export class ScheduledSwitch {
  @ApiProperty()
  enabled!: boolean;

  @ApiProperty({ format: 'date-time' })
  effectiveFrom!: string;
}

/** A school's add-on, as the school and the platform both see it. */
export class ClaudeAddon {
  @ApiProperty({ format: 'uuid' })
  schoolId!: string;

  @ApiProperty({ description: 'Switched on by the platform, now. No switch is off: not bought.' })
  enabled!: boolean;

  @ApiProperty({
    nullable: true,
    type: String,
    format: 'date-time',
    description: 'When the switch in force took effect; null when it was never switched.',
  })
  since!: string | null;

  @ApiProperty({ type: ScheduledSwitch, nullable: true, description: 'The next switch, when one is scheduled.' })
  scheduled!: ScheduledSwitch | null;

  @ApiProperty({ enum: CLAUDE_TIERS, description: 'The school’s choice; Sonnet until it makes one.' })
  tier!: ClaudeTier;

  @ApiProperty({ description: 'False until the school has chosen a tier itself.' })
  tierChosen!: boolean;

  @ApiProperty({ nullable: true, type: String, description: 'The model the tier calls; null for auto.' })
  model!: string | null;

  @ApiProperty({ nullable: true, type: Number, description: 'At most this many US dollars a calendar month. Null is no cap.' })
  monthlyCapUsd!: number | null;

  @ApiProperty({
    description:
      'What the school’s proposals have cost this calendar month (Asia/Kolkata), at list price, in US dollars - ' +
      'the sum of ai_proposal.cost_usd.',
  })
  spentThisMonthUsd!: number;

  @ApiProperty({ format: 'date-time', description: 'The start of the month being summed.' })
  monthStartsAt!: string;

  @ApiProperty({ description: 'The cap is reached: the gateway refuses paid work (addon_cap_reached) until next month or a higher cap.' })
  capReached!: boolean;

  @ApiProperty({ type: [AddonSwitch], description: 'Every switch, newest first.' })
  switches!: AddonSwitch[];

  @ApiProperty({ type: [TierOption] })
  tiers!: TierOption[];
}

/**
 * What the school may change: the tier and the cap. There is deliberately no
 * `enabled` here - the request is refused (400) if it carries one, because
 * switching the add-on on is the platform's billing act.
 */
export class ChooseClaudeAddon {
  @ApiProperty({ enum: CLAUDE_TIERS, description: 'haiku, sonnet, opus or auto. Nothing else.' })
  @IsIn(CLAUDE_TIERS, { message: `tier is one of ${CLAUDE_TIERS.join(', ')}.` })
  tier!: ClaudeTier;

  @ApiPropertyOptional({
    nullable: true,
    type: Number,
    minimum: 0.01,
    maximum: MAX_MONTHLY_CAP_USD,
    example: 50,
    description: 'At most this many US dollars a calendar month, to the cent. Null or absent is no cap.',
  })
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false, maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(MAX_MONTHLY_CAP_USD)
  monthlyCapUsd?: number | null;
}

/** The platform switching a school's add-on on or off. */
export class SwitchClaudeAddon {
  @ApiProperty({ description: 'On or off.' })
  @IsBoolean()
  enabled!: boolean;

  @ApiPropertyOptional({
    format: 'date-time',
    description: 'From when. Absent is now; a future moment schedules it; the past is refused.',
  })
  @IsOptional()
  @IsISO8601({ strict: true })
  effectiveFrom?: string;

  @ApiProperty({ minLength: 1, maxLength: 500, example: 'Signed the add-on order form for the 2026-27 year.' })
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  reason!: string;
}

// ------------------------------------------------------- usage, for the platform

/** How far back the usage page looks. Days, ending today (India time). */
export const USAGE_WINDOWS = [7, 30, 90] as const;

/** The longest custom span, in days: a year, and a leap day. */
export const MAX_USAGE_DAYS = 366;

export class ClaudeUsageQuery {
  @ApiPropertyOptional({ enum: USAGE_WINDOWS, default: 30, description: 'Ignored when from and to are given.' })
  @IsOptional()
  @Type(() => Number)
  @IsIn(USAGE_WINDOWS)
  days?: (typeof USAGE_WINDOWS)[number];

  @ApiPropertyOptional({ format: 'date', description: 'A custom span: the first day, India time. Needs to.' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from?: string;

  @ApiPropertyOptional({ format: 'date', description: 'A custom span: the last day, inclusive. Needs from.' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  to?: string;
}

export class UsageTotals {
  @ApiProperty() proposals!: number;
  @ApiProperty() accepted!: number;
  @ApiProperty() rejected!: number;
  @ApiProperty({ description: 'Still waiting on a person.' }) pending!: number;
  @ApiProperty() inputTokens!: number;
  @ApiProperty() outputTokens!: number;
  @ApiProperty({ description: 'At list price, in US dollars.' }) costUsd!: number;
  @ApiProperty({ description: 'The same number of days just before this window.' }) previousProposals!: number;
  @ApiProperty() previousCostUsd!: number;
  @ApiProperty({ description: 'Schools with the add-on switched on now.' }) schoolsOn!: number;
  @ApiProperty({ description: 'Schools that filed at least one proposal in the window.' }) schoolsUsing!: number;
}

export class UsageDay {
  @ApiProperty({ format: 'date' }) day!: string;
  @ApiProperty() proposals!: number;
  @ApiProperty() accepted!: number;
  @ApiProperty() rejected!: number;
  @ApiProperty() costUsd!: number;
  @ApiProperty() inputTokens!: number;
  @ApiProperty() outputTokens!: number;
}

export class UsageSlice {
  @ApiProperty({ description: 'The kind of work (ocr, paper, notes...) or the model.' }) key!: string;
  @ApiProperty() proposals!: number;
  @ApiProperty() accepted!: number;
  @ApiProperty() rejected!: number;
  @ApiProperty() inputTokens!: number;
  @ApiProperty() outputTokens!: number;
  @ApiProperty() costUsd!: number;
}

export class UsageSchool {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() slug!: string;
  @ApiProperty() enabled!: boolean;
  @ApiProperty({ enum: CLAUDE_TIERS }) tier!: ClaudeTier;
  @ApiProperty({ nullable: true, type: Number }) monthlyCapUsd!: number | null;
  @ApiProperty() spentThisMonthUsd!: number;
  @ApiProperty() capReached!: boolean;
  @ApiProperty() proposals!: number;
  @ApiProperty() accepted!: number;
  @ApiProperty() rejected!: number;
  @ApiProperty() costUsd!: number;
  @ApiProperty({ nullable: true, type: String, format: 'date-time' }) lastUsedAt!: string | null;
}

export class ClaudeUsage {
  @ApiProperty() days!: number;
  @ApiProperty({ format: 'date' }) from!: string;
  @ApiProperty({ format: 'date' }) to!: string;
  @ApiProperty({ type: UsageTotals }) totals!: UsageTotals;
  @ApiProperty({ type: [UsageDay], description: 'Every day in the window, zeros included.' }) daily!: UsageDay[];
  @ApiProperty({ type: [UsageSlice] }) byKind!: UsageSlice[];
  @ApiProperty({ type: [UsageSlice] }) byModel!: UsageSlice[];
  @ApiProperty({ type: [UsageSchool] }) schools!: UsageSchool[];
}
