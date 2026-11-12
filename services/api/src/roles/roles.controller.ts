import { Body, Controller, Get, Param, ParseUUIDPipe, Put, Req, UnauthorizedException } from '@nestjs/common';
import { schoolCaller } from '../authz/giver';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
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
import { RolesService } from './roles.service';
import { RoleDto, RoleList, UpdateRoleDto } from './roles.dto';

@ApiTags('roles')
@Controller({ path: 'roles', version: '1' })
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  @Get()
  @RequirePermission({ module: 'roles_audit', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listRoles',
    summary: 'The permission matrix, as this school has it',
    description:
      'Every role with its whole row, plus the modules the school has switched on - the ' +
      'columns of the matrix. A designer offering a module the school does not have would ' +
      'be offering a permission that does nothing.',
  })
  @ApiOkResponse({ type: RoleList })
  @ApiForbiddenResponse({ description: 'No read access to roles and audit.' })
  list(): Promise<RoleList> {
    const context = currentContext();
    if (!context) throw new UnauthorizedException('Sign-in required.');
    return this.roles.list(schoolCaller());
  }

  @Put(':id')
  /*
   * Approval level, not write. Changing what a role may see changes it for
   * everybody holding that role, at once, without their knowing - which is a
   * different kind of act from editing a record, and the school should be able
   * to decide separately who may do it.
   */
  /*
   * `W`, not `A`.
   *
   * It was `A`, and no role in the shipped matrix holds `A` on
   * `roles_audit` - the principal holds `W` - so this route was
   * reachable by nobody at all. `A` means approve in this system, and
   * editing what a role may do is a write.
   */
  @RequirePermission({ module: 'roles_audit', level: 'W' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'updateRole',
    summary: 'Replace a role’s permissions',
    description:
      'The whole row, not a patch: a module absent from the list is set to none. That is ' +
      'the only shape that can say "take this away" without a second endpoint, and the ' +
      'only one a screen can send without first knowing exactly what it is replacing - ' +
      'which it cannot, if somebody edited the role while it was open. One transaction, ' +
      'one audit event carrying the row before and after, because "who gave the accounts ' +
      'clerk the medical notes, and when" is the question this data exists to answer.',
  })
  @ApiOkResponse({ type: RoleDto })
  @ApiBadRequestResponse({ description: 'A module twice, or one the school does not have.' })
  @ApiForbiddenResponse({ description: 'Requires approval-level access to roles and audit.' })
  @ApiNotFoundResponse({ description: 'No such role.' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateRoleDto,
    @Req() request: Request,
  ): Promise<RoleDto> {
    // The claims are read to refuse a request whose token carried none, which
    // the guard would already have done - this is the same defensive check the
    // other write endpoints make.
    const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
    const context = currentContext();
    if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
    return this.roles.update(schoolCaller(), id, body);
  }
}
