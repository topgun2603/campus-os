import {
  Controller,
  Get,
  Injectable,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Query,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiNotImplementedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import type { Request, Response } from 'express';
import type { PoolClient } from 'pg';
import { RequirePermission } from '../authz/permission.decorator';
import { CertificateRenderer } from '../certificates/certificate-renderer';
import type { RenderedDocument } from '../certificates/certificate-renderer';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { PAPER_LANGUAGES, paperFilename, type PaperLanguage } from '../tax/invoice-paper';
import {
  PAYSLIP_COPIES,
  renderPayslips,
  runTitle,
  type PayslipCopies,
  type PayslipPaper,
} from './payslip-paper';

/**
 * Printable payslips (S4-API-143): one person's, or everybody's on a run.
 *
 * Read by whoever may read the run - R on staff_hr_payroll with the run's
 * campus in reach - and never at a public address: a payslip is somebody's
 * pay, so the response is `private, no-store` and no shared cache keeps one.
 * Reading changes nothing, so nothing is audited; printing a draft is allowed
 * and the sheet says it is a draft, because checking the figures on paper
 * before approving them is what a payroll clerk does.
 */
export class PayslipDocumentQuery {
  @ApiPropertyOptional({ enum: PAPER_LANGUAGES, default: 'en', description: 'The language of the labels.' })
  @IsOptional()
  @IsIn(PAPER_LANGUAGES)
  lang?: PaperLanguage;

  @ApiPropertyOptional({
    enum: ['html', 'pdf'],
    default: 'html',
    description:
      'PDF needs a browser, which this image does not ship - it answers 501 with a sentence ' +
      'rather than pretending. The HTML is the same document and prints.',
  })
  @IsOptional()
  @IsIn(['html', 'pdf'])
  format?: 'html' | 'pdf';

  @ApiPropertyOptional({
    enum: PAYSLIP_COPIES,
    default: 'one',
    description:
      "one: a single unlabelled copy. employee or office: one copy, labelled. both: the employee's " +
      'copy and the office copy, each on its own page.',
  })
  @IsOptional()
  @IsIn(PAYSLIP_COPIES)
  copies?: PayslipCopies;
}

interface SlipRow {
  id: string;
  lop_days: string;
  gross_paise: string;
  deduction_paise: string;
  net_paise: string;
  full_name: string;
  employee_no: string;
  designation: string | null;
  department: string | null;
  category: string | null;
  joined_on: string | null;
  pan: string | null;
  uan: string | null;
  aadhaar_last4: string | null;
}

interface RunRow {
  period: string;
  status: PayslipPaper['runStatus'];
  paid_on: string | null;
  school_name: string;
  campus_name: string;
  campus_address: string | null;
}

@Injectable()
export class PayslipDocumentsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly renderer: CertificateRenderer,
  ) {}

  /** One person's payslip on a run. Another run's payslip id is not found. */
  async one(
    tenantId: string,
    runId: string,
    payslipId: string,
    language: PaperLanguage,
    format: 'html' | 'pdf',
    copies: PayslipCopies,
  ): Promise<RenderedDocument> {
    const papers = await this.db.withTenant(tenantId, (client) => this.papers(client, runId, payslipId));
    const paper = papers[0];
    if (!paper) throw new NotFoundException('No such payslip on this run.');
    const name = `payslip-${paper.period.slice(0, 7)}-${paper.employee.employeeNo}`;
    return this.make(renderPayslips(papers, language, copies), name, format);
  }

  /** Every payslip on a run, in name order, each on its own page. */
  async run(
    tenantId: string,
    runId: string,
    language: PaperLanguage,
    format: 'html' | 'pdf',
    copies: PayslipCopies,
  ): Promise<RenderedDocument> {
    const papers = await this.db.withTenant(tenantId, (client) => this.papers(client, runId, null));
    const first = papers[0];
    if (!first) throw new NotFoundException('Nobody is on this run yet, so there is no payslip to print.');
    const title = runTitle(first.period, first.campusName, language);
    return this.make(renderPayslips(papers, language, copies, title), `payslips-${first.period.slice(0, 7)}`, format);
  }

  private async papers(client: PoolClient, runId: string, payslipId: string | null): Promise<PayslipPaper[]> {
    const runs = await client.query<RunRow>(
      `SELECT r.period::text AS period, r.status,
              (r.paid_at AT TIME ZONE 'Asia/Kolkata')::date::text AS paid_on,
              t.name AS school_name, b.name AS campus_name, b.address AS campus_address
         FROM payroll_run r
         JOIN tenant t ON t.id = r.tenant_id
         JOIN branch b ON b.id = r.branch_id
        WHERE r.id = $1`,
      [runId],
    );
    const run = runs.rows[0];
    if (!run) throw new NotFoundException('No such payroll run.');

    const slips = await client.query<SlipRow>(
      `SELECT p.id, p.lop_days, p.gross_paise, p.deduction_paise, p.net_paise,
              s.full_name, s.employee_no, s.designation, s.department, s.category,
              s.joined_on::text AS joined_on, s.pan, s.uan, s.aadhaar_last4
         FROM payslip p
         JOIN staff s ON s.id = p.staff_id
        WHERE p.run_id = $1 AND ($2::uuid IS NULL OR p.id = $2::uuid)
        ORDER BY s.full_name, s.employee_no`,
      [runId, payslipId],
    );
    if (slips.rows.length === 0) return [];

    const lines = await client.query<{
      payslip_id: string;
      name: string;
      kind: 'earning' | 'deduction';
      statutory: boolean;
      amount_paise: string;
    }>(
      `SELECT l.payslip_id, c.name, c.kind, c.statutory, l.amount_paise
         FROM payslip_line l
         JOIN salary_component c ON c.id = l.component_id
        WHERE l.payslip_id = ANY($1::uuid[])
        ORDER BY c.ordinal, c.name`,
      [slips.rows.map((s) => s.id)],
    );

    return slips.rows.map((s) => {
      const mine = lines.rows.filter((l) => l.payslip_id === s.id);
      const line = (l: (typeof mine)[number]) => ({
        name: l.name,
        amountPaise: Number(l.amount_paise),
        statutory: l.statutory,
      });
      return {
        id: s.id,
        schoolName: run.school_name,
        campusName: run.campus_name,
        campusAddress: run.campus_address,
        period: run.period,
        runStatus: run.status,
        paidOn: run.paid_on,
        employee: {
          fullName: s.full_name,
          employeeNo: s.employee_no,
          designation: s.designation,
          department: s.department,
          category: s.category,
          joinedOn: s.joined_on,
          pan: s.pan,
          uan: s.uan,
          aadhaarLast4: s.aadhaar_last4,
        },
        lopDays: Number(s.lop_days),
        earnings: mine.filter((l) => l.kind === 'earning').map(line),
        deductions: mine.filter((l) => l.kind === 'deduction').map(line),
        grossPaise: Number(s.gross_paise),
        deductionPaise: Number(s.deduction_paise),
        netPaise: Number(s.net_paise),
      };
    });
  }

  private make(html: string, name: string, format: 'html' | 'pdf'): Promise<RenderedDocument> {
    const filename = paperFilename(name, format);
    if (format === 'pdf') {
      return this.renderer.htmlToPdf(
        html,
        filename,
        'This deployment prints payslips as HTML. PDF needs the render service, which runs ' +
          'Chromium in its own container - see S2-API-04 in the backlog. The HTML is the ' +
          'same document and prints from any browser.',
      );
    }
    return Promise.resolve({ contentType: 'text/html; charset=utf-8', body: Buffer.from(html, 'utf8'), filename });
  }
}

const RUN_IN_PATH = { kind: 'payroll_run', from: 'params', key: 'id' } as const;
const OUT_OF_REACH =
  'No read access to staff and payroll, or the run is on a campus this role does not cover - ' +
  'the same answer for another school’s run and an id that names nothing.';

@ApiTags('staff')
@Controller({ path: 'staff', version: '1' })
export class PayslipDocumentsController {
  constructor(private readonly documents: PayslipDocumentsService) {}

  @Get('payroll/:id/document')
  @RequirePermission({ module: 'staff_hr_payroll', level: 'R', row: RUN_IN_PATH })
  @ApiBearerAuth('tenant-jwt')
  @ApiProduces('text/html', 'application/pdf')
  @ApiOperation({
    operationId: 'renderPayrollRunPayslips',
    summary: 'Every payslip on a run, printable, one person to a page',
    description:
      'Earnings and deductions line by line, statutory deductions marked, gross, deductions, ' +
      'net pay and net pay in words, with the days in the month, loss-of-pay days and paid days. ' +
      'A draft or cancelled run prints with a stamp saying so. English by default, Tamil with ' +
      '?lang=ta, Hindi with ?lang=hi; ?copies= adds the employee and office copies. HTML by ' +
      'default; PDF answers 501 in this deployment.',
  })
  @ApiOkResponse({ description: 'The document.' })
  @ApiNotImplementedResponse({ description: 'PDF rendering is not available in this deployment.' })
  @ApiNotFoundResponse({ description: 'Nobody is on the run yet.' })
  @ApiForbiddenResponse({ description: OUT_OF_REACH })
  async run(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: PayslipDocumentQuery,
    @Res() response: Response,
    @Req() request: Request,
  ): Promise<void> {
    const doc = await this.documents.run(
      tenantOf(request),
      id,
      query.lang ?? 'en',
      query.format ?? 'html',
      query.copies ?? 'one',
    );
    send(response, doc);
  }

  @Get('payroll/:id/payslips/:payslipId/document')
  @RequirePermission({ module: 'staff_hr_payroll', level: 'R', row: RUN_IN_PATH })
  @ApiBearerAuth('tenant-jwt')
  @ApiProduces('text/html', 'application/pdf')
  @ApiOperation({
    operationId: 'renderPayslip',
    summary: 'One person’s payslip on a run, printable',
    description:
      'The same sheet as the whole run prints, for one payslip. A payslip id from another run ' +
      'is not found here, so the run in the path is the one whose reach was checked.',
  })
  @ApiOkResponse({ description: 'The document.' })
  @ApiNotImplementedResponse({ description: 'PDF rendering is not available in this deployment.' })
  @ApiNotFoundResponse({ description: 'No such payslip on this run.' })
  @ApiForbiddenResponse({ description: OUT_OF_REACH })
  async one(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('payslipId', ParseUUIDPipe) payslipId: string,
    @Query() query: PayslipDocumentQuery,
    @Res() response: Response,
    @Req() request: Request,
  ): Promise<void> {
    const doc = await this.documents.one(
      tenantOf(request),
      id,
      payslipId,
      query.lang ?? 'en',
      query.format ?? 'html',
      query.copies ?? 'one',
    );
    send(response, doc);
  }
}

function send(response: Response, doc: RenderedDocument): void {
  response.setHeader('content-type', doc.contentType);
  response.setHeader('content-disposition', `inline; filename="${doc.filename}"`);
  response.setHeader('cache-control', 'private, no-store');
  response.send(doc.body);
}

function tenantOf(request: Request): string {
  const claims = (request as Request & { claims?: unknown }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return context.tenantId;
}
