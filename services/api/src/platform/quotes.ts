import {
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Injectable,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  UnprocessableEntityException,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { gst, GST_BP } from './billing';
import { PlatformPermissionGuard, RequirePlatformPermission } from './platform-permission';
import { caller, platformBranch, readRoster, TENANTS_MODULE } from './plans.service';
import { PLUG_IN_MODULE_KEYS, plugInModule, type PlugInModuleKey } from './plug-in-modules';
import { PRODUCT_KEYS, PRODUCTS, type ProductKey } from './products';
import { readModulePrices, readPrices } from './products.service';

/**
 * Quotes for a principal (S4-PLT-36, META-88).
 *
 * Pick products, the optional modules inside them, and a student count; the
 * price is the products' per-student bases plus each module's add-on (DEC-10,
 * the same rule as the MRR, S4-API-42), times the students, a month and a
 * year, with GST at 18% shown beside it. Saved against a lead or a school,
 * numbered per year, valid until a date, in the language the principal reads.
 *
 * The lines keep the price each item was quoted at, so a price changed next
 * week does not change a quote sent this week. Insert-only: revising one is
 * a new quote. Every quote is audited in the same transaction. All of it is
 * the platform's: a school reads none of it.
 */

const ENTITY = 'platform_quote';
/** How long a quote holds when the operator does not say. */
const DEFAULT_VALID_DAYS = 30;
/** The languages a quote prints in, in the order the builder offers them. */
const QUOTE_LANGUAGES = ['en', 'ta', 'hi'] as const;
type QuoteLanguage = (typeof QUOTE_LANGUAGES)[number];

// ------------------------------------------------------------------- DTOs

export class CreateQuote {
  @ApiProperty({ enum: PRODUCT_KEYS, isArray: true })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(5)
  @IsIn(PRODUCT_KEYS, { each: true })
  products!: ProductKey[];

  @ApiProperty({
    enum: PLUG_IN_MODULE_KEYS,
    isArray: true,
    description: 'Optional modules included. Each must belong to a product picked; core ones come with the product.',
  })
  @IsArray()
  @ArrayMaxSize(14)
  @IsIn(PLUG_IN_MODULE_KEYS, { each: true })
  modules!: PlugInModuleKey[];

  @ApiProperty({ minimum: 1, maximum: 100000 }) @IsInt() @Min(1) @Max(100_000) students!: number;

  @ApiPropertyOptional({ format: 'uuid', description: 'The lead it is for. Exactly one of leadId and schoolId.' })
  @IsOptional()
  @IsUUID()
  leadId?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'The school it is for. Exactly one of leadId and schoolId.' })
  @IsOptional()
  @IsUUID()
  schoolId?: string;

  @ApiPropertyOptional({ enum: QUOTE_LANGUAGES, default: 'en', description: 'The language the quote is printed in.' })
  @IsOptional()
  @IsIn(QUOTE_LANGUAGES)
  language?: QuoteLanguage;

  @ApiPropertyOptional({ format: 'date', description: `Valid until this day. Omitted: ${DEFAULT_VALID_DAYS} days from today.` })
  @IsOptional()
  @IsISO8601({ strict: true })
  validUntil?: string;

  @ApiPropertyOptional({ maxLength: 1000 }) @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

export class QuoteLine {
  @ApiProperty({ enum: ['product', 'module'] }) kind!: 'product' | 'module';
  @ApiProperty() key!: string;
  @ApiProperty({ description: 'Per student a month, in paise, as quoted. 0 when it had no price yet.' })
  perStudentMonthPaise!: number;
}

export class Quote {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'Q-2026-0001' }) number!: string;
  @ApiProperty({ format: 'uuid', nullable: true, type: String }) leadId!: string | null;
  @ApiProperty({ format: 'uuid', nullable: true, type: String }) schoolId!: string | null;
  @ApiProperty() recipientName!: string;
  @ApiProperty() students!: number;
  @ApiProperty({ enum: QUOTE_LANGUAGES }) language!: QuoteLanguage;
  @ApiProperty({ type: [QuoteLine] }) lines!: QuoteLine[];
  @ApiProperty() perStudentMonthPaise!: number;
  @ApiProperty({ description: 'Students x per student, a month, before GST.' }) monthlyPaise!: number;
  @ApiProperty() monthlyGstPaise!: number;
  @ApiProperty({ description: 'The monthly figure x 12, before GST.' }) yearlyPaise!: number;
  @ApiProperty() yearlyGstPaise!: number;
  @ApiProperty({ format: 'date' }) validUntil!: string;
  @ApiProperty({ description: 'Past its validity date.' }) expired!: boolean;
  @ApiProperty() note!: string;
  @ApiProperty() createdBy!: string;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
}

export class QuoteList {
  @ApiProperty({ type: [Quote] }) items!: Quote[];
  @ApiProperty({ description: 'GST rate shown on quotes, in basis points.' }) gstBasisPoints!: number;
}

// --------------------------------------------------------------- the price

export interface Priced {
  lines: QuoteLine[];
  perStudentMonthPaise: number;
  monthlyPaise: number;
  monthlyGstPaise: number;
  yearlyPaise: number;
  yearlyGstPaise: number;
}

/**
 * The price of a pick: each product's base, plus each optional module's
 * add-on, per student a month; times the students; a year is twelve months.
 * GST at 18% on each. The console runs the same arithmetic as you type
 * (QuoteBuilderScreen); this is the one that is saved.
 */
export function priceQuote(
  products: readonly ProductKey[],
  modules: readonly PlugInModuleKey[],
  students: number,
  prices: ReadonlyMap<string, number>,
  modulePrices: ReadonlyMap<string, number>,
): Priced {
  const lines: QuoteLine[] = [
    ...PRODUCT_KEYS.filter((k) => products.includes(k)).map((key) => ({
      kind: 'product' as const,
      key,
      perStudentMonthPaise: prices.get(key) ?? 0,
    })),
    ...PLUG_IN_MODULE_KEYS.filter((k) => modules.includes(k)).map((key) => ({
      kind: 'module' as const,
      key,
      perStudentMonthPaise: modulePrices.get(key) ?? 0,
    })),
  ];
  const perStudent = lines.reduce((sum, l) => sum + l.perStudentMonthPaise, 0);
  const monthly = perStudent * students;
  const tax = (amount: number) => {
    const g = gst(amount, null, '');
    return g.cgst + g.sgst + g.igst;
  };
  return {
    lines,
    perStudentMonthPaise: perStudent,
    monthlyPaise: monthly,
    monthlyGstPaise: tax(monthly),
    yearlyPaise: monthly * 12,
    yearlyGstPaise: tax(monthly * 12),
  };
}

// ------------------------------------------------------------- the service

interface QuoteRow {
  id: string;
  number: string;
  lead_id: string | null;
  school_id: string | null;
  recipient_name: string;
  students: number;
  language: QuoteLanguage;
  lines: QuoteLine[];
  per_student_month_paise: string;
  monthly_paise: string;
  monthly_gst_paise: string;
  yearly_paise: string;
  yearly_gst_paise: string;
  valid_until: string;
  note: string;
  created_by_label: string;
  created_at: Date;
  expired: boolean;
}

const COLUMNS = `id, number, lead_id, school_id, recipient_name, students, language, lines,
  per_student_month_paise, monthly_paise, monthly_gst_paise, yearly_paise, yearly_gst_paise,
  to_char(valid_until, 'YYYY-MM-DD') AS valid_until, note, created_by_label, created_at,
  valid_until < (now() AT TIME ZONE 'Asia/Kolkata')::date AS expired`;

const toQuote = (r: QuoteRow): Quote => ({
  id: r.id,
  number: r.number,
  leadId: r.lead_id,
  schoolId: r.school_id,
  recipientName: r.recipient_name,
  students: r.students,
  language: r.language,
  lines: r.lines,
  perStudentMonthPaise: Number(r.per_student_month_paise),
  monthlyPaise: Number(r.monthly_paise),
  monthlyGstPaise: Number(r.monthly_gst_paise),
  yearlyPaise: Number(r.yearly_paise),
  yearlyGstPaise: Number(r.yearly_gst_paise),
  validUntil: r.valid_until,
  expired: r.expired,
  note: r.note,
  createdBy: r.created_by_label,
  createdAt: r.created_at.toISOString(),
});

@Injectable()
export class QuotesService {
  constructor(private readonly db: DatabaseService) {}

  async list(): Promise<QuoteList> {
    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<QuoteRow>(
        `SELECT ${COLUMNS} FROM platform_quote ORDER BY created_at DESC, id DESC LIMIT 200`,
      );
      return { items: rows.map(toQuote), gstBasisPoints: GST_BP };
    });
  }

  async one(id: string): Promise<Quote> {
    return this.db.withCurrentTenant(async (client) => readQuote(client, id));
  }

  async create(body: CreateQuote): Promise<Quote> {
    const me = caller();
    if ((body.leadId === undefined) === (body.schoolId === undefined)) {
      throw new UnprocessableEntityException('A quote is for a lead or for a school: name exactly one.');
    }
    for (const key of body.modules) {
      const m = plugInModule(key);
      if (m.core) {
        throw new UnprocessableEntityException(`${m.name} is core: it comes with ${PRODUCTS[m.product].name}.`);
      }
      if (!body.products.includes(m.product)) {
        throw new UnprocessableEntityException(`${m.name} is part of ${PRODUCTS[m.product].name}, which is not in the quote.`);
      }
    }
    const products = [...new Set(body.products)];
    const modules = [...new Set(body.modules)];

    const id = await this.db.mutate(async (client, audit) => {
      const branchId = await platformBranch(client);
      const recipient = body.leadId ? await leadName(client, body.leadId) : await schoolName(client, body.schoolId!);

      const { rows: today } = await client.query<{ day: string; year: string; until: string }>(
        `SELECT to_char(d, 'YYYY-MM-DD') AS day, to_char(d, 'YYYY') AS year,
                to_char(d + $1::int, 'YYYY-MM-DD') AS until
           FROM (SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date AS d) t`,
        [DEFAULT_VALID_DAYS],
      );
      const { day, year, until } = today[0]!;
      const validUntil = body.validUntil ? body.validUntil.slice(0, 10) : until;
      if (validUntil < day) throw new UnprocessableEntityException('A quote is valid until today or later.');

      const priced = priceQuote(products, modules, body.students, await readPrices(client), await readModulePrices(client));

      // Numbers take turns, so there is no gap and no twin.
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended('platform_quote_number', 0))");
      const { rows: next } = await client.query<{ n: number }>(
        `SELECT coalesce(max(substring(number FROM '^Q-[0-9]{4}-([0-9]+)$')::int), 0) + 1 AS n
           FROM platform_quote WHERE number LIKE $1`,
        [`Q-${year}-%`],
      );
      const number = `Q-${year}-${String(next[0]!.n).padStart(4, '0')}`;

      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO platform_quote
           (tenant_id, branch_id, number, lead_id, school_id, recipient_name, students, language, lines,
            per_student_month_paise, monthly_paise, monthly_gst_paise, yearly_paise, yearly_gst_paise,
            valid_until, note, created_by, created_by_label)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11, $12, $13, $14, $15, $16, $17)
         RETURNING id`,
        [
          branchId,
          number,
          body.leadId ?? null,
          body.schoolId ?? null,
          recipient,
          body.students,
          body.language ?? 'en',
          JSON.stringify(priced.lines),
          priced.perStudentMonthPaise,
          priced.monthlyPaise,
          priced.monthlyGstPaise,
          priced.yearlyPaise,
          priced.yearlyGstPaise,
          validUntil,
          (body.note ?? '').trim(),
          me.userId,
          me.label,
        ],
      );
      const made = rows[0];
      if (!made) throw new ConflictException('The quote could not be recorded.');
      audit({
        action: 'quote.created',
        entityType: ENTITY,
        entityId: made.id,
        branchId,
        summary: `Quote ${number} for ${recipient}: ${body.students} students, ${priced.monthlyPaise} paise a month before GST`,
        after: { number, leadId: body.leadId ?? null, schoolId: body.schoolId ?? null, products, modules, ...priced, validUntil },
      });
      return made.id;
    });
    return this.one(id);
  }
}

async function readQuote(client: PoolClient, id: string): Promise<Quote> {
  const { rows } = await client.query<QuoteRow>(`SELECT ${COLUMNS} FROM platform_quote WHERE id = $1`, [id]);
  const row = rows[0];
  if (!row) throw new NotFoundException('No such quote.');
  return toQuote(row);
}

async function leadName(client: PoolClient, leadId: string): Promise<string> {
  const { rows } = await client.query<{ school_name: string }>('SELECT school_name FROM platform_lead WHERE id = $1', [leadId]);
  if (!rows[0]) throw new NotFoundException('No such lead.');
  return rows[0].school_name;
}

async function schoolName(client: PoolClient, schoolId: string): Promise<string> {
  const school = (await readRoster(client)).find((r) => r.id === schoolId);
  if (!school) throw new NotFoundException('No such school.');
  return school.name;
}

// ------------------------------------------------------------- the routes

@ApiTags('platform')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform/quotes', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class QuotesController {
  constructor(private readonly quotes: QuotesService) {}

  @Get()
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'R' })
  @ApiOperation({ operationId: 'listQuotes', summary: 'Quotes, newest first, with their totals and validity' })
  @ApiOkResponse({ type: QuoteList })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_tenants.' })
  list(): Promise<QuoteList> {
    return this.quotes.list();
  }

  @Get(':id')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'R' })
  @ApiOperation({ operationId: 'getQuote', summary: 'One quote with its lines, to print' })
  @ApiOkResponse({ type: Quote })
  @ApiNotFoundResponse({ description: 'No such quote.' })
  one(@Param('id', ParseUUIDPipe) id: string): Promise<Quote> {
    return this.quotes.one(id);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'W' })
  @ApiOperation({
    operationId: 'createQuote',
    summary: 'Price products, optional modules and a student count for a lead or a school, and save it numbered. Audited.',
  })
  @ApiOkResponse({ type: Quote })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding W on platform_tenants.' })
  @ApiNotFoundResponse({ description: 'No such lead or school.' })
  @ApiUnprocessableEntityResponse({
    description: 'Neither or both of lead and school, a core module, a module outside the products picked, or a past date.',
  })
  create(@Body() body: CreateQuote): Promise<Quote> {
    return this.quotes.create(body);
  }
}
