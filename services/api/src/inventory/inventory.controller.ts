import { Body, Controller, Get, Param, Patch, Post, Query, Req, Res, UnauthorizedException } from '@nestjs/common';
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
import type { Request, Response } from 'express';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { InventoryService } from './inventory.service';
import {
  CorrectStock,
  CreateItem,
  CreateSupplier,
  HoldingsQuery,
  HoldingsView,
  InventoryCampusQuery,
  InventorySummary,
  IssueList,
  IssueListQuery,
  IssueParams,
  IssueStock,
  IssueView,
  ItemList,
  ItemListQuery,
  ItemParams,
  ItemView,
  MovementListQuery,
  MovementPage,
  MovementView,
  ReceiveStock,
  ReorderList,
  ReturnIssue,
  SupplierList,
  SupplierListQuery,
  SupplierParams,
  SupplierView,
  UpdateItem,
  UpdateSupplier,
  WriteOff,
} from './inventory.dto';

/**
 * Inventory (S4-API-46). See InventoryService for the rules.
 *
 * Reads need `inventory` R and show the campuses the caller's grants reach;
 * writes need W (A to write stock off or correct a count) and a grant that
 * reaches the campus the row is at. Lost and damaged are recorded and written
 * off, never charged.
 */
@ApiTags('inventory')
@ApiBearerAuth('tenant-jwt')
@Controller({ path: 'inventory', version: '1' })
export class InventoryController {
  constructor(private readonly inventory: InventoryService) {}

  // ------------------------------------------------------------- items

  @Get('items')
  @RequirePermission({ module: 'inventory', level: 'R' })
  @ApiOperation({
    operationId: 'listInventoryItems',
    summary: 'Stock items with what is on hand, what is out, and whether each is low',
    description:
      'Across the campuses the caller reaches, or the one asked for. An item is low when it has a ' +
      'reorder level and on hand is at or under it.',
  })
  @ApiOkResponse({ type: ItemList })
  @ApiForbiddenResponse({ description: 'No read access to inventory.' })
  items(@Query() query: ItemListQuery, @Req() request: Request): Promise<ItemList> {
    const { tenantId, userId } = caller(request);
    return this.inventory.listItems(tenantId, userId, query);
  }

  @Post('items')
  @RequirePermission({ module: 'inventory', level: 'W', branchFrom: 'body', branchKey: 'branchId' })
  @ApiOperation({
    operationId: 'addInventoryItem',
    summary: 'Add a stock item',
    description: 'Audited. The kind (consumable or returnable) is fixed once made. Stock arrives through a receipt.',
  })
  @ApiCreatedResponse({ type: ItemView })
  @ApiConflictResponse({ description: 'The campus already has an item with that name.' })
  @ApiForbiddenResponse({ description: 'No write access, or a campus the caller’s grants do not reach.' })
  addItem(@Body() body: CreateItem, @Req() request: Request): Promise<ItemView> {
    const { tenantId, userId } = caller(request);
    return this.inventory.createItem(tenantId, userId, body);
  }

  @Patch('items/:itemId')
  @RequirePermission({ module: 'inventory', level: 'W' })
  @ApiOperation({
    operationId: 'changeInventoryItem',
    summary: 'Change an item’s name, category, unit or reorder level, or take it out of use',
    description:
      'Saving what is already there writes nothing; any other change is audited with what it said before. ' +
      'Counts change only through receipts, issues, returns, write-offs and corrections.',
  })
  @ApiOkResponse({ type: ItemView })
  @ApiConflictResponse({ description: 'The campus already has an item with that name.' })
  @ApiForbiddenResponse({ description: 'No write access, or the item is at a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such item at this school.' })
  changeItem(@Param() params: ItemParams, @Body() body: UpdateItem, @Req() request: Request): Promise<ItemView> {
    const { tenantId, userId } = caller(request);
    return this.inventory.updateItem(tenantId, userId, params.itemId, body);
  }

  // --------------------------------------------------------- suppliers

  @Get('suppliers')
  @RequirePermission({ module: 'inventory', level: 'R' })
  @ApiOperation({ operationId: 'listInventorySuppliers', summary: 'Suppliers the school buys from' })
  @ApiOkResponse({ type: SupplierList })
  @ApiForbiddenResponse({ description: 'No read access to inventory.' })
  suppliers(@Query() query: SupplierListQuery, @Req() request: Request): Promise<SupplierList> {
    const { tenantId, userId } = caller(request);
    return this.inventory.listSuppliers(tenantId, userId, query);
  }

  @Post('suppliers')
  @RequirePermission({ module: 'inventory', level: 'W', branchFrom: 'body', branchKey: 'branchId' })
  @ApiOperation({ operationId: 'addInventorySupplier', summary: 'Add a supplier', description: 'Audited.' })
  @ApiCreatedResponse({ type: SupplierView })
  @ApiBadRequestResponse({ description: 'A GSTIN or email that is not the right shape.' })
  @ApiConflictResponse({ description: 'The campus already has a supplier with that name.' })
  @ApiForbiddenResponse({ description: 'No write access, or a campus the caller’s grants do not reach.' })
  addSupplier(@Body() body: CreateSupplier, @Req() request: Request): Promise<SupplierView> {
    const { tenantId, userId } = caller(request);
    return this.inventory.createSupplier(tenantId, userId, body);
  }

  @Patch('suppliers/:supplierId')
  @RequirePermission({ module: 'inventory', level: 'W' })
  @ApiOperation({
    operationId: 'changeInventorySupplier',
    summary: 'Change a supplier, or take it out of use',
    description: 'Saving what is already there writes nothing; any other change is audited with what it said before.',
  })
  @ApiOkResponse({ type: SupplierView })
  @ApiBadRequestResponse({ description: 'A GSTIN or email that is not the right shape.' })
  @ApiConflictResponse({ description: 'The campus already has a supplier with that name.' })
  @ApiForbiddenResponse({ description: 'No write access, or the supplier is at a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such supplier at this school.' })
  changeSupplier(
    @Param() params: SupplierParams,
    @Body() body: UpdateSupplier,
    @Req() request: Request,
  ): Promise<SupplierView> {
    const { tenantId, userId } = caller(request);
    return this.inventory.updateSupplier(tenantId, userId, params.supplierId, body);
  }

  // ---------------------------------------------------------- receipts

  @Post('receipts')
  @RequirePermission({ module: 'inventory', level: 'W' })
  @ApiOperation({
    operationId: 'receiveInventoryStock',
    summary: 'Record stock received, from a supplier or not',
    description:
      'Adds to on hand and writes a received movement. With an idempotencyKey, a retry of the same ' +
      'request answers 200 with the original movement and adds nothing; the same key with a different ' +
      'body is 409.',
  })
  @ApiCreatedResponse({ type: MovementView })
  @ApiOkResponse({ type: MovementView, description: 'A retry: the original movement.' })
  @ApiConflictResponse({ description: 'The item or supplier is out of use, or the key was used for another request.' })
  @ApiForbiddenResponse({ description: 'No write access, or the item is at a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such item at this school, or no such supplier at its campus.' })
  async receive(
    @Body() body: ReceiveStock,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<MovementView> {
    const { tenantId, userId } = caller(request);
    const done = await this.inventory.receive(tenantId, userId, body);
    if (done.replayed) response.status(200);
    return done.value;
  }

  // ------------------------------------------------------------ issues

  @Get('issues')
  @RequirePermission({ module: 'inventory', level: 'R' })
  @ApiOperation({
    operationId: 'listInventoryIssues',
    summary: 'Hand-overs: what is held, what is overdue',
    description: 'Held returnables come first, soonest due first. `overdue=true` keeps only those past their due day.',
  })
  @ApiOkResponse({ type: IssueList })
  @ApiForbiddenResponse({ description: 'No read access to inventory.' })
  issues(@Query() query: IssueListQuery, @Req() request: Request): Promise<IssueList> {
    const { tenantId, userId } = caller(request);
    return this.inventory.listIssues(tenantId, userId, query);
  }

  @Post('issues')
  @RequirePermission({ module: 'inventory', level: 'W' })
  @ApiOperation({
    operationId: 'issueInventoryStock',
    summary: 'Give stock to a pupil, a member of staff or a room',
    description:
      'A consumable is handed over for good and refuses a due day; a returnable needs one. Refused with ' +
      '409 when stock is short or the item is out of use, and 404 when the holder is not at the item’s ' +
      'campus. With an idempotencyKey, a retry of the same request answers 200 with the original issue; ' +
      'the same key with a different body is 409.',
  })
  @ApiCreatedResponse({ type: IssueView })
  @ApiOkResponse({ type: IssueView, description: 'A retry: the original issue.' })
  @ApiBadRequestResponse({ description: 'Not exactly one holder, or a due day that does not fit the item.' })
  @ApiConflictResponse({ description: 'Short stock, an item out of use, or a key used for another request.' })
  @ApiForbiddenResponse({ description: 'No write access, or the item is at a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such item, or no such pupil or member of staff at its campus.' })
  async issue(
    @Body() body: IssueStock,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<IssueView> {
    const { tenantId, userId } = caller(request);
    const done = await this.inventory.issue(tenantId, userId, body);
    if (done.replayed) response.status(200);
    return done.value;
  }

  @Post('issues/:issueId/return')
  @RequirePermission({ module: 'inventory', level: 'W' })
  @ApiOperation({
    operationId: 'returnInventoryIssue',
    summary: 'Take back, or close as lost or damaged',
    description:
      'Returned units go back on the shelf. Lost and damaged units are recorded with the reason and written ' +
      'off from stock; they are never charged to anyone. A consumable issue cannot be returned. The issue ' +
      'closes when every unit is returned, lost or damaged.',
  })
  @ApiCreatedResponse({ type: IssueView })
  @ApiOkResponse({ type: IssueView, description: 'A retry: the issue as it stands.' })
  @ApiBadRequestResponse({ description: 'Nothing to return, or lost or damaged without a reason.' })
  @ApiConflictResponse({ description: 'A consumable issue, more than is still out, or a key used for another request.' })
  @ApiForbiddenResponse({ description: 'No write access, or the issue is at a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such issue at this school.' })
  async returnIssue(
    @Param() params: IssueParams,
    @Body() body: ReturnIssue,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<IssueView> {
    const { tenantId, userId } = caller(request);
    const done = await this.inventory.returnIssue(tenantId, userId, params.issueId, body);
    if (done.replayed) response.status(200);
    return done.value;
  }

  @Get('holdings')
  @RequirePermission({ module: 'inventory', level: 'R' })
  @ApiOperation({
    operationId: 'getInventoryHoldings',
    summary: 'What one pupil, member of staff or room holds',
    description:
      'Name exactly one of studentId, staffId and room. Returnables still out, and consumables handed over.',
  })
  @ApiOkResponse({ type: HoldingsView })
  @ApiBadRequestResponse({ description: 'Not exactly one holder named.' })
  @ApiForbiddenResponse({ description: 'No read access to inventory.' })
  @ApiNotFoundResponse({ description: 'No such pupil or member of staff in the caller’s reach.' })
  holdings(@Query() query: HoldingsQuery, @Req() request: Request): Promise<HoldingsView> {
    const { tenantId, userId } = caller(request);
    return this.inventory.holdings(tenantId, userId, query);
  }

  // ----------------------------------------- write-offs and corrections

  @Post('write-offs')
  @RequirePermission({ module: 'inventory', level: 'A' })
  @ApiOperation({
    operationId: 'writeOffInventoryStock',
    summary: 'Write stock off the shelf, with a reason',
    description: 'Needs inventory A: removing stock is a decision above receiving it. Not below zero. Audited with the reason.',
  })
  @ApiCreatedResponse({ type: MovementView })
  @ApiBadRequestResponse({ description: 'No reason given.' })
  @ApiConflictResponse({ description: 'More than is on the shelf.' })
  @ApiForbiddenResponse({ description: 'Not inventory A, or an item at a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such item at this school.' })
  writeOff(@Body() body: WriteOff, @Req() request: Request): Promise<MovementView> {
    const { tenantId, userId } = caller(request);
    return this.inventory.writeOff(tenantId, userId, body);
  }

  @Post('corrections')
  @RequirePermission({ module: 'inventory', level: 'A' })
  @ApiOperation({
    operationId: 'correctInventoryStock',
    summary: 'Set the counted stock after a stock-take, with a reason',
    description:
      'Needs inventory A. Writes a corrected movement carrying the signed difference between the count and ' +
      'the books. Audited with the reason.',
  })
  @ApiCreatedResponse({ type: MovementView })
  @ApiBadRequestResponse({ description: 'No reason given.' })
  @ApiConflictResponse({ description: 'The count already matches the books.' })
  @ApiForbiddenResponse({ description: 'Not inventory A, or an item at a campus the caller does not reach.' })
  @ApiNotFoundResponse({ description: 'No such item at this school.' })
  correct(@Body() body: CorrectStock, @Req() request: Request): Promise<MovementView> {
    const { tenantId, userId } = caller(request);
    return this.inventory.correct(tenantId, userId, body);
  }

  // ----------------------------------------------------------- reading

  @Get('movements')
  @RequirePermission({ module: 'inventory', level: 'R' })
  @ApiOperation({
    operationId: 'listInventoryMovements',
    summary: 'The stock ledger, newest first',
    description: 'Filter by item, kind and date range. Paging is by cursor.',
  })
  @ApiOkResponse({ type: MovementPage })
  @ApiBadRequestResponse({ description: 'A date that is not on the calendar, or a cursor that is not ours.' })
  @ApiForbiddenResponse({ description: 'No read access to inventory.' })
  movements(@Query() query: MovementListQuery, @Req() request: Request): Promise<MovementPage> {
    const { tenantId, userId } = caller(request);
    return this.inventory.listMovements(tenantId, userId, query);
  }

  @Get('reorder')
  @RequirePermission({ module: 'inventory', level: 'R' })
  @ApiOperation({
    operationId: 'listInventoryReorder',
    summary: 'Items at or under their reorder level, per campus',
    description: 'Active items with a reorder level set, most short first. `shortBy` is how many to buy to get above it.',
  })
  @ApiOkResponse({ type: ReorderList })
  @ApiForbiddenResponse({ description: 'No read access to inventory.' })
  reorder(@Query() query: InventoryCampusQuery, @Req() request: Request): Promise<ReorderList> {
    const { tenantId, userId } = caller(request);
    return this.inventory.reorder(tenantId, userId, query);
  }

  @Get('summary')
  @RequirePermission({ module: 'inventory', level: 'R' })
  @ApiOperation({
    operationId: 'getInventorySummary',
    summary: 'Items, low stock, returnables out, overdue and written off this year, per campus',
  })
  @ApiOkResponse({ type: InventorySummary })
  @ApiForbiddenResponse({ description: 'No read access to inventory.' })
  summary(@Query() query: InventoryCampusQuery, @Req() request: Request): Promise<InventorySummary> {
    const { tenantId, userId } = caller(request);
    return this.inventory.summary(tenantId, userId, query);
  }
}

function caller(request: Request): { tenantId: string; userId: string } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: claims.sub };
}
