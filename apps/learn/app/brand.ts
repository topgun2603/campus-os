import { cache } from 'react';
import { headers } from 'next/headers';
import { brandForHost } from '../src/brand';
import type { Brand } from '../src/brand';

/**
 * The brand of the host this request came to (S4-PUB-24), asked once per
 * request however many components want it. A proxy in front sets
 * X-Forwarded-Host to the name the visitor typed; otherwise it is Host.
 */
export const requestBrand = cache(async (): Promise<Brand | null> => {
  const h = await headers();
  return brandForHost(h.get('x-forwarded-host') ?? h.get('host'));
});
