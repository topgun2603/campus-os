/**
 * Ten sample sellers for MARKET_DEMO=1. Invented businesses with real-sounding
 * Indian names and real towns that make these things (Jalandhar and Meerut
 * for sports goods, Ambala for lab glass, Tiruppur for knitwear, Sivakasi for
 * paper). No GSTIN here is real: every one is masked to its last four, as the
 * API serves them to a buyer.
 */
import type { Category } from '../market-api.ts';

export interface SellerSeed {
  slug: string;
  name: string;
  legalName: string;
  city: string;
  state: string;
  pin: string;
  since: number;
  gstinLast4: string;
  rating: number;
  reviews: number;
  ordersServed: number;
  onTimePct: number;
  responseHours: number;
  palette: number;
  categories: Category[];
  tagline: string;
  about: string[];
  /** A product slug whose photograph stands for the seller. */
  bannerFrom: string;
}

export const SELLERS: SellerSeed[] = [
  {
    slug: 'vigyan-scientific',
    name: 'Vigyan Scientific',
    legalName: 'Vigyan Scientific Instruments Pvt. Ltd.',
    city: 'Ambala Cantt',
    state: 'Haryana',
    pin: '133001',
    since: 1987,
    gstinLast4: '1Z8K',
    rating: 4.8,
    reviews: 1204,
    ordersServed: 9_840,
    onTimePct: 97,
    responseHours: 3,
    palette: 2,
    categories: ['lab'],
    tagline: 'Laboratory glass and optics, made in Ambala since 1987.',
    about: [
      'Three generations of the Bhatia family have supplied school and college laboratories from Ambala, the town that makes most of India’s scientific glassware.',
      'Every microscope is collimated and checked on our own bench before it is packed, and every borosilicate piece carries the batch it was blown in.',
    ],
    bannerFrom: 'microscope',
  },
  {
    slug: 'labmate-educational',
    name: 'Labmate Educational',
    legalName: 'Labmate Educational Supplies LLP',
    city: 'Pune',
    state: 'Maharashtra',
    pin: '411019',
    since: 2009,
    gstinLast4: '2Z4M',
    rating: 4.6,
    reviews: 486,
    ordersServed: 3_120,
    onTimePct: 95,
    responseHours: 5,
    palette: 5,
    categories: ['lab'],
    tagline: 'Complete lab set-ups for CBSE and ICSE practicals.',
    about: [
      'We build school laboratories to the CBSE practical list: the models, the safety kit and the consumables, packed by class so a lab assistant can unbox in an afternoon.',
      'Teachers trained in our Pune workshop visit new labs for a free half-day handover.',
    ],
    bannerFrom: 'anatomy-model',
  },
  {
    slug: 'khelkood-sports',
    name: 'Khelkood Sports',
    legalName: 'Khelkood Sports Company',
    city: 'Jalandhar',
    state: 'Punjab',
    pin: '144004',
    since: 1972,
    gstinLast4: '1Z2P',
    rating: 4.7,
    reviews: 2210,
    ordersServed: 14_300,
    onTimePct: 96,
    responseHours: 2,
    palette: 0,
    categories: ['sports'],
    tagline: 'Hand-made cricket and hockey goods from Basti Nau, Jalandhar.',
    about: [
      'Khelkood began as a two-bench workshop making cricket bats in Basti Nau. Today the same families shape our willow, stitch our leather balls and pack every school order.',
      'We sell team kits at the price a school pays for twenty, not one.',
    ],
    bannerFrom: 'cricket-balls',
  },
  {
    slug: 'shivam-sports-works',
    name: 'Shivam Sports Works',
    legalName: 'Shivam Sports Works Pvt. Ltd.',
    city: 'Meerut',
    state: 'Uttar Pradesh',
    pin: '250002',
    since: 1994,
    gstinLast4: '1Z9D',
    rating: 4.5,
    reviews: 932,
    ordersServed: 6_870,
    onTimePct: 94,
    responseHours: 4,
    palette: 3,
    categories: ['sports'],
    tagline: 'Footballs, court games and fitness for school PE.',
    about: [
      'Meerut’s Suraj Kund market has supplied India’s playgrounds for a century. Shivam Sports Works brings that range to schools with proper GST invoices and delivery to the campus gate.',
    ],
    bannerFrom: 'basketball',
  },
  {
    slug: 'sthapatya-furniture',
    name: 'Sthapatya',
    legalName: 'Sthapatya School Furniture Pvt. Ltd.',
    city: 'Bengaluru',
    state: 'Karnataka',
    pin: '560058',
    since: 2004,
    gstinLast4: '1Z6R',
    rating: 4.7,
    reviews: 318,
    ordersServed: 1_460,
    onTimePct: 93,
    responseHours: 6,
    palette: 1,
    categories: ['furniture'],
    tagline: 'Classroom furniture designed around how children actually sit.',
    about: [
      'Sthapatya designs and builds in Peenya, Bengaluru: powder-coated steel, BIFMA-tested frames and laminates that survive ten years of compass points.',
      'Orders of a full classroom or more are installed by our own team at no charge.',
    ],
    bannerFrom: 'classroom-desk',
  },
  {
    slug: 'kagaz-and-co',
    name: 'Kagaz & Co.',
    legalName: 'Kagaz and Company Stationers',
    city: 'Sivakasi',
    state: 'Tamil Nadu',
    pin: '626123',
    since: 1979,
    gstinLast4: '1Z3S',
    rating: 4.8,
    reviews: 3_402,
    ordersServed: 22_150,
    onTimePct: 98,
    responseHours: 2,
    palette: 3,
    categories: ['stationery'],
    tagline: 'Notebooks, art and writing from India’s paper town.',
    about: [
      'Sivakasi prints a large share of India’s notebooks. Kagaz & Co. ruled its first exercise book here in 1979 and still binds every one on its own line.',
      'Our paper is from FSC-certified mills, and our crayons and paints are tested to EN 71-3 for children.',
    ],
    bannerFrom: 'coloured-pencils',
  },
  {
    slug: 'threadline-uniforms',
    name: 'Threadline',
    legalName: 'Threadline Apparel Pvt. Ltd.',
    city: 'Tiruppur',
    state: 'Tamil Nadu',
    pin: '641604',
    since: 2001,
    gstinLast4: '1Z7T',
    rating: 4.6,
    reviews: 5_180,
    ordersServed: 31_400,
    onTimePct: 96,
    responseHours: 3,
    palette: 2,
    categories: ['uniforms'],
    tagline: 'School uniforms knitted and stitched in Tiruppur.',
    about: [
      'Threadline makes uniforms for more than two hundred schools, each to its own colours. We knit, dye and stitch in Tiruppur, so a missing size is a week away, not a season.',
      'Every garment is pre-shrunk and colour-fast to ISO 105 grade 4.',
    ],
    bannerFrom: 'blazer',
  },
  {
    slug: 'pustak-bharati',
    name: 'Pustak Bharati',
    legalName: 'Pustak Bharati Book House',
    city: 'New Delhi',
    state: 'Delhi',
    pin: '110002',
    since: 1958,
    gstinLast4: '1Z1B',
    rating: 4.9,
    reviews: 2_760,
    ordersServed: 18_900,
    onTimePct: 97,
    responseHours: 4,
    palette: 4,
    categories: ['books'],
    tagline: 'Textbooks, atlases and libraries from Daryaganj since 1958.',
    about: [
      'From a single shop on Ansari Road, Daryaganj, Pustak Bharati has stocked school libraries for three generations. We carry NCERT and the major private publishers, and build library collections to a reading level.',
    ],
    bannerFrom: 'library-classics',
  },
  {
    slug: 'digishala',
    name: 'Digishala',
    legalName: 'Digishala Technologies Pvt. Ltd.',
    city: 'Hyderabad',
    state: 'Telangana',
    pin: '500081',
    since: 2014,
    gstinLast4: '1Z5H',
    rating: 4.5,
    reviews: 744,
    ordersServed: 2_980,
    onTimePct: 92,
    responseHours: 2,
    palette: 2,
    categories: ['tech'],
    tagline: 'Computer labs, smart classrooms and robotics, set up and supported.',
    about: [
      'Digishala sets up computer labs and smart classrooms across South India, with on-site warranty in 180 towns. Every device ships imaged and enrolled to the school, ready on the first morning.',
    ],
    bannerFrom: 'laptop',
  },
  {
    slug: 'swachh-campus',
    name: 'Swachh Campus',
    legalName: 'Swachh Campus Supplies Pvt. Ltd.',
    city: 'Ahmedabad',
    state: 'Gujarat',
    pin: '380015',
    since: 2011,
    gstinLast4: '1Z0G',
    rating: 4.6,
    reviews: 611,
    ordersServed: 4_430,
    onTimePct: 97,
    responseHours: 3,
    palette: 5,
    categories: ['housekeeping'],
    tagline: 'Housekeeping, hygiene and first aid for campuses.',
    about: [
      'Swachh Campus supplies housekeeping for schools and hostels on a monthly cycle: one order, one invoice, delivered to the store room. Our cleaning chemicals are biodegradable and safe around children.',
    ],
    bannerFrom: 'mop-bucket',
  },
];
