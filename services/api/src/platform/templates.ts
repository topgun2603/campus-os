import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Injectable,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { currentRequestId } from '../observability/request-context';
import { GradeBand, GradeBandInput } from '../exams/grading.dto';
import { bandsProblem, normalise, PRESETS, type Band } from '../exams/grading';
import { GST_STATES } from '../tax/gstin';
import { PlatformPermissionGuard, RequirePlatformPermission } from './platform-permission';
import { TENANTS_MODULE } from './plans.service';
import { BOARDS, type Board } from './schools.dto';

/**
 * Board templates and state holiday calendars (owner, 2026-11-02, S4-PLT-38).
 *
 * So a new school is set up in an hour. Per board: the subjects, the classes
 * and which subjects each takes, a grading scale, and the report-card terms.
 * Per state: the public holidays, on top of the three national ones every
 * state keeps. Opening a school applies its board and state (S4-PLT-10); an
 * operator can re-apply them later, after a preview.
 *
 * Applying only adds. A class, subject, link, scale or holiday the school
 * already has is kept as it is - re-applying to a school that has set itself
 * up changes nothing it chose. Every class the template names ends with one
 * section "A" (students and attendance hang off a section, so a school with
 * none cannot enrol anyone) unless it already has a section of any name, and
 * the template's terms become the school's academic_term rows (S4-API-69).
 */
const IST = 5.5 * 3_600_000;

export interface TemplateBody {
  subjects: { code: string; name: string }[];
  classes: { name: string; ordinal: number; subjects: string[] }[];
  grading: { name: string; bands: Band[] };
  terms: string[];
}

const S = (code: string, name: string) => ({ code, name });
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const cbse9 = PRESETS.find((p) => p.key === 'cbse_9_point')!.bands;
/** A plain five-band scale for the boards with no nine-point convention. Pass at 35%. */
const FIVE_BAND: Band[] = [
  { label: 'A', minPct: 80, maxPct: 100, gradePoint: null, passes: true, remark: 'Excellent' },
  { label: 'B', minPct: 65, maxPct: 80, gradePoint: null, passes: true, remark: 'Very good' },
  { label: 'C', minPct: 50, maxPct: 65, gradePoint: null, passes: true, remark: 'Good' },
  { label: 'D', minPct: 35, maxPct: 50, gradePoint: null, passes: true, remark: 'Pass' },
  { label: 'E', minPct: 0, maxPct: 35, gradePoint: null, passes: false, remark: 'Needs improvement' },
];

function kgTo12(
  name: (n: number) => string,
  early: string[],
  middle: string[],
  senior: string[],
): TemplateBody['classes'] {
  return [
    { name: 'LKG', ordinal: -1, subjects: ['ENG', 'MATH', 'EVS'] },
    { name: 'UKG', ordinal: 0, subjects: ['ENG', 'MATH', 'EVS'] },
    ...range(1, 5).map((n) => ({ name: name(n), ordinal: n, subjects: early })),
    ...range(6, 10).map((n) => ({ name: name(n), ordinal: n, subjects: middle })),
    ...range(11, 12).map((n) => ({ name: name(n), ordinal: n, subjects: senior })),
  ];
}

/** What a board starts from until an operator edits it. */
export const DEFAULT_TEMPLATES: Record<Board, TemplateBody> = {
  cbse: {
    subjects: [
      S('ENG', 'English'), S('HIN', 'Hindi'), S('MATH', 'Mathematics'), S('EVS', 'Environmental Studies'),
      S('SCI', 'Science'), S('SST', 'Social Science'), S('SKT', 'Sanskrit'), S('CS', 'Computer Science'),
      S('PHY', 'Physics'), S('CHEM', 'Chemistry'), S('BIO', 'Biology'), S('ACC', 'Accountancy'),
      S('BST', 'Business Studies'), S('ECO', 'Economics'), S('PE', 'Physical Education'), S('ART', 'Art Education'),
    ],
    classes: kgTo12(
      (n) => `Class ${n}`,
      ['ENG', 'HIN', 'MATH', 'EVS', 'CS', 'PE', 'ART'],
      ['ENG', 'HIN', 'MATH', 'SCI', 'SST', 'SKT', 'CS', 'PE', 'ART'],
      ['ENG', 'MATH', 'PHY', 'CHEM', 'BIO', 'CS', 'ACC', 'BST', 'ECO', 'PE'],
    ),
    grading: { name: 'CBSE nine-point scale', bands: [...cbse9] },
    terms: ['Term 1', 'Term 2'],
  },
  icse: {
    subjects: [
      S('ENG', 'English'), S('HIN', 'Hindi'), S('MATH', 'Mathematics'), S('EVS', 'Environmental Studies'),
      S('PHY', 'Physics'), S('CHEM', 'Chemistry'), S('BIO', 'Biology'), S('HCV', 'History and Civics'),
      S('GEO', 'Geography'), S('CA', 'Computer Applications'), S('COM', 'Commerce'), S('ECO', 'Economics'),
      S('ACC', 'Accounts'), S('PE', 'Physical Education'), S('ART', 'Art'),
    ],
    classes: kgTo12(
      (n) => `Class ${n}`,
      ['ENG', 'HIN', 'MATH', 'EVS', 'CA', 'PE', 'ART'],
      ['ENG', 'HIN', 'MATH', 'PHY', 'CHEM', 'BIO', 'HCV', 'GEO', 'CA', 'PE', 'ART'],
      ['ENG', 'MATH', 'PHY', 'CHEM', 'BIO', 'CA', 'COM', 'ECO', 'ACC', 'PE'],
    ),
    grading: { name: 'Five-band scale', bands: FIVE_BAND },
    terms: ['First term', 'Second term'],
  },
  state: {
    subjects: [
      S('LANG1', 'First language'), S('ENG', 'English'), S('MATH', 'Mathematics'), S('EVS', 'Environmental Studies'),
      S('SCI', 'Science'), S('SS', 'Social Science'), S('PHY', 'Physics'), S('CHEM', 'Chemistry'),
      S('BIO', 'Biology'), S('CS', 'Computer Science'), S('COM', 'Commerce'), S('ACC', 'Accountancy'),
      S('ECO', 'Economics'), S('PE', 'Physical Education'),
    ],
    classes: kgTo12(
      (n) => `Std ${n}`,
      ['LANG1', 'ENG', 'MATH', 'EVS', 'PE'],
      ['LANG1', 'ENG', 'MATH', 'SCI', 'SS', 'PE'],
      ['LANG1', 'ENG', 'MATH', 'PHY', 'CHEM', 'BIO', 'CS', 'COM', 'ACC', 'ECO'],
    ),
    grading: { name: 'Five-band scale', bands: FIVE_BAND },
    terms: ['Quarterly', 'Half-yearly', 'Annual'],
  },
  ib: {
    subjects: [S('ENG', 'Language and Literature'), S('LANG2', 'Language Acquisition'), S('MATH', 'Mathematics'), S('SCI', 'Sciences'), S('IS', 'Individuals and Societies'), S('ART', 'Arts'), S('DES', 'Design'), S('PE', 'Physical and Health Education')],
    classes: range(1, 12).map((n) => ({ name: `Grade ${n}`, ordinal: n, subjects: ['ENG', 'LANG2', 'MATH', 'SCI', 'IS', 'ART', 'DES', 'PE'] })),
    grading: { name: 'Five-band scale', bands: FIVE_BAND },
    terms: ['Semester 1', 'Semester 2'],
  },
  igcse: {
    subjects: [S('ENG', 'English'), S('LANG2', 'Second language'), S('MATH', 'Mathematics'), S('PHY', 'Physics'), S('CHEM', 'Chemistry'), S('BIO', 'Biology'), S('CS', 'Computer Science'), S('BUS', 'Business Studies'), S('ECO', 'Economics'), S('PE', 'Physical Education')],
    classes: range(1, 12).map((n) => ({
      name: `Grade ${n}`,
      ordinal: n,
      subjects: n <= 8 ? ['ENG', 'LANG2', 'MATH', 'PHY', 'CHEM', 'BIO', 'CS', 'PE'] : ['ENG', 'LANG2', 'MATH', 'PHY', 'CHEM', 'BIO', 'CS', 'BUS', 'ECO', 'PE'],
    })),
    grading: { name: 'Five-band scale', bands: FIVE_BAND },
    terms: ['Term 1', 'Term 2', 'Term 3'],
  },
  other: {
    subjects: [S('ENG', 'English'), S('MATH', 'Mathematics'), S('EVS', 'Environmental Studies'), S('SCI', 'Science'), S('SS', 'Social Science'), S('PE', 'Physical Education')],
    classes: kgTo12((n) => `Class ${n}`, ['ENG', 'MATH', 'EVS', 'PE'], ['ENG', 'MATH', 'SCI', 'SS', 'PE'], ['ENG', 'MATH', 'SCI', 'SS', 'PE']),
    grading: { name: 'Five-band scale', bands: FIVE_BAND },
    terms: ['Term 1', 'Term 2'],
  },
};

/** The three holidays every state keeps, in academic year "2026-27". */
export function nationalHolidays(year: string): { date: string; title: string }[] {
  const start = Number(year.slice(0, 4));
  return [
    { date: `${start}-08-15`, title: 'Independence Day' },
    { date: `${start}-10-02`, title: 'Gandhi Jayanti' },
    { date: `${start + 1}-01-26`, title: 'Republic Day' },
  ];
}

/** April to March: the days an academic year covers. */
export const yearSpan = (year: string) => {
  const start = Number(year.slice(0, 4));
  return { from: `${start}-04-01`, to: `${start + 1}-03-31` };
};

export function academicYearNow(now = new Date()): string {
  const ist = new Date(now.getTime() + IST);
  const start = ist.getUTCMonth() >= 3 ? ist.getUTCFullYear() : ist.getUTCFullYear() - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

const YEAR = /^\d{4}-\d{2}$/;
const validYear = (y: string) => YEAR.test(y) && (Number(y.slice(0, 4)) + 1) % 100 === Number(y.slice(5));

/** What is wrong with a template, in a sentence, or null. */
export function templateProblem(t: TemplateBody): string | null {
  if (!t.subjects.length) return 'A template has at least one subject.';
  const codes = new Set<string>();
  for (const s of t.subjects) {
    if (!/^[A-Z0-9-]{1,12}$/.test(s.code)) return `${s.code || 'A subject code'} is not a code: capitals, digits and hyphens, up to 12.`;
    if (codes.has(s.code)) return `Two subjects are coded ${s.code}.`;
    if (!s.name.trim()) return `Subject ${s.code} has no name.`;
    codes.add(s.code);
  }
  if (!t.classes.length) return 'A template has at least one class.';
  const names = new Set<string>();
  const ordinals = new Set<number>();
  for (const c of t.classes) {
    if (!c.name.trim()) return 'Every class has a name.';
    if (names.has(c.name.trim())) return `Two classes are called ${c.name.trim()}.`;
    if (ordinals.has(c.ordinal)) return `Two classes share position ${c.ordinal}.`;
    names.add(c.name.trim());
    ordinals.add(c.ordinal);
    const unknown = c.subjects.find((code) => !codes.has(code));
    if (unknown) return `${c.name} takes ${unknown}, which is not one of the template's subjects.`;
  }
  if (!t.grading.name.trim()) return 'The grading scale has a name.';
  const bands = bandsProblem(normalise(t.grading.bands));
  if (bands) return bands;
  if (t.terms.some((x) => !x.trim())) return 'Every term has a name.';
  return null;
}

/** What the school already has, per campus. */
export interface SchoolState {
  campuses: {
    id: string;
    classes: Set<string>;
    subjects: Set<string>;
    links: Set<string>;
    closedDays: Set<string>;
    /** Names of classes that already hold at least one section. */
    sectioned: Set<string>;
    terms: Set<string>;
  }[];
  hasSchoolWideScale: boolean;
}

export class TemplateChange {
  @ApiProperty({ type: [String], description: 'Missing on at least one campus: will be added there.' }) add!: string[];
  @ApiProperty({ type: [String], description: 'Already on every campus: kept as it is.' }) kept!: string[];
}

export class HolidayLine {
  @ApiProperty({ format: 'date' }) date!: string;
  @ApiProperty() title!: string;
}

export class TemplatePlan {
  @ApiProperty({ format: 'uuid' }) schoolId!: string;
  @ApiProperty({ enum: BOARDS }) board!: Board;
  @ApiProperty({ nullable: true, type: String }) stateCode!: string | null;
  @ApiProperty({ example: '2026-27' }) academicYear!: string;
  @ApiProperty() campuses!: number;
  @ApiProperty({ type: TemplateChange }) classes!: TemplateChange;
  @ApiProperty({ type: TemplateChange }) subjects!: TemplateChange;
  @ApiProperty({ description: 'Class-and-subject pairs to add, across campuses.' }) links!: number;
  @ApiProperty({ enum: ['add', 'kept'], description: 'kept: the school already has a school-wide scale this year.' }) grading!: 'add' | 'kept';
  @ApiProperty() gradingName!: string;
  @ApiProperty({ type: [HolidayLine] }) holidaysToAdd!: HolidayLine[];
  @ApiProperty({ type: [HolidayLine], description: 'Already a closed day on every campus.' }) holidaysKept!: HolidayLine[];
  @ApiProperty({ description: 'Section A to add, across campuses: one per template class that has no section yet.' }) sectionsToAdd!: number;
  @ApiProperty({ type: TemplateChange, description: "The template's terms: missing on at least one campus (add) or already on all (kept)." }) terms!: TemplateChange;
  @ApiProperty({ type: [String], deprecated: true, description: 'Always empty: terms are applied now. Kept so older clients still load.' }) termsNotApplied!: string[];
  @ApiProperty({ description: 'False for a preview.' }) applied!: boolean;
}

/** The plan, from the template, the holidays and what the school has. Pure. */
export function planFor(
  input: { schoolId: string; board: Board; stateCode: string | null; academicYear: string },
  t: TemplateBody,
  holidays: { date: string; title: string }[],
  school: SchoolState,
): TemplatePlan {
  const everywhere = (has: (c: SchoolState['campuses'][number]) => boolean) => school.campuses.length > 0 && school.campuses.every(has);
  const split = (keys: string[], has: (c: SchoolState['campuses'][number], k: string) => boolean): TemplateChange => ({
    add: keys.filter((k) => !everywhere((c) => has(c, k))),
    kept: keys.filter((k) => everywhere((c) => has(c, k))),
  });
  let links = 0;
  for (const c of school.campuses) {
    for (const cls of t.classes) for (const code of cls.subjects) if (!c.links.has(`${cls.name.trim()}|${code}`)) links += 1;
  }
  let sectionsToAdd = 0;
  for (const c of school.campuses) for (const cls of t.classes) if (!c.sectioned.has(cls.name.trim())) sectionsToAdd += 1;
  const sorted = [...holidays].sort((a, b) => a.date.localeCompare(b.date));
  return {
    ...input,
    campuses: school.campuses.length,
    classes: split(t.classes.map((c) => c.name.trim()), (c, k) => c.classes.has(k)),
    subjects: split(t.subjects.map((s) => s.code), (c, k) => c.subjects.has(k)),
    links,
    grading: school.hasSchoolWideScale ? 'kept' : 'add',
    gradingName: t.grading.name,
    holidaysToAdd: sorted.filter((h) => !everywhere((c) => c.closedDays.has(h.date))),
    holidaysKept: sorted.filter((h) => everywhere((c) => c.closedDays.has(h.date))),
    sectionsToAdd,
    terms: split(t.terms.map((x) => x.trim()), (c, k) => c.terms.has(k)),
    termsNotApplied: [],
    applied: false,
  };
}

// ------------------------------------------------------------------ DTOs

class TemplateSubject {
  @ApiProperty({ example: 'MATH' }) @IsString() @Matches(/^[A-Z0-9-]{1,12}$/) code!: string;
  @ApiProperty({ example: 'Mathematics' }) @IsString() @MinLength(1) @MaxLength(80) name!: string;
}

class TemplateClass {
  @ApiProperty({ example: 'Class 8' }) @IsString() @MinLength(1) @MaxLength(40) name!: string;
  @ApiProperty({ example: 8, description: 'Sort position; LKG and UKG sit below 1.' }) @IsInt() @Min(-5) @Max(20) ordinal!: number;
  @ApiProperty({ type: [String], description: 'Subject codes this class takes.' }) @IsArray() @ArrayMaxSize(40) @IsString({ each: true }) subjects!: string[];
}

class TemplateGradingInput {
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(80) name!: string;
  @ApiProperty({ type: [GradeBandInput] }) @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => GradeBandInput) bands!: GradeBandInput[];
}

class TemplateGrading {
  @ApiProperty() name!: string;
  @ApiProperty({ type: [GradeBand] }) bands!: GradeBand[];
}

export class BoardTemplateInput {
  @ApiProperty({ type: [TemplateSubject] }) @IsArray() @ArrayMaxSize(60) @ValidateNested({ each: true }) @Type(() => TemplateSubject) subjects!: TemplateSubject[];
  @ApiProperty({ type: [TemplateClass] }) @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => TemplateClass) classes!: TemplateClass[];
  @ApiProperty({ type: TemplateGradingInput }) @ValidateNested() @Type(() => TemplateGradingInput) grading!: TemplateGradingInput;
  @ApiProperty({ type: [String] }) @IsArray() @ArrayMaxSize(6) @IsString({ each: true }) @MaxLength(40, { each: true }) terms!: string[];
}

export class BoardTemplate {
  @ApiProperty({ enum: BOARDS }) board!: Board;
  @ApiProperty({ description: 'False: the built-in template, never edited.' }) edited!: boolean;
  @ApiProperty({ nullable: true, type: String }) updatedBy!: string | null;
  @ApiProperty({ nullable: true, type: String, format: 'date-time' }) updatedAt!: string | null;
  @ApiProperty({ type: [TemplateSubject] }) subjects!: TemplateSubject[];
  @ApiProperty({ type: [TemplateClass] }) classes!: TemplateClass[];
  @ApiProperty({ type: TemplateGrading }) grading!: TemplateGrading;
  @ApiProperty({ type: [String] }) terms!: string[];
}

export class StateHoliday {
  @ApiProperty({ nullable: true, type: String, format: 'uuid', description: 'Null for a national holiday, which is not edited here.' }) id!: string | null;
  @ApiProperty({ format: 'date' }) date!: string;
  @ApiProperty() title!: string;
  @ApiProperty() national!: boolean;
}

export class StateCalendar {
  @ApiProperty({ example: '33' }) stateCode!: string;
  @ApiProperty({ example: 'Tamil Nadu' }) stateName!: string;
  @ApiProperty({ example: '2026-27' }) academicYear!: string;
  @ApiProperty({ type: [StateHoliday], description: 'Earliest first.' }) holidays!: StateHoliday[];
}

export class StateSummary {
  @ApiProperty() code!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ description: "The state's own holidays in the year, national ones apart." }) holidays!: number;
}

export class TemplateLibrary {
  @ApiProperty({ type: [BoardTemplate] }) boards!: BoardTemplate[];
  @ApiProperty({ type: [StateSummary] }) states!: StateSummary[];
  @ApiProperty({ example: '2026-27' }) academicYear!: string;
}

export class AddHoliday {
  @ApiProperty({ format: 'date' }) @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'date is a day, as 2027-01-15.' }) date!: string;
  @ApiProperty({ example: 'Pongal' }) @IsString() @MinLength(2) @MaxLength(120) title!: string;
}

export class ApplyTemplate {
  @ApiProperty({ enum: BOARDS }) @IsIn(BOARDS) board!: Board;
  @ApiPropertyOptional({ example: '33', description: 'The GST state code; its holidays are added. Without it, only the national ones.' })
  @IsOptional()
  @Matches(/^\d{2}$/)
  stateCode?: string;
  @ApiPropertyOptional({ example: '2026-27', description: 'The current academic year when left out.' })
  @IsOptional()
  @Matches(YEAR)
  academicYear?: string;
}

function caller(): string {
  const context = currentContext();
  if (!context?.userId) throw new UnauthorizedException('Sign-in required.');
  return context.actorLabel ?? 'The platform';
}

const firstBranch = `SELECT b.id FROM branch b WHERE b.tenant_id = app_current_tenant_id() ORDER BY b.created_at, b.id LIMIT 1`;

@Injectable()
export class TemplatesService {
  constructor(private readonly db: DatabaseService) {}

  private async templates(client: PoolClient): Promise<Map<Board, { body: TemplateBody; by: string; at: Date }>> {
    const { rows } = await client.query<{ board: Board; body: TemplateBody; updated_by_label: string; updated_at: Date }>(
      'SELECT board, body, updated_by_label, updated_at FROM platform_board_template',
    );
    return new Map(rows.map((r) => [r.board, { body: r.body, by: r.updated_by_label, at: r.updated_at }]));
  }

  async template(board: Board): Promise<TemplateBody> {
    const saved = await this.db.withCurrentTenant((client) => this.templates(client));
    return saved.get(board)?.body ?? DEFAULT_TEMPLATES[board];
  }

  async library(year = academicYearNow()): Promise<TemplateLibrary> {
    const span = yearSpan(year);
    const { saved, counts } = await this.db.withCurrentTenant(async (client) => ({
      saved: await this.templates(client),
      counts: (
        await client.query<{ state_code: string; n: string }>(
          'SELECT state_code, count(*) AS n FROM platform_state_holiday WHERE on_date BETWEEN $1 AND $2 GROUP BY state_code',
          [span.from, span.to],
        )
      ).rows,
    }));
    const n = new Map(counts.map((c) => [c.state_code, Number(c.n)]));
    return {
      academicYear: year,
      boards: BOARDS.map((board) => {
        const s = saved.get(board);
        const body = s?.body ?? DEFAULT_TEMPLATES[board];
        return {
          board,
          edited: Boolean(s),
          updatedBy: s?.by ?? null,
          updatedAt: s?.at.toISOString() ?? null,
          ...body,
          grading: { name: body.grading.name, bands: normalise(body.grading.bands) },
        };
      }),
      states: Object.entries(GST_STATES)
        .filter(([code]) => code !== '97' && code !== '99')
        .map(([code, name]) => ({ code, name, holidays: n.get(code) ?? 0 }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  }

  async save(board: Board, input: BoardTemplateInput): Promise<BoardTemplate> {
    const label = caller();
    const body: TemplateBody = {
      subjects: input.subjects.map((s) => ({ code: s.code.trim(), name: s.name.trim() })),
      classes: input.classes.map((c) => ({ name: c.name.trim(), ordinal: c.ordinal, subjects: [...new Set(c.subjects)] })),
      grading: { name: input.grading.name.trim(), bands: normalise(input.grading.bands) },
      terms: input.terms.map((x) => x.trim()),
    };
    const problem = templateProblem(body);
    if (problem) throw new BadRequestException(problem);
    await this.db.mutate(async (client, audit) => {
      const before = (await this.templates(client)).get(board)?.body ?? DEFAULT_TEMPLATES[board];
      await client.query(
        `INSERT INTO platform_board_template (tenant_id, branch_id, board, body, updated_by_label)
         SELECT app_current_tenant_id(), (${firstBranch}), $1, $2, $3
         ON CONFLICT (tenant_id, board) DO UPDATE SET body = excluded.body, updated_by_label = excluded.updated_by_label, updated_at = now()`,
        [board, JSON.stringify(body), label],
      );
      audit({
        action: 'template.saved',
        entityType: 'platform_board_template',
        summary: `The ${board.toUpperCase()} template: ${body.classes.length} classes, ${body.subjects.length} subjects, ${body.grading.name}`,
        before: { classes: before.classes.length, subjects: before.subjects.map((s) => s.code), grading: before.grading.name, terms: before.terms },
        after: { classes: body.classes.length, subjects: body.subjects.map((s) => s.code), grading: body.grading.name, terms: body.terms },
      });
    });
    return (await this.library()).boards.find((b) => b.board === board)!;
  }

  async holidays(stateCode: string, year = academicYearNow()): Promise<StateCalendar> {
    const name = GST_STATES[stateCode];
    if (!name) throw new NotFoundException('No such state.');
    if (!validYear(year)) throw new BadRequestException('The year is as 2026-27.');
    const span = yearSpan(year);
    const own = await this.db.withCurrentTenant(
      async (client) =>
        (
          await client.query<{ id: string; on_date: string; title: string }>(
            `SELECT id, on_date::text AS on_date, title FROM platform_state_holiday
              WHERE state_code = $1 AND on_date BETWEEN $2 AND $3`,
            [stateCode, span.from, span.to],
          )
        ).rows,
    );
    const holidays: StateHoliday[] = [
      ...nationalHolidays(year).map((h) => ({ id: null, date: h.date, title: h.title, national: true })),
      ...own.map((r) => ({ id: r.id, date: r.on_date, title: r.title, national: false })),
    ].sort((a, b) => a.date.localeCompare(b.date));
    return { stateCode, stateName: name, academicYear: year, holidays };
  }

  async addHoliday(stateCode: string, body: AddHoliday): Promise<StateCalendar> {
    const label = caller();
    const name = GST_STATES[stateCode];
    if (!name) throw new NotFoundException('No such state.');
    if (Number.isNaN(Date.parse(`${body.date}T00:00:00Z`))) throw new BadRequestException('date is a day, as 2027-01-15.');
    if (nationalHolidays(academicYearNow(new Date(`${body.date}T12:00:00Z`))).some((h) => h.date === body.date)) {
      throw new BadRequestException('That is a national holiday; every state already has it.');
    }
    await this.db.mutate(async (client, audit) => {
      const { rowCount } = await client.query(
        `INSERT INTO platform_state_holiday (tenant_id, branch_id, state_code, on_date, title, updated_by_label)
         SELECT app_current_tenant_id(), (${firstBranch}), $1, $2, $3, $4
         ON CONFLICT (tenant_id, state_code, on_date) DO UPDATE SET title = excluded.title, updated_by_label = excluded.updated_by_label, updated_at = now()`,
        [stateCode, body.date, body.title.trim(), label],
      );
      audit({
        action: 'template.holiday_set',
        entityType: 'platform_state_holiday',
        summary: `${name}: ${body.title.trim()} on ${body.date}`,
        after: { stateCode, date: body.date, title: body.title.trim(), rows: rowCount },
      });
    });
    return this.holidays(stateCode, academicYearNow(new Date(`${body.date}T12:00:00Z`)));
  }

  async removeHoliday(stateCode: string, id: string): Promise<StateCalendar> {
    caller();
    const year = await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ on_date: string; title: string }>(
        'DELETE FROM platform_state_holiday WHERE id = $1 AND state_code = $2 RETURNING on_date::text AS on_date, title',
        [id, stateCode],
      );
      const gone = rows[0];
      if (!gone) throw new NotFoundException('No such holiday.');
      audit({
        action: 'template.holiday_removed',
        entityType: 'platform_state_holiday',
        entityId: id,
        summary: `${GST_STATES[stateCode] ?? stateCode}: removed ${gone.title} on ${gone.on_date}`,
        before: { stateCode, date: gone.on_date, title: gone.title },
      });
      return academicYearNow(new Date(`${gone.on_date}T12:00:00Z`));
    });
    return this.holidays(stateCode, year);
  }

  private async schoolState(schoolId: string, year: string, dates: string[]): Promise<SchoolState> {
    return this.db.withTenant(schoolId, async (client) => {
      const branches = (await client.query<{ id: string }>('SELECT id FROM branch ORDER BY created_at, id')).rows;
      const campuses: SchoolState['campuses'] = [];
      for (const b of branches) {
        const classes = (await client.query<{ name: string }>('SELECT name FROM class WHERE branch_id = $1 AND academic_year = $2', [b.id, year])).rows;
        const subjects = (await client.query<{ code: string }>('SELECT code FROM subject WHERE branch_id = $1 AND academic_year = $2', [b.id, year])).rows;
        const links = (
          await client.query<{ name: string; code: string }>(
            `SELECT c.name, s.code FROM class_subject cs JOIN class c ON c.id = cs.class_id JOIN subject s ON s.id = cs.subject_id
              WHERE c.branch_id = $1 AND c.academic_year = $2`,
            [b.id, year],
          )
        ).rows;
        const closed = (
          await client.query<{ d: string }>(
            `SELECT d::text AS d FROM unnest($2::date[]) AS d
              WHERE EXISTS (SELECT 1 FROM school_calendar_entry e
                             WHERE e.branch_id = $1 AND e.school_closed AND d BETWEEN e.starts_on AND e.ends_on)`,
            [b.id, dates],
          )
        ).rows;
        const sectioned = (
          await client.query<{ name: string }>(
            `SELECT DISTINCT c.name FROM class c JOIN section s ON s.class_id = c.id
              WHERE c.branch_id = $1 AND c.academic_year = $2`,
            [b.id, year],
          )
        ).rows;
        const terms = (await client.query<{ name: string }>('SELECT name FROM academic_term WHERE branch_id = $1 AND academic_year = $2', [b.id, year])).rows;
        campuses.push({
          sectioned: new Set(sectioned.map((r) => r.name)),
          terms: new Set(terms.map((r) => r.name)),
          id: b.id,
          classes: new Set(classes.map((r) => r.name)),
          subjects: new Set(subjects.map((r) => r.code)),
          links: new Set(links.map((r) => `${r.name}|${r.code}`)),
          closedDays: new Set(closed.map((r) => r.d)),
        });
      }
      const scale = await client.query(
        "SELECT 1 FROM grading_scale WHERE academic_year = $1 AND status = 'active' AND min_class_ordinal IS NULL",
        [year],
      );
      return { campuses, hasSchoolWideScale: (scale.rowCount ?? 0) > 0 };
    });
  }

  private async inputs(schoolId: string, body: ApplyTemplate) {
    const year = body.academicYear ?? academicYearNow();
    if (!validYear(year)) throw new BadRequestException('The year is as 2026-27.');
    const { rows } = await this.db.withCurrentTenant((client) =>
      client.query<{ name: string }>('SELECT name FROM app_platform_school_roster() WHERE id = $1', [schoolId]),
    );
    const school = rows[0];
    if (!school) throw new NotFoundException('No such school.');
    const t = await this.template(body.board);
    const holidays = body.stateCode
      ? (await this.holidays(body.stateCode, year)).holidays.map((h) => ({ date: h.date, title: h.title }))
      : nationalHolidays(year);
    const input = { schoolId, board: body.board, stateCode: body.stateCode ?? null, academicYear: year };
    return { year, schoolName: school.name, t, holidays, input };
  }

  async preview(schoolId: string, body: ApplyTemplate): Promise<TemplatePlan> {
    const { year, t, holidays, input } = await this.inputs(schoolId, body);
    return planFor(input, t, holidays, await this.schoolState(schoolId, year, holidays.map((h) => h.date)));
  }

  /**
   * Adds what the plan says, in the school's own tenant and trail, then
   * records it in the platform's. Idempotent: a second run adds nothing.
   */
  async apply(schoolId: string, body: ApplyTemplate, labelOverride?: string): Promise<TemplatePlan> {
    const label = labelOverride ?? caller();
    const { year, schoolName, t, holidays, input } = await this.inputs(schoolId, body);
    const plan = planFor(input, t, holidays, await this.schoolState(schoolId, year, holidays.map((h) => h.date)));
    await this.db.mutateAsTenant(
      { tenantId: schoolId, actorLabel: `${label} (platform)`, requestId: currentRequestId() },
      async (client, audit) => {
        const branches = (await client.query<{ id: string }>('SELECT id FROM branch ORDER BY created_at, id')).rows;
        for (const b of branches) {
          for (const [i, s] of t.subjects.entries()) {
            await client.query(
              `INSERT INTO subject (tenant_id, branch_id, academic_year, code, name, ordinal)
               VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT ON CONSTRAINT subject_unique_per_year DO NOTHING`,
              [schoolId, b.id, year, s.code, s.name, i + 1],
            );
          }
          for (const c of t.classes) {
            await client.query(
              `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
               VALUES ($1, $2, $3, $4, $5) ON CONFLICT ON CONSTRAINT class_unique_per_year DO NOTHING`,
              [schoolId, b.id, year, c.name, c.ordinal],
            );
            await client.query(
              `INSERT INTO class_subject (tenant_id, class_id, subject_id)
               SELECT $1, c.id, s.id FROM class c JOIN subject s ON s.branch_id = c.branch_id AND s.academic_year = c.academic_year
                WHERE c.branch_id = $2 AND c.academic_year = $3 AND c.name = $4 AND s.code = ANY($5::text[])
               ON CONFLICT DO NOTHING`,
              [schoolId, b.id, year, c.name, c.subjects],
            );
            // Enrolment needs a section: give a class with none its section A.
            await client.query(
              `INSERT INTO section (tenant_id, class_id, name)
               SELECT $1, c.id, 'A' FROM class c
                WHERE c.branch_id = $2 AND c.academic_year = $3 AND c.name = $4
                  AND NOT EXISTS (SELECT 1 FROM section x WHERE x.class_id = c.id)
               ON CONFLICT ON CONSTRAINT section_unique_per_class DO NOTHING`,
              [schoolId, b.id, year, c.name],
            );
          }
          for (const [i, name] of t.terms.entries()) {
            await client.query(
              `INSERT INTO academic_term (tenant_id, branch_id, academic_year, name, ordinal)
               VALUES ($1, $2, $3, $4, $5) ON CONFLICT ON CONSTRAINT academic_term_unique_per_year DO NOTHING`,
              [schoolId, b.id, year, name.trim(), i + 1],
            );
          }
          for (const h of holidays) {
            await client.query(
              `INSERT INTO school_calendar_entry (tenant_id, branch_id, kind, title, starts_on, ends_on, created_by_label, updated_by_label)
               SELECT $1, $2, 'holiday', $3, $4::date, $4::date, $5, $5
                WHERE NOT EXISTS (SELECT 1 FROM school_calendar_entry e
                                   WHERE e.branch_id = $2 AND e.school_closed AND $4::date BETWEEN e.starts_on AND e.ends_on)`,
              [schoolId, b.id, h.title, h.date, `${label} (platform)`],
            );
          }
        }
        if (plan.grading === 'add') {
          await client.query(
            `INSERT INTO grading_scale (tenant_id, name, academic_year, bands, created_by_label)
             VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`,
            [schoolId, t.grading.name, year, JSON.stringify(normalise(t.grading.bands)), `${label} (platform)`],
          );
        }
        audit({
          action: 'school.template_applied',
          entityType: 'tenant',
          entityId: schoolId,
          summary: `The ${body.board.toUpperCase()} template for ${year}: ${plan.classes.add.length} classes, ${plan.subjects.add.length} subjects, ${plan.holidaysToAdd.length} holidays, ${plan.sectionsToAdd} sections, ${plan.terms.add.length} terms added`,
          after: { board: body.board, stateCode: body.stateCode ?? null, academicYear: year, added: { classes: plan.classes.add, subjects: plan.subjects.add, links: plan.links, sections: plan.sectionsToAdd, terms: plan.terms.add, grading: plan.grading, holidays: plan.holidaysToAdd.length } },
        });
      },
    );
    if (!labelOverride) {
      await this.db.mutate((_client, audit) => {
        audit({
          action: 'template.applied',
          entityType: 'tenant',
          entityId: schoolId,
          summary: `Applied the ${body.board.toUpperCase()} template${body.stateCode ? ` and ${GST_STATES[body.stateCode]} holidays` : ''} to ${schoolName} for ${year}`,
          after: { board: body.board, stateCode: body.stateCode ?? null, academicYear: year },
        });
        return Promise.resolve();
      });
    }
    return { ...plan, applied: true };
  }
}

@ApiTags('platform')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'platform/templates', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class TemplatesController {
  constructor(private readonly templates: TemplatesService) {}

  @Get()
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'R' })
  @ApiOperation({ operationId: 'getTemplateLibrary', summary: "Every board's template, and how many holidays each state has this year" })
  @ApiQuery({ name: 'year', required: false, type: String })
  @ApiOkResponse({ type: TemplateLibrary })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding platform_tenants.' })
  library(@Query('year') year?: string): Promise<TemplateLibrary> {
    if (year && !validYear(year)) throw new BadRequestException('The year is as 2026-27.');
    return this.templates.library(year);
  }

  @Put('boards/:board')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'A' })
  @ApiOperation({ operationId: 'saveBoardTemplate', summary: "Replace a board's template. Checked whole, audited; applies to schools opened or re-applied after." })
  @ApiOkResponse({ type: BoardTemplate })
  @ApiBadRequestResponse({ description: 'A duplicate code or class, a class taking an unknown subject, or bands that do not tile 0 to 100.' })
  save(@Param('board') board: string, @Body() body: BoardTemplateInput): Promise<BoardTemplate> {
    if (!(BOARDS as readonly string[]).includes(board)) throw new NotFoundException('No such board.');
    return this.templates.save(board as Board, body);
  }

  @Get('states/:stateCode')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'R' })
  @ApiOperation({ operationId: 'getStateHolidays', summary: "A state's holidays in an academic year, the national ones included" })
  @ApiQuery({ name: 'year', required: false, type: String })
  @ApiOkResponse({ type: StateCalendar })
  holidays(@Param('stateCode') stateCode: string, @Query('year') year?: string): Promise<StateCalendar> {
    return this.templates.holidays(stateCode, year);
  }

  @Post('states/:stateCode/holidays')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'A' })
  @ApiOperation({ operationId: 'addStateHoliday', summary: 'Add a holiday to a state, or rename the one on that day. Audited.' })
  @ApiOkResponse({ type: StateCalendar })
  addHoliday(@Param('stateCode') stateCode: string, @Body() body: AddHoliday): Promise<StateCalendar> {
    return this.templates.addHoliday(stateCode, body);
  }

  @Delete('states/:stateCode/holidays/:id')
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'A' })
  @ApiOperation({ operationId: 'removeStateHoliday', summary: "Remove a state's holiday. Schools that already have it keep it. Audited." })
  @ApiOkResponse({ type: StateCalendar })
  removeHoliday(@Param('stateCode') stateCode: string, @Param('id', ParseUUIDPipe) id: string): Promise<StateCalendar> {
    return this.templates.removeHoliday(stateCode, id);
  }

  @Post('schools/:schoolId/preview')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'R' })
  @ApiOperation({ operationId: 'previewTemplate', summary: 'What applying a board and state to a school would add, and what it already has. Writes nothing.' })
  @ApiOkResponse({ type: TemplatePlan })
  preview(@Param('schoolId', ParseUUIDPipe) schoolId: string, @Body() body: ApplyTemplate): Promise<TemplatePlan> {
    return this.templates.preview(schoolId, body);
  }

  @Post('schools/:schoolId/apply')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: TENANTS_MODULE, level: 'A' })
  @ApiOperation({
    operationId: 'applyTemplate',
    summary: "Add a board's classes, subjects and scale, and a state's holidays, to a school. Only adds; audited in both trails.",
  })
  @ApiOkResponse({ type: TemplatePlan })
  apply(@Param('schoolId', ParseUUIDPipe) schoolId: string, @Body() body: ApplyTemplate): Promise<TemplatePlan> {
    return this.templates.apply(schoolId, body);
  }
}
