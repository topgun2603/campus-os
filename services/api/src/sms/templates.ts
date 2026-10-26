/**
 * Templates the code asks for by key, and the wording each is registered with.
 *
 * A school's templates are rows on `sms_template`, and the operator approves
 * the text on that row character for character - so nothing here is sent as
 * it stands. What this is: the wording a school is offered to register, put
 * on its template list the first time the code needs it, with no operator id.
 * A template with no operator id is listed as not yet usable, which is exactly
 * what the school's SMS settings should say about a message nobody has
 * registered yet.
 *
 * The placeholders are DLT's own `{#var#}`, positional, and `variables` names
 * them in order, as the table's CHECK requires.
 */
export interface KnownTemplate {
  readonly key: string;
  readonly name: string;
  readonly body: string;
  readonly variables: readonly string[];
  readonly category: 'transactional' | 'service_implicit' | 'service_explicit' | 'promotional';
}

/**
 * The welcome a parent or a member of staff gets when the school gives them
 * an app login.
 *
 * The school code is the tenant's slug, which is what the app's sign-in
 * screen asks for before the phone number. Service implicit: the person is
 * already the school's - a parent of a pupil, or an employee.
 */
export const APP_WELCOME: KnownTemplate = {
  key: 'app_welcome',
  name: 'App access welcome',
  body:
    'Dear {#var#}, {#var#} has given you access to its app. Install it from {#var#} ' +
    'and sign in with this mobile number and school code {#var#}.',
  variables: ['name', 'school', 'appLink', 'schoolCode'],
  category: 'service_implicit',
};
