export { AuthzModule } from './authz.module';
export { PermissionService, LEVELS, MONEY_MODULES, isLevel } from './permission.service';
export { ScopeService, staffWithin } from './scope.service';
export { RequirePermission } from './permission.decorator';
export type { Level, PermissionQuery, ModuleAccess } from './permission.service';
export type {
  StudentScope,
  StaffScope,
  StaffRowKind,
  StudentRowKind,
  CampusRowKind,
  GrantAccess,
} from './scope.service';
export type { PermissionRequirement, RowCheck, RowKind } from './permission.decorator';
