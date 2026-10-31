/**
 * Which service an LMS route belongs to while it moves (S4-API-30, ADR-0025).
 *
 * learn-api always serves the LMS routes. The school api serves them too until
 * LMS_ON_LEARN_API is set, so the two can run side by side while the clients
 * move over, and the switch back is one variable rather than a deploy.
 *
 * Only `true` and `1` turn it on. Anything else - unset, `false`, a typo -
 * leaves the school api serving what it always has, because the failure worth
 * avoiding is the LMS answering nowhere.
 */
export function lmsOnLearnApi(env: NodeJS.ProcessEnv = process.env): boolean {
  const value = env['LMS_ON_LEARN_API']?.trim().toLowerCase();
  return value === 'true' || value === '1';
}
