import { randomBytes } from 'node:crypto';
import { resolveTxt } from 'node:dns/promises';
import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { OpenTenant } from '../open/open-tenant';
import type { Brand, BrandCandidateList, BrandColours, BrandList, CreateBrand, PublicBrand, UpdateBrand } from './brands.dto';
import { HOST_RE } from './brands.dto';

/**
 * Looks up a host's TXT records: the real resolver in the app. An object
 * rather than a bare function so a test can take it from the running app and
 * answer for DNS (`app.get(TXT_LOOKUP).resolve = ...`).
 */
export interface TxtLookup {
  resolve: (host: string) => Promise<string[][]>;
}
export const TXT_LOOKUP = Symbol('TXT_LOOKUP');
export const dnsTxtLookup = (): TxtLookup => ({ resolve: (host) => resolveTxt(host) });

/** The record a customer adds: `_campus-os.<domain>` TXT `campus-os-verify=<token>`. */
export const VERIFY_LABEL = '_campus-os';
const VERIFY_PREFIX = 'campus-os-verify=';

const ENTITY = 'white_label_brand';

/**
 * The brand's scope for a catalogue read. `null` is the marketplace itself;
 * otherwise the seller whose courses alone are listed.
 */
export type BrandScope = { sellerTenantId: string } | null;

interface BrandRow {
  id: string;
  seller_tenant_id: string;
  name: string;
  logo_url: string | null;
  colours: BrandColours;
  domain: string | null;
  verify_token: string;
  domain_verified_at: Date | null;
  show_marketplace: boolean;
  state: 'active' | 'paused';
  updated_at: Date;
}

const COLUMNS = `b.id, b.seller_tenant_id, b.name, b.logo_url, b.colours, b.domain, b.verify_token,
  b.domain_verified_at, b.show_marketplace, b.state, b.updated_at`;

/**
 * White-label LMS brands (S4-PUB-24, ADR-0026): a seller's name, logo, colours
 * and domain on the LMS site, kept by the LMS operator in the platform tenant.
 *
 * The site asks for a brand by the host it was asked on, and gets one only
 * when it is active and its domain is proven by a TXT record - so naming
 * somebody's brand in a Host header borrows nothing until they own the name.
 * A brand narrows what the catalogue lists to the seller's own courses unless
 * it chose to show the whole marketplace.
 */
@Injectable()
export class BrandsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly open: OpenTenant,
    @Inject(TXT_LOOKUP) private readonly txt: TxtLookup,
  ) {}

  // ---------------------------------------------------------- the operator

  async list(): Promise<BrandList> {
    const rows = await this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<BrandRow>(`SELECT ${COLUMNS} FROM white_label_brand b ORDER BY b.name, b.id`);
      return rows;
    });
    const sellers = await this.sellersById(rows.map((r) => r.seller_tenant_id));
    return { items: rows.map((r) => toBrand(r, sellers.get(r.seller_tenant_id))) };
  }

  async create(body: CreateBrand): Promise<Brand> {
    const seller = await this.sellerFor(body);
    const colours = checkColours(body.colours);
    const domain = cleanDomain(body.domain);
    const name = body.name.trim();
    const id = await this.db.mutate(async (client, audit) => {
      const branchId = await platformBranch(client);
      const { rows } = await client
        .query<{ id: string }>(
          `INSERT INTO white_label_brand
             (tenant_id, branch_id, seller_tenant_id, name, logo_url, colours, domain, verify_token, show_marketplace)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5::jsonb, $6, $7, $8)
           RETURNING id`,
          [
            branchId,
            seller.tenantId,
            name,
            body.logoUrl ?? null,
            JSON.stringify(colours),
            domain,
            newToken(),
            body.showMarketplace ?? false,
          ],
        )
        .catch(conflicts);
      const created = rows[0];
      if (!created) throw new ConflictException('The brand could not be recorded.');
      audit({
        action: 'white_label_brand.created',
        entityType: ENTITY,
        entityId: created.id,
        branchId,
        summary: `Created the brand ${name} for ${seller.name}`,
        after: { sellerTenantId: seller.tenantId, name, logoUrl: body.logoUrl ?? null, colours, domain, showMarketplace: body.showMarketplace ?? false },
      });
      return created.id;
    });
    return this.read(id);
  }

  async update(id: string, body: UpdateBrand): Promise<Brand> {
    await this.db.mutate(async (client, audit) => {
      const before = await lockedBrand(client, id);
      const next = {
        name: body.name === undefined ? before.name : body.name.trim(),
        logoUrl: body.logoUrl === undefined ? before.logo_url : body.logoUrl,
        colours: body.colours === undefined ? before.colours : checkColours(body.colours),
        domain: body.domain === undefined ? before.domain : cleanDomain(body.domain),
        showMarketplace: body.showMarketplace ?? before.show_marketplace,
        state: body.state ?? before.state,
      };
      // A new domain is a new claim: the old proof was for a different name,
      // and the old token may sit in somebody else's DNS.
      const moved = next.domain !== before.domain;
      await client
        .query(
          `UPDATE white_label_brand
              SET name = $2, logo_url = $3, colours = $4::jsonb, domain = $5, show_marketplace = $6, state = $7,
                  domain_verified_at = CASE WHEN $8 THEN NULL ELSE domain_verified_at END,
                  verify_token = CASE WHEN $8 THEN $9 ELSE verify_token END,
                  updated_at = now()
            WHERE id = $1`,
          [id, next.name, next.logoUrl, JSON.stringify(next.colours), next.domain, next.showMarketplace, next.state, moved, newToken()],
        )
        .catch(conflicts);
      audit({
        action: 'white_label_brand.updated',
        entityType: ENTITY,
        entityId: id,
        summary: moved
          ? `Changed the brand ${next.name}; its domain is now ${next.domain ?? 'none'} and needs proving again`
          : `Changed the brand ${next.name}`,
        before: {
          name: before.name,
          logoUrl: before.logo_url,
          colours: before.colours,
          domain: before.domain,
          showMarketplace: before.show_marketplace,
          state: before.state,
        },
        after: next,
      });
    });
    return this.read(id);
  }

  /**
   * Looks for the TXT record and, when it carries this brand's token, records
   * the domain as proven. A missing or wrong record is a 422 that says which
   * record was looked for; nothing is written then, so nothing is audited.
   */
  async verify(id: string): Promise<Brand> {
    const brand = await this.db.withCurrentTenant((client) => brandById(client, id));
    if (!brand) throw new NotFoundException('No such brand.');
    if (!brand.domain) throw new UnprocessableEntityException('The brand has no domain to prove.');
    if (brand.domain_verified_at) return this.read(id);
    const record = `${VERIFY_LABEL}.${brand.domain}`;
    const expected = `${VERIFY_PREFIX}${brand.verify_token}`;
    let found: string[];
    try {
      found = (await this.txt.resolve(record)).map((chunks) => chunks.join(''));
    } catch {
      found = [];
    }
    if (!found.includes(expected)) {
      throw new UnprocessableEntityException(`No TXT record ${record} with the value ${expected} was found yet.`);
    }
    await this.db.mutate(async (client, audit) => {
      const locked = await lockedBrand(client, id);
      // The domain changed while DNS was asked: that answer was for another name.
      if (locked.domain !== brand.domain || locked.verify_token !== brand.verify_token) {
        throw new ConflictException('The brand changed while its domain was checked. Check again.');
      }
      await client.query('UPDATE white_label_brand SET domain_verified_at = now(), updated_at = now() WHERE id = $1', [id]);
      audit({
        action: 'white_label_brand.domain_verified',
        entityType: ENTITY,
        entityId: id,
        summary: `Proved ${brand.domain} for the brand ${brand.name} by its TXT record`,
        after: { domain: brand.domain, record },
      });
    });
    return this.read(id);
  }

  async read(id: string): Promise<Brand> {
    const row = await this.db.withCurrentTenant((client) => brandById(client, id));
    if (!row) throw new NotFoundException('No such brand.');
    const sellers = await this.sellersById([row.seller_tenant_id]);
    return toBrand(row, sellers.get(row.seller_tenant_id));
  }

  // ------------------------------------------------------------ the public

  /** The brand the site wears on [host], or null: unknown, unproven or paused. */
  async forHost(host: string | undefined): Promise<PublicBrand | null> {
    const row = await this.liveRow(host);
    if (!row) return null;
    const sellers = await this.sellersById([row.seller_tenant_id]);
    const seller = sellers.get(row.seller_tenant_id);
    if (!seller) return null;
    return {
      name: row.name,
      logoUrl: row.logo_url,
      colours: row.colours,
      ctaInk: inkOn(row.colours.cta),
      primaryInk: inkOn(row.colours.primary),
      showMarketplace: row.show_marketplace,
      sellerSlug: seller.slug,
    };
  }

  /** What a catalogue read on [host] may list. */
  async scope(host: string | undefined): Promise<BrandScope> {
    const row = await this.liveRow(host);
    if (!row || row.show_marketplace) return null;
    return { sellerTenantId: row.seller_tenant_id };
  }

  private async liveRow(host: string | undefined): Promise<BrandRow | null> {
    const clean = normaliseHost(host);
    if (!clean) return null;
    const platform = await this.db.platformTenantId();
    if (!platform) return null;
    return this.db.withTenant(platform, async (client) => {
      const { rows } = await client.query<BrandRow>(
        `SELECT ${COLUMNS} FROM white_label_brand b
          WHERE b.domain = $1 AND b.domain_verified_at IS NOT NULL AND b.state = 'active'`,
        [clean],
      );
      return rows[0] ?? null;
    });
  }

  // ------------------------------------------------------------- sellers

  /**
   * Who a brand can be made for: every seller with a course on sale, and every
   * school on the platform, so a customer opened for their brand is offered
   * before they have published anything (S4-PLT-52).
   */
  async candidates(): Promise<BrandCandidateList> {
    const { tenantId: openTenant } = await this.open.ids();
    const selling = await this.db.withTenant(openTenant, async (client) => {
      const { rows } = await client.query<{ seller_tenant_id: string; seller_name: string; seller_slug: string }>(
        `SELECT DISTINCT ON (e.seller_tenant_id) e.seller_tenant_id, e.seller_name, e.seller_slug
           FROM network_catalogue_entry e
          WHERE e.status = 'listed'
          ORDER BY e.seller_tenant_id, e.listed_at DESC NULLS LAST`,
      );
      return rows;
    });
    const { roster, branded } = await this.db.withCurrentTenant(async (client) => ({
      roster: await rosterOf(client, null),
      branded: new Set(
        (await client.query<{ seller_tenant_id: string }>('SELECT seller_tenant_id FROM white_label_brand')).rows.map(
          (r) => r.seller_tenant_id,
        ),
      ),
    }));
    const out = new Map<string, BrandCandidateList['items'][number]>();
    for (const r of roster) {
      out.set(r.tenantId, { ...r, onSale: false, hasBrand: branded.has(r.tenantId) });
    }
    // The marketplace's name for a seller wins: it is what the site shows.
    for (const r of selling) {
      out.set(r.seller_tenant_id, {
        tenantId: r.seller_tenant_id,
        name: r.seller_name,
        slug: r.seller_slug,
        onSale: true,
        hasBrand: branded.has(r.seller_tenant_id),
      });
    }
    return { items: [...out.values()].sort((a, b) => a.name.localeCompare(b.name) || a.tenantId.localeCompare(b.tenantId)) };
  }

  /** The seller a new brand names, by slug or by tenant - exactly one. */
  private async sellerFor(body: CreateBrand): Promise<{ tenantId: string; name: string; slug: string }> {
    if (!body.sellerSlug === !body.sellerTenantId) {
      throw new UnprocessableEntityException('Name the customer by sellerSlug or by sellerTenantId - one of them.');
    }
    if (body.sellerSlug) {
      const seller = await this.sellerBySlug(body.sellerSlug);
      if (!seller) throw new UnprocessableEntityException('No seller on the marketplace has that address.');
      return seller;
    }
    const tenantId = body.sellerTenantId ?? '';
    const seller = (await this.sellersById([tenantId])).get(tenantId);
    if (!seller) throw new UnprocessableEntityException('No seller or school on the platform has that id.');
    return seller;
  }

  /** A seller as the marketplace names them, from any entry they ever offered. */
  private async sellerBySlug(slug: string): Promise<{ tenantId: string; name: string; slug: string } | null> {
    const { tenantId } = await this.open.ids();
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ seller_tenant_id: string; seller_name: string; seller_slug: string }>(
        `SELECT e.seller_tenant_id, e.seller_name, e.seller_slug FROM network_catalogue_entry e
          WHERE e.seller_slug = $1 ORDER BY e.listed_at DESC NULLS LAST LIMIT 1`,
        [slug],
      );
      const row = rows[0];
      return row ? { tenantId: row.seller_tenant_id, name: row.seller_name, slug: row.seller_slug } : null;
    });
  }

  private async sellersById(ids: string[]): Promise<Map<string, { tenantId: string; name: string; slug: string }>> {
    const out = new Map<string, { tenantId: string; name: string; slug: string }>();
    if (!ids.length) return out;
    const { tenantId } = await this.open.ids();
    const rows = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ seller_tenant_id: string; seller_name: string; seller_slug: string }>(
        `SELECT DISTINCT ON (e.seller_tenant_id) e.seller_tenant_id, e.seller_name, e.seller_slug
           FROM network_catalogue_entry e
          WHERE e.seller_tenant_id = ANY($1::uuid[])
          ORDER BY e.seller_tenant_id, e.listed_at DESC NULLS LAST`,
        [ids],
      );
      return rows;
    });
    for (const r of rows) out.set(r.seller_tenant_id, { tenantId: r.seller_tenant_id, name: r.seller_name, slug: r.seller_slug });
    // A school with nothing on sale yet is a seller by its own name, so its
    // brand lists and serves - empty until it publishes (S4-PLT-52).
    const unsold = ids.filter((i) => !out.has(i));
    if (!unsold.length) return out;
    const platform = await this.db.platformTenantId();
    if (!platform) return out;
    const schools = await this.db.withTenant(platform, (client) => rosterOf(client, unsold));
    for (const r of schools) out.set(r.tenantId, r);
    return out;
  }
}

/**
 * Schools on the platform roster, by name, with the address the catalogue will
 * give them once they sell (0167's formula). The roster answers only inside the
 * platform tenant (0139) - zero rows anywhere else.
 */
async function rosterOf(
  client: PoolClient,
  ids: string[] | null,
): Promise<{ tenantId: string; name: string; slug: string }[]> {
  const { rows } = await client.query<{ id: string; name: string; slug: string }>(
    `SELECT r.id, r.name, market_slugify(r.name) || '-' || left(md5(r.id::text), 6) AS slug
       FROM app_platform_school_roster() r
      WHERE $1::uuid[] IS NULL OR r.id = ANY($1::uuid[])`,
    [ids],
  );
  return rows.map((r) => ({ tenantId: r.id, name: r.name, slug: r.slug }));
}

// ------------------------------------------------------------------ helpers

/** A host as a browser sent it - any case, maybe a port - to the stored form, or null. */
export function normaliseHost(host: string | undefined | null): string | null {
  if (!host) return null;
  const bare = host.trim().toLowerCase().replace(/:\d{1,5}$/, '').replace(/\.$/, '');
  return bare.length <= 253 && HOST_RE.test(bare) ? bare : null;
}

function cleanDomain(domain: string | null | undefined): string | null {
  if (domain === null || domain === undefined || domain.trim() === '') return null;
  const clean = normaliseHost(domain);
  if (!clean || clean !== domain.trim().toLowerCase()) {
    throw new UnprocessableEntityException('The domain must be a host name like learn.example.com: no https://, port or path.');
  }
  return clean;
}

/** Upper-case hex, and body text that reads on white. */
function checkColours(c: BrandColours): BrandColours {
  const colours = {
    primary: c.primary.toUpperCase(),
    deep: c.deep.toUpperCase(),
    cta: c.cta.toUpperCase(),
    ink: c.ink.toUpperCase(),
  };
  if (contrast(colours.ink, '#FFFFFF') < 4.5) {
    throw new UnprocessableEntityException('The text colour is too light to read on white: it needs 4.5:1.');
  }
  return colours;
}

/** Black or white, whichever reads better on [hex]. */
export function inkOn(hex: string): string {
  return contrast(hex, '#000000') >= contrast(hex, '#FFFFFF') ? '#000000' : '#FFFFFF';
}

/** WCAG 2 contrast ratio between two #RRGGBB colours. */
export function contrast(a: string, b: string): number {
  const [la, lb] = [luminance(a), luminance(b)];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function luminance(hex: string): number {
  const channel = (i: number): number => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

const newToken = (): string => randomBytes(16).toString('hex');

function conflicts(error: unknown): never {
  const constraint = (error as { constraint?: string }).constraint;
  if (constraint === 'white_label_brand_seller_unique') {
    throw new ConflictException('That seller already has a brand.');
  }
  if (constraint === 'white_label_brand_domain_unique') {
    throw new ConflictException('Another brand already has that domain.');
  }
  throw error;
}

async function brandById(client: PoolClient, id: string): Promise<BrandRow | null> {
  const { rows } = await client.query<BrandRow>(`SELECT ${COLUMNS} FROM white_label_brand b WHERE b.id = $1`, [id]);
  return rows[0] ?? null;
}

async function lockedBrand(client: PoolClient, id: string): Promise<BrandRow> {
  const { rows } = await client.query<BrandRow>(`SELECT ${COLUMNS} FROM white_label_brand b WHERE b.id = $1 FOR UPDATE`, [id]);
  const row = rows[0];
  if (!row) throw new NotFoundException('No such brand.');
  return row;
}

async function platformBranch(client: PoolClient): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    'SELECT id FROM branch WHERE tenant_id = app_current_tenant_id() ORDER BY created_at, id LIMIT 1',
  );
  const branch = rows[0];
  if (!branch) throw new ConflictException('The platform has no campus to file this under.');
  return branch.id;
}

function toBrand(row: BrandRow, seller: { tenantId: string; name: string; slug: string } | undefined): Brand {
  return {
    id: row.id,
    name: row.name,
    logoUrl: row.logo_url,
    colours: row.colours,
    domain: row.domain,
    verification: {
      recordName: row.domain ? `${VERIFY_LABEL}.${row.domain}` : null,
      recordValue: `${VERIFY_PREFIX}${row.verify_token}`,
    },
    domainVerifiedAt: row.domain_verified_at?.toISOString() ?? null,
    showMarketplace: row.show_marketplace,
    state: row.state,
    seller: seller ?? { tenantId: row.seller_tenant_id, name: 'Unknown seller', slug: '' },
    live: row.state === 'active' && row.domain_verified_at !== null,
    updatedAt: row.updated_at.toISOString(),
  };
}
