import {
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  Injectable,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  UnauthorizedException,
  UnprocessableEntityException,
  Req,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import type { Request } from 'express';
import type { PoolClient } from 'pg';
import { RequirePermission } from '../authz/permission.decorator';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';

/**
 * A school's salary components (S4-API-95): what a payslip line may be.
 *
 * Until this, only the sandbox seed wrote them, so a school set up through the
 * product could open a payroll run and pay nobody. Reading the list stays on
 * the register's controller (GET /v1/staff/salary-components, payroll R);
 * shaping it is Admin on payroll, because a component is on every payslip of
 * every month after it exists - a larger decision than filling one run in,
 * which is Write. A school can hand Admin to its accountant through its own
 * roles; the preset gives it to the principal.
 *
 * The database holds the rules that keep paid runs adding up (0289): a used
 * component's kind and statutory flag are fixed, a retired one takes no new
 * lines, a used one cannot be deleted. This service says them in words.
 */

const KINDS = ['earning', 'deduction'] as const;

export class SalaryComponentView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'basic', description: 'Set once from the name; never changes.' }) key!: string;
  @ApiProperty({ example: 'Basic' }) name!: string;
  @ApiProperty({ enum: KINDS }) kind!: 'earning' | 'deduction';
  @ApiProperty({ description: 'PF, ESI, professional tax, TDS: a deduction the law requires.' }) statutory!: boolean;
  @ApiProperty({ description: 'Offered on new payslips and salaries. Retired ones keep their history.' }) active!: boolean;
  @ApiProperty({ description: 'On a payslip or a standing salary. Kind and statutory are then fixed, and it cannot be deleted.' })
  inUse!: boolean;
  @ApiProperty() ordinal!: number;
}

export class AddSalaryComponent {
  @ApiProperty({ example: 'Conveyance allowance', maxLength: 80 })
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name!: string;

  @ApiProperty({ enum: KINDS })
  @IsIn(KINDS)
  kind!: 'earning' | 'deduction';

  @ApiPropertyOptional({ default: false, description: 'Only a deduction can be statutory.' })
  @IsOptional()
  @IsBoolean()
  statutory?: boolean;
}

export class AmendSalaryComponent {
  @ApiPropertyOptional({ maxLength: 80 })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name?: string;

  @ApiPropertyOptional({ enum: KINDS, description: 'Refused once the component is in use.' })
  @IsOptional()
  @IsIn(KINDS)
  kind?: 'earning' | 'deduction';

  @ApiPropertyOptional({ description: 'Refused once the component is in use.' })
  @IsOptional()
  @IsBoolean()
  statutory?: boolean;

  @ApiPropertyOptional({ description: 'false retires it: no new payslip or salary lines; history stays.' })
  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class OrderSalaryComponents {
  @ApiProperty({ type: [String], description: 'Every component of the school, in the order a payslip should read.' })
  @IsArray()
  @ArrayMaxSize(200)
  @IsUUID('all', { each: true })
  ids!: string[];
}

/** India's usual structure, offered to a school starting from nothing. Keys match the sandbox seed. */
export const USUAL_COMPONENTS: readonly [string, string, 'earning' | 'deduction', boolean][] = [
  ['basic', 'Basic', 'earning', false],
  ['hra', 'House rent allowance', 'earning', false],
  ['da', 'Dearness allowance', 'earning', false],
  ['conveyance', 'Conveyance allowance', 'earning', false],
  ['special', 'Special allowance', 'earning', false],
  ['pf', 'Provident fund', 'deduction', true],
  ['esi', 'Employee state insurance', 'deduction', true],
  ['pt', 'Professional tax', 'deduction', true],
  ['tds', 'Income tax (TDS)', 'deduction', true],
];

/** A key from a name: "House rent allowance" -> house_rent_allowance. */
export function keyFrom(name: string): string {
  const key = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  return key || 'component';
}

type Row = {
  id: string;
  key: string;
  name: string;
  kind: 'earning' | 'deduction';
  statutory: boolean;
  active: boolean;
  in_use: boolean;
  ordinal: number;
};

const SELECT = `SELECT c.id, c.key, c.name, c.kind, c.statutory, c.active, c.ordinal,
       (EXISTS (SELECT 1 FROM payslip_line l WHERE l.component_id = c.id)
        OR EXISTS (SELECT 1 FROM staff_salary s WHERE s.component_id = c.id)) AS in_use
  FROM salary_component c`;

const view = (r: Row): SalaryComponentView => ({
  id: r.id,
  key: r.key,
  name: r.name,
  kind: r.kind,
  statutory: r.statutory,
  active: r.active,
  inUse: r.in_use,
  ordinal: r.ordinal,
});

const snapshot = (r: Row) => ({ name: r.name, kind: r.kind, statutory: r.statutory, active: r.active });

@Injectable()
export class SalaryComponentsService {
  constructor(private readonly db: DatabaseService) {}

  /** Earnings before deductions, then the school's order: how a payslip reads. */
  async list(tenantId: string): Promise<SalaryComponentView[]> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<Row>(`${SELECT} ORDER BY c.kind DESC, c.ordinal, c.name`);
      return rows.map(view);
    });
  }

  async add(tenantId: string, body: AddSalaryComponent): Promise<SalaryComponentView[]> {
    const name = body.name.trim();
    const statutory = body.statutory ?? false;
    if (!name) throw new UnprocessableEntityException('Give the component a name.');
    if (statutory && body.kind !== 'deduction') {
      throw new UnprocessableEntityException('Only a deduction can be statutory: PF, ESI, professional tax, TDS.');
    }
    await this.db.mutate(async (client, audit) => {
      const key = await freeKey(client, keyFrom(name));
      try {
        const { rows } = await client.query<Row>(
          `INSERT INTO salary_component (tenant_id, key, name, kind, statutory, ordinal)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4,
                   (SELECT coalesce(max(ordinal), -1) + 1 FROM salary_component))
           RETURNING id, key, name, kind, statutory, active, ordinal, false AS in_use`,
          [key, name, body.kind, statutory],
        );
        const made = rows[0]!;
        audit({
          action: 'salary_component.added',
          entityType: 'salary_component',
          entityId: made.id,
          summary: `Salary component ${name} added`,
          after: { key, ...snapshot(made) },
        });
      } catch (error) {
        throw translate(error, name);
      }
    });
    return this.list(tenantId);
  }

  async amend(tenantId: string, id: string, body: AmendSalaryComponent): Promise<SalaryComponentView[]> {
    await this.db.mutate(async (client, audit) => {
      const before = await one(client, id);
      const next = {
        name: body.name === undefined ? before.name : body.name.trim(),
        kind: body.kind ?? before.kind,
        statutory: body.statutory ?? before.statutory,
        active: body.active ?? before.active,
      };
      if (!next.name) throw new UnprocessableEntityException('Give the component a name.');
      if (next.statutory && next.kind !== 'deduction') {
        throw new UnprocessableEntityException('Only a deduction can be statutory: PF, ESI, professional tax, TDS.');
      }
      // Said before the database says it, so the answer names the reason.
      if (before.in_use && (next.kind !== before.kind || next.statutory !== before.statutory)) {
        throw new ConflictException(
          `${before.name} is already on a payslip or a salary, so whether it adds or deducts, and whether it is ` +
            'statutory, are fixed: paid payslips were added up that way. Retire it and add a new component instead.',
        );
      }
      try {
        await client.query(
          'UPDATE salary_component SET name = $2, kind = $3, statutory = $4, active = $5 WHERE id = $1',
          [id, next.name, next.kind, next.statutory, next.active],
        );
      } catch (error) {
        throw translate(error, next.name);
      }
      const action =
        before.active && !next.active
          ? 'salary_component.retired'
          : !before.active && next.active
            ? 'salary_component.restored'
            : 'salary_component.updated';
      audit({
        action,
        entityType: 'salary_component',
        entityId: id,
        summary: `Salary component ${next.name} ${action.split('.')[1]}`,
        before: snapshot(before),
        after: next,
      });
    });
    return this.list(tenantId);
  }

  async order(tenantId: string, ids: string[]): Promise<SalaryComponentView[]> {
    if (!ids.length && !(await this.list(tenantId)).length) return [];
    await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ id: string }>('SELECT id FROM salary_component');
      const all = new Set(rows.map((r) => r.id));
      if (ids.length !== all.size || new Set(ids).size !== ids.length || ids.some((i) => !all.has(i))) {
        throw new UnprocessableEntityException('Send every salary component of the school, each once.');
      }
      await client.query(
        `UPDATE salary_component c SET ordinal = o.n
           FROM unnest($1::uuid[]) WITH ORDINALITY AS o(id, n)
          WHERE c.id = o.id`,
        [ids],
      );
      audit({
        action: 'salary_component.reordered',
        entityType: 'salary_component',
        entityId: ids[0],
        summary: 'Salary components reordered',
        after: { ids },
      });
    });
    return this.list(tenantId);
  }

  async remove(id: string): Promise<void> {
    await this.db.mutate(async (client, audit) => {
      const before = await one(client, id);
      if (before.in_use) {
        throw new ConflictException(
          `${before.name} is on a payslip or a salary, so it stays for the record. Retire it to stop offering it.`,
        );
      }
      try {
        await client.query('DELETE FROM salary_component WHERE id = $1', [id]);
      } catch (error) {
        throw translate(error, before.name);
      }
      audit({
        action: 'salary_component.deleted',
        entityType: 'salary_component',
        entityId: id,
        summary: `Salary component ${before.name} deleted`,
        before: { key: before.key, ...snapshot(before) },
      });
    });
  }

  /** Adds whichever of the usual components the school lacks, by key; never touches one it has. */
  async addUsual(tenantId: string): Promise<SalaryComponentView[]> {
    const have = await this.list(tenantId);
    const lacking = USUAL_COMPONENTS.filter(([key, name]) => !have.some((c) => c.key === key || c.name.trim().toLowerCase() === name.toLowerCase()));
    // Nothing to add is an answer, not a write: mutate insists every write is audited.
    if (!lacking.length) return have;
    await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ key: string; name: string }>('SELECT key, lower(btrim(name)) AS name FROM salary_component');
      const keys = new Set(rows.map((r) => r.key));
      const names = new Set(rows.map((r) => r.name));
      for (const [key, name, kind, statutory] of USUAL_COMPONENTS) {
        if (keys.has(key) || names.has(name.toLowerCase())) continue;
        const { rows: made } = await client.query<{ id: string }>(
          `INSERT INTO salary_component (tenant_id, key, name, kind, statutory, ordinal)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4,
                   (SELECT coalesce(max(ordinal), -1) + 1 FROM salary_component))
           RETURNING id`,
          [key, name, kind, statutory],
        );
        audit({
          action: 'salary_component.added',
          entityType: 'salary_component',
          entityId: made[0]!.id,
          summary: `Salary component ${name} added`,
          after: { key, name, kind, statutory, active: true },
        });
      }
    });
    return this.list(tenantId);
  }
}

async function one(client: PoolClient, id: string): Promise<Row> {
  const { rows } = await client.query<Row>(`${SELECT} WHERE c.id = $1 FOR UPDATE OF c`, [id]);
  const row = rows[0];
  if (!row) throw new NotFoundException('No such salary component at this school.');
  return row;
}

/** A key nobody at the school has, retired components included: "basic", then "basic_2". */
async function freeKey(client: PoolClient, base: string): Promise<string> {
  const { rows } = await client.query<{ key: string }>('SELECT key FROM salary_component WHERE key LIKE $1', [`${base}%`]);
  const taken = new Set(rows.map((r) => r.key));
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base}_${n}`)) return `${base}_${n}`;
}

function translate(error: unknown, name: string): unknown {
  const message = (error as { message?: string }).message ?? '';
  const code = (error as { code?: string }).code;
  if (message.includes('salary_component_name_unique')) {
    return new ConflictException(`There is already a component called ${name}.`);
  }
  if (message.includes('salary_component_in_use')) {
    return new ConflictException(`${name} is in use, so whether it adds or deducts, and whether it is statutory, are fixed.`);
  }
  if (code === '23503') {
    return new ConflictException(`${name} is on a payslip or a salary, so it stays for the record. Retire it instead.`);
  }
  return error;
}

function tenantOf(request: Request): string {
  const claims = (request as Request & { claims?: unknown }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return context.tenantId;
}

const ADMIN = { module: 'staff_hr_payroll', level: 'A' } as const;
const NOT_ADMIN = 'Shaping the salary structure needs Admin on Staff, HR & payroll.';

@ApiTags('staff')
@Controller({ path: 'staff/salary-components', version: '1' })
export class SalaryComponentsController {
  constructor(private readonly components: SalaryComponentsService) {}

  @Get('manage')
  @RequirePermission(ADMIN)
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'manageSalaryComponents',
    summary: 'Every salary component, retired ones too, with whether each is in use',
    description: 'For the Settings page that shapes them. The payroll forms read GET /v1/staff/salary-components.',
  })
  @ApiOkResponse({ type: [SalaryComponentView] })
  @ApiForbiddenResponse({ description: NOT_ADMIN })
  manage(@Req() request: Request): Promise<SalaryComponentView[]> {
    return this.components.list(tenantOf(request));
  }

  @Post()
  @RequirePermission(ADMIN)
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({ operationId: 'addSalaryComponent', summary: 'Add a salary component', description: 'Placed last in the school’s order. Returns the whole list.' })
  @ApiOkResponse({ type: [SalaryComponentView] })
  @ApiConflictResponse({ description: 'A component with that name already exists.' })
  @ApiUnprocessableEntityResponse({ description: 'An earning marked statutory.' })
  @ApiForbiddenResponse({ description: NOT_ADMIN })
  @HttpCode(200)
  add(@Body() body: AddSalaryComponent, @Req() request: Request): Promise<SalaryComponentView[]> {
    return this.components.add(tenantOf(request), body);
  }

  @Post('usual')
  @RequirePermission(ADMIN)
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'addUsualSalaryComponents',
    summary: 'Add the usual Indian salary components the school does not have yet',
    description:
      'Basic, HRA, DA, conveyance and special allowance; PF, ESI, professional tax and TDS as statutory ' +
      'deductions. One the school already has, by key or by name, is left as it is.',
  })
  @ApiOkResponse({ type: [SalaryComponentView] })
  @ApiForbiddenResponse({ description: NOT_ADMIN })
  @HttpCode(200)
  usual(@Req() request: Request): Promise<SalaryComponentView[]> {
    return this.components.addUsual(tenantOf(request));
  }

  @Put('order')
  @RequirePermission(ADMIN)
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({ operationId: 'orderSalaryComponents', summary: 'Put the components in the order a payslip reads' })
  @ApiOkResponse({ type: [SalaryComponentView] })
  @ApiUnprocessableEntityResponse({ description: 'Not every component, or one twice.' })
  @ApiForbiddenResponse({ description: NOT_ADMIN })
  order(@Body() body: OrderSalaryComponents, @Req() request: Request): Promise<SalaryComponentView[]> {
    return this.components.order(tenantOf(request), body.ids);
  }

  @Patch(':id')
  @RequirePermission(ADMIN)
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'amendSalaryComponent',
    summary: 'Rename, correct, retire or restore a salary component',
    description:
      'A field left out is left alone. Once the component is on a payslip or a salary, kind and statutory ' +
      'are refused with 409: paid payslips were added up by them. Retiring stops new lines; history stays.',
  })
  @ApiOkResponse({ type: [SalaryComponentView] })
  @ApiNotFoundResponse({ description: 'No such component at this school.' })
  @ApiConflictResponse({ description: 'In use, so kind and statutory are fixed; or the name is taken.' })
  @ApiForbiddenResponse({ description: NOT_ADMIN })
  amend(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: AmendSalaryComponent,
    @Req() request: Request,
  ): Promise<SalaryComponentView[]> {
    return this.components.amend(tenantOf(request), id, body);
  }

  @Delete(':id')
  @RequirePermission(ADMIN)
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'deleteSalaryComponent',
    summary: 'Delete a salary component nothing uses',
    description: 'One on a payslip or a salary is refused with 409; retire it instead.',
  })
  @ApiNoContentResponse({ description: 'Deleted.' })
  @ApiNotFoundResponse({ description: 'No such component at this school.' })
  @ApiConflictResponse({ description: 'In use.' })
  @ApiForbiddenResponse({ description: NOT_ADMIN })
  @HttpCode(204)
  async remove(@Param('id', ParseUUIDPipe) id: string, @Req() request: Request): Promise<void> {
    tenantOf(request);
    await this.components.remove(id);
  }
}
