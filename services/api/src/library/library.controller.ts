import { Body, Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, Put, Query, Req, UnauthorizedException } from '@nestjs/common';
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
  CancelHold,
  CopyParams,
  CopyReason,
  CreateRack,
  CreateTitle,
  HoldListQuery,
  HoldPage,
  HoldParams,
  HoldView,
  ImportCatalogue,
  ImportCatalogueResult,
  IssueLoan,
  LibraryCampusQuery,
  LibraryOverview,
  LibraryPolicy,
  LoanListQuery,
  LoanPage,
  LoanParams,
  LoanView,
  PlaceHold,
  PolicyQuery,
  RackList,
  RackParams,
  RackQuery,
  RackView,
  RepriceCopy,
  StaffBorrowerList,
  StaffBorrowerQuery,
  ReturnLoan,
  SetLibraryPolicy,
  ShelveCopies,
  ShelveResult,
  TitlePage,
  TitleParams,
  TitleSearchQuery,
  TitleView,
  UpdateRack,
  UpdateTitle,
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

  // ---------------------------------------------- upkeep (S4-API-127)

  @Patch('titles/:titleId')
  @RequirePermission({ module: 'library', level: 'W' })
  @ApiOperation({
    operationId: 'updateLibraryTitle',
    summary: 'Correct a title: its name, author, ISBN, subject or language',
    description:
      'A field left out is kept; null or blank clears it, except the name. Saving what is already there ' +
      'writes nothing; any other change is audited with what it said before.',
  })
  @ApiOkResponse({ type: TitleView })
  @ApiBadRequestResponse({ description: 'A blank name or a malformed ISBN.' })
  @ApiForbiddenResponse({ description: 'No write access, or the title is at a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such title at this school.' })
  updateTitle(@Param() params: TitleParams, @Body() body: UpdateTitle, @Req() request: Request): Promise<TitleView> {
    const { tenantId, userId } = caller(request);
    return this.library.updateTitle(tenantId, userId, params.titleId, body);
  }

  @Patch('copies/:copyId')
  @RequirePermission({ module: 'library', level: 'W' })
  @ApiOperation({
    operationId: 'repriceLibraryCopy',
    summary: 'Set what a copy costs to replace',
    description:
      'Caps the overdue fine of a loan still out, and is charged when one is closed as lost. A closed loan ' +
      'keeps the fine it was given. Audited. Answers the copy’s title.',
  })
  @ApiOkResponse({ type: TitleView })
  @ApiForbiddenResponse({ description: 'No write access, or the copy is at a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such copy at this school.' })
  reprice(@Param() params: CopyParams, @Body() body: RepriceCopy, @Req() request: Request): Promise<TitleView> {
    const { tenantId, userId } = caller(request);
    return this.library.repriceCopy(tenantId, userId, params.copyId, body.pricePaise ?? null);
  }

  @Post('copies/:copyId/withdraw')
  @HttpCode(HttpStatus.OK)
  @RequirePermission({ module: 'library', level: 'W' })
  @ApiOperation({
    operationId: 'withdrawLibraryCopy',
    summary: 'Take a copy on the shelf out of circulation, with a reason',
    description: 'Torn, outdated, given away. The reason shows on the catalogue. Audited. Answers the copy’s title.',
  })
  @ApiOkResponse({ type: TitleView })
  @ApiBadRequestResponse({ description: 'No reason given.' })
  @ApiConflictResponse({ description: 'The copy is out on loan, or already off the shelf.' })
  @ApiForbiddenResponse({ description: 'No write access, or the copy is at a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such copy at this school.' })
  withdraw(@Param() params: CopyParams, @Body() body: CopyReason, @Req() request: Request): Promise<TitleView> {
    const { tenantId, userId } = caller(request);
    return this.library.withdrawCopy(tenantId, userId, params.copyId, body.reason);
  }

  @Post('copies/:copyId/reinstate')
  @HttpCode(HttpStatus.OK)
  @RequirePermission({ module: 'library', level: 'W' })
  @ApiOperation({
    operationId: 'reinstateLibraryCopy',
    summary: 'Put a withdrawn copy, or a lost one that turned up, back on the shelf',
    description:
      'The fine on the loan that lost it stands; forgiving it is a waiver. Audited with the reason. ' +
      'Answers the copy’s title.',
  })
  @ApiOkResponse({ type: TitleView })
  @ApiBadRequestResponse({ description: 'No reason given.' })
  @ApiConflictResponse({ description: 'The copy is on the shelf or out on loan.' })
  @ApiForbiddenResponse({ description: 'No write access, or the copy is at a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such copy at this school.' })
  reinstate(@Param() params: CopyParams, @Body() body: CopyReason, @Req() request: Request): Promise<TitleView> {
    const { tenantId, userId } = caller(request);
    return this.library.reinstateCopy(tenantId, userId, params.copyId, body.reason);
  }

  // ------------------------------------------------- racks (S4-API-135)

  @Get('racks')
  @RequirePermission({ module: 'library', level: 'R' })
  @ApiOperation({
    operationId: 'listLibraryRacks',
    summary: 'The racks at the campuses reached, and how many copies stand on each',
    description:
      'In the order they are painted (A2 before A10). Also counts the copies in circulation that are on no ' +
      'rack yet. Retired racks only when asked for.',
  })
  @ApiOkResponse({ type: RackList })
  racks(@Query() query: RackQuery, @Req() request: Request): Promise<RackList> {
    const { tenantId, userId } = caller(request);
    return this.library.listRacks(tenantId, userId, query);
  }

  @Post('racks')
  @RequirePermission({ module: 'library', level: 'W' })
  @ApiOperation({
    operationId: 'createLibraryRack',
    summary: 'Put up a rack at a campus',
    description: 'A code unique at the campus, in any case, an optional name and how many shelves (5 when not given). Audited.',
  })
  @ApiCreatedResponse({ type: RackView })
  @ApiConflictResponse({ description: 'The campus already has a rack with that code.' })
  @ApiForbiddenResponse({ description: 'No write access, or a campus the caller does not reach.' })
  createRack(@Body() body: CreateRack, @Req() request: Request): Promise<RackView> {
    const { tenantId, userId } = caller(request);
    return this.library.createRack(tenantId, userId, body);
  }

  @Patch('racks/:rackId')
  @RequirePermission({ module: 'library', level: 'W' })
  @ApiOperation({
    operationId: 'updateLibraryRack',
    summary: 'Rename, resize, retire or bring back a rack',
    description:
      'A field left out is kept. Retiring a rack that still holds copies is refused, and so is cutting it to ' +
      'fewer shelves than a copy stands on: the books move first. Audited.',
  })
  @ApiOkResponse({ type: RackView })
  @ApiConflictResponse({ description: 'The new code is taken, or copies stand where the change would leave no place.' })
  @ApiForbiddenResponse({ description: 'No write access, or the rack is at a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such rack at this school.' })
  updateRack(@Param() params: RackParams, @Body() body: UpdateRack, @Req() request: Request): Promise<RackView> {
    const { tenantId, userId } = caller(request);
    return this.library.updateRack(tenantId, userId, params.rackId, body);
  }

  @Put('copies/location')
  @RequirePermission({ module: 'library', level: 'W' })
  @ApiOperation({
    operationId: 'shelveLibraryCopies',
    summary: 'Put copies on a rack and shelf, or take them off any rack',
    description:
      'Up to 200 copies, all at the rack’s campus. Copies already there are left alone; the rest move in one ' +
      'audited change. Answers the copies’ titles as they now read.',
  })
  @ApiOkResponse({ type: ShelveResult })
  @ApiBadRequestResponse({ description: 'A shelf without a rack, a shelf the rack does not have, or a copy at another campus.' })
  @ApiConflictResponse({ description: 'The rack is retired.' })
  @ApiForbiddenResponse({ description: 'No write access, or a copy at a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such copy or rack at this school.' })
  shelve(@Body() body: ShelveCopies, @Req() request: Request): Promise<ShelveResult> {
    const { tenantId, userId } = caller(request);
    return this.library.shelveCopies(tenantId, userId, body);
  }

  @Post('import')
  @HttpCode(HttpStatus.OK)
  @RequirePermission({ module: 'library', level: 'W', branchFrom: 'body', branchKey: 'branchId' })
  @ApiOperation({
    operationId: 'importLibraryCatalogue',
    summary: 'Import a campus’s catalogue from a spreadsheet, one row per copy',
    description:
      'A row joins a title already held when its ISBN matches, or without an ISBN its title and author; ' +
      'rows matching nothing held make new titles. dryRun answers what each row would do and writes ' +
      'nothing. A real run is all or nothing: with any refused row, imported is false and nothing is ' +
      'written. One audit event per import.',
  })
  @ApiOkResponse({ type: ImportCatalogueResult })
  @ApiForbiddenResponse({ description: 'No write access, or a campus the caller’s grants do not reach.' })
  @ApiConflictResponse({ description: 'An accession number was taken by someone else while this ran.' })
  importCatalogue(@Body() body: ImportCatalogue, @Req() request: Request): Promise<ImportCatalogueResult> {
    const { tenantId, userId } = caller(request);
    return this.library.importCatalogue(tenantId, userId, body);
  }

  @Get('loans')
  /*
   * With `row` on the optional studentId (S4-API-99): a pupil's profile lists
   * their books, and naming a child is checked against the caller's reach
   * like every other per-pupil read. Without it the list is campus-scoped as
   * before.
   */
  @RequirePermission({
    module: 'library',
    level: 'R',
    row: { kind: 'student', from: 'query', key: 'studentId' },
  })
  @ApiOperation({
    operationId: 'listLibraryLoans',
    summary: 'Loans: out now, overdue, returned or fines still owed',
    description:
      'Open loans come first, earliest due first. A loan still out carries the fine it has built ' +
      'up so far; a closed one carries the fine frozen at its return. With `studentId`, that ' +
      'pupil’s loans only.',
  })
  @ApiOkResponse({ type: LoanPage })
  @ApiForbiddenResponse({
    description:
      'No read access to the library, or the named pupil is not one the caller reaches - the same ' +
      'answer for another section, another school and an id that names nobody.',
  })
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

  // ---------------------------------- renewals and holds (S4-API-128)

  @Post('loans/:loanId/renew')
  @HttpCode(HttpStatus.OK)
  @RequirePermission({ module: 'library', level: 'W' })
  @ApiOperation({
    operationId: 'renewLibraryLoan',
    summary: 'More time on a book still out',
    description:
      'The due day moves to the campus’s loan days from today, never earlier than it was. Refused when the ' +
      'loan is overdue, has had the renewals the campus allows, or someone is waiting for the title. Audited.',
  })
  @ApiOkResponse({ type: LoanView })
  @ApiConflictResponse({ description: 'Returned, overdue, renewed to the limit, or wanted by someone waiting.' })
  @ApiForbiddenResponse({ description: 'No write access to the library, or a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such loan at this school.' })
  renew(@Param() params: LoanParams, @Req() request: Request): Promise<LoanView> {
    const { tenantId, userId } = caller(request);
    return this.library.renew(tenantId, userId, params.loanId);
  }

  @Get('holds')
  @RequirePermission({
    module: 'library',
    level: 'R',
    row: { kind: 'student', from: 'query', key: 'studentId' },
  })
  @ApiOperation({
    operationId: 'listLibraryHolds',
    summary: 'Holds: waiting in a title’s queue, ready to collect, or closed',
    description:
      'Ready holds first, then the waiting ones in the order placed. A waiting hold carries its place in ' +
      'its title’s queue; a ready one, the copy set aside and the last day to collect it.',
  })
  @ApiOkResponse({ type: HoldPage })
  @ApiForbiddenResponse({ description: 'No read access to the library, or a named pupil outside the caller’s reach.' })
  holds(@Query() query: HoldListQuery, @Req() request: Request): Promise<HoldPage> {
    const { tenantId, userId } = caller(request);
    return this.library.listHolds(tenantId, userId, query);
  }

  @Post('holds')
  @RequirePermission({ module: 'library', level: 'W' })
  @ApiOperation({
    operationId: 'placeLibraryHold',
    summary: 'Put a pupil or a member of staff in the queue for a title that is out',
    description:
      'The borrower must be at the title’s campus. When a copy comes back it is set aside for the first in ' +
      'line, for the campus’s hold days. Audited.',
  })
  @ApiCreatedResponse({ type: HoldView })
  @ApiBadRequestResponse({ description: 'Neither or both of studentId and staffId.' })
  @ApiConflictResponse({
    description: 'A copy is on the shelf, no copy is held at all, the borrower has it out, or is already waiting.',
  })
  @ApiForbiddenResponse({ description: 'No write access to the library, or a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such title, or no such borrower at its campus.' })
  placeHold(@Body() body: PlaceHold, @Req() request: Request): Promise<HoldView> {
    const { tenantId, userId } = caller(request);
    return this.library.placeHold(tenantId, userId, body);
  }

  @Post('holds/:holdId/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermission({ module: 'library', level: 'W' })
  @ApiOperation({
    operationId: 'cancelLibraryHold',
    summary: 'Take a borrower out of the queue, or let go of a copy they did not collect',
    description: 'A ready hold’s copy goes to the next in line, or back to the shelf. Audited with the reason.',
  })
  @ApiOkResponse({ type: HoldView })
  @ApiBadRequestResponse({ description: 'No reason given.' })
  @ApiConflictResponse({ description: 'The hold is already fulfilled or cancelled.' })
  @ApiForbiddenResponse({ description: 'No write access to the library, or a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such hold at this school.' })
  cancelHold(@Param() params: HoldParams, @Body() body: CancelHold, @Req() request: Request): Promise<HoldView> {
    const { tenantId, userId } = caller(request);
    return this.library.cancelHold(tenantId, userId, params.holdId, body.reason);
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
}

function caller(request: Request): { tenantId: string; userId: string } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: claims.sub };
}
