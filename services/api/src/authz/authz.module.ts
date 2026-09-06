import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { FgaService } from './fga.service';
import { PermissionGuard } from './permission.guard';

/**
 * The guard is global, but it only acts on routes that declare a requirement
 * with @RequirePermission. Authentication is deny-by-default; authorization is
 * declare-what-you-need, because "every route needs a module permission" is not
 * true - /healthz and the sign-in endpoints need none.
 */
@Global()
@Module({
  providers: [FgaService, { provide: APP_GUARD, useClass: PermissionGuard }],
  exports: [FgaService],
})
export class AuthzModule {}
