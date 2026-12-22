import test from 'node:test';
import assert from 'node:assert/strict';

/**
 * The route table, read for reach.
 *
 * A permission says which module somebody may touch; reach says whose rows.
 * A route that takes a student's id and declares only the first lets a class
 * teacher open any child in the school by guessing - and it looks exactly
 * like the routes that declare both, because the missing half is an absence.
 * S1-API-24 found four groups of routes like that by reading every controller
 * by hand. This reads them by machine, so the next route cannot forget.
 *
 * Every route whose path, query or body names a student, a member of staff or
 * a guardian by id must declare a `row:` check on @RequirePermission, or be
 * on the allow-list below with its reason. An entry that is no longer needed
 * fails too, so the item that fixes a route also removes its exception.
 *
 * Built from the real application and the contract it emits, not from a
 * list of files: a controller nobody remembered is the case this is for.
 */

process.env.NODE_ENV ??= 'test';

const { createApp } = await import('../dist/app.factory.js');
const { buildOpenApiDocument } = await import('../dist/openapi.js');
const { PERMISSION } = await import('../dist/authz/permission.decorator.js');
const { ModulesContainer } = await import('@nestjs/core');
const { RequestMethod, VERSION_NEUTRAL } = await import('@nestjs/common');
const { PATH_METADATA, METHOD_METADATA, VERSION_METADATA } = await import(
  '@nestjs/common/constants.js'
);

/**
 * Routes that name a person and do not declare `row`, each with its reason.
 *
 * Short on purpose. An entry here is a route where a class teacher may be
 * able to reach a child who is not theirs, so each one is either a known bug
 * with an item registered to fix it, or a route that checks reach somewhere
 * the guard cannot see - and says where.
 */
const ALLOWED = new Map([
  // Not a gap. A list of children, or a whole section, rather than one id -
  // and the guard checks one. Reach is applied to every child inside the
  // query that writes the enrolments (studentFilter), and a child outside it
  // is neither enrolled nor counted. See courses.controller.ts.
  ['POST /v1/learning/courses/{id}/enrolments', 'reach checked per child in the query'],
  // Not a gap, for the same reason: a list of pupils. The query that locks
  // them applies the caller's consent W reach (studentFilter), and a pupil
  // outside it is skipped as not_found, with no name (S4-API-91).
  ['POST /v1/consent/bulk-grants', 'reach checked per pupil in the query'],
  // Not a gap. The child names which one-to-one is meant, and whether the
  // caller may have it is chat_contacts() (0062) - their own child, their own
  // record, or a child they teach by the timetable - which is narrower than a
  // grant's reach and wider in one place a grant cannot express: a subject
  // teacher with no section scope. Nothing about the child is read or written
  // but the seat the database checks again (0044). See direct.service.ts.
  ['POST /v1/chat/direct', 'reach checked by chat_contacts() in the database'],
  // Not a gap. A platform route (S4-API-64): the caller is a platform operator
  // holding platform_tenants W, who has no reach inside a school to narrow -
  // the school guard does not run here, PlatformPermissionGuard does - and the
  // staff record is looked up inside the school named, so another school's is
  // simply not found.
  ['POST /v1/platform/schools/{schoolId}/people', 'platform operator: no school reach; staff looked up in that school'],
  // Not a gap. A library is a campus's, not a section's: the copy being issued
  // is found first and the caller's grant must reach its whole campus
  // (LibraryService.mayWriteAt), and the borrower is looked up only at that
  // same campus, so a pupil elsewhere is simply not found (S4-API-01).
  ['POST /v1/library/loans', 'campus reach checked on the copy; the borrower must be at that campus'],
  // The same for a hold (S4-API-128): the title is found first, the grant must
  // reach its whole campus, and the borrower is looked up only there.
  ['POST /v1/library/holds', 'campus reach checked on the title; the borrower must be at that campus'],
  // Not gaps. Inventory is a campus's, not a section's: the item being issued is
  // found first and the caller's grant must reach its whole campus
  // (InventoryService.mayWriteAt), and the holder is looked up only at that same
  // campus, so a pupil elsewhere is simply not found. A pupil's holdings are read
  // through the same campus reach, and a pupil outside it is not found
  // (S4-API-46).
  ['POST /v1/inventory/issues', 'campus reach checked on the item; the holder must be at that campus'],
  ['GET /v1/inventory/holdings', 'campus reach applied to the pupil and to every issue read'],
  // Not a gap. The kits a pupil or a member of staff is entitled to are read
  // through the same campus reach (KitsService.entitlements), and a person
  // outside it is not found (S4-API-85).
  ['GET /v1/inventory/kits/entitlements', 'campus reach applied to the pupil or staff member looked up'],
  // Not gaps. A kit is a campus's: it is found first through the caller's campus
  // reach (a kit outside it is not found), the grant must reach its whole campus
  // to hand out or undo, and the pupil is looked up only at that campus and must
  // be in the kit's class. The bulk run names a section of the kit, not pupils
  // outside it. A hand-out history is read through the same campus reach
  // (KitHandoutsService, S4-API-86).
  ['GET /v1/inventory/kits/handouts', 'campus reach applied to the pupil or staff member looked up'],
  ['POST /v1/inventory/kits/{kitId}/handouts', 'campus reach checked on the kit; the pupil must be at that campus and in its class'],
  ['POST /v1/inventory/kits/{kitId}/handouts/bulk', 'campus reach checked on the kit; pupils are those of one section the kit covers'],
  // Not gaps. A hostel is a campus's: the bed being allotted is found first and
  // the caller's hostel grant must reach its whole campus (CampusReach.mayWriteAt,
  // pupil mode, which a section-scoped grant never satisfies), and the pupil is
  // looked up only at that same campus, so one elsewhere is simply not found.
  // Likewise a job is assigned only to staff at its own campus (S4-API-05).
  ['POST /v1/hostel/allotments', 'campus reach checked on the bed; the pupil must be enrolled at that campus'],
  ['POST /v1/facilities/tickets/{ticketId}/assign', 'campus reach checked on the job; the person must work at that campus'],
  // Not a gap. A cycle is opened for a teacher: the staff row is found first and
  // the caller's appraisal A grant must reach its whole campus (AppraisalService.open,
  // staffScope, which a narrowed grant never satisfies); one elsewhere is not found (S4-API-08).
  ['POST /v1/appraisals', 'staff campus reach checked in the service (appraisal A, whole campus)'],
  // Not a gap. The register is a campus's: the guard checks the body's branchId
  // (branchFrom), the service checks the caller reaches that whole campus
  // (AlumniService.record, CampusReach.mayWriteAt), and a pupil record linked
  // must be at that same campus or the write is refused (S4-API-10, S1-API-29).
  ['POST /v1/alumni', 'campus reach checked on branchId; the pupil record must be at that campus'],
  // Not gaps. Crew are added at the staff member's own campus, which the
  // caller's transport W must reach whole (TransportService.createCrew,
  // mayWriteAt); a boarding is recorded on a route the caller reaches
  // (mayActOnRoute - its campus, or a crew's own route) and only for a pupil
  // assigned to that route on that day (S4-TRA-01).
  ['POST /v1/transport/crew', 'campus reach checked on the staff member’s campus'],
  ['POST /v1/transport/boardings', 'route reach checked; the pupil must be assigned to that route'],
  // Not a gap. A parent phoned: the pupil is found first and the caller's
  // transport W must reach their whole campus (RidingService.deskMark, campuses),
  // and one elsewhere is simply not found (S4-TRA-11, S1-API-30).
  ['POST /v1/transport/not-riding', 'campus reach checked on the pupil, in the service'],
  // Not a gap. A route for any signed-in family, with no module to name: the
  // service finds the child only through the caller's own student_guardian row
  // and refuses anyone else (DataRequestsService.make, S1-API-30).
  ['POST /v1/me/data-requests', 'only a guardian of the child, checked in the service'],
  // Not a gap. A parent reads their own child's kit items with no inventory
  // cell: the service finds the child only through the caller's own
  // student_guardian row, and any other id is not found (KitSelfService.child,
  // S4-MOB-29).
  ['GET /v1/me/children/{studentId}/kit-items', 'only a guardian of the child, checked in the service'],
  // Not a gap. A parent reads their own child's approved AI readings with no
  // exams_grading cell: the service finds the child only through the caller's
  // own student_guardian row, and any other id is not found
  // (ReadingSelfService.child, S4-MOB-30).
  ['GET /v1/me/children/{studentId}/ai-readings', 'only a guardian of the child, checked in the service'],
]);

/**
 * Writes that put a student in a section without declaring `placement`.
 */
const PLACEMENT_ALLOWED = new Map([
  // Not a placement. sectionId narrows which pupils the bulk run looks at, and
  // nobody is moved anywhere; reach is applied to every pupil inside the query
  // (studentFilter), so a section out of reach yields nobody (S3-API-13).
  ['POST /v1/students/guardians/bulk', 'sectionId filters, it does not place'],
]);

/**
 * Payroll routes keyed by an id that does not declare whose it is.
 */
const PAYROLL_ALLOWED = new Map([
  // Not a person's. A salary component is the school's own structure, the
  // same on every campus, with no branch to reach or miss; the guard's Admin
  // on staff_hr_payroll is the whole check, and RLS keeps it to the school
  // (S4-API-95, test/salary-components-api.test.mjs).
  ['PATCH /v1/staff/salary-components/{id}', 'a salary component is school-wide, not a person'],
  ['DELETE /v1/staff/salary-components/{id}', 'a salary component is school-wide, not a person'],
]);
const STAFF_KINDS = new Set(['staff', 'leave_request', 'payroll_run']);

/** A field or parameter that names a person. */
const PERSON_KEY = /^(student|staff|guardian)Ids?$/;
/** A collection whose `:id` is a person's id. */
const PERSON_COLLECTION = new Set(['students', 'staff', 'guardians']);
/**
 * A collection whose `:id` is not a person's but resolves to one - a
 * certificate is about a student - and whose row kind says how. Its routes
 * name a person as surely as `/students/:id` does, so they declare `row:`
 * with this kind.
 */
const RESOLVES_TO_A_PERSON = new Map([
  ['certificates', 'certificate'],
  // A UPI AutoPay mandate is one family's authorisation for one child, and a
  // debit is taken under one (S2-API-18).
  ['mandates', 'mandate'],
  ['debits', 'debit'],
]);
/**
 * A field or parameter whose id resolves to a person, and the row kind that
 * says how: scheduling a debit, or listing them, names a mandate.
 */
const RESOLVING_KEY = new Map([
  ['mandateId', 'mandate'],
  // An invoice is one child's bill (S2-PAY-08).
  ['invoiceId', 'invoice'],
]);

let app;
let routes;

test.before(async () => {
  app = await createApp();
  const document = buildOpenApiDocument(app);
  routes = collectRoutes(app, document);
});

test.after(async () => {
  await app?.close();
});

/**
 * Every route the application serves: its method, its path as the contract
 * writes it, its parameters and body fields, and what it requires.
 */
function collectRoutes(nest, document) {
  const found = [];
  for (const module of nest.get(ModulesContainer).values()) {
    for (const wrapper of module.controllers.values()) {
      const controller = wrapper.metatype;
      if (!controller?.prototype) continue;
      const prefixes = [].concat(Reflect.getMetadata(PATH_METADATA, controller) ?? '');
      const classVersion = Reflect.getMetadata(VERSION_METADATA, controller);

      for (const name of Object.getOwnPropertyNames(controller.prototype)) {
        if (name === 'constructor') continue;
        const handler = controller.prototype[name];
        if (typeof handler !== 'function') continue;
        const paths = Reflect.getMetadata(PATH_METADATA, handler);
        const method = Reflect.getMetadata(METHOD_METADATA, handler);
        if (paths === undefined || method === undefined) continue;

        const version = Reflect.getMetadata(VERSION_METADATA, handler) ?? classVersion ?? '1';
        const requirement =
          Reflect.getMetadata(PERMISSION, handler) ?? Reflect.getMetadata(PERMISSION, controller);

        for (const prefix of prefixes) {
          for (const path of [].concat(paths)) {
            const segments = [
              version === VERSION_NEUTRAL ? '' : `v${[].concat(version)[0]}`,
              prefix,
              path,
            ]
              .join('/')
              .split('/')
              .filter(Boolean);
            const contractPath = `/${segments
              .map((s) => (s.startsWith(':') ? `{${s.slice(1)}}` : s))
              .join('/')}`;
            const verb = RequestMethod[method];
            const operation = document.paths[contractPath]?.[verb.toLowerCase()];
            found.push({
              key: `${verb} ${contractPath}`,
              handler: `${controller.name}.${name}`,
              segments,
              pathParams: segments.filter((s) => s.startsWith(':')).map((s) => s.slice(1)),
              queryParams: (operation?.parameters ?? [])
                .filter((p) => p.in === 'query')
                .map((p) => p.name),
              bodyFields: bodyFieldsOf(operation, document),
              requirement,
              documented: Boolean(operation),
            });
          }
        }
      }
    }
  }
  return found;
}

/** The top-level properties of a JSON or multipart request body. */
function bodyFieldsOf(operation, document) {
  const content = operation?.requestBody?.content ?? {};
  const fields = new Set();
  for (const media of Object.values(content)) {
    collect(media.schema);
  }
  return [...fields];

  function collect(schema) {
    if (!schema) return;
    if (schema.$ref) return collect(document.components.schemas[schema.$ref.split('/').pop()]);
    for (const part of [...(schema.allOf ?? []), ...(schema.oneOf ?? []), ...(schema.anyOf ?? [])]) {
      collect(part);
    }
    for (const field of Object.keys(schema.properties ?? {})) fields.add(field);
  }
}

/** Why a route names a person, or null when it does not. */
function namesAPerson(route) {
  for (let i = 1; i < route.segments.length; i += 1) {
    const segment = route.segments[i];
    if (!segment.startsWith(':')) continue;
    const name = segment.slice(1);
    if (PERSON_KEY.test(name) || RESOLVING_KEY.has(name)) return `path :${name}`;
    if (
      name === 'id' &&
      (PERSON_COLLECTION.has(route.segments[i - 1]) ||
        RESOLVES_TO_A_PERSON.has(route.segments[i - 1]))
    ) {
      return `path /${route.segments[i - 1]}/:id`;
    }
  }
  const names = (key) => PERSON_KEY.test(key) || RESOLVING_KEY.has(key);
  const query = route.queryParams.find(names);
  if (query) return `query ${query}`;
  const body = route.bodyFields.find(names);
  if (body) return `body ${body}`;
  return null;
}

test('the route table was actually read', () => {
  // A walk that found nothing would pass every check below by default.
  assert.ok(routes.length > 100, `only ${routes.length} routes found`);
  const keys = new Set(routes.map((r) => r.key));
  for (const known of ['GET /v1/students/{id}', 'PATCH /v1/students/{id}', 'POST /v1/students']) {
    assert.ok(keys.has(known), `${known} is a route`);
  }
  // And the contract lookup worked, or body and query fields would be empty.
  const undocumented = routes.filter((r) => !r.documented && !r.key.includes('healthz'));
  assert.ok(
    undocumented.length < routes.length / 10,
    `most routes are in the contract; these are not: ${undocumented.map((r) => r.key).join(', ')}`,
  );
});

test('every route that names a person declares whose row it is', () => {
  const missing = routes
    .filter((r) => namesAPerson(r) && !r.requirement?.row && !ALLOWED.has(r.key))
    .map((r) => `${r.key} (${r.handler}, ${namesAPerson(r)})`);

  assert.deepEqual(
    missing,
    [],
    'These take a person’s id and check only the module permission, so a section-scoped role ' +
      'reaches every person in the school through them. Declare `row:` on @RequirePermission, ' +
      'or - if reach is checked somewhere the guard cannot see - add the route to ALLOWED in ' +
      'this file with the reason.',
  );
});

test('the allow-list holds only routes that still need it', () => {
  const byKey = new Map(routes.map((r) => [r.key, r]));
  const stale = [];
  for (const key of ALLOWED.keys()) {
    const route = byKey.get(key);
    if (!route) stale.push(`${key}: no such route any more`);
    else if (!namesAPerson(route)) stale.push(`${key}: no longer names a person`);
    else if (route.requirement?.row) stale.push(`${key}: declares row now`);
  }
  assert.deepEqual(stale, [], 'Remove these entries from ALLOWED - the exception is over.');
});

test('a row or placement declaration names a key the route actually has', () => {
  /*
   * The guard reads the id from where the declaration says, and a key that is
   * not there reads as "no row named" - which skips the check without a word.
   * `row: { from: 'params', key: 'studentId' }` on a route whose parameter is
   * `:id` would look declared in review and check nothing.
   */
  const where = (route, from) =>
    from === 'params' ? route.pathParams : from === 'query' ? route.queryParams : route.bodyFields;
  const wrong = [];
  for (const route of routes) {
    const { row, placement } = route.requirement ?? {};
    // One row, or several that must all be in reach.
    for (const one of [].concat(row ?? [])) {
      if (!where(route, one.from).includes(one.key)) {
        wrong.push(`${route.key}: row ${one.from}.${one.key}`);
      }
    }
    if (placement) {
      for (const key of [placement.sectionKey, placement.branchKey].filter(Boolean)) {
        if (!where(route, placement.from).includes(key)) {
          wrong.push(`${route.key}: placement ${placement.from}.${key}`);
        }
      }
    }
  }
  assert.deepEqual(wrong, []);
});

test('an id that is not a person’s is checked as the kind of row it is', () => {
  /*
   * `row: { kind: 'student', key: 'id' }` on /certificates/:id would look
   * declared and ask whether a certificate's id is a student's - which is
   * never, so the route would refuse everybody. The kind is what resolves
   * the id to the student it is about.
   */
  const wrong = [];
  for (const route of routes) {
    const at = route.segments.indexOf(':id');
    const kind = at > 0 ? RESOLVES_TO_A_PERSON.get(route.segments[at - 1]) : undefined;
    if (!kind) continue;
    for (const row of [].concat(route.requirement?.row ?? [])) {
      if (row.key === 'id' && row.kind !== kind) wrong.push(`${route.key}: kind ${row.kind}`);
    }
  }
  // The same for a field that names such a row: a mandateId is a mandate's.
  for (const route of routes) {
    for (const row of [].concat(route.requirement?.row ?? [])) {
      const kind = RESOLVING_KEY.get(row.key);
      if (kind && row.kind !== kind) wrong.push(`${route.key}: ${row.key} as ${row.kind}`);
    }
  }
  assert.deepEqual(wrong, []);

  // And the mandate routes are found, so the walk cannot pass by finding none.
  const mandateRows = routes
    .filter((r) =>
      [].concat(r.requirement?.row ?? []).some((row) => ['mandate', 'debit'].includes(row.kind)),
    )
    .map((r) => r.key)
    .sort();
  assert.deepEqual(mandateRows, [
    'GET /v1/mandates/debits',
    'GET /v1/mandates/debits/{id}',
    'POST /v1/mandates/debits',
    'POST /v1/mandates/{id}/revoke',
  ]);

  // And the certificate routes are found, so this cannot pass by finding none.
  const certificateRows = routes.filter((r) =>
    [].concat(r.requirement?.row ?? []).some((row) => row.kind === 'certificate'),
  );
  assert.deepEqual(certificateRows.map((r) => r.key).sort(), [
    'GET /v1/certificates/{id}/document',
    // The certificate a replacement supersedes (S2-API-20).
    'POST /v1/certificates',
    'POST /v1/certificates/{id}/cancel',
  ]);
});

test('every payroll route keyed by an id declares whose it is, as staff', () => {
  /*
   * The person-naming test above sees /staff/{id} and a staffId, but not a
   * leave request's id or a payroll run's - and a run is a whole campus's
   * salaries. On staff_hr_payroll, any id in the path is somebody's, and the
   * check has to be one of the staff kinds: the student rule asked of a
   * staff id finds no student, and refuses everybody including the principal.
   */
  const payroll = routes.filter(
    (r) => r.requirement?.module === 'staff_hr_payroll' && r.pathParams.length > 0,
  );
  assert.ok(payroll.length >= 8, `only ${payroll.length} payroll routes with an id`);

  const missing = payroll
    .filter((r) => !r.requirement.row && !PAYROLL_ALLOWED.has(r.key))
    .map((r) => r.key);
  assert.deepEqual(missing, []);

  const wrongKind = payroll
    .flatMap((r) => [].concat(r.requirement.row ?? []).map((row) => [r.key, row.kind]))
    .filter(([, kind]) => !STAFF_KINDS.has(kind))
    .map(([key, kind]) => `${key}: ${kind}`);
  assert.deepEqual(wrongKind, []);

  const byKey = new Map(payroll.map((r) => [r.key, r]));
  const stale = [...PAYROLL_ALLOWED.keys()].filter(
    (key) => !byKey.has(key) || byKey.get(key).requirement.row !== undefined,
  );
  assert.deepEqual(stale, [], 'Remove these from PAYROLL_ALLOWED - the exception is over.');
});

/**
 * Admissions routes keyed by an application's id that do not declare it.
 */
const APPLICATION_ALLOWED = new Map([
  // Not a gap. Checked in the service (S2-API-16), after the guard's
  // placement check, so that an application at another campus and a section
  // out of reach are refused in the same words.
  ['POST /v1/admissions/{id}/enrol', 'campus checked in AdmissionsService.enrol'],
]);

test('every admissions route keyed by an id declares it as an application', () => {
  /*
   * S2-API-19. An application is reached by its campus. Enrolling checked
   * it; reading one and moving one did not, so a campus registrar could open
   * and move another campus's applications by id.
   */
  const keyed = routes.filter(
    (r) => r.segments.includes('admissions') && r.pathParams.includes('id'),
  );
  assert.ok(keyed.length >= 3, `only ${keyed.length} admissions routes with an id`);

  const declares = (r) =>
    [].concat(r.requirement?.row ?? []).some((row) => row.kind === 'application' && row.key === 'id');
  const missing = keyed.filter((r) => !declares(r) && !APPLICATION_ALLOWED.has(r.key)).map((r) => r.key);
  assert.deepEqual(missing, []);

  const byKey = new Map(keyed.map((r) => [r.key, r]));
  const stale = [...APPLICATION_ALLOWED.keys()].filter(
    (key) => !byKey.has(key) || declares(byKey.get(key)),
  );
  assert.deepEqual(stale, [], 'Remove these from APPLICATION_ALLOWED - the exception is over.');

  // And the office's own door asks about the campus and class it files at.
  const create = routes.find((r) => r.key === 'POST /v1/admissions');
  assert.deepEqual(
    [].concat(create?.requirement?.row ?? []).map((row) => `${row.kind}:${row.from}.${row.key}`),
    ['branch:body.branchId', 'class:body.seekingClassId'],
  );
});

test('every change-feed route reads under the module its console screen does', () => {
  /*
   * S3-MOB-03. A phone may hold what the console would show the same person,
   * so each feed declares the module its console list reads under - and no
   * `row:`, because no feed names a row: every page is narrowed by the
   * caller's reach inside the query, with the console's own studentFilter.
   * Listed by name, so a new feed has to be added here on purpose.
   */
  const feeds = routes
    .filter((r) => r.segments[1] === 'sync')
    .map((r) => `${r.key} ${r.requirement?.module}:${r.requirement?.level}`)
    .sort();
  assert.deepEqual(feeds, [
    'GET /v1/sync/attendance-marks attendance:R',
    'GET /v1/sync/chat-channels chat:R',
    'GET /v1/sync/chat-messages chat:R',
    'GET /v1/sync/classes student_records:R',
    'GET /v1/sync/content-items smart_lms:R',
    'GET /v1/sync/content-progress learning_progress:R',
    'GET /v1/sync/events events:R',
    'GET /v1/sync/exam-results exams_grading:R',
    // Not a feed: which feeds this school holds (S4-API-44), asked of no module.
    'GET /v1/sync/feeds undefined:undefined',
    'GET /v1/sync/sections student_records:R',
    'GET /v1/sync/students student_records:R',
    'GET /v1/sync/timetable-entries student_records:R',
  ]);

  const unexpected = routes
    .filter((r) => r.segments[1] === 'sync')
    .filter((r) => r.requirement?.row || r.requirement?.placement || r.pathParams.length)
    .map((r) => r.key);
  assert.deepEqual(unexpected, [], 'a feed names no row and places nobody');
});

test('a write that places a student in a section declares where', () => {
  /*
   * The other half of reach: not whose record this is, but where a record is
   * being put. Admitting into a section, or moving to one, without it lets a
   * class teacher fill a room that is not theirs.
   */
  const places = (r) =>
    r.requirement?.module === 'student_records' &&
    r.requirement.level !== 'R' &&
    r.bodyFields.includes('sectionId');

  const missing = routes
    .filter((r) => places(r) && !r.requirement.placement && !PLACEMENT_ALLOWED.has(r.key))
    .map((r) => r.key);
  assert.deepEqual(missing, []);

  const byKey = new Map(routes.map((r) => [r.key, r]));
  const stale = [...PLACEMENT_ALLOWED.keys()].filter((key) => {
    const route = byKey.get(key);
    return !route || !places(route) || route.requirement.placement;
  });
  assert.deepEqual(stale, [], 'Remove these from PLACEMENT_ALLOWED - the exception is over.');

  // And the two that do, by name, so this cannot pass by finding neither.
  const placing = routes.filter((r) => r.requirement?.placement).map((r) => r.key).sort();
  assert.deepEqual(placing, [
    'PATCH /v1/students/{id}',
    'POST /v1/admissions/{id}/enrol',
    'POST /v1/students',
  ]);
});
