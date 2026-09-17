import { Catch, HttpException } from '@nestjs/common';
import type { ArgumentsHost } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { reportError } from './sentry';

/**
 * Sends failures to Sentry without changing what the caller sees.
 *
 * It extends BaseExceptionFilter and delegates rather than writing its own
 * response. A catch-all filter that formats its own body would silently
 * replace every error shape the API already returns - the validation pipe's
 * field list, the 401's message, the 404 - and the contract those belong to is
 * generated into three mobile clients. Reporting is a side effect here, not a
 * new behaviour.
 *
 * Only 5xx and unrecognised throws are reported. A 400 is a client sending
 * something wrong and a 403 is permissions working; paging someone for those
 * is how an error tracker becomes the thing nobody reads. They are still in
 * the access log with their request id.
 */
@Catch()
export class ErrorReportingFilter extends BaseExceptionFilter {
  override catch(exception: unknown, host: ArgumentsHost): void {
    const status = exception instanceof HttpException ? exception.getStatus() : 500;
    if (status >= 500) reportError(exception);

    super.catch(exception, host);
  }
}
