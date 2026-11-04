import { skuAction } from '../../../../../../src/vendor/sku-bff';
import { contextOf, postWith, sessionOf } from '../../../../_kit';

/** Description, specifications, variants, stock, tiers and photographs: one route, the action says which. */
export const runtime = 'nodejs';

export const POST = postWith<{ id: string }>(({ id }, body, request) => skuAction(id, body, sessionOf(request), contextOf(request)));
