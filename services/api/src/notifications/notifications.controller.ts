import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Put,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { currentContext } from '../database/tenant-context';
import { NotificationsService } from './notifications.service';
import {
  NotificationPreferences,
  RegisterDevice,
  SetNotificationPreferences,
  SetWhatsAppTemplate,
  WhatsAppTemplateView,
} from './notifications.dto';

function caller(request: Request): { tenantId: string; userId: string } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const tenant = currentContext();
  if (!claims || !tenant) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: tenant.tenantId, userId: claims.sub };
}

/**
 * A person's own phone and their own choices about what it tells them.
 *
 * No @RequirePermission, for the reason /v1/me has none: this is about the
 * caller and nobody else - every route reads the user from the verified token,
 * never from the path or the body - and a person with no modules at all still
 * has a phone and an opinion about it.
 */
@ApiTags('notifications')
@Controller({ path: 'me', version: '1' })
export class MyNotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Put('devices')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'registerMyDevice',
    summary: 'Register this phone for push',
    description:
      'Called after sign-in and whenever FCM rotates the token. Keyed by the install, so ' +
      'repeating it is safe and a second person on the same phone takes the row over.',
  })
  @ApiNoContentResponse()
  async register(@Body() body: RegisterDevice, @Req() request: Request): Promise<void> {
    const { tenantId, userId } = caller(request);
    await this.notifications.registerDevice(tenantId, userId, body);
  }

  @Delete('devices/:installationId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'removeMyDevice',
    summary: 'Stop push to this phone (sign-out)',
    description: 'Idempotent, and only ever the caller’s own phone.',
  })
  @ApiNoContentResponse()
  async remove(
    @Param('installationId') installationId: string,
    @Req() request: Request,
  ): Promise<void> {
    const { tenantId, userId } = caller(request);
    await this.notifications.removeDevice(tenantId, userId, installationId);
  }

  @Get('notification-preferences')
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getMyNotificationPreferences',
    summary: 'Which events reach me by push, WhatsApp and SMS',
    description: 'Defaults filled in: push on, WhatsApp and SMS off, quiet hours on.',
  })
  @ApiOkResponse({ type: NotificationPreferences })
  preferences(@Req() request: Request): Promise<NotificationPreferences> {
    const { tenantId, userId } = caller(request);
    return this.notifications.preferences(tenantId, userId);
  }

  @Put('notification-preferences')
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'setMyNotificationPreferences',
    summary: 'Change which events reach me, and how',
    description:
      'Only the events named are changed. Every change is written to the audit trail. ' +
      'WhatsApp and SMS need a mobile number on the account.',
  })
  @ApiOkResponse({ type: NotificationPreferences })
  @ApiUnprocessableEntityResponse({
    description: 'WhatsApp or SMS chosen on an account with no number.',
  })
  setPreferences(
    @Body() body: SetNotificationPreferences,
    @Req() request: Request,
  ): Promise<NotificationPreferences> {
    const { tenantId, userId } = caller(request);
    return this.notifications.setPreferences(tenantId, userId, body);
  }
}

/**
 * The school's WhatsApp Business templates: the wording, and the provider name
 * and DLT-style id the approvals produced. Gated on `roles_audit`, as the SMS
 * sender and templates are, and for the same reason (sms.controller.ts).
 */
@ApiTags('notifications')
@Controller({ path: 'notifications/whatsapp-templates', version: '1' })
export class WhatsAppTemplatesController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @RequirePermission({ module: 'roles_audit', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listWhatsAppTemplates',
    summary: 'Every WhatsApp template the product sends, and where its approval stands',
    description:
      'Two languages per event. A template is sent only once it is approved and named by ' +
      'the provider; until then a message that would use it is skipped with that reason.',
  })
  @ApiOkResponse({ type: [WhatsAppTemplateView] })
  list(@Req() request: Request): Promise<WhatsAppTemplateView[]> {
    return this.notifications.templates(caller(request).tenantId);
  }

  @Put(':key/:language')
  @RequirePermission({ module: 'roles_audit', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'setWhatsAppTemplate',
    summary: 'Record the provider’s name, the DLT-style id and the approval state',
  })
  @ApiOkResponse({ type: WhatsAppTemplateView })
  @ApiUnprocessableEntityResponse({
    description: 'Approved without the name the provider approved it under.',
  })
  set(
    @Param('key') key: string,
    @Param('language') language: string,
    @Body() body: SetWhatsAppTemplate,
    @Req() request: Request,
  ): Promise<WhatsAppTemplateView> {
    const { tenantId, userId } = caller(request);
    return this.notifications.setTemplate(tenantId, userId, key, language, body);
  }
}
