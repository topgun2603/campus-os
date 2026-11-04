import { requestShopperCode } from '../../../../../src/bff';
import { post } from '../../../_kit';

export const runtime = 'nodejs';
export const POST = post((body) => requestShopperCode(body));
