/**
 * Local shops for MARKET_DEMO=1: xerox counters, stationers, uniform and book
 * shops, and sports shops, in the localities a buyer can pick (S4-PUB-32).
 * Invented businesses, generated from a place and a type so a demo has shops
 * near whoever opens it. Real shops join through the vendor portal (S4-PUB-33).
 */
import type { Category, SellerKind } from '../market-api.ts';
import type { ShopHours } from '../geo.ts';
import type { PrintRates } from '../print.ts';
import { PLACES } from '../places.ts';

export interface ShopSeed {
  slug: string;
  name: string;
  kind: SellerKind;
  area: string;
  city: string;
  state: string;
  pin: string;
  address: string;
  lat: number;
  lng: number;
  since: number;
  rating: number;
  reviews: number;
  ordersServed: number;
  categories: Category[];
  hours: ShopHours;
  print: PrintRates | null;
  tagline: string;
  /** What this shop's prices sit at against the maker's list, in percent. */
  priceBias: number;
  banner: string;
}

const hrs = (openH: number, closeH: number, closeM: number, closedOn: number | null): ShopHours => ({ opens: openH * 60, closes: closeH * 60 + closeM, closedOn });

/** A small deterministic hash, so the same shop is the same in every render. */
export function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

const slugify = (s: string): string => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const TYPES: { kind: SellerKind; names: string[]; roads: string[]; categories: Category[]; banner: string; tagline: string; print: boolean; hours: ShopHours }[] = [
  {
    kind: 'xerox',
    names: ['Sri Ganesh Xerox & Binding', 'Vinayaka Copy Centre', 'Quick Print Xerox', 'Sai Xerox & Lamination', 'Annapurna Copiers', 'Lakshmi Print Point', 'Bharat Xerox & Stationery', 'Student Xerox Corner'],
    roads: ['opposite the bus stand', 'near the Government School', 'College Road', 'beside the post office'],
    categories: ['stationery'],
    banner: 'xerox-stand',
    tagline: 'Xerox, colour prints, spiral binding and lamination while you wait.',
    print: true,
    hours: hrs(8, 21, 30, null),
  },
  {
    kind: 'stationery',
    names: ['Saraswathi Stationery Mart', 'Vidya Book & Stationery', 'Kamala Stores', 'New Students Corner', 'Rainbow Stationers', 'Sharada Paper House', 'Modern Stationery Mart', 'Gurukul Stationers'],
    roads: ['Main Road', 'near the temple', 'Market Road', 'Station Road'],
    categories: ['stationery', 'books'],
    banner: 'notebooks',
    tagline: 'Notebooks, colours, geometry boxes and school bags, in stock today.',
    print: true,
    hours: hrs(9, 21, 0, 0),
  },
  {
    kind: 'uniforms',
    names: ['Ashoka Uniforms', 'Royal School Wear', 'Sri Krishna Uniform House', 'Smart Kids Uniforms', 'Balaji School Dress', 'Nataraj Tailors & Uniforms'],
    roads: ['Cross Road', 'Bazaar Street', 'Main Road', 'near the clock tower'],
    categories: ['uniforms'],
    banner: 'school-shirt',
    tagline: 'School uniforms, shoes and belts, with alterations in the shop.',
    print: false,
    hours: hrs(10, 20, 30, 0),
  },
  {
    kind: 'books',
    names: ['Thamizh Book Depot', 'Bharathi Book House', 'Sahana Text Book Centre', 'Pragati Book Stall', 'Kalaimagal Book Centre', 'Navya Book Depot'],
    roads: ['Book Street', 'College Road', 'Main Bazaar', 'near the bus stand'],
    categories: ['books', 'stationery'],
    banner: 'textbook-set',
    tagline: 'Textbooks for every class and board, with new and old guides.',
    print: false,
    hours: hrs(9, 20, 30, 0),
  },
  {
    kind: 'sports',
    names: ['Champion Sports', 'Victory Sports House', 'Olympic Sports Corner', 'Sri Rama Sports', 'Goal Sports & Fitness', 'Khel Sports Mart'],
    roads: ['Stadium Road', 'Main Road', 'near the playground', 'Market Road'],
    categories: ['sports'],
    banner: 'cricket-bat',
    tagline: 'Bats, balls, shoes and team kit, with a coach’s advice for free.',
    print: false,
    hours: hrs(10, 21, 0, null),
  },
];

const printRates = (seed: number, stationer: boolean): PrintRates => {
  const step = seed % 3;
  return {
    bwPaise: stationer ? 200 : 100 + step * 50,
    bwDoublePaise: stationer ? 150 : 75 + step * 25,
    colourPaise: 800 + step * 200,
    colourDoublePaise: 700 + step * 200,
    legalExtraPct: 25,
    a3ExtraPct: 100,
    staplePaise: 500,
    spiralPaise: 3000 + step * 500,
    softPaise: 6000 + step * 1000,
    readyMinutes: stationer ? 60 : 20 + step * 10,
    // A stationer's counter copier is often black and white only.
    noColour: stationer && seed % 2 === 0,
    imagePaise: { passport: 1000 + step * 200, r4x6: 2000 + step * 500, r5x7: 3500 + step * 500, a5: 4000 + step * 500, a4: 6000 + step * 1000, a3: 12000 + step * 2000 },
    imageBwPct: 50,
    glossyExtraPct: stationer ? null : 50,
  };
};

function build(): ShopSeed[] {
  const out: ShopSeed[] = [];
  const used = new Set<string>();
  PLACES.forEach((place, pi) => {
    // Every locality has a xerox counter; the other types take it in turns, so a neighbourhood looks like one.
    const types = [TYPES[0]!, TYPES[1 + (pi % 4)]!, TYPES[1 + ((pi + 2) % 4)]!];
    types.forEach((type, ti) => {
      const h = hash(`${place.pin}:${type.kind}`);
      const name = type.names[(pi + ti) % type.names.length]!;
      let slug = slugify(`${name} ${place.name}`);
      if (used.has(slug)) slug = `${slug}-${pi}`;
      used.add(slug);
      // Up to about 2 km from the locality's centre, in a direction that differs by shop.
      const angle = ((h % 360) * Math.PI) / 180;
      const reach = 0.25 + ((h >> 9) % 170) / 100;
      const lat = place.lat + (reach / 111) * Math.sin(angle);
      const lng = place.lng + (reach / (111 * Math.cos((place.lat * Math.PI) / 180))) * Math.cos(angle);
      out.push({
        slug,
        name,
        kind: type.kind,
        area: place.name,
        city: place.city,
        state: place.state,
        pin: place.pin,
        address: `${(h % 240) + 1}, ${type.roads[h % type.roads.length]}, ${place.name}`,
        lat: Math.round(lat * 100000) / 100000,
        lng: Math.round(lng * 100000) / 100000,
        since: 1985 + (h % 36),
        rating: Math.round((4 + (h % 9) / 10) * 10) / 10,
        reviews: 40 + (h % 900),
        ordersServed: 200 + (h % 4000),
        categories: type.categories,
        hours: type.hours,
        print: type.print ? printRates(h, type.kind === 'stationery') : null,
        tagline: type.tagline,
        priceBias: -4 + (h % 9),
        banner: type.banner,
      });
    });
  });
  return out;
}

export const SHOPS: ShopSeed[] = build();

/**
 * Whether a shop keeps a product: its own categories, not the school-only big
 * items (a stationer does not stock a microscope), and about three in four of
 * the rest, so shops are not all the same.
 */
export function shopStocks(shop: Pick<ShopSeed, 'slug' | 'categories'>, product: { slug: string; category: Category; audiences: readonly string[] }): boolean {
  if (!shop.categories.includes(product.category)) return false;
  if (!product.audiences.includes('parent')) return false;
  return hash(`${shop.slug}|${product.slug}`) % 4 !== 0;
}

/** A shop's own stock of a product, between 3 and 42. */
export const shopStock = (shopSlug: string, productSlug: string): number => 3 + (hash(`${productSlug}|${shopSlug}`) % 40);
