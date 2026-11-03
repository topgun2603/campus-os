import NextLink from 'next/link.js';
import type { ComponentProps, ReactElement } from 'react';

/**
 * Next's client-side Link, typed the same way under the app's bundler build
 * and the tests' NodeNext build (where a CommonJS default export arrives as
 * the module object). Only the props this portal uses.
 */
export const Link = ((NextLink as unknown as { default?: unknown }).default ?? NextLink) as unknown as (
  props: ComponentProps<'a'> & { href: string; prefetch?: boolean },
) => ReactElement;
