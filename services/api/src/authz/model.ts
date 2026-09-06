/**
 * The authorization model.
 *
 * Three ideas, and no more than three:
 *
 *   A `role` has assignees. Who is assigned is NOT stored here - it lives in
 *   role_grant, in Postgres, next to the tenant it belongs to, and is supplied
 *   to each check as a contextual tuple. Storing it in both places would be a
 *   dual write with no transaction across it, and the two would drift the first
 *   time a write failed halfway.
 *
 *   A `module` is a part of the product a school can grant access to -
 *   attendance, fees, exams. Objects are named `module:<tenantId>/<key>`, so one
 *   school's attendance module is a different object from another's and no
 *   relationship can span them.
 *
 *   Three levels of access, nested. approver implies writer implies reader, so
 *   the matrix says "approver" once rather than listing all three. The handoff
 *   calls these N/R/W/A; N is simply the absence of a tuple.
 */
export const AUTHORIZATION_MODEL = {
  schema_version: '1.1',
  type_definitions: [
    { type: 'user', relations: {}, metadata: { relations: {} } },

    {
      type: 'role',
      relations: {
        assignee: { this: {} },
      },
      metadata: {
        relations: {
          // Only ever supplied as a contextual tuple, from role_grant.
          assignee: { directly_related_user_types: [{ type: 'user' }] },
        },
      },
    },

    {
      type: 'module',
      relations: {
        approver: { this: {} },
        // `or` is what makes the levels nest: an approver need not also be
        // granted writer, and a matrix that had to list all three would
        // eventually list two of them by mistake.
        writer: {
          union: {
            child: [{ this: {} }, { computedUserset: { relation: 'approver' } }],
          },
        },
        reader: {
          union: {
            child: [{ this: {} }, { computedUserset: { relation: 'writer' } }],
          },
        },
      },
      metadata: {
        relations: {
          approver: { directly_related_user_types: [{ type: 'role', relation: 'assignee' }] },
          writer: { directly_related_user_types: [{ type: 'role', relation: 'assignee' }] },
          reader: { directly_related_user_types: [{ type: 'role', relation: 'assignee' }] },
        },
      },
    },
  ],
} as const;

/** The handoff's N/R/W/A. N is the absence of a tuple, so it has no relation. */
export const LEVELS = { R: 'reader', W: 'writer', A: 'approver' } as const;
export type Level = keyof typeof LEVELS;
export type Relation = (typeof LEVELS)[Level];

export const isLevel = (value: string): value is Level => value in LEVELS;

/** `module:<tenantId>/<key>` - one school's attendance is not another's. */
export const moduleObject = (tenantId: string, moduleKey: string): string =>
  `module:${tenantId}/${moduleKey}`;

export const roleObject = (tenantId: string, roleKey: string): string =>
  `role:${tenantId}/${roleKey}`;

export const userObject = (userId: string): string => `user:${userId}`;
