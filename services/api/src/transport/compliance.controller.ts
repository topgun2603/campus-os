import { BadRequestException, Body, Controller, Get, HttpCode, Param, Post, Put, Query, Req, Res, UnauthorizedException, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBadRequestResponse, ApiConflictResponse, ApiConsumes, ApiCreatedResponse, ApiForbiddenResponse, ApiNoContentResponse, ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { memoryStorage } from 'multer';
import { pipeline } from 'node:stream/promises';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { RequirePermission } from '../authz/permission.decorator';
import { currentContext } from '../database/tenant-context';
import { MAX_UPLOAD_BYTES } from '../storage/clean-upload';
import { AddLogEntry, LogEntry, LogQuery, PaperParams, RegisterList, RegisterQuery, RegisterRow, SetPaper, VehicleLog, VehicleParams } from './compliance.dto';
import { ComplianceService } from './compliance.service';

function caller(request: Request): { tenantId: string; userId: string } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: claims.sub };
}

/**
 * The compliance register and the vehicle log (S4-TRA-08): the desk's, so every route
 * here is unscoped. A crew member's own_route grant and a parent's own-child grant
 * reach none of it.
 */
@ApiTags('transport')
@Controller({ path: 'transport', version: '1' })
export class ComplianceController {
  constructor(private readonly compliance: ComplianceService) {}

  @Get('papers')
  @RequirePermission({ module: 'transport', level: 'R', unscoped: true })
  @ApiOperation({ operationId: 'listTransportPapers', summary: 'Every paper each bus and crew member should have, worst first' })
  @ApiOkResponse({ type: RegisterList })
  register(@Req() request: Request, @Query() query: RegisterQuery): Promise<RegisterList> {
    const me = caller(request);
    return this.compliance.register(me.tenantId, me.userId, query);
  }

  @Put('papers')
  @RequirePermission({ module: 'transport', level: 'W', unscoped: true })
  @ApiOperation({ operationId: 'setTransportPaper', summary: 'Record or renew a paper', description: 'Audited, with what it said before.' })
  @ApiOkResponse({ type: RegisterRow })
  @ApiBadRequestResponse({ description: 'A paper that kind of subject does not carry.' })
  @ApiForbiddenResponse({ description: 'A grant scoped to one route changes nothing here.' })
  @ApiNotFoundResponse({ description: 'No such bus or crew member at a campus the caller reaches.' })
  setPaper(@Req() request: Request, @Body() body: SetPaper): Promise<RegisterRow> {
    const me = caller(request);
    return this.compliance.setPaper(me.tenantId, me.userId, body);
  }

  @Post('papers/:paperId/scan')
  @HttpCode(204)
  @RequirePermission({ module: 'transport', level: 'W', unscoped: true })
  @UseInterceptors(FileInterceptor('scan', { storage: memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES.pdf, files: 1 } }))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ operationId: 'setTransportPaperScan', summary: 'File a scan of a paper, a photo or a PDF', description: 'Replaces any scan before it. Audited.' })
  @ApiNoContentResponse({ description: 'Filed.' })
  @ApiBadRequestResponse({ description: 'No file sent, or a photo over the limit.' })
  @ApiNotFoundResponse({ description: 'No such paper at a campus the caller reaches.' })
  async setScan(@Param() params: PaperParams, @UploadedFile() scan: { buffer: Buffer } | undefined, @Req() request: Request): Promise<void> {
    if (!scan) throw new BadRequestException('No scan was sent.');
    const me = caller(request);
    await this.compliance.setScan(me.tenantId, me.userId, params.paperId, scan.buffer);
  }

  @Get('papers/:paperId/scan')
  @RequirePermission({ module: 'transport', level: 'R', unscoped: true })
  @ApiOperation({ operationId: 'getTransportPaperScan', summary: 'A paper’s scan' })
  @ApiOkResponse({ description: 'The file.' })
  @ApiNotFoundResponse({ description: 'No such paper, or no scan.' })
  async scan(@Param() params: PaperParams, @Req() request: Request, @Res() response: Response): Promise<void> {
    const me = caller(request);
    const { stream, contentType } = await this.compliance.openScan(me.tenantId, me.userId, params.paperId);
    response.setHeader('content-type', contentType);
    response.setHeader('content-length', String(stream.size));
    response.setHeader('cache-control', 'private, no-store');
    response.setHeader('x-content-type-options', 'nosniff');
    try {
      await pipeline(stream.body, response);
    } catch {
      // The reader went away mid-file; there is nobody left to answer.
    }
  }

  @Get('vehicles/:vehicleId/log')
  @RequirePermission({ module: 'transport', level: 'R', unscoped: true })
  @ApiOperation({ operationId: 'getVehicleLog', summary: 'A bus’s odometer, fuel and service entries, cost per km and next service' })
  @ApiOkResponse({ type: VehicleLog })
  @ApiNotFoundResponse({ description: 'No such bus at a campus the caller reaches.' })
  log(@Param() params: VehicleParams, @Req() request: Request, @Query() query: LogQuery): Promise<VehicleLog> {
    const me = caller(request);
    return this.compliance.log(me.tenantId, me.userId, params.vehicleId, query);
  }

  @Post('vehicles/:vehicleId/log')
  @RequirePermission({ module: 'transport', level: 'W', unscoped: true })
  @ApiOperation({ operationId: 'addVehicleLogEntry', summary: 'Add an odometer, fuel or service entry', description: 'Added and never changed. Audited.' })
  @ApiCreatedResponse({ type: LogEntry })
  @ApiBadRequestResponse({ description: 'A date to come, or fields that kind of entry does not carry.' })
  @ApiConflictResponse({ description: 'A reading that goes backwards against the entries around it.' })
  @ApiNotFoundResponse({ description: 'No such bus at a campus the caller reaches.' })
  addEntry(@Param() params: VehicleParams, @Req() request: Request, @Body() body: AddLogEntry): Promise<LogEntry> {
    const me = caller(request);
    return this.compliance.addLogEntry(me.tenantId, me.userId, params.vehicleId, body);
  }
}
