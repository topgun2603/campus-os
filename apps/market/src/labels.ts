/**
 * What a visitor reads for each key the API sends. One place, so a category
 * is never called two things on two pages.
 */
import type { Category, EscrowState, OrderStatus, ProductBadge, SellerKind, Sort } from './market-api.ts';

export const CATEGORY: Record<Category, { label: string; short: string; blurb: string; cover: string; palette: number }> = {
  lab: { label: 'Lab & science', short: 'Lab', blurb: 'Microscopes, borosilicate glass and models for every practical.', cover: 'cat-lab', palette: 2 },
  sports: { label: 'Sports & PE', short: 'Sports', blurb: 'Willow, leather and court games from Jalandhar and Meerut.', cover: 'cat-sports', palette: 0 },
  furniture: { label: 'Furniture', short: 'Furniture', blurb: 'Desks, chairs and library shelving built for ten years of use.', cover: 'cat-furniture', palette: 1 },
  stationery: { label: 'Stationery & art', short: 'Stationery', blurb: 'Notebooks, colours and geometry from India’s paper town.', cover: 'cat-stationery', palette: 3 },
  uniforms: { label: 'Uniforms', short: 'Uniforms', blurb: 'Your school’s colours, knitted and stitched in Tiruppur.', cover: 'cat-uniforms', palette: 4 },
  books: { label: 'Books & maps', short: 'Books', blurb: 'Textbooks by class, atlases and whole library shelves.', cover: 'cat-books', palette: 5 },
  tech: { label: 'Technology', short: 'Tech', blurb: 'Computer labs, projectors and robotics, set up and supported.', cover: 'cat-tech', palette: 2 },
  housekeeping: { label: 'Housekeeping', short: 'Housekeeping', blurb: 'Hygiene, cleaning and first aid on a monthly cycle.', cover: 'cat-housekeeping', palette: 1 },
};

export const SELLER_KIND: Record<SellerKind, { label: string; plural: string }> = {
  maker: { label: 'Maker', plural: 'Makers' },
  xerox: { label: 'Xerox & print', plural: 'Xerox & print' },
  stationery: { label: 'Stationery shop', plural: 'Stationery' },
  uniforms: { label: 'Uniform shop', plural: 'Uniforms' },
  books: { label: 'Book shop', plural: 'Books' },
  sports: { label: 'Sports shop', plural: 'Sports' },
};

export const SORT_LABEL: Record<Sort, string> = {
  featured: 'Most popular',
  nearest: 'Nearest first',
  discount: 'Biggest discount',
  'price-asc': 'Price: low to high',
  'price-desc': 'Price: high to low',
  newest: 'Newest',
  rating: 'Highest rated',
};

export const BADGE_LABEL: Record<ProductBadge, string> = {
  bestseller: 'Bestseller',
  new: 'New',
  bulk: 'Bulk pricing',
  'school-store': 'School store',
};

export const STATUS_LABEL: Record<OrderStatus, string> = {
  quote_requested: 'Quote requested',
  pending_payment: 'Awaiting payment',
  placed: 'Order placed',
  ready_for_pickup: 'Ready to collect',
  collected: 'Collected',
  paid: 'Paid',
  accepted: 'Accepted by seller',
  shipped: 'Shipped',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
};

export const ESCROW_LABEL: Record<EscrowState, string> = {
  awaiting_payment: 'Not yet paid',
  held: 'Held in escrow',
  released: 'Released to seller',
  settled: 'Settled to seller',
  reversed: 'Refunded to you',
  cash: 'Pay in cash',
};
