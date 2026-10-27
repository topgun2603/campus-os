import { applyDecorators } from '@nestjs/common';
import { ApiBadGatewayResponse, ApiServiceUnavailableResponse } from '@nestjs/swagger';

/**
 * The two answers a route that asks the aggregator for something can give
 * when the aggregator does not oblige (S2-PAY-06), in the contract so that a
 * client can tell "try again" from "this will not work".
 */
export function ApiAggregatorResponses(what: string): MethodDecorator {
  return applyDecorators(
    ApiServiceUnavailableResponse({
      description:
        `The payment aggregator did not answer within the deadline, so no ${what} was ` +
        'opened and nothing was charged. Safe to try again.',
    }),
    ApiBadGatewayResponse({
      description: `The payment aggregator refused the ${what}. Nothing was charged.`,
    }),
  );
}
