import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import { SettingsService } from './settings.service';
import { CreateLookupList, LookupList, LookupListPage, ReplaceOptions } from './settings.dto';

/**
 * Settings: the lists a school picks from.
 *
 * Reading is open to anybody who may read student records, because every form
 * in the console needs the lists to render its dropdowns and a form that cannot
 * load its own options is a form nobody can fill in. Writing requires the
 * roles and audit module - changing what the whole school may choose from is
 * administration, not data entry.
 */
@ApiTags('settings')
@Controller({ path: 'settings/lists', version: '1' })
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get()
  @RequirePermission({ module: 'student_records', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listLookupLists',
    summary: 'Every list this school picks from',
    description:
      'Retired options are left out unless asked for: a form offers what the school still ' +
      'uses, while a record already holding a retired value keeps it. The settings screen ' +
      'asks with includeRetired so it can show what was turned off.',
  })
  @ApiOkResponse({ type: LookupListPage })
  async lists(
    @Query('includeRetired') includeRetired: string | undefined,
    @Req() request: Request,
  ): Promise<LookupListPage> {
    const tenantId = this.tenant();
    return { items: await this.settings.lists(tenantId, includeRetired === 'true') };
  }

  @Get(':key')
  @RequirePermission({ module: 'student_records', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getLookupList',
    summary: 'One list, by the key a screen knows it by',
  })
  @ApiOkResponse({ type: LookupList })
  @ApiNotFoundResponse({ description: 'This school has no list with that key.' })
  get(@Param('key') key: string): Promise<LookupList> {
    return this.settings.byKey(this.tenant(), key);
  }

  @Post()
  @RequirePermission({ module: 'roles_audit', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'createLookupList',
    summary: 'Add a list of the school’s own',
    description: 'For lists the product never thought of. Ours arrive as defaults and are marked system.',
  })
  @ApiCreatedResponse({ type: LookupList })
  @ApiConflictResponse({ description: 'A list with that key already exists.' })
  create(@Body() body: CreateLookupList): Promise<LookupList> {
    return this.settings.createList(this.tenant(), body);
  }

  @Put(':key/options')
  @RequirePermission({ module: 'roles_audit', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'replaceLookupOptions',
    summary: 'Save a list',
    description:
      'The whole list in one request, because the screen edits it as one thing. An option ' +
      'left out is retired rather than deleted: records hold these values, and deleting one ' +
      'would make it render as nothing on every record that had it.',
  })
  @ApiOkResponse({ type: LookupList })
  replace(@Param('key') key: string, @Body() body: ReplaceOptions): Promise<LookupList> {
    return this.settings.replaceOptions(this.tenant(), key, body.options);
  }

  @Delete(':key/options/:id')
  @RequirePermission({ module: 'roles_audit', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'deleteLookupOption',
    summary: 'Remove one option for good',
    description:
      'Irreversible, and not the usual way to take an option out of a dropdown — retiring ' +
      'does that and keeps every record readable. This is for a row typed by mistake. ' +
      'Records point at options by value rather than by id, so nothing here can tell you ' +
      'whether the value is in use; a record that holds it will simply show the raw value ' +
      'afterwards. What was removed is written to the audit trail, because that becomes the ' +
      'only remaining explanation of it.',
  })
  @ApiOkResponse({ type: LookupList })
  @ApiNotFoundResponse({ description: 'No such list, or no such option in it.' })
  deleteOption(@Param('key') key: string, @Param('id') id: string): Promise<LookupList> {
    return this.settings.deleteOption(this.tenant(), key, id);
  }

  @Delete(':key')
  @RequirePermission({ module: 'roles_audit', level: 'W' })
  @HttpCode(204)
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'deleteLookupList',
    summary: 'Remove a list the school added',
    description: 'A system list is refused — a screen asks for it by key. Retire its options instead.',
  })
  @ApiNoContentResponse()
  @ApiConflictResponse({ description: 'System lists cannot be deleted.' })
  async remove(@Param('key') key: string): Promise<void> {
    await this.settings.deleteList(this.tenant(), key);
  }

  private tenant(): string {
    const context = currentContext();
    if (!context) throw new UnauthorizedException('Sign-in required.');
    return context.tenantId;
  }
}
