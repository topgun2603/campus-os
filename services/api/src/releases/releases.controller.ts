import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Put,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import { PlatformGuard } from '../platform/platform.guard';
import { APP_FLAVORS } from './app-build';
import type { AppFlavor } from './app-build';
import {
  AppBuildFloor,
  AppBuildFloorList,
  AppBuildUsageList,
  AppUpgradeRequired,
  SetPlatformAppBuildFloor,
  SetSchoolAppBuildFloor,
} from './releases.dto';
import { ReleasesService } from './releases.service';

/**
 * The floors behind the forced-upgrade gate (`AppBuildGuard`).
 *
 * Every request from one of the three apps carries `X-App-Build` (the Android
 * versionCode) and `X-App-Flavor`. Below the floor for that flavor the API
 * answers **426 Upgrade Required** with `AppUpgradeRequired` - the floor and
 * the store link - on whatever route was called. A request without
 * `X-App-Build` is never gated.
 *
 * Two places set a floor: the platform, for everybody, and a school, only
 * ever stricter. These two controllers are those two places.
 */
@ApiTags('app-builds')
@Controller({ path: 'app-builds', version: '1' })
export class SchoolAppBuildsController {
  constructor(private readonly releases: ReleasesService) {}

  @Get()
  @RequirePermission({ module: 'roles_audit', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listAppBuildFloors',
    summary: 'The oldest build of each app this school serves',
    description:
      'Per flavor: the floor this school has set, if any, and the one its phones are held ' +
      'to - the higher of the school’s and the platform’s.',
  })
  @ApiOkResponse({ type: AppBuildFloorList })
  @ApiResponse({ status: 426, type: AppUpgradeRequired, description: 'Any route, for an app build below the floor.' })
  list(): Promise<AppBuildFloorList> {
    const { tenantId } = caller();
    return this.releases.list(tenantId);
  }

  @Put(':flavor')
  @RequirePermission({ module: 'roles_audit', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'setSchoolAppBuildFloor',
    summary: 'Set a stricter floor for one app in this school',
    description:
      'Only ever stricter than the platform: a lower number has no effect, because the ' +
      'floor a phone is held to is the higher of the two. The store link is the platform’s ' +
      'and cannot be set here. Audited.',
  })
  @ApiOkResponse({ type: AppBuildFloor })
  setForSchool(
    @Param('flavor') flavor: string,
    @Body() body: SetSchoolAppBuildFloor,
  ): Promise<AppBuildFloor> {
    const { tenantId, userId } = caller();
    return this.releases.set(tenantId, userId, known(flavor), body.minimumBuild, null, 'school');
  }
}

@ApiTags('platform')
@Controller({ path: 'platform/app-builds', version: '1' })
@UseGuards(PlatformGuard)
export class PlatformAppBuildsController {
  constructor(private readonly releases: ReleasesService) {}

  @Get()
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listPlatformAppBuildFloors',
    summary: 'The platform’s floor for each app',
  })
  @ApiOkResponse({ type: AppBuildFloorList })
  list(): Promise<AppBuildFloorList> {
    const { tenantId } = caller();
    return this.releases.list(tenantId);
  }

  @Get('usage')
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getPlatformAppBuildUsage',
    summary: 'Which builds phones are on, per app, across every school, beside the floor',
    description: 'Counts only: devices, devices seen in 7 days, and schools, per build. No person, token or school name.',
  })
  @ApiOkResponse({ type: AppBuildUsageList })
  usage(): Promise<AppBuildUsageList> {
    const { tenantId } = caller();
    return this.releases.usage(tenantId);
  }

  @Put(':flavor')
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'setPlatformAppBuildFloor',
    summary: 'Retire every build of one app below this number',
    description:
      'The floor for every school, and the store link an older build is sent to. Takes ' +
      'effect on every instance within thirty seconds. Audited.',
  })
  @ApiOkResponse({ type: AppBuildFloor })
  setForPlatform(
    @Param('flavor') flavor: string,
    @Body() body: SetPlatformAppBuildFloor,
  ): Promise<AppBuildFloor> {
    const { tenantId, userId } = caller();
    return this.releases.set(
      tenantId,
      userId,
      known(flavor),
      body.minimumBuild,
      body.storeUrl ?? null,
      'platform',
    );
  }
}

function known(flavor: string): AppFlavor {
  if (!(APP_FLAVORS as readonly string[]).includes(flavor)) {
    throw new BadRequestException(`No app "${flavor}". One of ${APP_FLAVORS.join(', ')}.`);
  }
  return flavor as AppFlavor;
}

function caller(): { tenantId: string; userId: string } {
  const context = currentContext();
  if (!context?.userId) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: context.userId };
}
