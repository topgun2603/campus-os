/**
 * Structured data for search engines: a Product with its offers, the seller
 * as the offer's seller, and the bulk tiers as an AggregateOffer range.
 * Prices are what a buyer pays, GST included, in rupees.
 */
import type { Product, Seller } from './market-api.ts';
import { withGst } from './cart.ts';

const rupees = (paise: number): string => (paise / 100).toFixed(2);

export function productJsonLd(p: Product, url: (path: string) => string): Record<string, unknown> {
  const prices = p.tiers.map((t) => withGst(t.unitPricePaise, p.gstRateBp));
  const inStock = p.variants.some((v) => v.stock > 0);
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: p.name,
    description: p.tagline,
    sku: p.variants[0]?.sku ?? p.id,
    image: p.images.map((i) => url(i.src)),
    category: p.category,
    brand: { '@type': 'Brand', name: p.seller.name },
    aggregateRating: p.reviewCount > 0 ? { '@type': 'AggregateRating', ratingValue: p.rating, reviewCount: p.reviewCount } : undefined,
    offers: {
      '@type': 'AggregateOffer',
      priceCurrency: 'INR',
      lowPrice: rupees(Math.min(...prices)),
      highPrice: rupees(Math.max(...prices)),
      offerCount: p.variants.length,
      availability: inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
      seller: { '@type': 'Organization', name: p.seller.name, address: { '@type': 'PostalAddress', addressLocality: p.seller.city, addressRegion: p.seller.state, addressCountry: 'IN' } },
      url: url(`/p/${p.slug}`),
    },
  };
}

export function sellerJsonLd(s: Seller, url: (path: string) => string): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: s.name,
    legalName: s.legalName,
    foundingDate: String(s.since),
    url: url(`/sellers/${s.slug}`),
    address: { '@type': 'PostalAddress', addressLocality: s.city, addressRegion: s.state, addressCountry: 'IN' },
    aggregateRating: { '@type': 'AggregateRating', ratingValue: s.rating, reviewCount: s.reviews },
  };
}

/** JSON for a <script type="application/ld+json">, safe inside HTML: no "</script>" can close it early. */
export const ldScript = (data: Record<string, unknown>): string => JSON.stringify(data).replace(/</g, '\\u003c');
