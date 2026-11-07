/**
 * What a mobile app says about itself on every request.
 *
 *   X-App-Build    the Android versionCode - what the Play Store compares
 *   X-App-Flavor   parent | student | teacher | learn
 *
 * The console and the public sites send neither, and a request without
 * X-App-Build is not gated at all. That is the whole of how the gate stays out
 * of the way of everything that is not one of the four apps. The fourth,
 * `learn`, joined the gate in S3-API-39.
 */
export const BUILD_HEADER = 'x-app-build';
export const FLAVOR_HEADER = 'x-app-flavor';

export const APP_FLAVORS = ['parent', 'student', 'teacher', 'learn'] as const;
export type AppFlavor = (typeof APP_FLAVORS)[number];

export type AppIdentity =
  | { readonly kind: 'none' }
  | { readonly kind: 'app'; readonly build: number; readonly flavor: AppFlavor }
  | { readonly kind: 'invalid'; readonly reason: string };

const header = (value: string | string[] | undefined): string | undefined =>
  Array.isArray(value) ? value[0] : value;

/**
 * Reads the two headers.
 *
 * A build with no flavor, or a build that is not a whole number, is refused
 * rather than waved through: an app that sends the header is one of ours, and
 * if it sends it wrongly it is a bug worth an error, not a request that quietly
 * skips the gate.
 */
export function readAppIdentity(
  headers: Record<string, string | string[] | undefined>,
): AppIdentity {
  const build = header(headers[BUILD_HEADER])?.trim();
  if (build === undefined || build === '') return { kind: 'none' };

  if (!/^[1-9][0-9]{0,9}$/.test(build) || Number(build) > 2_100_000_000) {
    return { kind: 'invalid', reason: `${BUILD_HEADER} must be a positive whole number.` };
  }

  const flavor = header(headers[FLAVOR_HEADER])?.trim().toLowerCase();
  if (!flavor || !(APP_FLAVORS as readonly string[]).includes(flavor)) {
    return {
      kind: 'invalid',
      reason: `${FLAVOR_HEADER} must be one of ${APP_FLAVORS.join(', ')} when ${BUILD_HEADER} is sent.`,
    };
  }

  return { kind: 'app', build: Number(build), flavor: flavor as AppFlavor };
}

/**
 * Where an old build is sent when nobody has set a link.
 *
 * The four application ids are fixed in android/app/build.gradle.kts, so the
 * Play listing is knowable without a setting. A platform operator can still
 * set one - a staged listing, a regional store - and that wins.
 */
export function defaultStoreUrl(flavor: AppFlavor): string {
  return `https://play.google.com/store/apps/details?id=com.lurasoftwaresolutions.${flavor}`;
}
