import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { ScopeService } from '../authz/scope.service';
import { rupees } from '../finance/finance.service';
import { raiseLeaveCovers, withdrawLeaveCovers } from '../timetable/leave-covers';
import type {
  AddPayslip,
  DeleteStaff,
  DraftedPayroll,
  DraftOmission,
  DraftSkip,
  UpdateStaff,
  StaffMember,
  CreatePayrollRun,
  CreateStaff,
  LeaveDecision,
  LeaveQuery,
  LeavePage,
  LeaveRequest,
  LeaveType,
  SalaryComponent,
  PayrollDecision,
  PayrollRun,
  PayrollRunDetail,
  Payslip,
  RequestLeave,
  SalaryLine,
  SetSalaryLine,
  StaffFormOptions,
  StaffPage,
  StaffQuery,
} from './staff.dto';

/**
 * Staff, payroll and leave.
 *
 * The same division of labour as admissions: the invariants live in the
 * database and this service translates its refusals into answers a screen
 * can act on. There are three worth naming, and none of them is
 * re-implemented here.
 *
 * A paid payroll run is sealed by a trigger. Two approved leaves for one
 * person cannot overlap, enforced by an exclusion constraint - which is the
 * one that matters, because checking it with a SELECT first is a race two
 * approvers can both win. And a payslip's totals are the sum of its lines,
 * kept by the same trigger that keeps a run's totals from its payslips.
 */

const DEFAULT_PAGE_SIZE = 25;

interface StaffRow {
  id: string;
  employee_no: string;
  full_name: string;
  category: string | null;
  designation: string | null;
  status: string;
  joined_on: string;
  left_on: string | null;
  department: string | null;
  phone: string | null;
  email: string | null;
  status_note: string | null;
  branch_id: string;
  user_id: string | null;
  has_login: boolean;
  login_phone: string | null;
  gender: string | null;
  date_of_birth: string | null;
  blood_group: string | null;
  father_or_spouse_name: string | null;
  address: string | null;
  alt_phone: string | null;
  emergency_name: string | null;
  emergency_phone: string | null;
  employment_type: string | null;
  qualification: string | null;
  specialization: string | null;
  experience_years: string | null;
  pan: string | null;
  aadhaar_last4: string | null;
  uan: string | null;
  has_photo: boolean;
  photo_updated_at: Date | null;
}

interface ListedField {
  key: string;
  column: string;
  list?: string;
  by?: 'value' | 'label';
}

/**
 * The profile fields (S4-API-77): the body's name, the column, and which of
 * the school's Settings lists it must come from. `label` lists store what the
 * register prints; `value` lists store the code, as the student record does.
 */
const PROFILE_FIELDS: readonly ListedField[] = [
  { key: 'gender', column: 'gender', list: 'gender', by: 'value' },
  { key: 'dateOfBirth', column: 'date_of_birth' },
  { key: 'bloodGroup', column: 'blood_group', list: 'blood_group', by: 'value' },
  { key: 'fatherOrSpouseName', column: 'father_or_spouse_name' },
  { key: 'address', column: 'address' },
  { key: 'altPhone', column: 'alt_phone' },
  { key: 'emergencyName', column: 'emergency_name' },
  { key: 'emergencyPhone', column: 'emergency_phone' },
  { key: 'employmentType', column: 'employment_type', list: 'employment_type', by: 'label' },
  { key: 'qualification', column: 'qualification' },
  { key: 'specialization', column: 'specialization' },
  { key: 'experienceYears', column: 'experience_years' },
  { key: 'pan', column: 'pan' },
  { key: 'aadhaarLast4', column: 'aadhaar_last4' },
  { key: 'uan', column: 'uan' },
];

/** Designation and department are the register's own columns, from lists too. */
const LISTED_REGISTER_FIELDS: readonly ListedField[] = [
  { key: 'designation', column: 'designation', list: 'staff_designation', by: 'label' },
  { key: 'department', column: 'department', list: 'staff_department', by: 'label' },
];

const LIST_NAMES: Record<string, string> = {
  gender: 'Gender',
  blood_group: 'Blood group',
  employment_type: 'Employment type',
  staff_designation: 'Staff designation',
  staff_department: 'Department',
  staff_document_type: 'Staff document type',
};

/**
 * What a list allows, as the stored form of `sent`: the option's label or
 * value, matched without regard to case. A school with no such list, or one
 * it has emptied, keeps free text - that is a school that has not set up its
 * lists yet, and refusing every entry would leave it unable to add anyone.
 */
export async function fromList(
  client: PoolClient,
  list: string,
  by: 'value' | 'label',
  sent: string,
): Promise<string> {
  const { rows } = await client.query<{ value: string; label: string }>(
    `SELECT o.value, o.label FROM lookup_option o JOIN lookup_list l ON l.id = o.list_id
      WHERE l.key = $1 AND o.active`,
    [list],
  );
  if (rows.length === 0) return sent;
  const wanted = sent.trim().toLowerCase();
  const hit = rows.find((o) => o.label.toLowerCase() === wanted || o.value.toLowerCase() === wanted);
  if (!hit) {
    throw new UnprocessableEntityException(
      `${sent.trim()} is not in Settings → ${LIST_NAMES[list] ?? list}. Add it there first, or pick one from the list.`,
    );
  }
  return by === 'label' ? hit.label : hit.value;
}

/**
 * How each sort key becomes an ORDER BY, and nothing else does: the DTO checks
 * the key against the same list, and this is the second lock. Each ends in the
 * name and `s.id`, so two people who sort the same never straddle a page.
 */
const STAFF_ORDER: Record<string, (d: string) => string> = {
  name: (d) => `s.full_name ${d}, s.id`,
  employeeNo: (d) => `s.employee_no ${d}, s.id`,
  designation: (d) => `s.designation ${d} NULLS LAST, s.full_name, s.id`,
  department: (d) => `s.department ${d} NULLS LAST, s.full_name, s.id`,
  category: (d) => `s.category ${d} NULLS LAST, s.full_name, s.id`,
  joinedOn: (d) => `s.joined_on ${d}, s.full_name, s.id`,
  status: (d) => `s.status ${d}, s.full_name, s.id`,
};

const STAFF_SELECT = `SELECT s.id, s.employee_no, s.full_name, s.category, s.designation, s.status,
       s.joined_on::text, s.left_on::text, s.department, s.phone, s.email, s.status_note,
       s.branch_id, s.user_id, (s.user_id IS NOT NULL) AS has_login, u.phone AS login_phone,
       s.gender, s.date_of_birth::text, s.blood_group, s.father_or_spouse_name, s.address,
       s.alt_phone, s.emergency_name, s.emergency_phone, s.employment_type, s.qualification,
       s.specialization, s.experience_years::text, s.pan, s.aadhaar_last4, s.uan,
       (s.photo_key IS NOT NULL) AS has_photo, s.photo_updated_at
  FROM staff s LEFT JOIN app_user u ON u.id = s.user_id`;

function staffMember(r: StaffRow): StaffMember {
  return {
    id: r.id,
    employeeNo: r.employee_no,
    fullName: r.full_name,
    category: r.category,
    designation: r.designation,
    status: r.status,
    joinedOn: r.joined_on,
    leftOn: r.left_on,
    department: r.department,
    phone: r.phone,
    email: r.email,
    statusNote: r.status_note,
    branchId: r.branch_id,
    hasLogin: r.has_login,
    loginPhone: r.login_phone,
    gender: r.gender,
    dateOfBirth: r.date_of_birth,
    bloodGroup: r.blood_group,
    fatherOrSpouseName: r.father_or_spouse_name,
    address: r.address,
    altPhone: r.alt_phone,
    emergencyName: r.emergency_name,
    emergencyPhone: r.emergency_phone,
    employmentType: r.employment_type,
    qualification: r.qualification,
    specialization: r.specialization,
    experienceYears: r.experience_years === null ? null : Number(r.experience_years),
    pan: r.pan,
    aadhaarLast4: r.aadhaar_last4,
    uan: r.uan,
    hasPhoto: r.has_photo,
    photoUpdatedAt: r.photo_updated_at ? r.photo_updated_at.toISOString() : null,
  };
}

/** An optional field as sent: undefined is "not said", '' and null are "clear it". */
function said(body: object, key: string): { sent: false } | { sent: true; value: string | number | null } {
  const raw = (body as Record<string, unknown>)[key];
  if (raw === undefined) return { sent: false };
  if (raw === null) return { sent: true, value: null };
  if (typeof raw === 'string') return { sent: true, value: raw.trim() === '' ? null : raw.trim() };
  return { sent: true, value: raw as number };
}

/**
 * The listed and profile columns of a body, checked against the school's
 * lists. Only what was sent; on an edit, a value equal to what is held skips
 * the list check, so a record holding a since-retired designation can still
 * have its phone number corrected.
 */
async function profileColumns(
  client: PoolClient,
  body: object,
  held: Record<string, unknown> | null,
): Promise<Map<string, string | number | null>> {
  const out = new Map<string, string | number | null>();
  for (const field of [...LISTED_REGISTER_FIELDS, ...PROFILE_FIELDS]) {
    const got = said(body, field.key);
    if (!got.sent) continue;
    let value = got.value;
    const unchanged = held !== null && String(held[field.column] ?? '') === String(value ?? '');
    if (typeof value === 'string' && field.list && field.by && !unchanged) {
      value = await fromList(client, field.list, field.by, value);
    }
    out.set(field.column, value);
  }
  return out;
}

@Injectable()
export class StaffService {
  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
  ) {}

  async list(tenantId: string, userId: string, query: StaffQuery): Promise<StaffPage> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? DEFAULT_PAGE_SIZE;
    // Whose staff, not where somebody works: a class teacher works at a
    // campus and reaches none of its register. See ScopeService.staffScope.
    const reach = await this.scope.staffScope(tenantId, userId);

    const params: unknown[] = [];
    const clauses: string[] = [];

    if (!reach.everyone) {
      if (!reach.branchIds.length) {
        return { items: [], page, pageSize, total: 0 };
      }
      params.push(reach.branchIds);
      clauses.push(`s.branch_id = ANY($${params.length}::uuid[])`);
    }
    if (query.branchId) {
      params.push(query.branchId);
      clauses.push(`s.branch_id = $${params.length}`);
    }
    if (query.status) {
      params.push(query.status);
      clauses.push(`s.status = $${params.length}`);
    }
    if (query.q) {
      // Escaped: a search for "50%" means the characters, not a wildcard.
      params.push(`%${query.q.replace(/[\\%_]/g, '\\$&')}%`);
      const p = `$${params.length}`;
      clauses.push(`(s.full_name ILIKE ${p} OR s.employee_no ILIKE ${p} OR s.phone ILIKE ${p} OR s.email ILIKE ${p})`);
    }
    for (const [column, value] of [
      ['category', query.category],
      ['department', query.department],
      ['designation', query.designation],
    ] as const) {
      if (value) {
        params.push(value.trim());
        clauses.push(`lower(s.${column}) = lower($${params.length})`);
      }
    }
    if (query.hasLogin !== undefined) {
      clauses.push(query.hasLogin ? 's.user_id IS NOT NULL' : 's.user_id IS NULL');
    }

    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const direction = query.desc ? 'DESC' : 'ASC';
    const orderBy = (STAFF_ORDER[query.sort ?? 'name'] ?? STAFF_ORDER['name']!)(direction);

    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<StaffRow & { total: string }>(
        `${STAFF_SELECT.replace('SELECT ', 'SELECT count(*) OVER () AS total, ')}
           ${where}
          ORDER BY ${orderBy}
          LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`,
        params,
      );

      return {
        items: rows.map(staffMember),
        page,
        pageSize,
        total: rows.length ? Number(rows[0]?.total ?? 0) : 0,
      };
    });
  }

  /**
   * What a payslip line may be made of.
   *
   * In the school's own display order - a payslip reads Basic, HRA,
   * allowances, then deductions, and alphabetical would put Basic after
   * an allowance nobody thinks of first.
   */
  async salaryComponents(tenantId: string): Promise<SalaryComponent[]> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{
        id: string;
        key: string;
        name: string;
        kind: string;
        statutory: boolean;
      }>(
        // Active only: these are the forms' choices, and a retired component
        // takes no new line (0289). Settings reads them all through
        // GET /v1/staff/salary-components/manage.
        `SELECT id, key, name, kind, statutory
           FROM salary_component
          WHERE active
          ORDER BY kind DESC, ordinal, name`,
      );
      return rows;
    });
  }

  // ------------------------------------------------------ standing salary

  /**
   * What one person is paid, every line of it, current and historic.
   *
   * Historic lines are returned rather than filtered out, because "why is
   * this payslip different from last month's" is the question this screen
   * exists to answer, and the answer is two rows.
   */
  async salary(tenantId: string, staffId: string): Promise<SalaryLine[]> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<SalaryLineRow>(
        `SELECT ss.id, ss.component_id, c.key, c.name, c.kind, ss.amount_paise,
                ss.effective_from::text, ss.effective_to::text, ss.note,
                (ss.during @> current_date) AS current
           FROM staff_salary ss
           JOIN salary_component c ON c.id = ss.component_id
          WHERE ss.staff_id = $1
          ORDER BY c.kind DESC, c.ordinal, ss.effective_from DESC`,
        [staffId],
      );
      return rows.map(toSalaryLine);
    });
  }

  /**
   * Adds a line to somebody's standing salary.
   *
   * Two things are checked before the insert and both are only for the
   * message. The database refuses a backwards period - the generated
   * range does, before any constraint is reached - and refuses two
   * amounts for one component on one day. Neither refusal names the
   * table or says what to do, so a person editing a salary would see
   * "range lower bound must be less than or equal to range upper bound".
   * The same bargain sms_template makes with its placeholder count.
   */
  async setSalary(tenantId: string, staffId: string, body: SetSalaryLine): Promise<SalaryLine[]> {
    if (body.effectiveTo && body.effectiveTo < body.effectiveFrom) {
      throw new UnprocessableEntityException(
        `A salary cannot end on ${body.effectiveTo}, before it starts on ${body.effectiveFrom}.`,
      );
    }

    await this.db.mutate(async (client, audit) => {
      const { rows: staff } = await client.query<{ full_name: string; branch_id: string }>(
        'SELECT full_name, branch_id FROM staff WHERE id = $1',
        [staffId],
      );
      const person = staff[0];
      if (!person) throw new NotFoundException('No such staff member.');

      try {
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO staff_salary
             (tenant_id, staff_id, component_id, amount_paise, effective_from, effective_to, note)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6)
           RETURNING id`,
          [
            staffId,
            body.componentId,
            body.amountPaise,
            body.effectiveFrom,
            body.effectiveTo ?? null,
            body.note ?? null,
          ],
        );

        audit({
          action: 'staff.salary_set',
          entityType: 'staff_salary',
          entityId: rows[0]?.id,
          branchId: person.branch_id,
          summary: `${rupees(body.amountPaise)} for ${person.full_name} from ${body.effectiveFrom}`,
          after: {
            staffId,
            componentId: body.componentId,
            amountPaise: body.amountPaise,
            effectiveFrom: body.effectiveFrom,
            effectiveTo: body.effectiveTo ?? null,
          },
        });
      } catch (error) {
        const message = (error as { constraint?: string; message?: string }).constraint ?? '';
        if (message === 'staff_salary_no_overlap') {
          throw new ConflictException(
            'That component already has an amount covering those dates. End the existing ' +
              'line the day before this one starts - that is how a raise is recorded, and ' +
              'it is what keeps last month’s payroll correct.',
          );
        }
        if (((error as { message?: string }).message ?? '').includes('salary_component_retired')) {
          throw new UnprocessableEntityException(RETIRED);
        }
        if ((error as { code?: string }).code === '22000') {
          // The generated range refusing a backwards period, which the
          // check above should already have caught.
          throw new UnprocessableEntityException('A salary cannot end before it starts.');
        }
        throw error;
      }
    });

    return this.salary(tenantId, staffId);
  }

  /**
   * Removes a salary line.
   *
   * Allowed, unlike anything in payroll: a line is a plan rather than a
   * record of money that moved, and one entered against the wrong person
   * or with a digit too many has no business being preserved. What must
   * survive is the payslip it produced, which is a different table the
   * application cannot delete from at all.
   */
  async removeSalary(tenantId: string, staffId: string, id: string): Promise<SalaryLine[]> {
    await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ amount_paise: string; effective_from: string }>(
        `DELETE FROM staff_salary WHERE id = $1 AND staff_id = $2
         RETURNING amount_paise, effective_from::text`,
        [id, staffId],
      );
      const gone = rows[0];
      if (!gone) throw new NotFoundException('No such salary line.');

      audit({
        action: 'staff.salary_removed',
        entityType: 'staff_salary',
        entityId: id,
        summary: `${rupees(Number(gone.amount_paise))} from ${gone.effective_from}`,
        before: { amountPaise: Number(gone.amount_paise), effectiveFrom: gone.effective_from },
      });
    });

    return this.salary(tenantId, staffId);
  }

  /**
   * Ends a salary line on a day (S4-API-96).
   *
   * How a raise is recorded: end the old figure the day before the new one
   * starts, then add the new one. Deleting the old line instead would make a
   * past month draft differently from how it was paid. Only a later end, or
   * an earlier one that still covers the start, is accepted; the overlap
   * constraint still refuses two figures for one component on one day.
   */
  async endSalary(tenantId: string, staffId: string, id: string, effectiveTo: string): Promise<SalaryLine[]> {
    await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ amount_paise: string; effective_from: string; effective_to: string | null }>(
        `SELECT amount_paise, effective_from::text, effective_to::text
           FROM staff_salary WHERE id = $1 AND staff_id = $2 FOR UPDATE`,
        [id, staffId],
      );
      const line = rows[0];
      if (!line) throw new NotFoundException('No such salary line.');
      if (effectiveTo < line.effective_from) {
        throw new UnprocessableEntityException(
          `A salary cannot end on ${effectiveTo}, before it starts on ${line.effective_from}.`,
        );
      }
      try {
        await client.query('UPDATE staff_salary SET effective_to = $3 WHERE id = $1 AND staff_id = $2', [
          id,
          staffId,
          effectiveTo,
        ]);
      } catch (error) {
        if ((error as { constraint?: string }).constraint === 'staff_salary_no_overlap') {
          throw new ConflictException(
            `Ending it on ${effectiveTo} would overlap the next figure for that component. End it the day before that one starts.`,
          );
        }
        throw error;
      }
      audit({
        action: 'staff.salary_ended',
        entityType: 'staff_salary',
        entityId: id,
        summary: `${rupees(Number(line.amount_paise))} ends ${effectiveTo}`,
        before: { effectiveTo: line.effective_to },
        after: { effectiveTo },
      });
    });
    return this.salary(tenantId, staffId);
  }

  /** The kinds of leave a school grants. */
  async leaveTypes(tenantId: string): Promise<LeaveType[]> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{
        id: string;
        key: string;
        name: string;
        unpaid: boolean;
        annual_days: string | null;
      }>('SELECT id, key, name, unpaid, annual_days FROM leave_type ORDER BY unpaid, name');

      return rows.map((r) => ({
        id: r.id,
        key: r.key,
        name: r.name,
        unpaid: r.unpaid,
        // numeric comes back as a string, and a form comparing "12" to 12
        // is a bug waiting for somebody to type a number.
        annualDays: r.annual_days === null ? null : Number(r.annual_days),
      }));
    });
  }

  /** The staff form's dropdowns, from the school's own Settings lists. */
  async formOptions(tenantId: string): Promise<StaffFormOptions> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ key: string; value: string; label: string }>(
        `SELECT l.key, o.value, o.label
           FROM lookup_option o JOIN lookup_list l ON l.id = o.list_id
          WHERE o.active AND l.key = ANY($1::text[])
          ORDER BY o.ordinal, o.label`,
        [['staff_designation', 'staff_department', 'employment_type', 'staff_document_type', 'gender', 'blood_group']],
      );
      const of = (key: string) => rows.filter((r) => r.key === key).map(({ value, label }) => ({ value, label }));
      return {
        designations: of('staff_designation'),
        departments: of('staff_department'),
        employmentTypes: of('employment_type'),
        documentTypes: of('staff_document_type'),
        genders: of('gender'),
        bloodGroups: of('blood_group'),
      };
    });
  }

  async create(body: CreateStaff): Promise<{ id: string }> {
    return this.db.mutate(async (client, audit) => {
      // Checked before the insert, so a refusal names the list rather than a
      // constraint, and outside the try, so it is not translated as one.
      const profile = await profileColumns(client, body, null);
      const extra = [...profile.entries()].filter(([column]) => column !== 'designation' && column !== 'department');
      try {
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO staff
             (tenant_id, branch_id, employee_no, full_name, joined_on, category, designation, user_id,
              department, phone, email${extra.map(([column]) => `, ${column}`).join('')})
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10${extra
             .map((_, i) => `, $${11 + i}`)
             .join('')})
           RETURNING id`,
          [
            body.branchId,
            body.employeeNo,
            body.fullName,
            body.joinedOn,
            body.category ?? null,
            profile.get('designation') ?? null,
            body.userId ?? null,
            profile.get('department') ?? null,
            body.phone ?? null,
            body.email ?? null,
            ...extra.map(([, value]) => value),
          ],
        );
        const created = rows[0];
        if (!created) throw new ConflictException('The staff record could not be created.');

        audit({
          action: 'staff.added',
          entityType: 'staff',
          entityId: created.id,
          after: { employeeNo: body.employeeNo, fullName: body.fullName },
        });
        return { id: created.id };
      } catch (error) {
        throw translateStaff(error);
      }
    });
  }

  /** One member of staff, as the register shows them. */
  async get(tenantId: string, id: string): Promise<StaffMember> {
    const { rows } = await this.db.withTenant(tenantId, (client) =>
      client.query<StaffRow>(`${STAFF_SELECT} WHERE s.id = $1`, [id]),
    );
    const row = rows[0];
    if (!row) throw new NotFoundException('No such member of staff.');
    return staffMember(row);
  }

  /**
   * Corrects a record, or marks somebody on leave or left.
   *
   * Only the fields sent change; null clears an optional one. Left needs a
   * date and a reason, and ends the login's role grants the same day, in the
   * same transaction: somebody who has left must not keep signing in.
   * Moving back to another status clears the date, which the database insists
   * goes with status left.
   */
  async update(tenantId: string, id: string, body: UpdateStaff): Promise<StaffMember> {
    await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<StaffRow>(
        `${STAFF_SELECT} WHERE s.id = $1 FOR UPDATE OF s`,
        [id],
      );
      const before = rows[0];
      if (!before) throw new NotFoundException('No such member of staff.');

      const status = body.status ?? before.status;
      if (status === 'left') {
        if (!(body.leftOn ?? before.left_on)) {
          throw new UnprocessableEntityException('Say which day they left.');
        }
        if (!(body.statusNote ?? before.status_note)) {
          throw new UnprocessableEntityException('Say why they left.');
        }
      }
      const leftOn = status === 'left' ? (body.leftOn ?? before.left_on) : null;
      const blank = (v: string | null | undefined): string | null | undefined =>
        typeof v === 'string' && v.trim() === '' ? null : v;
      const pick = (sent: string | null | undefined, current: string | null): string | null =>
        sent === undefined ? current : sent;
      const note = status === 'active' && body.statusNote === undefined ? null : blank(body.statusNote);
      const profile = await profileColumns(client, body, before as unknown as Record<string, unknown>);
      const listed = (column: string, held: string | null): string | null =>
        profile.has(column) ? (profile.get(column) as string | null) : held;
      const extra = [...profile.entries()].filter(([column]) => column !== 'designation' && column !== 'department');

      try {
        await client.query(
          `UPDATE staff
              SET full_name = $2, designation = $3, category = $4, department = $5,
                  phone = $6, email = $7, joined_on = $8, status = $9, left_on = $10,
                  status_note = $11
            WHERE id = $1`,
          [
            id,
            body.fullName ?? before.full_name,
            listed('designation', before.designation),
            pick(blank(body.category), before.category),
            listed('department', before.department),
            pick(blank(body.phone), before.phone),
            pick(blank(body.email), before.email),
            body.joinedOn ?? before.joined_on,
            status,
            leftOn,
            pick(note, before.status_note),
          ],
        );
        if (extra.length > 0) {
          await client.query(
            `UPDATE staff SET ${extra.map(([column], i) => `${column} = $${i + 2}`).join(', ')} WHERE id = $1`,
            [id, ...extra.map(([, value]) => value)],
          );
        }

        let grantsEnded = 0;
        if (status === 'left' && before.status !== 'left' && before.user_id) {
          const ended = await client.query(
            `UPDATE role_grant SET valid_until = GREATEST(now(), valid_from)
              WHERE user_id = $1 AND (valid_until IS NULL OR valid_until > now())`,
            [before.user_id],
          );
          grantsEnded = ended.rowCount ?? 0;
        }

        audit({
          action: status !== before.status ? `staff.${status}` : 'staff.updated',
          entityType: 'staff',
          entityId: id,
          summary: before.full_name,
          before: {
            fullName: before.full_name,
            designation: before.designation,
            department: before.department,
            status: before.status,
            leftOn: before.left_on,
          },
          after: {
            fullName: body.fullName ?? before.full_name,
            status,
            leftOn,
            statusNote: pick(note, before.status_note),
            grantsEnded,
            // Which profile fields changed, not their values: a PAN or a
            // date of birth has no business in an audit trail anyone reads.
            changed: [...profile.keys()],
          },
        });
      } catch (error) {
        throw translateStaff(error);
      }
    });

    return this.get(tenantId, id);
  }

  /**
   * Removes a record added by mistake, with a reason.
   *
   * Only while nothing hangs off it. A person with a payslip, salary, leave
   * or timetable period stays on the register and is marked left instead,
   * because last year's payroll has to keep reconciling.
   */
  async remove(id: string, body: DeleteStaff): Promise<void> {
    await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<StaffRow>(
        `${STAFF_SELECT} WHERE s.id = $1 FOR UPDATE OF s`,
        [id],
      );
      const gone = rows[0];
      if (!gone) throw new NotFoundException('No such member of staff.');

      const used = await client.query<{ what: string }>(
        `SELECT 'payslips' AS what WHERE EXISTS (SELECT 1 FROM payslip WHERE staff_id = $1)
         UNION ALL SELECT 'salary lines' WHERE EXISTS (SELECT 1 FROM staff_salary WHERE staff_id = $1)
         UNION ALL SELECT 'leave requests' WHERE EXISTS (SELECT 1 FROM leave_request WHERE staff_id = $1)
         UNION ALL SELECT 'timetable periods' WHERE EXISTS (SELECT 1 FROM timetable_entry WHERE teacher_staff_id = $1)`,
        [id],
      );
      if (used.rows.length) {
        throw new ConflictException(
          `${gone.full_name} has ${used.rows.map((r) => r.what).join(', ')} on record, so the entry ` +
            'cannot be deleted. Mark them as left instead.',
        );
      }

      try {
        await client.query('DELETE FROM staff WHERE id = $1', [id]);
      } catch (error) {
        if ((error as { code?: string }).code === '23503') {
          throw new ConflictException(
            `${gone.full_name} is referenced by other records, so the entry cannot be deleted. ` +
              'Mark them as left instead.',
          );
        }
        throw error;
      }

      audit({
        action: 'staff.deleted',
        entityType: 'staff',
        entityId: id,
        summary: `${gone.full_name} (${gone.employee_no}): ${body.reason}`,
        before: { employeeNo: gone.employee_no, fullName: gone.full_name, status: gone.status },
        after: { reason: body.reason },
      });
    });
  }

  // ------------------------------------------------------------- payroll

  async runs(tenantId: string, userId: string, branchId?: string): Promise<PayrollRun[]> {
    const params: unknown[] = [];
    const clauses: string[] = [];
    const reach = await this.scope.staffScope(tenantId, userId);
    if (!reach.everyone) {
      if (!reach.branchIds.length) return [];
      params.push(reach.branchIds);
      clauses.push(`r.branch_id = ANY($${params.length}::uuid[])`);
    }
    if (branchId) {
      params.push(branchId);
      clauses.push(`r.branch_id = $${params.length}`);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';

    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<RunRow & { payslips: string }>(
        `SELECT r.id, r.period::text, r.status, r.gross_paise, r.deduction_paise, r.net_paise,
                r.approved_by_label, r.paid_at,
                (SELECT count(*) FROM payslip p WHERE p.run_id = r.id)::text AS payslips
           FROM payroll_run r
           ${where}
          ORDER BY r.period DESC`,
        params,
      );
      return rows.map(toRun);
    });
  }

  async run(tenantId: string, id: string): Promise<PayrollRunDetail> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<RunRow & { payslips: string }>(
        `SELECT r.id, r.period::text, r.status, r.gross_paise, r.deduction_paise, r.net_paise,
                r.approved_by_label, r.paid_at,
                (SELECT count(*) FROM payslip p WHERE p.run_id = r.id)::text AS payslips
           FROM payroll_run r WHERE r.id = $1`,
        [id],
      );
      const row = rows[0];
      if (!row) throw new NotFoundException('No such payroll run.');

      const slips = await client.query<{
        id: string;
        staff_id: string;
        full_name: string;
        gross_paise: string;
        deduction_paise: string;
        net_paise: string;
        lop_days: string;
      }>(
        `SELECT p.id, p.staff_id, s.full_name, p.gross_paise, p.deduction_paise, p.net_paise,
                p.lop_days
           FROM payslip p JOIN staff s ON s.id = p.staff_id
          WHERE p.run_id = $1
          ORDER BY s.full_name`,
        [id],
      );

      const lines = await client.query<{
        payslip_id: string;
        key: string;
        name: string;
        kind: string;
        statutory: boolean;
        amount_paise: string;
      }>(
        `SELECT l.payslip_id, c.key, c.name, c.kind, c.statutory, l.amount_paise
           FROM payslip_line l
           JOIN salary_component c ON c.id = l.component_id
           JOIN payslip p ON p.id = l.payslip_id
          WHERE p.run_id = $1
          ORDER BY c.ordinal, c.name`,
        [id],
      );

      return {
        ...toRun(row),
        slips: slips.rows.map<Payslip>((s) => ({
          id: s.id,
          staffId: s.staff_id,
          staffName: s.full_name,
          grossPaise: Number(s.gross_paise),
          deductionPaise: Number(s.deduction_paise),
          netPaise: Number(s.net_paise),
          lopDays: Number(s.lop_days),
          lines: lines.rows
            .filter((l) => l.payslip_id === s.id)
            .map((l) => ({
              component: l.key,
              label: l.name,
              kind: l.kind,
              amountPaise: Number(l.amount_paise),
              statutory: l.statutory,
            })),
        })),
      };
    });
  }

  async openRun(body: CreatePayrollRun): Promise<{ id: string }> {
    return this.db.mutate(async (client, audit) => {
      try {
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO payroll_run (tenant_id, branch_id, period)
           VALUES (app_current_tenant_id(), $1, date_trunc('month', $2::date)::date)
           RETURNING id`,
          [body.branchId, body.period],
        );
        const created = rows[0];
        if (!created) throw new ConflictException('The run could not be opened.');

        audit({
          action: 'payroll.run_opened',
          entityType: 'payroll_run',
          entityId: created.id,
          after: { period: body.period },
        });
        return { id: created.id };
      } catch (error) {
        throw translatePayroll(error);
      }
    });
  }

  async addPayslip(tenantId: string, runId: string, body: AddPayslip): Promise<PayrollRunDetail> {
    await this.db.mutate(async (client, audit) => {
      /*
       * A run pays one campus, and its payslips are that campus's people.
       *
       * The monthly draft already only takes the run's own campus; this holds
       * a hand-added payslip to the same rule. It is what makes reaching a
       * run the same as reaching everybody on it - without it a principal's
       * slip could put one campus's salary in front of another campus's
       * clerk. The guard has already found both the run and the person in
       * the caller's reach, so saying which campus they are on tells the
       * caller nothing they could not read.
       */
      const { rows: where } = await client.query<{ same: boolean }>(
        `SELECT r.branch_id = s.branch_id AS same
           FROM payroll_run r, staff s
          WHERE r.id = $1 AND s.id = $2`,
        [runId, body.staffId],
      );
      if (where[0] && !where[0].same) {
        throw new UnprocessableEntityException(
          'That person is on another campus’s register. A run pays one campus; put them on ' +
            'their own campus’s run.',
        );
      }

      try {
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO payslip (tenant_id, run_id, staff_id, lop_days)
           VALUES (app_current_tenant_id(), $1, $2, $3) RETURNING id`,
          [runId, body.staffId, body.lopDays ?? 0],
        );
        const slip = rows[0];
        if (!slip) throw new ConflictException('The payslip could not be created.');

        for (const line of body.lines) {
          await client.query(
            `INSERT INTO payslip_line (tenant_id, payslip_id, component_id, amount_paise)
             VALUES (app_current_tenant_id(), $1, $2, $3)`,
            [slip.id, line.componentId, line.amountPaise],
          );
        }

        audit({
          action: 'payroll.payslip_added',
          entityType: 'payslip',
          entityId: slip.id,
          after: { staffId: body.staffId, lines: body.lines.length },
        });
      } catch (error) {
        throw translatePayroll(error);
      }
    });

    return this.run(tenantId, runId);
  }

  /**
   * Everyone on the campus roll, from what they are paid (S4-API-96).
   *
   * One payslip per person, filled from the standing salary in force on the
   * first of the run's month - the same rule the payroll workflow has always
   * used, and now the workflow calls this rather than keeping its own copy. A
   * raise dated the 15th therefore lands in the next month's run; there is no
   * proration rule yet, and when somebody decides one this is the query that
   * changes.
   *
   * Whole or nothing, in one transaction: a draft that stopped at person 60
   * would leave a run nobody could tell was half-made. People already on the
   * run are left exactly as they are, so drafting twice adds only who is
   * missing - which is also what makes the workflow's retry safe. Nobody is
   * drafted at zero: a person with no salary is named in `skipped` for a human
   * to decide, and a line on a retired component is named in `omitted`.
   *
   * Staff who left before the month began are not on the roll; staff who left
   * during it are, because they worked part of it.
   */
  async draftRun(tenantId: string, runId: string): Promise<DraftedPayroll> {
    const outcome = await this.db.mutate(async (client, audit) => {
      const { rows: runs } = await client.query<{ branch_id: string; period: string; status: string }>(
        'SELECT branch_id, period::text, status FROM payroll_run WHERE id = $1 FOR UPDATE',
        [runId],
      );
      const run = runs[0];
      if (!run) throw new NotFoundException('No such payroll run.');
      if (run.status !== 'draft') {
        throw new ConflictException(`This run is ${run.status}; only a draft run takes payslips.`);
      }

      const { rows: roll } = await client.query<{ id: string; employee_no: string; full_name: string }>(
        `SELECT s.id, s.employee_no, s.full_name
           FROM staff s
          WHERE s.branch_id = $1
            -- 'left' always carries left_on (staff_left_has_a_date), so
            -- somebody who left during the month is on its roll: they are
            -- owed the days they worked. The workflow's old query required
            -- status <> 'left' as well, and so dropped them.
            AND (s.status <> 'left' OR s.left_on >= $2::date)
          ORDER BY s.full_name, s.id`,
        [run.branch_id, run.period],
      );
      const { rows: lines } = await client.query<{
        staff_id: string;
        component_id: string;
        component: string;
        active: boolean;
        amount_paise: string;
      }>(
        `SELECT ss.staff_id, ss.component_id, c.name AS component, c.active, ss.amount_paise
           FROM staff_salary ss
           JOIN salary_component c ON c.id = ss.component_id
           JOIN staff s ON s.id = ss.staff_id
          WHERE s.branch_id = $1 AND ss.during @> $2::date
          ORDER BY c.kind DESC, c.ordinal`,
        [run.branch_id, run.period],
      );
      const { rows: on } = await client.query<{ staff_id: string }>(
        'SELECT staff_id FROM payslip WHERE run_id = $1',
        [runId],
      );
      const already = new Set(on.map((r) => r.staff_id));

      const byStaff = new Map<string, { componentId: string; amountPaise: number }[]>();
      const omitted: DraftOmission[] = [];
      const names = new Map(roll.map((r) => [r.id, r]));
      for (const line of lines) {
        const person = names.get(line.staff_id);
        if (!person) continue;
        if (!line.active) {
          omitted.push({ staffId: line.staff_id, fullName: person.full_name, component: line.component });
          continue;
        }
        const list = byStaff.get(line.staff_id) ?? [];
        list.push({ componentId: line.component_id, amountPaise: Number(line.amount_paise) });
        byStaff.set(line.staff_id, list);
      }

      const skipped: DraftSkip[] = roll
        .filter((p) => !byStaff.has(p.id) && !already.has(p.id))
        .map((p) => ({ staffId: p.id, employeeNo: p.employee_no, fullName: p.full_name }));

      let added = 0;
      for (const person of roll) {
        const slip = byStaff.get(person.id);
        if (!slip || already.has(person.id)) continue;
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO payslip (tenant_id, run_id, staff_id, lop_days)
           VALUES (app_current_tenant_id(), $1, $2, 0) RETURNING id`,
          [runId, person.id],
        );
        const payslipId = rows[0]!.id;
        for (const line of slip) {
          await client.query(
            `INSERT INTO payslip_line (tenant_id, payslip_id, component_id, amount_paise)
             VALUES (app_current_tenant_id(), $1, $2, $3)`,
            [payslipId, line.componentId, line.amountPaise],
          );
        }
        audit({
          action: 'payroll.payslip_added',
          entityType: 'payslip',
          entityId: payslipId,
          branchId: run.branch_id,
          after: { staffId: person.id, lines: slip.length, via: 'salary' },
        });
        added += 1;
      }

      audit({
        action: 'payroll.run_drafted',
        entityType: 'payroll_run',
        entityId: runId,
        branchId: run.branch_id,
        summary: `${added} payslips drafted from salaries; ${skipped.length} with no salary`,
        after: { added, alreadyOn: already.size, skipped: skipped.length, omitted: omitted.length },
      });
      return { added, alreadyOn: already.size, skipped, omitted };
    });

    return { run: await this.run(tenantId, runId), ...outcome };
  }

  /**
   * Approve, pay, or cancel.
   *
   * The trigger seals a paid run, so this does not check the status first -
   * it tries, and turns the refusal into a 409. Checking first would be a
   * read and a write with a gap between them, which is the same race the
   * leave overlap constraint exists to close.
   */
  async decideRun(
    tenantId: string,
    id: string,
    actorLabel: string | undefined,
    decision: PayrollDecision,
  ): Promise<PayrollRunDetail> {
    await this.db.mutate(async (client, audit) => {
      const before = await client.query<{ status: string }>(
        'SELECT status FROM payroll_run WHERE id = $1',
        [id],
      );
      const from = before.rows[0]?.status;
      if (!from) throw new NotFoundException('No such payroll run.');

      try {
        await client.query(
          `UPDATE payroll_run
              SET status = $2,
                  approved_by_label = CASE WHEN $2 IN ('approved','paid')
                                           THEN coalesce(approved_by_label, $3) END,
                  approved_at = CASE WHEN $2 IN ('approved','paid')
                                     THEN coalesce(approved_at, now()) END,
                  paid_at = CASE WHEN $2 = 'paid' THEN now() END
            WHERE id = $1`,
          [id, decision.status, actorLabel ?? null],
        );
      } catch (error) {
        throw translatePayroll(error);
      }

      audit({
        action: `payroll.${decision.status}`,
        entityType: 'payroll_run',
        entityId: id,
        before: { status: from },
        after: { status: decision.status },
      });
    });

    return this.run(tenantId, id);
  }

  // --------------------------------------------------------------- leave

  async leave(tenantId: string, userId: string, query: LeaveQuery, onlyId?: string): Promise<LeavePage> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const params: unknown[] = [];
    const clauses: string[] = [];
    // Whose leave: the campuses whose staff this person reaches, the same
    // rule as the register.
    const reach = await this.scope.staffScope(tenantId, userId);
    if (!reach.everyone) {
      if (!reach.branchIds.length) return { items: [], page, pageSize, total: 0 };
      params.push(reach.branchIds);
      clauses.push(`s.branch_id = ANY($${params.length}::uuid[])`);
    }
    // One request, read back after a decision, under the same reach rule.
    if (onlyId) {
      params.push(onlyId);
      clauses.push(`l.id = $${params.length}::uuid`);
    }
    // Any day of the request inside the range: it ends on or after from and
    // starts on or before to.
    if (query.from) {
      params.push(query.from);
      clauses.push(`l.ends_on >= $${params.length}::date`);
    }
    if (query.to) {
      params.push(query.to);
      clauses.push(`l.starts_on <= $${params.length}::date`);
    }
    if (query.status) {
      params.push(query.status);
      clauses.push(`l.status = $${params.length}`);
    }
    if (query.staffId) {
      params.push(query.staffId);
      clauses.push(`l.staff_id = $${params.length}`);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';

    return this.db.withTenant(tenantId, async (client) => {
      // Counted on its own, so a page past the last still says how many there are.
      const counted = await client.query<{ total: string }>(
        `SELECT count(*) AS total FROM leave_request l JOIN staff s ON s.id = l.staff_id ${where}`,
        params,
      );
      const { rows } = await client.query<LeaveRow>(
        `SELECT l.id, l.staff_id, s.full_name, t.name AS leave_type,
                l.starts_on::text, l.ends_on::text, l.days, l.status, l.reason, l.decision_note
           FROM leave_request l
           JOIN staff s ON s.id = l.staff_id
           JOIN leave_type t ON t.id = l.leave_type_id
           ${where}
          ORDER BY l.starts_on DESC, l.id
          LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`,
        params,
      );
      return { items: rows.map(toLeave), page, pageSize, total: Number(counted.rows[0]?.total ?? 0) };
    });
  }

  async requestLeave(body: RequestLeave): Promise<{ id: string }> {
    /*
     * The day count is computed here rather than taken from the caller.
     *
     * Inclusive of both ends, the way a person says it: the fourteenth to
     * the sixteenth is three days. A client that sent its own number could
     * send two, and the payroll deduction would be wrong in a way nobody
     * notices until a payslip.
     */
    const days = inclusiveDays(body.startsOn, body.endsOn);
    if (days <= 0) {
      throw new UnprocessableEntityException('Leave cannot end before it starts.');
    }

    return this.db.mutate(async (client, audit) => {
      try {
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO leave_request
             (tenant_id, staff_id, leave_type_id, starts_on, ends_on, days, reason)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6)
           RETURNING id`,
          [body.staffId, body.leaveTypeId, body.startsOn, body.endsOn, days, body.reason ?? null],
        );
        const created = rows[0];
        if (!created) throw new ConflictException('The request could not be recorded.');

        audit({
          action: 'leave.requested',
          entityType: 'leave_request',
          entityId: created.id,
          after: { staffId: body.staffId, startsOn: body.startsOn, endsOn: body.endsOn, days },
        });
        return { id: created.id };
      } catch (error) {
        throw translateLeave(error);
      }
    });
  }

  /**
   * Approve, reject or cancel, and let the database refuse an overlap.
   *
   * This is the endpoint the exclusion constraint exists for. Two approvers
   * pressing the button at the same moment both see no conflict if the
   * check is a SELECT; the constraint is the only thing that holds, and a
   * 409 is what the loser should see.
   *
   * The covers move with the decision, in the same transaction and audit
   * (S3-API-08): approving raises an unassigned substitution for each lesson
   * the teacher has on the leave's open days, and leaving the approved state
   * withdraws the ones nobody was assigned to. Deciding what a request already
   * is changes nothing and writes nothing, so a double click or a retried
   * request cannot double the covers.
   */
  async decideLeave(
    tenantId: string,
    userId: string,
    id: string,
    actorLabel: string | undefined,
    decision: LeaveDecision,
  ): Promise<LeaveRequest> {
    const covers = { raised: 0, withdrawn: 0, assignedLeft: 0 };
    await this.db.mutate(async (client, audit) => {
      const before = await client.query<{ status: string }>(
        'SELECT status FROM leave_request WHERE id = $1 FOR UPDATE',
        [id],
      );
      const from = before.rows[0]?.status;
      if (!from) throw new NotFoundException('No such leave request.');

      // A repeat of the decision already taken: the replay a retried request
      // or a second click makes. Nothing changes and no cover is touched; the
      // one audit line says the repeat happened, because a mutation may not
      // be silent.
      if (from === decision.status) {
        audit({
          action: 'leave.decision_repeated',
          entityType: 'leave_request',
          entityId: id,
          before: { status: from },
          after: { status: from },
        });
        return;
      }
      if (from === 'cancelled') {
        throw new ConflictException('That leave was cancelled. Ask for it again if it is needed.');
      }
      if (decision.status === 'cancelled' && from === 'rejected') {
        throw new ConflictException('That leave was rejected; there is nothing to cancel.');
      }

      // A cancelled request was never decided on: the schema ties decided_at
      // to approved and rejected, so cancelling clears the decision stamp and
      // the audit event is what says who cancelled it.
      const decided = decision.status !== 'cancelled';
      try {
        await client.query(
          `UPDATE leave_request
              SET status = $2,
                  decided_at = CASE WHEN $5::boolean THEN now() END,
                  decided_by_label = CASE WHEN $5::boolean THEN $3::text END,
                  decision_note = $4
            WHERE id = $1`,
          [id, decision.status, actorLabel ?? null, decision.note ?? null, decided],
        );
      } catch (error) {
        throw translateLeave(error);
      }

      if (decision.status === 'approved') {
        covers.raised = await raiseLeaveCovers(client, audit, id);
      } else if (from === 'approved') {
        const taken = await withdrawLeaveCovers(client, audit, id);
        covers.withdrawn = taken.withdrawn;
        covers.assignedLeft = taken.assignedLeft;
      }

      audit({
        action: `leave.${decision.status}`,
        entityType: 'leave_request',
        entityId: id,
        before: { status: from },
        after: {
          status: decision.status,
          note: decision.note ?? null,
          coversRaised: covers.raised,
          coversWithdrawn: covers.withdrawn,
          coversStillAssigned: covers.assignedLeft,
        },
      });
    });

    const [row] = (await this.leave(tenantId, userId, {}, id)).items;
    if (!row) throw new NotFoundException('No such leave request.');
    return {
      ...row,
      coversRaised: covers.raised,
      coversWithdrawn: covers.withdrawn,
      coversStillAssigned: covers.assignedLeft,
    };
  }
}

interface SalaryLineRow {
  id: string;
  component_id: string;
  key: string;
  name: string;
  kind: string;
  amount_paise: string;
  effective_from: string;
  effective_to: string | null;
  note: string | null;
  current: boolean;
}

function toSalaryLine(row: SalaryLineRow): SalaryLine {
  const paise = Number(row.amount_paise);
  return {
    id: row.id,
    componentId: row.component_id,
    component: row.key,
    label: row.name,
    kind: row.kind,
    amountPaise: paise,
    amount: rupees(paise),
    effectiveFrom: row.effective_from,
    effectiveTo: row.effective_to,
    note: row.note,
    current: row.current,
  };
}

interface RunRow {
  id: string;
  period: string;
  status: string;
  gross_paise: string;
  deduction_paise: string;
  net_paise: string;
  approved_by_label: string | null;
  paid_at: Date | null;
}

interface LeaveRow {
  id: string;
  staff_id: string;
  full_name: string;
  leave_type: string;
  starts_on: string;
  ends_on: string;
  days: string;
  status: string;
  reason: string | null;
  decision_note: string | null;
}

function toRun(row: RunRow & { payslips: string }): PayrollRun {
  return {
    id: row.id,
    period: row.period,
    status: row.status,
    grossPaise: Number(row.gross_paise),
    deductionPaise: Number(row.deduction_paise),
    netPaise: Number(row.net_paise),
    payslips: Number(row.payslips),
    approvedByLabel: row.approved_by_label,
    paidAt: row.paid_at ? row.paid_at.toISOString() : null,
    // Reported rather than left for the screen to infer from the status,
    // because the rule is the trigger's and this is where it is known.
    editable: row.status !== 'paid',
  };
}

function toLeave(row: LeaveRow): LeaveRequest {
  return {
    id: row.id,
    staffId: row.staff_id,
    staffName: row.full_name,
    leaveType: row.leave_type,
    startsOn: row.starts_on,
    endsOn: row.ends_on,
    days: Number(row.days),
    status: row.status,
    reason: row.reason,
    decisionNote: row.decision_note,
  };
}

/** Both ends counted: the fourteenth to the sixteenth is three days. */
export function inclusiveDays(startsOn: string, endsOn: string): number {
  const start = Date.parse(`${startsOn}T00:00:00Z`);
  const end = Date.parse(`${endsOn}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end)) return 0;
  return Math.floor((end - start) / 86_400_000) + 1;
}

function translateStaff(error: unknown): unknown {
  const message = (error as { message?: string }).message ?? '';
  if (message.includes('staff_employee_no_key')) {
    return new ConflictException('That employee number is already on the register.');
  }
  if (message.includes('staff_user_unique')) {
    return new ConflictException('That login already belongs to another staff record.');
  }
  if (message.includes('staff_born_before_joining')) {
    return new UnprocessableEntityException('A date of birth comes before the day they joined.');
  }
  if (message.includes('staff_left_has_a_date') || message.includes('staff_dates_ordered')) {
    return new UnprocessableEntityException('A leaving date and a status of left go together.');
  }
  return error;
}

function translatePayroll(error: unknown): unknown {
  const message = (error as { message?: string }).message ?? '';
  if (message.includes('cannot be edited') || message.includes('cannot go back')) {
    return new ConflictException(
      'A paid payroll run cannot be changed. Correct it with an adjustment in the next run.',
    );
  }
  if (message.includes('payroll_run_period_key')) {
    return new ConflictException('That month already has a payroll run for this campus.');
  }
  if (message.includes('payslip_once_per_run')) {
    return new ConflictException('That person already has a payslip in this run.');
  }
  if (message.includes('salary_component_retired')) {
    return new UnprocessableEntityException(RETIRED);
  }
  return error;
}

/** 0289: a retired component keeps its history and takes nothing new. */
const RETIRED = 'That salary component is retired. Restore it in Settings, or use another.';

function translateLeave(error: unknown): unknown {
  const message = (error as { message?: string }).message ?? '';
  if (message.includes('leave_request_no_overlap')) {
    return new ConflictException(
      'That person already has approved leave covering some of those days.',
    );
  }
  if (message.includes('leave_request_dates_ordered')) {
    return new UnprocessableEntityException('Leave cannot end before it starts.');
  }
  return error;
}
