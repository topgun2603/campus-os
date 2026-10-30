import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { PlatformPermissionGuard, RequirePlatformPermission } from '../platform/platform-permission';
import { COMMISSION_MODULE, CommissionRatesService } from './commission-rates.service';
import {
  CommissionOverview,
  CommissionPreview,
  CommissionPreviewQuery,
  CommissionProposal,
  CommissionTargetQuery,
  CommissionTargets,
  ProposeCommissionRate,
} from './commission-rates.dto';

/**
 * The network commission rate, set by two platform operators (S2-PAY-16,
 * ADR-0015).
 *
 * Behind a permission row on `network_commission` in the platform tenant,
 * never the operator role's name: R reads, A proposes, approves and
 * withdraws. A school - whatever cells it authors for itself - is refused.
 */
@ApiTags('platform')
@Controller({ path: 'platform/network/commission', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class CommissionRatesController {
  constructor(private readonly rates: CommissionRatesService) {}

  @Get()
  @RequirePlatformPermission({ module: COMMISSION_MODULE, level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getNetworkCommission',
    summary: 'The network commission: the rate in force, every rate there has been, and proposals',
  })
  @ApiOkResponse({ type: CommissionOverview })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding network_commission.' })
  overview(): Promise<CommissionOverview> {
    return this.rates.overview();
  }

  @Get('targets')
  @RequirePlatformPermission({ module: COMMISSION_MODULE, level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getCommissionTargets',
    summary: 'What a rule can name: courses, creators and categories, with the ids a rule stores',
  })
  @ApiOkResponse({ type: CommissionTargets })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding network_commission.' })
  targets(@Query() query: CommissionTargetQuery): Promise<CommissionTargets> {
    return this.rates.targets(query.sellerKind, query.q);
  }

  @Get('preview')
  @RequirePlatformPermission({ module: COMMISSION_MODULE, level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'previewCommission',
    summary: 'Which rule would price a sale of this course at this moment, and what each scope offers',
    description: 'By the checkout’s own resolver: course, then creator, then category, then the default; the latest started in force wins within a scope.',
  })
  @ApiOkResponse({ type: CommissionPreview })
  @ApiNotFoundResponse({ description: 'No such course on the catalogue.' })
  preview(@Query() query: CommissionPreviewQuery): Promise<CommissionPreview> {
    return this.rates.preview(query.entryId, query.at ? new Date(query.at) : new Date());
  }

  @Post('proposals')
  @RequirePlatformPermission({ module: COMMISSION_MODULE, level: 'A' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'proposeNetworkCommission',
    summary: 'Propose a new rate from a later moment; a different operator must approve it',
    description:
      'Nothing changes until it is approved. Replaces a pending proposal. The other operators ' +
      'who may approve it are sent a notice.',
  })
  @ApiCreatedResponse({ type: CommissionProposal })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding A on network_commission.' })
  @ApiConflictResponse({ description: 'Another rate already starts at that moment.' })
  @ApiUnprocessableEntityResponse({
    description: 'Out of bounds, a rate with no account, or a start that is not in the coming year.',
  })
  propose(@Body() body: ProposeCommissionRate): Promise<CommissionProposal> {
    return this.rates.propose(body);
  }

  @Post('proposals/:id/approve')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: COMMISSION_MODULE, level: 'A' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'approveNetworkCommission',
    summary: 'Approve a proposed rate: it applies to orders opened from its moment on',
  })
  @ApiOkResponse({ type: CommissionProposal })
  @ApiForbiddenResponse({ description: 'The caller proposed it, or may not approve.' })
  @ApiNotFoundResponse({ description: 'No such proposal.' })
  @ApiConflictResponse({ description: 'Already decided, replaced, withdrawn or lapsed.' })
  approve(@Param('id', ParseUUIDPipe) id: string): Promise<CommissionProposal> {
    return this.rates.approve(id);
  }

  @Post('proposals/:id/withdraw')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: COMMISSION_MODULE, level: 'A' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({ operationId: 'withdrawNetworkCommission', summary: 'Withdraw a pending proposal' })
  @ApiOkResponse({ type: CommissionProposal })
  @ApiNotFoundResponse({ description: 'No such proposal.' })
  @ApiConflictResponse({ description: 'Already decided, or lapsed.' })
  withdraw(@Param('id', ParseUUIDPipe) id: string): Promise<CommissionProposal> {
    return this.rates.withdraw(id);
  }
}
