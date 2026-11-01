import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { RequirePermission } from '../authz/permission.decorator';
import { PlatformPermissionGuard, RequirePlatformPermission } from '../platform/platform-permission';
import { ChooseClaudeAddon, ClaudeAddon, ClaudeUsage, ClaudeUsageQuery, MAX_USAGE_DAYS, SwitchClaudeAddon } from './ai-addon.dto';
import { AiAddonService, usageWindow } from './ai-addon.service';

/**
 * The school's half of the Claude add-on (S4-API-03): which model, and how
 * much a month at most. Behind the school's own claude_addon cell - R reads,
 * A chooses - and behind the gate, which keeps the module closed (403,
 * code addon_disabled) until the platform has switched the add-on on.
 */
@ApiTags('ai')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'ai/addon', version: '1' })
export class SchoolAiAddonController {
  constructor(private readonly addon: AiAddonService) {}

  @Get()
  @RequirePermission({ module: 'claude_addon', level: 'R' })
  @ApiOperation({
    operationId: 'getClaudeAddon',
    summary: 'The school’s Claude add-on: on or off, the model, the cap and this month’s spend',
  })
  @ApiOkResponse({ type: ClaudeAddon })
  @ApiForbiddenResponse({ description: 'No claude_addon R, or the add-on is not switched on (code addon_disabled).' })
  get(): Promise<ClaudeAddon> {
    return this.addon.mine();
  }

  @Put()
  @RequirePermission({ module: 'claude_addon', level: 'A' })
  @ApiOperation({
    operationId: 'chooseClaudeAddon',
    summary: 'Choose the model (haiku, sonnet, opus or auto) and an optional monthly cap',
    description:
      'Audited. There is no field that switches the add-on on: that is the platform’s billing act, and a ' +
      'request that sends one is refused (400). The cap is in US dollars, the unit proposals record their ' +
      'cost in; once a calendar month’s spend reaches it, the gateway refuses paid work (addon_cap_reached).',
  })
  @ApiOkResponse({ type: ClaudeAddon })
  @ApiBadRequestResponse({ description: 'A tier outside haiku, sonnet, opus and auto; a bad cap; an unknown field.' })
  @ApiForbiddenResponse({ description: 'No claude_addon A, or the add-on is not switched on (code addon_disabled).' })
  @ApiConflictResponse({ description: 'Switched off between the check and the write (code addon_disabled).' })
  choose(@Body() body: ChooseClaudeAddon): Promise<ClaudeAddon> {
    return this.addon.choose(body);
  }
}

/**
 * The platform's half: switching a school's add-on on or off from a moment.
 * Behind platform_ai_addon in the platform tenant - R reads, A switches -
 * never the operator role's name. A school, whatever cells it authors for
 * itself, is refused by the guard.
 */
@ApiTags('platform')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform/tenants', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class PlatformAiAddonController {
  constructor(private readonly addon: AiAddonService) {}

  @Get(':id/claude-addon')
  @RequirePlatformPermission({ module: 'platform_ai_addon', level: 'R' })
  @ApiOperation({ operationId: 'getSchoolClaudeAddon', summary: 'A school’s Claude add-on, its switches and this month’s spend' })
  @ApiOkResponse({ type: ClaudeAddon })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_ai_addon.' })
  @ApiNotFoundResponse({ description: 'No such school.' })
  get(@Param('id', ParseUUIDPipe) id: string): Promise<ClaudeAddon> {
    return this.addon.forSchool(id);
  }

  @Post(':id/claude-addon')
  @HttpCode(HttpStatus.CREATED)
  @RequirePlatformPermission({ module: 'platform_ai_addon', level: 'A' })
  @ApiOperation({
    operationId: 'switchSchoolClaudeAddon',
    summary: 'Switch a school’s Claude add-on on or off, from now or from a date',
    description:
      'A billing act. Insert-only: correcting one is a later switch. Audited in the school’s trail under ' +
      'the operator’s name. Off takes effect at its moment, mid-month or not: the gateway refuses from then on.',
  })
  @ApiCreatedResponse({ type: ClaudeAddon })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding A on platform_ai_addon.' })
  @ApiNotFoundResponse({ description: 'No such school.' })
  @ApiConflictResponse({
    description: 'Already on (or off) at that moment (code addon_unchanged), or the moment is taken.',
  })
  @ApiUnprocessableEntityResponse({ description: 'A moment in the past or more than a year ahead.' })
  switch(@Param('id', ParseUUIDPipe) id: string, @Body() body: SwitchClaudeAddon): Promise<ClaudeAddon> {
    return this.addon.switchFor(id, body);
  }
}

/**
 * How much Claude the schools use (owner, 2026-11-01): proposals, tokens and
 * list-price cost per day, per kind of work, per model and per school, for
 * the platform's usage page. Read on platform_ai_addon R, like the switch.
 */
@ApiTags('platform')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform/claude-addon', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class PlatformAiUsageController {
  constructor(private readonly addon: AiAddonService) {}

  @Get('usage')
  @RequirePlatformPermission({ module: 'platform_ai_addon', level: 'R' })
  @ApiOperation({
    operationId: 'getClaudeUsage',
    summary: 'Claude usage across the schools: totals, a daily series, by kind, by model and by school',
    description:
      'The last 7, 30 or 90 days ending today (India time), or a custom span from one day to another ' +
      `(at most ${MAX_USAGE_DAYS} days), with the same span before it for comparison. ` +
      'Counts, tokens and list-price cost in US dollars; nothing a proposal said.',
  })
  @ApiOkResponse({ type: ClaudeUsage })
  @ApiBadRequestResponse({ description: 'Only one of from and to, from after to, or a span over a year.' })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_ai_addon.' })
  usage(@Query() query: ClaudeUsageQuery): Promise<ClaudeUsage> {
    if ((query.from === undefined) !== (query.to === undefined)) {
      throw new BadRequestException('A custom span needs both from and to.');
    }
    if (query.from !== undefined && query.to !== undefined) {
      const span = (Date.parse(`${query.to}T00:00:00Z`) - Date.parse(`${query.from}T00:00:00Z`)) / 86_400_000 + 1;
      if (!Number.isFinite(span) || span < 1) throw new BadRequestException('from is after to.');
      if (span > MAX_USAGE_DAYS) throw new BadRequestException(`A custom span is at most ${MAX_USAGE_DAYS} days.`);
      return this.addon.usage({ from: query.from, to: query.to });
    }
    return this.addon.usage(usageWindow(query.days ?? 30));
  }
}
