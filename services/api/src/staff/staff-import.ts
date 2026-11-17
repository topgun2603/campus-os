import { Injectable } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsInt, IsOptional, IsString, MaxLength, Min, ValidateNested } from 'class-validator';
import { DatabaseService } from '../database/database.service';
import { staffWithin, type StaffScope } from '../authz/scope.service';

/**
 * A spreadsheet of staff, all of it or none of it (S4-PLT-29) - the staff
 * half of what a new school brings to onboarding, the students half being
 * StudentsService.importStudents. The same contract: with dryRun the work runs
 * and is rolled back, so the preview is the real validation; any problem
 * anywhere rolls the file back and every problem is returned at once.
 */
export class ImportStaffRow {
  @ApiProperty({ description: 'The line in the file, for problems.' }) @IsInt() @Min(1) line!: number;
  @ApiProperty({ example: 'EMP-0041' }) @IsString() @MaxLength(64) employeeNo!: string;
  @ApiProperty({ example: 'Meera Iyer' }) @IsString() @MaxLength(200) fullName!: string;
  @ApiPropertyOptional({ example: '2020-06-01', description: 'Today when left out.' }) @IsOptional() @IsString() @MaxLength(32) joinedOn?: string;
  @ApiPropertyOptional({ description: "Campus name or code; the school's only campus when it has one." }) @IsOptional() @IsString() @MaxLength(120) campus?: string;
  @ApiPropertyOptional({ example: 'teaching' }) @IsOptional() @IsString() @MaxLength(80) category?: string;
  @ApiPropertyOptional({ example: 'Senior Teacher' }) @IsOptional() @IsString() @MaxLength(120) designation?: string;
  @ApiPropertyOptional({ example: 'Science' }) @IsOptional() @IsString() @MaxLength(120) department?: string;
  @ApiPropertyOptional({ example: '+919876543210' }) @IsOptional() @IsString() @MaxLength(32) phone?: string;
  @ApiPropertyOptional({ example: 'meera@school.example' }) @IsOptional() @IsString() @MaxLength(200) email?: string;
}

export class ImportStaff {
  @ApiProperty({ type: [ImportStaffRow] })
  @IsArray()
  @ArrayMaxSize(5000)
  @ValidateNested({ each: true })
  @Type(() => ImportStaffRow)
  rows!: ImportStaffRow[];

  @ApiPropertyOptional({ default: false }) @IsOptional() @IsBoolean() dryRun?: boolean;
}

export class ImportProblem {
  @ApiProperty() line!: number;
  @ApiProperty({ description: 'The row, by what identifies it: an admission or employee number.' }) key!: string;
  @ApiProperty() message!: string;
}

export class StaffImportResult {
  @ApiProperty() committed!: boolean;
  @ApiProperty() created!: number;
  @ApiProperty({ type: [ImportProblem] }) problems!: ImportProblem[];
}

class Unwound extends Error {
  constructor(readonly result: StaffImportResult) {
    super('import unwound');
  }
}

const PHONE = /^\+?[0-9]{10,15}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** A day as a spreadsheet writes it: 2020-06-01, 01/06/2020 or 1-6-2020 (Indian order). */
export function dayFrom(raw: string): string | null {
  const v = raw.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(v);
  let y: number, mo: number, d: number;
  if (m) [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  else if ((m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(v))) [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  else return null;
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
}

@Injectable()
export class StaffImportService {
  constructor(private readonly db: DatabaseService) {}

  /**
   * reach is the caller's campus reach on staff (ScopeService.staffScope),
   * given when a school imports its own register (S4-WEB-120). A row on a
   * campus outside it is a problem against its line, like any other, so the
   * file is refused and nothing is written - the rule the student import
   * keeps. Left out by the platform's import centre, which works inside a
   * support visit and reaches the whole school.
   *
   * A row with no campus goes to the only campus the caller can place staff
   * on: the school's only campus, or a campus clerk's own.
   */
  async importStaff(rows: readonly ImportStaffRow[], dryRun: boolean, reach?: StaffScope): Promise<StaffImportResult> {
    if (rows.length === 0) return { committed: false, created: 0, problems: [] };
    try {
      return await this.db.mutate(async (client, audit) => {
        const problems: ImportProblem[] = [];
        const note = (row: ImportStaffRow, message: string) => problems.push({ line: row.line, key: row.employeeNo, message });
        const branches = (await client.query<{ id: string; name: string; code: string }>('SELECT id, name, code FROM branch WHERE status <> \'closed\' ORDER BY created_at')).rows;
        const placeable = reach ? branches.filter((b) => staffWithin(reach, b.id)) : branches;
        const seen = new Set<string>();
        let created = 0;
        const today = new Date().toISOString().slice(0, 10);

        for (const row of rows) {
          const employeeNo = row.employeeNo.trim();
          const fullName = row.fullName.trim();
          if (!employeeNo) {
            note(row, 'The employee number is missing.');
            continue;
          }
          if (seen.has(employeeNo.toLowerCase())) {
            note(row, `${employeeNo} appears twice in this file.`);
            continue;
          }
          seen.add(employeeNo.toLowerCase());
          if (!fullName) {
            note(row, 'The name is missing.');
            continue;
          }
          const joinedOn = row.joinedOn?.trim() ? dayFrom(row.joinedOn) : today;
          if (!joinedOn) {
            note(row, `"${row.joinedOn}" is not a date. Use 2020-06-01 or 01/06/2020.`);
            continue;
          }
          const phone = row.phone?.replace(/[\s-]/g, '') || null;
          if (phone && !PHONE.test(phone)) {
            note(row, `"${row.phone}" is not a phone number.`);
            continue;
          }
          const email = row.email?.trim() || null;
          if (email && !EMAIL.test(email)) {
            note(row, `"${row.email}" is not an email address.`);
            continue;
          }
          const wanted = row.campus?.trim().toLowerCase();
          const branch = wanted ? branches.find((b) => b.name.toLowerCase() === wanted || b.code.toLowerCase() === wanted) : placeable.length === 1 ? placeable[0] : undefined;
          if (!branch) {
            note(
              row,
              wanted
                ? `No open campus called "${row.campus}".`
                : placeable.length === 0
                  ? 'You cannot add staff on any campus of this school.'
                  : 'This school has more than one campus: say which.',
            );
            continue;
          }
          if (reach && !staffWithin(reach, branch.id)) {
            note(row, `You cannot add staff at ${branch.name}: it is not a campus you manage staff for.`);
            continue;
          }
          await client.query('SAVEPOINT row_start');
          try {
            await client.query(
              `INSERT INTO staff (tenant_id, branch_id, employee_no, full_name, joined_on, category, designation, department, phone, email)
               VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9)`,
              [branch.id, employeeNo, fullName, joinedOn, row.category?.trim() || null, row.designation?.trim() || null, row.department?.trim() || null, phone, email],
            );
            await client.query('RELEASE SAVEPOINT row_start');
            created += 1;
          } catch (error) {
            await client.query('ROLLBACK TO SAVEPOINT row_start').catch(() => undefined);
            const message = (error as { message?: string }).message ?? '';
            note(row, message.includes('staff_employee_no_key') ? `${employeeNo} is already on the register.` : 'This row could not be saved.');
          }
        }

        const result: StaffImportResult = { committed: !dryRun && problems.length === 0, created: problems.length === 0 ? created : 0, problems };
        if (dryRun || problems.length > 0) throw new Unwound(result);
        audit({
          action: 'staff.imported',
          entityType: 'staff',
          summary: `Imported ${created} staff from a spreadsheet`,
          after: { created },
        });
        return result;
      });
    } catch (error) {
      if (error instanceof Unwound) return error.result;
      throw error;
    }
  }
}
