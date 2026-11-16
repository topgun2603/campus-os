import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { EVENT_KINDS } from './events';
import { NOTIFY_LANGUAGES } from './templates';

const FLAVOURS = ['parent', 'student', 'teacher'] as const;
const LANGUAGES = NOTIFY_LANGUAGES;

export class RegisterDevice {
  @ApiProperty({
    description:
      'Chosen by the app once per install. One phone is one row however often FCM rotates ' +
      'its token, and a second person signing in on the same phone takes the row over.',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  installationId!: string;

  @ApiProperty({ description: 'The FCM registration token.' })
  @IsString()
  @MinLength(1)
  @MaxLength(4096)
  token!: string;

  @ApiProperty({ enum: ['android'], description: 'Android only until the iOS app exists.' })
  @IsIn(['android'])
  platform!: 'android';

  @ApiPropertyOptional({ enum: FLAVOURS })
  @IsOptional()
  @IsIn(FLAVOURS)
  appFlavour?: (typeof FLAVOURS)[number];

  @ApiPropertyOptional({
    enum: LANGUAGES,
    description: 'The language the app is showing, so WhatsApp and SMS speak it too.',
  })
  @IsOptional()
  @IsIn(LANGUAGES)
  locale?: (typeof LANGUAGES)[number];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(32)
  appVersion?: string;
}

export class EventPreference {
  @ApiProperty({ enum: EVENT_KINDS })
  @IsIn(EVENT_KINDS)
  kind!: (typeof EVENT_KINDS)[number];

  @ApiProperty() @IsBoolean() push!: boolean;
  @ApiProperty({ description: 'Needs a mobile number on the account.' })
  @IsBoolean()
  whatsapp!: boolean;
  @ApiProperty({ description: 'Needs a mobile number on the account.' })
  @IsBoolean()
  sms!: boolean;
}

export class NotificationPreferences {
  @ApiProperty({
    description:
      'Hold pushes outside the school day (7:00 to 20:00 by default) until morning. On unless ' +
      'the person turns it off. A child marked absent, a payment received and a pupil login ' +
      'are never held.',
  })
  quietHours!: boolean;

  @ApiProperty({ description: 'False when the account has no mobile number, so WhatsApp and SMS cannot be chosen.' })
  hasPhone!: boolean;

  @ApiProperty({ type: [EventPreference], description: 'One per event, defaults filled in.' })
  events!: EventPreference[];
}

export class SetNotificationPreferences {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  quietHours?: boolean;

  @ApiPropertyOptional({ type: [EventPreference], description: 'Only the events being changed.' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(16)
  @ValidateNested({ each: true })
  @Type(() => EventPreference)
  events?: EventPreference[];
}

export class WhatsAppTemplateView {
  @ApiProperty({ example: 'notify_homework' }) key!: string;
  @ApiProperty({ enum: LANGUAGES }) language!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ example: 'Hello {{1}}, new homework has been set on the {{2}} app.' }) body!: string;
  @ApiProperty({ type: [String] }) variables!: string[];
  @ApiProperty({ enum: ['utility', 'authentication', 'marketing'] }) category!: string;
  @ApiProperty({ nullable: true, type: String }) bspTemplateName!: string | null;
  @ApiProperty({ nullable: true, type: String }) dltTemplateId!: string | null;
  @ApiProperty({ enum: ['draft', 'submitted', 'approved', 'rejected'] }) status!: string;
  @ApiProperty({ description: 'Approved and named: the only state a message is sent from.' })
  usable!: boolean;
}

export class SetWhatsAppTemplate {
  @ApiPropertyOptional({ nullable: true, description: 'What the provider calls the approved template.' })
  @IsOptional()
  @IsString()
  @MaxLength(512)
  bspTemplateName?: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'The DLT-style template id recorded against the wording.' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  dltTemplateId?: string | null;

  @ApiProperty({ enum: ['draft', 'submitted', 'approved', 'rejected'] })
  @IsIn(['draft', 'submitted', 'approved', 'rejected'])
  status!: 'draft' | 'submitted' | 'approved' | 'rejected';
}
