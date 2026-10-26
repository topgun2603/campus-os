import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { PlatformGuard } from '../platform/platform.guard';
import { AppBuildGuard } from './app-build.guard';
import { PlatformAppBuildsController, SchoolAppBuildsController } from './releases.controller';
import { ReleasesService } from './releases.service';

/**
 * The forced-upgrade gate and the floors behind it (S3-MOB-09, DEC-04).
 *
 * Imported ahead of AuthModule in AppModule, so its global guard runs before
 * authentication: an old build is told to update rather than to sign in
 * again. PlatformGuard is provided here rather than by importing
 * PlatformModule, which would bring AuthModule - and its guard - in first.
 */
@Module({
  controllers: [SchoolAppBuildsController, PlatformAppBuildsController],
  providers: [ReleasesService, PlatformGuard, { provide: APP_GUARD, useClass: AppBuildGuard }],
})
export class ReleasesModule {}
