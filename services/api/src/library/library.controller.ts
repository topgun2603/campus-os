import { Body, Controller, Get, Param, Patch, Post, Put, Query, Req, UnauthorizedException } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { LibraryService } from './library.service';
import {
  AddCopies,
  AssetList,
  AssetParams,
  AssetView,
  CreateAsset,
  CreateTitle,
  IssueLoan,
  LibraryCampusQuery,
  LibraryOverview,
  LibraryPolicy,
  LoanListQuery,
  LoanPage,
  LoanParams,
  LoanView,
  PolicyQuery,
  StaffBorrowerList,
  StaffBorrowerQuery,
  ReturnLoan,
  SetLibraryPolicy,
  TitlePage,
  TitleParams,
  TitleSearchQuery,
  TitleView,
  UpdateAsset,
  WaiveFine,
} from './library.dto';

/**
 * Library and inventory (S4-API-01). See LibraryService for the rules.
 *
 * Reads need `library` R and show the campuses the caller's grants reach;
 * writes need W (A to waive a fine) and a grant that reaches the campus the
 * row is at. Money is whole paise and is recorded, never collected.
 */
@ApiTags('library')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'library', version: '1' })
export class LibraryController {
  constructor(private readonly library: LibraryService) {}

  @Get('overview')
  @RequirePermission({ module: 'library', level: 'R' })
  @ApiOperation({
    operationId: 'getLibraryOverview',
    summary: 'Titles, copies, books on loan, overdue and the fines',
    description:
      'Counts across the campuses the caller reaches, or the one asked for. Accruing fines are ' +
      'what loans still out have built up as of today; owed fines are on closed loans, still due.',
  })
  @ApiOkResponse({ type: LibraryOverview })
  @ApiForbiddenResponse({ description: 'No read access to the library.' })
  overview(@Query() query: LibraryCampusQuery, @Req() request: Request): Promise<LibraryOverview> {
    const { tenantId, userId } = caller(request);
    return this.library.overview(tenantId, userId, query);
  }

  @Get('titles')
  @RequirePermission({ module: 'library', level: 'R' })
  @ApiOperation({
    operationId: 'searchLibraryTitles',
    summary: 'Search the catalogue by title, author, ISBN or accession number',
    description: 'Each title carries its copies and how many are on the shelf, so a counter can issue from the result.',
  })
  @ApiOkResponse({ type: TitlePage })
  @ApiForbiddenResponse({ description: 'No read access to the library.' })
  titles(@Query() query: TitleSearchQuery, @Req() request: Request): Promise<TitlePage> {
    const { tenantId, userId } = caller(request);
    return this.library.searchTitles(tenantId, userId, query);
  }

  @Post('titles')
  @RequirePermission({ module: 'library', level: 'W', branchFrom: 'body', branchKey: 'branchId' })
  @ApiOperation({
    operationId: 'addLibraryTitle',
    summary: 'Add a title with its first copies',
    description: 'Audited. Accession numbers are unique across the school.',
  })
  @ApiCreatedResponse({ type: TitleView })
  @ApiBadRequestResponse({ description: 'A malformed accession number or ISBN, or a number listed twice.' })
  @ApiConflictResponse({ description: 'An accession number is already in use.' })
  @ApiForbiddenResponse({ description: 'No write access to the library, or a campus the caller’s grants do not reach.' })
  addTitle(@Body() body: CreateTitle, @Req() request: Request): Promise<TitleView> {
    const { tenantId, userId } = caller(request);
    return this.library.createTitle(tenantId, userId, body);
  }

  @Post('titles/:titleId/copies')
  @RequirePermission({ module: 'library', level: 'W' })
  @ApiOperation({ operationId: 'addLibraryCopies', summary: 'Add copies to a title', description: 'Audited.' })
  @ApiCreatedResponse({ type: TitleView })
  @ApiConflictResponse({ description: 'An accession number is already in use.' })
  @ApiForbiddenResponse({ description: 'No write access, or the title is at a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such title at this school.' })
  addCopies(@Param() params: TitleParams, @Body() body: AddCopies, @Req() request: Request): Promise<TitleView> {
    const { tenantId, userId } = caller(request);
    return this.library.addCopies(tenantId, userId, params.titleId, body);
  }

  @Get('loans')
  @RequirePermission({ module: 'library', level: 'R' })
  @ApiOperation({
    operationId: 'listLibraryLoans',
    summary: 'Loans: out now, overdue, returned or fines still owed',
    description:
      'Open loans come first, earliest due first. A loan still out carries the fine it has built ' +
      'up so far; a closed one carries the fine frozen at its return.',
  })
  @ApiOkResponse({ type: LoanPage })
  @ApiForbiddenResponse({ description: 'No read access to the library.' })
  loans(@Query() query: LoanListQuery, @Req() request: Request): Promise<LoanPage> {
    const { tenantId, userId } = caller(request);
    return this.library.listLoans(tenantId, userId, query);
  }

  @Get('borrowers/staff')
  @RequirePermission({ module: 'library', level: 'W' })
  @ApiOperation({
    operationId: 'searchLibraryStaffBorrowers',
    summary: 'Find a member of staff to issue a book to',
    description:
      'For the issue counter: id, display name, employee number and campus of active staff, by name or ' +
      'number, at the campuses the caller’s library grants reach. Needs library W, not HR access, and ' +
      'carries nothing from the HR or payroll register.',
  })
  @ApiOkResponse({ type: StaffBorrowerList })
  @ApiForbiddenResponse({ description: 'No write access to the library.' })
  staffBorrowers(@Query() query: StaffBorrowerQuery, @Req() request: Request): Promise<StaffBorrowerList> {
    const { tenantId, userId } = caller(request);
    return this.library.searchStaffBorrowers(tenantId, userId, query);
  }

  @Post('loans')
  @RequirePermission({ module: 'library', level: 'W' })
  @ApiOperation({
    operationId: 'issueLibraryBook',
    summary: 'Issue a copy to a pupil or a member of staff',
    description:
      'Name the copy by id or accession number and the borrower by studentId or staffId. The ' +
      'borrower must be at the copy’s campus. Audited in the same transaction.',
  })
  @ApiCreatedResponse({ type: LoanView })
  @ApiBadRequestResponse({ description: 'Neither or both of copy or borrower named, or a due day before today.' })
  @ApiConflictResponse({ description: 'The copy is already out, lost or withdrawn, or the borrower holds the limit.' })
  @ApiForbiddenResponse({ description: 'No write access to the library, or a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such copy, or no such borrower at the copy’s campus.' })
  issue(@Body() body: IssueLoan, @Req() request: Request): Promise<LoanView> {
    const { tenantId, userId } = caller(request);
    return this.library.issue(tenantId, userId, body);
  }

  @Post('loans/:loanId/return')
  @RequirePermission({ module: 'library', level: 'W' })
  @ApiOperation({
    operationId: 'returnLibraryBook',
    summary: 'Take a book back, or close the loan as lost',
    description:
      'Freezes the overdue fine at today and records it as a due on the loan. A lost book adds the ' +
      'copy’s replacement price and leaves circulation. Not repeatable.',
  })
  @ApiCreatedResponse({ type: LoanView })
  @ApiConflictResponse({ description: 'The loan was already closed.' })
  @ApiForbiddenResponse({ description: 'No write access to the library, or a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such loan at this school.' })
  returnBook(@Param() params: LoanParams, @Body() body: ReturnLoan, @Req() request: Request): Promise<LoanView> {
    const { tenantId, userId } = caller(request);
    return this.library.returnLoan(tenantId, userId, params.loanId, body);
  }

  @Post('loans/:loanId/fine/settle')
  @RequirePermission({ module: 'library', level: 'W' })
  @ApiOperation({
    operationId: 'settleLibraryFine',
    summary: 'Record that the fine was collected at the school’s counter',
    description: 'The platform collects nothing: this is the school saying it has the money. Audited.',
  })
  @ApiCreatedResponse({ type: LoanView })
  @ApiConflictResponse({ description: 'There is no fine due on this loan.' })
  @ApiForbiddenResponse({ description: 'No write access to the library, or a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such loan at this school.' })
  settle(@Param() params: LoanParams, @Req() request: Request): Promise<LoanView> {
    const { tenantId, userId } = caller(request);
    return this.library.settleFine(tenantId, userId, params.loanId);
  }

  @Post('loans/:loanId/fine/waive')
  @RequirePermission({ module: 'library', level: 'A' })
  @ApiOperation({
    operationId: 'waiveLibraryFine',
    summary: 'Forgive a fine, with a reason',
    description: 'Needs library A: forgiving money is a decision above issuing books. Audited with the reason.',
  })
  @ApiCreatedResponse({ type: LoanView })
  @ApiBadRequestResponse({ description: 'No reason given.' })
  @ApiConflictResponse({ description: 'There is no fine due on this loan.' })
  @ApiForbiddenResponse({ description: 'Not library A, or a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such loan at this school.' })
  waive(@Param() params: LoanParams, @Body() body: WaiveFine, @Req() request: Request): Promise<LoanView> {
    const { tenantId, userId } = caller(request);
    return this.library.waiveFine(tenantId, userId, params.loanId, body.reason);
  }

  @Get('policy')
  @RequirePermission({ module: 'library', level: 'R', branchFrom: 'query', branchKey: 'branchId' })
  @ApiOperation({
    operationId: 'getLibraryPolicy',
    summary: 'A campus’s lending rules: days, fine per day, books at once',
  })
  @ApiOkResponse({ type: LibraryPolicy })
  @ApiForbiddenResponse({ description: 'No read access, or a campus the caller does not reach.' })
  policy(@Query() query: PolicyQuery, @Req() request: Request): Promise<LibraryPolicy> {
    const { tenantId, userId } = caller(request);
    return this.library.policy(tenantId, userId, query.branchId);
  }

  @Put('policy')
  @RequirePermission({ module: 'library', level: 'W', branchFrom: 'body', branchKey: 'branchId' })
  @ApiOperation({
    operationId: 'setLibraryPolicy',
    summary: 'Set a campus’s lending rules',
    description:
      'Applies to loans issued from now on: a loan keeps the fine rate it was issued under. Saving ' +
      'what is already set writes nothing; any other change is audited with what it said before.',
  })
  @ApiOkResponse({ type: LibraryPolicy })
  @ApiForbiddenResponse({ description: 'No write access, or a campus the caller does not reach.' })
  setPolicy(@Body() body: SetLibraryPolicy, @Req() request: Request): Promise<LibraryPolicy> {
    const { tenantId, userId } = caller(request);
    return this.library.setPolicy(tenantId, userId, body);
  }

  @Get('assets')
  @RequirePermission({ module: 'library', level: 'R' })
  @ApiOperation({ operationId: 'listInventoryAssets', summary: 'Non-book stock: how many are held and how many work' })
  @ApiOkResponse({ type: AssetList })
  @ApiForbiddenResponse({ description: 'No read access to the library.' })
  assets(@Query() query: LibraryCampusQuery, @Req() request: Request): Promise<AssetList> {
    const { tenantId, userId } = caller(request);
    return this.library.listAssets(tenantId, userId, query);
  }

  @Post('assets')
  @RequirePermission({ module: 'library', level: 'W', branchFrom: 'body', branchKey: 'branchId' })
  @ApiOperation({ operationId: 'addInventoryAsset', summary: 'Add a line of non-book stock', description: 'Audited.' })
  @ApiCreatedResponse({ type: AssetView })
  @ApiBadRequestResponse({ description: 'More working than held.' })
  @ApiConflictResponse({ description: 'The campus already has a line with that name.' })
  @ApiForbiddenResponse({ description: 'No write access, or a campus the caller does not reach.' })
  addAsset(@Body() body: CreateAsset, @Req() request: Request): Promise<AssetView> {
    const { tenantId, userId } = caller(request);
    return this.library.createAsset(tenantId, userId, body);
  }

  @Patch('assets/:assetId')
  @RequirePermission({ module: 'library', level: 'W' })
  @ApiOperation({
    operationId: 'changeInventoryAsset',
    summary: 'Change a stock line’s name or counts',
    description: 'Saving what is already there writes nothing; any other change is audited with what it said before.',
  })
  @ApiOkResponse({ type: AssetView })
  @ApiBadRequestResponse({ description: 'More working than held.' })
  @ApiConflictResponse({ description: 'The campus already has a line with that name.' })
  @ApiForbiddenResponse({ description: 'No write access, or the line is at a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such stock line at this school.' })
  changeAsset(@Param() params: AssetParams, @Body() body: UpdateAsset, @Req() request: Request): Promise<AssetView> {
    const { tenantId, userId } = caller(request);
    return this.library.updateAsset(tenantId, userId, params.assetId, body);
  }
}

function caller(request: Request): { tenantId: string; userId: string } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: claims.sub };
}
