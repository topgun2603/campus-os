import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * The tenant a request belongs to, carried implicitly for the life of that
 * request.
 *
 * The alternative is threading a tenantId parameter through every service and
 * repository, and that only has to be forgotten once. Here, forgetting it is
 * not possible: code that reaches the database without a context gets an error,
 * and code that reaches it with one is confined to that tenant by the database
 * itself. There is no path that quietly means "all tenants".
 */
export interface RequestContext {
  /** Never taken from a request body or header - it comes from the verified access token. */
  readonly tenantId: string;
  readonly userId?: string | undefined;
  /**
   * Who the actor was, in words. Copied onto every audit event, because
   * audit_event holds no foreign key to app_user: the record has to stay
   * readable after the account is deleted.
   */
  readonly actorLabel?: string | undefined;
  /** Correlates this request's audit events with its logs and traces. */
  readonly requestId?: string | undefined;
  /**
   * The roles held at the moment of the request, comma-separated.
   *
   * Recorded on every audit event because it cannot be reconstructed later:
   * grants expire and roles are revoked, so asking the database afterwards
   * answers what someone holds now, not what they acted as then.
   */
  readonly actorRole?: string | undefined;
  /** Where the request came from. */
  readonly ip?: string | undefined;
  /** The real person, when a platform operator is acting as this user. */
  readonly impersonatedBy?: { readonly userId: string; readonly label: string } | undefined;
  /**
   * Present when the operator is acting as one named user of the school
   * (S4-PLT-03, ADR-0021) rather than holding a whole-school support
   * session. `userId` above is then that user, with their own grants, and
   * `impersonatedBy` the operator - both on every audit event. What the
   * session may never do is PermissionGuard's, from `actingAsRefusal`.
   */
  readonly actingAs?:
    | { readonly grantId: string; readonly readOnly: boolean; readonly expiresAt: string }
    | undefined;
}

const storage = new AsyncLocalStorage<RequestContext>();

/** Runs `fn`, and everything it awaits, inside this request's tenant. */
export function runInTenantContext<T>(context: RequestContext, fn: () => T): T {
  return storage.run(context, fn);
}

export function currentContext(): RequestContext | undefined {
  return storage.getStore();
}

/**
 * Thrown when database work is attempted outside a request.
 *
 * This is deliberately an error rather than a fallback to some default tenant.
 * A background job, a scheduled task or a test that reaches the database with
 * no context has a bug; giving it a tenant would hide the bug and giving it
 * every tenant would be the leak this whole design exists to prevent.
 */
export class NoTenantContextError extends Error {
  constructor() {
    super(
      'No tenant context. Database access must happen inside runInTenantContext(), ' +
        'or explicitly name a tenant with withTenant().',
    );
    this.name = 'NoTenantContextError';
  }
}
