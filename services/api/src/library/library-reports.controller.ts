import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query, Req, Res, UnauthorizedException } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { LibraryReportsService } from './library-reports.service';
import { LibraryCampusQuery } from './library.dto';
import {
  CloseStockCheck,
  LibraryReport,
  LibraryReportQuery,
  ScanCopy,
  ScanOutcome,
  StartStockCheck,
  StockCheckList,
  StockCheckParams,
  StockCheckView,
} from './library-reports.dto';

/**
 * Library reports and the stock check (S4-API-130). See LibraryReportsService.
 *
 * Reads need `library` R, at the campuses the caller's grants reach; running a
 * stock check needs W at its campus. Every write, and every download of the
 * overdue list, is audited.
 */
@ApiTags('library')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'library', version: '1' })
export class LibraryReportsController {
  constructor(private readonly reports: LibraryReportsService) {}

  @Get('reports')
  @RequirePermission({ module: 'library', level: 'R' })
  @ApiOperation({
    operationId: 'getLibraryReport',
    summary: 'A campus’s library over a range of days',
    description:
      'Loans issued and returned, lost and late; the ten titles borrowed most; pupils’ borrowing by class; and ' +
      'the fines fixed on loans closed in the range - charged, settled, waived and still owed. Overdue now is ' +
      'as of today, whatever the range.',
  })
  @ApiOkResponse({ type: LibraryReport })
  @ApiBadRequestResponse({ description: 'A range backwards, or longer than a year.' })
  @ApiForbiddenResponse({ description: 'No read access to the library.' })
  report(@Query() query: LibraryReportQuery, @Req() request: Request): Promise<LibraryReport> {
    const { tenantId, userId } = caller(request);
    return this.reports.report(tenantId, userId, query);
  }

  @Get('reports/overdue.csv')
  @RequirePermission({ module: 'library', level: 'R' })
  @ApiProduces('text/csv')
  @ApiOperation({
    operationId: 'exportLibraryOverdue',
    summary: 'Every book out past its due day, as a spreadsheet',
    description:
      'The longest overdue first, with the borrower, their class or employee number, and the fine so far. ' +
      'Pupils’ names leave the system in it, so each download is audited.',
  })
  @ApiOkResponse({ description: 'The file.' })
  @ApiForbiddenResponse({ description: 'No read access to the library.' })
  async overdue(@Query() query: LibraryCampusQuery, @Req() request: Request, @Res() response: Response): Promise<void> {
    const { tenantId, userId } = caller(request);
    const csv = await this.reports.overdueCsv(tenantId, userId, query);
    response.setHeader('content-type', 'text/csv; charset=utf-8');
    response.setHeader('cache-control', 'private, no-store');
    response.setHeader('x-content-type-options', 'nosniff');
    response.setHeader('content-disposition', `attachment; filename="library-overdue-${this.reports.today()}.csv"`);
    response.send(csv);
  }

  @Get('stock-checks')
  @RequirePermission({ module: 'library', level: 'R' })
  @ApiOperation({
    operationId: 'listLibraryStockChecks',
    summary: 'The latest stock checks, open or closed',
    description: 'Newest first, at most twenty, with their counts.',
  })
  @ApiOkResponse({ type: StockCheckList })
  @ApiForbiddenResponse({ description: 'No read access to the library.' })
  listChecks(@Query() query: LibraryCampusQuery, @Req() request: Request): Promise<StockCheckList> {
    const { tenantId, userId } = caller(request);
    return this.reports.listChecks(tenantId, userId, query);
  }

  @Post('stock-checks')
  @RequirePermission({ module: 'library', level: 'W', branchFrom: 'body', branchKey: 'branchId' })
  @ApiOperation({
    operationId: 'startLibraryStockCheck',
    summary: 'Start walking a campus’s shelves',
    description: 'One open check per campus at a time. Audited, with what the records put on the shelf.',
  })
  @ApiCreatedResponse({ type: StockCheckView })
  @ApiConflictResponse({ description: 'A check is already open at this campus.' })
  @ApiForbiddenResponse({ description: 'No write access to the library, or a campus the caller does not reach.' })
  startCheck(@Body() body: StartStockCheck, @Req() request: Request): Promise<StockCheckView> {
    const { tenantId, userId } = caller(request);
    return this.reports.startCheck(tenantId, userId, body.branchId);
  }

  @Get('stock-checks/:checkId')
  @RequirePermission({ module: 'library', level: 'R' })
  @ApiOperation({
    operationId: 'getLibraryStockCheck',
    summary: 'A stock check, with the copies still missing',
    description: 'Missing: on the shelf by the records - available, or set aside for a hold - and not yet scanned.',
  })
  @ApiOkResponse({ type: StockCheckView })
  @ApiForbiddenResponse({ description: 'No read access to the library, or a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such stock check at this school.' })
  getCheck(@Param() params: StockCheckParams, @Req() request: Request): Promise<StockCheckView> {
    const { tenantId, userId } = caller(request);
    return this.reports.getCheck(tenantId, userId, params.checkId);
  }

  @Post('stock-checks/:checkId/scan')
  @HttpCode(HttpStatus.OK)
  @RequirePermission({ module: 'library', level: 'W' })
  @ApiOperation({
    operationId: 'scanLibraryStockCopy',
    summary: 'A copy found on the shelf',
    description:
      'Counted once per check. A copy the records say is out, lost or withdrawn is counted and said so, to be ' +
      'put right at the desk. A number that is no copy of this campus counts nothing. Audited.',
  })
  @ApiOkResponse({ type: ScanOutcome })
  @ApiConflictResponse({ description: 'The check is closed.' })
  @ApiForbiddenResponse({ description: 'No write access to the library, or a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such stock check at this school.' })
  scan(@Param() params: StockCheckParams, @Body() body: ScanCopy, @Req() request: Request): Promise<ScanOutcome> {
    const { tenantId, userId } = caller(request);
    return this.reports.scan(tenantId, userId, params.checkId, body.accessionNo);
  }

  @Post('stock-checks/:checkId/close')
  @HttpCode(HttpStatus.OK)
  @RequirePermission({ module: 'library', level: 'W' })
  @ApiOperation({
    operationId: 'closeLibraryStockCheck',
    summary: 'Finish a stock check, and choose whether the missing are lost',
    description:
      'Final. With markMissingLost, every missing copy that is simply on the shelf by the records is recorded ' +
      'lost, each audited; a copy set aside for a hold is left for the desk to let the hold go first.',
  })
  @ApiOkResponse({ type: StockCheckView })
  @ApiConflictResponse({ description: 'The check is already closed.' })
  @ApiForbiddenResponse({ description: 'No write access to the library, or a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such stock check at this school.' })
  closeCheck(@Param() params: StockCheckParams, @Body() body: CloseStockCheck, @Req() request: Request): Promise<StockCheckView> {
    const { tenantId, userId } = caller(request);
    return this.reports.closeCheck(tenantId, userId, params.checkId, body);
  }
}

function caller(request: Request): { tenantId: string; userId: string } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: claims.sub };
}
