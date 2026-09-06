import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC = 'auth:public';

/**
 * Marks a route as reachable without a token.
 *
 * The guard is registered globally, so authentication is the default and this
 * decorator is the exception. The other way round - a guard applied route by
 * route - means a new endpoint is unprotected until someone remembers, and the
 * mistake is invisible in review.
 */
export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(IS_PUBLIC, true);
