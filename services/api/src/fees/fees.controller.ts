import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { RequirePermission } from '../authz/permission.decorator';
import { FeesService } from './fees.service';
import {
  CreateFeeHead,
  CreateFeeStructure,
  FeeHead,
  FeeStructure,
  FeeStructureDecision,
  FeeStructureDetail,
  FeeStructureQuery,
  SetLines,
} from './fees.dto';

/**
 * What a school decided to charge.
 *
 * Behind `fee_structure`, deliberately not `invoicing_payments`. Those
 * are two questions asked by two people: an accounts clerk chases what
 * is owed, and deciding that Class 6 pays ₹48,000 in three instalments
 * is a decision a head or a trustee makes once a year. A school that
 * gives its clerk the first and not the second is the ordinary case,
 * and the permission matrix already has both modules.
 */
@ApiTags('fees')
@Controller({ path: 'fees', version: '1' })
export class FeesController {
  constructor(private readonly fees: FeesService) {}

  @Get('heads')
  @RequirePermission({ module: 'fee_structure', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listFeeHeads',
    summary: 'What a fee slip may be made of',
    description:
      'In the school’s own display order, because a slip reads Tuition, then transport, ' +
      'then the examination fee, and alphabetical would put Admission first every year. ' +
      '`inUse` says whether any structure charges it: renaming a head nothing uses is ' +
      'free, and renaming one half the school is billed under is a decision.',
  })
  @ApiOkResponse({ type: [FeeHead] })
  heads(): Promise<FeeHead[]> {
    return this.fees.heads();
  }

  @Post('heads')
  @RequirePermission({ module: 'fee_structure', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'addFeeHead',
    summary: 'Add a head',
    description:
      'The key is the school’s own and is what a report joins on across years, so it is ' +
      'lower case, stable, and never reused for something else.',
  })
  @ApiCreatedResponse({ type: [FeeHead] })
  @ApiConflictResponse({ description: 'That key is taken.' })
  addHead(@Body() body: CreateFeeHead): Promise<FeeHead[]> {
    return this.fees.addHead(body);
  }

  @Get('structures')
  @RequirePermission({ module: 'fee_structure', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listFeeStructures',
    summary: 'What each class is charged',
    description:
      'A structure with no class is the campus default, which a class can then ' +
      'override - so the ones with no class name are listed first.',
  })
  @ApiOkResponse({ type: [FeeStructure] })
  list(@Query() query: FeeStructureQuery): Promise<FeeStructure[]> {
    return this.fees.list(query);
  }

  @Get('structures/:id')
  @RequirePermission({ module: 'fee_structure', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getFeeStructure',
    summary: 'One structure, with every amount on it',
  })
  @ApiOkResponse({ type: FeeStructureDetail })
  @ApiNotFoundResponse({ description: 'No such fee structure.' })
  get(@Param('id', ParseUUIDPipe) id: string): Promise<FeeStructureDetail> {
    return this.fees.get(id);
  }

  @Post('structures')
  @RequirePermission({ module: 'fee_structure', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'createFeeStructure',
    summary: 'Start a structure for a class and a year',
    description: 'Always as a draft. Nothing can be billed from it until somebody activates it.',
  })
  @ApiCreatedResponse({ type: FeeStructureDetail })
  @ApiConflictResponse({ description: 'That campus already has one of this name for the year.' })
  create(@Body() body: CreateFeeStructure): Promise<FeeStructureDetail> {
    return this.fees.create(body);
  }

  @Post('structures/:id/lines')
  @RequirePermission({ module: 'fee_structure', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'setFeeStructureLines',
    summary: 'Set every amount on a structure',
    description:
      'The whole grid, not one cell. A fee structure is edited as a table - instalments ' +
      'down, heads across - and sending all of it is what makes "I removed a row" ' +
      'expressible. Only a draft may be priced.',
  })
  @ApiCreatedResponse({ type: FeeStructureDetail })
  @ApiConflictResponse({ description: 'The structure is active or archived, so it is closed.' })
  @ApiUnprocessableEntityResponse({ description: 'An instalment number the structure does not have.' })
  setLines(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SetLines,
  ): Promise<FeeStructureDetail> {
    return this.fees.setLines(id, body);
  }

  @Post('structures/:id/status')
  @RequirePermission({ module: 'fee_structure', level: 'A' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'decideFeeStructure',
    summary: 'Activate, archive, or reopen a structure',
    description:
      'Approve rather than write: activating is what makes a structure billable to every ' +
      'family in a class, which is the decision a head makes rather than the person who ' +
      'typed the amounts. An empty structure cannot be activated - it would bill nothing ' +
      'and mark everybody paid.',
  })
  @ApiCreatedResponse({ type: FeeStructureDetail })
  @ApiUnprocessableEntityResponse({ description: 'Nothing on it to bill, or nothing to archive.' })
  decide(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() decision: FeeStructureDecision,
  ): Promise<FeeStructureDetail> {
    return this.fees.decide(id, decision);
  }
}
