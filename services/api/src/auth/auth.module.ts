import { TwoFactorService } from './two-factor.service';
import { Module } from '@nestjs/common';
import type { MiddlewareConsumer, NestModule } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthController } from './auth.controller';
import { MyPasswordController } from './my-password.controller';
import { AuthService } from './auth.service';
import { AuthGuard } from './auth.guard';
import { TenantContextMiddleware } from './tenant-context.middleware';
import { TokensService } from './tokens.service';
import { LoggingOtpSender, OtpSender } from './otp';
import { FirebaseVerifier } from './firebase';

/**
 * The guard is registered with APP_GUARD, so every route requires a token
 * unless it is marked @Public(). A guard applied route by route would leave
 * each new endpoint open until someone remembered, and nothing would fail.
 *
 * OtpSender is bound to the logging implementation, which refuses to run in
 * production. The real provider needs DLT-registered templates and arrives with
 * S2-OPS-03; replacing it is this one line.
 */
@Module({
  controllers: [AuthController, MyPasswordController],
  providers: [
    AuthService,
    TwoFactorService,
    TokensService,
    FirebaseVerifier,
    { provide: OtpSender, useClass: LoggingOtpSender },
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
  exports: [AuthService, TokensService, FirebaseVerifier],
})
export class AuthModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    // Every route, including the public ones: a token on a public route still
    // establishes context, which is what lets a signed-in caller be recognised
    // on an endpoint that does not require it.
    consumer.apply(TenantContextMiddleware).forRoutes('*path');
  }
}
