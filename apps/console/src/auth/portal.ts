/**
 * Which door this console was opened through (S4-PLT-53).
 *
 * One build serves two addresses. campus-erp is the schools' door; campus-admin
 * is the platform team's, and shows a sign-in with no school field. The two
 * audiences never meet each other's page: the team's sign-in only opens the
 * platform tenant, and the schools' refuses its code and names the team's
 * address instead.
 *
 * Read from the hostname, unlike a school's code (SignInScreen keeps asking for
 * that), because here the hostname is the whole point: the team's address is a
 * fixed, known one, in development as much as in production.
 */

/** The school code of the platform's own tenant, the one `tenant.kind = 'platform'` row. */
export const PLATFORM_SLUG = 'platform';

/*
 * The team's addresses. admin.localhost needs no hosts-file entry: browsers
 * send every *.localhost to the loopback, and Vite accepts it.
 */
const DEFAULT_PLATFORM_HOSTS = ['campus-admin.lurasoftwaresolutions.com', 'admin.localhost'];

interface ViteEnv {
  /** Comma-separated, for a deployment on other names. Replaces the defaults. */
  readonly VITE_PLATFORM_HOSTS?: string;
}

export function platformHosts(raw: string | undefined = viteEnv()?.VITE_PLATFORM_HOSTS): string[] {
  const listed = (raw ?? '')
    .split(',')
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean);
  return listed.length ? listed : DEFAULT_PLATFORM_HOSTS;
}

export const isPlatformHost = (hostname: string, hosts: readonly string[] = platformHosts()): boolean =>
  hosts.includes(hostname.trim().toLowerCase());

/** True when a school code is the platform's own, however it was typed. */
export const isPlatformSlug = (slug: string): boolean => slug.trim().toLowerCase() === PLATFORM_SLUG;

/*
 * The other door, from this one, by swapping the first label of the host:
 * campus-admin.<domain> and campus-erp.<domain>, admin.localhost and localhost.
 * Port and scheme are kept, so development links stay on the dev server.
 */
export function schoolsAddress(location: { protocol: string; host: string }): string {
  const host = location.host.replace(/^campus-admin\./i, 'campus-erp.').replace(/^admin\.localhost/i, 'localhost');
  return `${location.protocol}//${host}`;
}

export function platformAddress(location: { protocol: string; host: string }): string {
  const host = /^localhost(:|$)/i.test(location.host)
    ? `admin.${location.host}`
    : location.host.replace(/^campus-erp\./i, 'campus-admin.');
  return `${location.protocol}//${host}`;
}

/** The address bar, or nothing where there is no browser (the tests). */
export const here = (): { protocol: string; host: string; hostname: string } | null =>
  typeof window !== 'undefined' && window.location ? window.location : null;

function viteEnv(): ViteEnv | undefined {
  return (import.meta as ImportMeta & { env?: ViteEnv }).env;
}
