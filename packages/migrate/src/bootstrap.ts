import pg from 'pg';

/**
 * The role the application connects as, created before any migration runs.
 *
 * Locally this is `docker/postgres/init/01-roles.sql`, which Postgres runs
 * once against an empty data directory. RDS has no equivalent: there is no
 * init directory, the instance arrives with only a master user, and the
 * security group admits nothing but the API's - so the only place this can
 * run is a task inside the VPC, which is what the migrate task definition is
 * for.
 *
 * It exists at all because the API must not connect as the owner. Postgres
 * exempts a table's owner and any superuser from row level security, so an
 * API connected as the master user would pass every tenant-isolation test in
 * this repository while enforcing nothing at all - and the leak would only
 * appear once a second school existed. That is the project's first
 * non-negotiable, and this function is what makes it true off a laptop.
 *
 * Idempotent, because it runs before every migration run and most of those
 * are on a database that already has the role.
 */

/**
 * The password is never interpolated into SQL text.
 *
 * CREATE ROLE will not take a bind parameter for its password, which is the
 * usual reason this kind of script ends up with a password concatenated into
 * a string. Instead the value is set as a parameter with a real bind, and the
 * DO block reads it back with current_setting and quotes it with %L - so the
 * password never appears in the statement this process builds, and a
 * password containing a quote cannot end the string it is in.
 */
/** The role the API connects as. A parameter only so a test can use its own. */
export const APP_ROLE = 'ai_school_app';

function roleStatement(role: string): string {
  return `
DO $$
DECLARE
  pw text := current_setting('bootstrap.app_password');
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = ${literal(role)}) THEN
    EXECUTE format('ALTER ROLE ${identifier(role)} WITH LOGIN NOBYPASSRLS PASSWORD %L', pw);
  ELSE
    EXECUTE format('CREATE ROLE ${identifier(role)} LOGIN NOBYPASSRLS PASSWORD %L', pw);
  END IF;
END
$$;
`;
}

/**
 * Everything that is not the password, and none of it secret.
 *
 * A list rather than one statement so a failure names the thing that failed.
 * They mirror docker/postgres/init/01-roles.sql, and the "Local stack starts"
 * job in CI asserts the properties this sets - so the two cannot drift
 * without something going red.
 */
function grants(role: string, database: string): readonly string[] {
  const who = identifier(role);
  return [
    // The extension first: slice 4 stores question embeddings, and
    // discovering later that it is missing means a migration nobody runs.
    'CREATE EXTENSION IF NOT EXISTS vector',

    `GRANT CONNECT ON DATABASE ${identifier(database)} TO ${who}`,
    `GRANT USAGE ON SCHEMA public TO ${who}`,

    // Covers every table the migrations are about to create. Privileges on
    // tables that already exist are granted by the migrations themselves.
    `ALTER DEFAULT PRIVILEGES IN SCHEMA public
       GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${who}`,
    `ALTER DEFAULT PRIVILEGES IN SCHEMA public
       GRANT USAGE, SELECT ON SEQUENCES TO ${who}`,
  ];
}

export interface BootstrapResult {
  /** Whether the role had to be created, as opposed to already being there. */
  created: boolean;
}

export async function bootstrap(options: {
  /** The master credential. This is the one connection that may be the owner. */
  databaseUrl: string;
  /** What the role will authenticate with. */
  appPassword: string;
  /**
   * Which role. Defaults to the one the API uses.
   *
   * A parameter because a role is cluster-wide, and these tests run beside
   * suites in other packages that are connected as ai_school_app at the same
   * time. A test that dropped and recreated the real role to prove this one
   * creates it would break those, intermittently, in a way that looks like a
   * flaky database rather than a test doing something rude.
   */
  role?: string;
}): Promise<BootstrapResult> {
  const role = options.role ?? APP_ROLE;
  if (!options.appPassword) {
    throw new Error(
      `No password for ${role}. Bootstrapping without one would create a role ` +
        'nothing can log in as, and the API would fail to start with an authentication error.',
    );
  }

  const client = new pg.Client({ connectionString: options.databaseUrl });
  await client.connect();

  try {
    const before = await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [role]);

    // A real bind, so the password is a value rather than part of a
    // statement. CREATE ROLE will not take a parameter for its password,
    // which is the usual reason a script like this ends up concatenating one
    // into SQL; the DO block reads it back out with current_setting instead.
    await client.query('SELECT set_config($1, $2, false)', [
      'bootstrap.app_password',
      options.appPassword,
    ]);
    await client.query(roleStatement(role));

    for (const statement of grants(role, client.database ?? 'ai_school')) {
      await client.query(statement);
    }

    return { created: before.rowCount === 0 };
  } finally {
    await client.end();
  }
}

/** Doubling an embedded quote is how Postgres escapes an identifier. */
function identifier(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

/** And doubling a single quote is how it escapes a string literal. */
function literal(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}
