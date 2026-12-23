import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { migrate } from '@campus-os/migrate';

/**
 * A parent reads only their own family's money (S2-PAY-10), over HTTP, with
 * the presets the product ships.
 *
 * The parent preset holds R on invoicing_payments, narrowed to its own
 * children - it is how the Fees tab reads what each child owes. Several routes
 * guarded by that module and level alone were about the whole school, so any
 * parent could read any payment by id, the school's settlement totals, its
 * linked account, its payouts, every course sale at their campus and every
 * fee waiver in the approval queue.
 *
 * This walks the route table rather than a list somebody remembered. Every
 * route on a money module is called as a seeded parent with another family's
 * ids, and whatever comes back - a refusal, or a list narrowed to their own
 * children - must not carry anything of the other family's or the school's.
 * A route on a money module at a level the parent holds has to have a probe
 * written here, so a route added later without a row check fails this file
 * until somebody has asked what it shows a parent. A route the parent does not
 * hold the level for is called anyway, and must be refused.
 *
 * And the other half: the office still reads all of it, so closing the door
 * to the parent did not close it to the people the module is for.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '..', '..', '..', 'db', 'migrations');
const MATRIX = join(HERE, '..', '..', '..', 'authz', 'default-matrix.json');
const ADMIN =
  process.env.DATABASE_MIGRATION_URL ??
  'postgresql://postgres:campus_os_dev@127.0.0.1:5432/campus_os';

const dbName = `campus_os_parentmoney_${randomUUID().replaceAll('-', '')}`.slice(0, 60);
const ownerUrl = new URL(ADMIN);
ownerUrl.pathname = `/${dbName}`;
const appUrl = new URL(ownerUrl.toString());
appUrl.username = 'campus_os_app';
appUrl.password = 'campus_os_dev';

const PASSWORD = 'a perfectly ordinary passphrase';
const YEAR = '2026-27';
const RANK = { R: 1, W: 2, A: 3 };

let owner;
let app;
let base;
let school;
let routes;
let moneyModules;
const token = {};

test.before(async () => {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  await migrate({ databaseUrl: ownerUrl.toString(), dir: MIGRATIONS });

  owner = new pg.Client({ connectionString: ownerUrl.toString() });
  await owner.connect();

  process.env.DATABASE_URL = appUrl.toString();
  process.env.NODE_ENV = 'test';
  process.env.AUTHZ_MATRIX = MATRIX;

  school = await buildSchool('parentmoney', 'parentmoney.example');

  const { createApp } = await import('../dist/app.factory.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  routes = await collectRoutes(app);
  ({ MONEY_MODULES: moneyModules } = await import('../dist/authz/permission.service.js'));

  for (const who of Object.keys(school.people)) {
    token[who] = await signIn('parentmoney', `${who.toLowerCase()}@parentmoney.example`);
  }
});

test.after(async () => {
  await app?.close();
  await owner?.end();
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

async function signIn(tenantSlug, email) {
  const response = await fetch(`${base}/v1/auth/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantSlug, email, password: PASSWORD }),
  });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  return JSON.parse(body).accessToken;
}

async function call(who, method, path, body) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(who ? { authorization: `Bearer ${token[who]}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  return { status: response.status, body: parsed, text };
}

/**
 * The route table, from the running application: every route, its method and
 * contract path, and what @RequirePermission says it needs.
 */
async function collectRoutes(nest) {
  const { PERMISSION } = await import('../dist/authz/permission.decorator.js');
  const { ModulesContainer } = await import('@nestjs/core');
  const { RequestMethod, VERSION_NEUTRAL } = await import('@nestjs/common');
  const { PATH_METADATA, METHOD_METADATA, VERSION_METADATA } = await import(
    '@nestjs/common/constants.js'
  );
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
            const verb = RequestMethod[method];
            found.push({
              key: `${verb} /${segments.map((s) => (s.startsWith(':') ? `{${s.slice(1)}}` : s)).join('/')}`,
              verb,
              segments,
              requirement,
            });
          }
        }
      }
    }
  }
  return found;
}

/**
 * One school with the shipped presets, two families, and money of every kind
 * the payments API holds - so that a leak has something to leak.
 *
 *   principal    no branch, no scope: the school
 *   accounts     the accounts preset on the campus, no scope
 *   teacherA     class teacher of 10-A, {"own_sections": true}
 *   ashaMum      parent, {"own_children": true}, guardian of Asha (10-A)
 *   vikramDad    parent, {"own_children": true}, guardian of Vikram (10-B)
 *
 * Vikram's family's money is the other family's: a bill, a receipt, a
 * mandate and a debit under it, a course bought for him and its payment, a
 * fee waiver asked for him. The school's own: a payout, the linked account,
 * the GST registration.
 */
async function buildSchool(slug, domain) {
  const t = await owner.query('INSERT INTO tenant (slug, name) VALUES ($1, $1) RETURNING id', [
    slug,
  ]);
  const tenantId = t.rows[0].id;
  const b = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [tenantId],
  );
  const branchId = b.rows[0].id;
  const linkedAccount = `acc_${slug}_linked`;
  await owner.query(
    `INSERT INTO payout_account (tenant_id, provider, provider_account_ref, status)
     VALUES ($1, 'razorpay', $2, 'active')`,
    [tenantId, linkedAccount],
  );
  const c = await owner.query(
    `INSERT INTO class (tenant_id, branch_id, academic_year, name, ordinal)
     VALUES ($1, $2, $3, 'Grade 10', 10) RETURNING id`,
    [tenantId, branchId, YEAR],
  );
  const classId = c.rows[0].id;

  const { readMatrix, applyMatrix } = await import('../dist/authz/matrix.js');
  const matrix = readMatrix();
  const roles = {};
  for (const key of matrix.roleKeys) {
    const { rows } = await owner.query(
      'INSERT INTO role (tenant_id, key, name, is_system) VALUES ($1, $2, $2, true) RETURNING id',
      [tenantId, key],
    );
    roles[key] = rows[0].id;
  }
  await applyMatrix(owner, tenantId, matrix);

  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });
  const user = async (key) => {
    const { rows } = await owner.query(
      `INSERT INTO app_user (tenant_id, full_name, email, status)
       VALUES ($1, $2, $3, 'active') RETURNING id`,
      [tenantId, key, `${key.toLowerCase()}@${domain}`],
    );
    await auth.setPassword(tenantId, rows[0].id, PASSWORD);
    return rows[0].id;
  };
  const people = {
    principal: await user('principal'),
    accounts: await user('accounts'),
    teacherA: await user('teacherA'),
    ashaMum: await user('ashaMum'),
    vikramDad: await user('vikramDad'),
  };

  const section = {};
  for (const letter of ['A', 'B']) {
    const s = await owner.query(
      `INSERT INTO section (tenant_id, class_id, name, class_teacher_id)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [tenantId, classId, letter, letter === 'A' ? people.teacherA : null],
    );
    section[letter] = s.rows[0].id;
  }
  const student = async (fullName, admissionNo, sectionId) => {
    const { rows } = await owner.query(
      `INSERT INTO student (tenant_id, branch_id, admission_no, full_name, section_id)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [tenantId, branchId, admissionNo, fullName, sectionId],
    );
    return rows[0].id;
  };
  const students = {
    asha: await student('Asha Menon', 'ADM-0001', section.A),
    vikram: await student('Vikram Rao', 'ADM-0003', section.B),
  };
  for (const [studentId, guardian] of [
    [students.asha, people.ashaMum],
    [students.vikram, people.vikramDad],
  ]) {
    await owner.query(
      `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship)
       VALUES ($1, $2, $3, 'Parent')`,
      [tenantId, studentId, guardian],
    );
  }

  const grant = (userId, roleId, branch, scope) =>
    owner.query(
      `INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope)
       VALUES ($1, $2, $3, $4, $5)`,
      [tenantId, userId, roleId, branch, scope],
    );
  await grant(people.principal, roles.principal, null, null);
  await grant(people.accounts, roles.accounts, branchId, null);
  await grant(people.teacherA, roles.class_teacher, branchId, { own_sections: true });
  await grant(people.ashaMum, roles.parent, branchId, { own_children: true });
  await grant(people.vikramDad, roles.parent, branchId, { own_children: true });

  const { rows: head } = await owner.query(
    "INSERT INTO fee_head (tenant_id, key, name) VALUES ($1, 'tuition', 'Tuition') RETURNING id",
    [tenantId],
  );
  let instalment = 0;
  const invoice = async (studentId, paise, number) => {
    instalment += 1;
    const { rows } = await owner.query(
      `INSERT INTO invoice
         (tenant_id, branch_id, student_id, number, academic_year, instalment_no, due_on, status)
       VALUES ($1, $2, $3, $4, $5, $6, current_date + 7, 'issued') RETURNING id`,
      [tenantId, branchId, studentId, number, YEAR, instalment],
    );
    await owner.query(
      `INSERT INTO invoice_line (tenant_id, invoice_id, fee_head_id, description, amount_paise)
       VALUES ($1, $2, $3, 'Tuition', $4)`,
      [tenantId, rows[0].id, head[0].id, paise],
    );
    return rows[0].id;
  };
  const payment = async (columns) => {
    const { rows } = await owner.query(
      `INSERT INTO payment
         (tenant_id, branch_id, invoice_id, mandate_id, course_order_id, amount_paise, method,
          status, paid_at, idempotency_key, receipt_no)
       VALUES ($1, $2, $3, $4, $5, $6, 'cash', 'succeeded', now(), $7, $7) RETURNING id`,
      [
        tenantId,
        branchId,
        columns.invoiceId ?? null,
        columns.mandateId ?? null,
        columns.courseOrderId ?? null,
        columns.paise,
        `seed:${randomUUID()}`,
      ],
    );
    return rows[0].id;
  };

  // Each family's bill and what was paid on it. Distinctive amounts, so a
  // total that included the other family's would show it.
  const ashaInvoice = await invoice(students.asha, 222200, 'PM-ASHA-1');
  const vikramInvoice = await invoice(students.vikram, 888800, 'PM-VIKRAM-1');
  const ashaPayment = await payment({ invoiceId: ashaInvoice, paise: 111100 });
  const vikramPayment = await payment({ invoiceId: vikramInvoice, paise: 777700 });

  // Vikram's family pays by AutoPay too.
  const { rows: mandate } = await owner.query(
    `INSERT INTO payment_mandate
       (tenant_id, branch_id, student_id, payer_label, payer_phone, provider,
        max_amount_paise, frequency, starts_on, status)
     VALUES ($1, $2, $3, 'Vikram Rao Senior', '+919000000077', 'razorpay', 900000, 'monthly',
             current_date, 'pending')
     RETURNING id`,
    [tenantId, branchId, students.vikram],
  );
  const vikramMandate = mandate[0].id;
  const { rows: debit } = await owner.query(
    `INSERT INTO mandate_debit (tenant_id, mandate_id, amount_paise, due_on, status, idempotency_key)
     VALUES ($1, $2, 666600, current_date + 5, 'scheduled', 'pm-vikram-debit') RETURNING id`,
    [tenantId, vikramMandate],
  );
  const vikramDebit = debit[0].id;
  const vikramMandatePayment = await payment({ mandateId: vikramMandate, paise: 100 });

  // A course bought for Vikram by his father, and its payment, which is about
  // no invoice and no mandate.
  const { rows: course } = await owner.query(
    `INSERT INTO course (tenant_id, branch_id, class_id, title, academic_year, owner_user_id,
                         status, published_at)
     VALUES ($1, $2, $3, 'Quadratics for Vikram', $4, $5, 'published', now()) RETURNING id`,
    [tenantId, branchId, classId, YEAR, people.principal],
  );
  const { rows: listing } = await owner.query(
    `INSERT INTO course_listing
       (tenant_id, branch_id, course_id, price_paise, gst_rate_bp, hsn_sac,
        creator_user_id, creator_share_bp, on_sale)
     VALUES ($1, $2, $3, 49900, 1800, '999293', $4, 7000, true) RETURNING id`,
    [tenantId, branchId, course[0].id, people.principal],
  );
  const { rows: order } = await owner.query(
    `INSERT INTO course_order
       (tenant_id, branch_id, course_id, listing_id, kind, buyer_user_id, for_student_id, seats,
        unit_price_paise, price_paise, gst_rate_bp, tax_paise, total_paise, hsn_sac,
        creator_user_id, creator_share_bp, creator_paise, school_paise, idempotency_key)
     VALUES ($1, $2, $3, $4, 'student', $5, $6, 1, 49900, 49900, 1800, 8982, 58882, '999293',
             $7, 7000, 34930, 14970, $8)
     RETURNING id`,
    [
      tenantId,
      branchId,
      course[0].id,
      listing[0].id,
      people.vikramDad,
      students.vikram,
      people.principal,
      randomUUID(),
    ],
  );
  const vikramCourseOrder = order[0].id;
  const vikramCoursePayment = await payment({ courseOrderId: vikramCourseOrder, paise: 58882 });

  // Both families' course purchases are paid and invoiced, so a course invoice
  // document exists to be asked for: an unpaid one is "not found" for anybody,
  // and would hide a leak behind the same answer.
  // A taxable invoice needs the school's GSTIN and state on file.
  await owner.query('UPDATE tenant SET gstin = $2, state_code = $3 WHERE id = $1', [
    tenantId,
    '33AAATG0001A1ZZ',
    '33',
  ]);
  const { rows: series } = await owner.query(
    `INSERT INTO invoice_series (tenant_id, branch_id, supply, financial_year, prefix)
     VALUES ($1, $2, 'taxable', $3, 'TX') RETURNING id`,
    [tenantId, branchId, YEAR],
  );
  await owner.query(
    `UPDATE course_order
        SET status = 'paid', paid_at = now(), invoice_number = 'PM-VIKRAM-CRS-1',
            invoiced_on = DATE '2026-07-01', series_id = $2, serial = 1, split_state = 'held'
      WHERE id = $1`,
    [vikramCourseOrder, series[0].id],
  );
  const { rows: ashaCourse } = await owner.query(
    `INSERT INTO course (tenant_id, branch_id, class_id, title, academic_year, owner_user_id,
                         status, published_at)
     VALUES ($1, $2, $3, 'Algebra basics', $4, $5, 'published', now()) RETURNING id`,
    [tenantId, branchId, classId, YEAR, people.principal],
  );
  const { rows: ashaListing } = await owner.query(
    `INSERT INTO course_listing
       (tenant_id, branch_id, course_id, price_paise, gst_rate_bp, hsn_sac,
        creator_user_id, creator_share_bp, on_sale)
     VALUES ($1, $2, $3, 49900, 1800, '999293', $4, 7000, true) RETURNING id`,
    [tenantId, branchId, ashaCourse[0].id, people.principal],
  );
  const { rows: ashaOrder } = await owner.query(
    `INSERT INTO course_order
       (tenant_id, branch_id, course_id, listing_id, kind, buyer_user_id, for_student_id, seats,
        unit_price_paise, price_paise, gst_rate_bp, tax_paise, total_paise, hsn_sac,
        creator_user_id, creator_share_bp, creator_paise, school_paise, idempotency_key,
        status, paid_at, invoice_number, invoiced_on, series_id, serial, split_state)
     VALUES ($1, $2, $3, $4, 'student', $5, $6, 1, 49900, 49900, 1800, 8982, 58882, '999293',
             $7, 7000, 34930, 14970, $8, 'paid', now(), 'PM-ASHA-CRS-1', DATE '2026-07-01', $9, 2, 'held')
     RETURNING id`,
    [
      tenantId,
      branchId,
      ashaCourse[0].id,
      ashaListing[0].id,
      people.ashaMum,
      students.asha,
      people.principal,
      randomUUID(),
      series[0].id,
    ],
  );

  // A payout, with Vikram's receipt matched into it.
  const { rows: payout } = await owner.query(
    `INSERT INTO settlement (tenant_id, provider, provider_ref, gross_paise, net_paise, settled_on)
     VALUES ($1, 'razorpay', 'setl_PMSCHOOLPAYOUT', 5555500, 5444400, current_date)
     RETURNING id`,
    [tenantId],
  );
  const settlement = payout[0].id;
  await owner.query(
    `UPDATE payment SET escrow_state = 'settled', settled_at = now(), settlement_id = $2
      WHERE id = $1`,
    [vikramPayment, settlement],
  );

  // A fee waiver asked for Vikram, in the money queue at the campus.
  const { rows: approval } = await owner.query(
    `INSERT INTO approval_request
       (tenant_id, branch_id, entity_type, entity_id, module, summary, reason, amount_paise,
        requested_by_label)
     VALUES ($1, $2, 'invoice_concession', $3, 'invoicing_payments',
             'Waive a term of tuition for Vikram Rao', 'His father lost his job in June',
             888800, 'Accounts')
     RETURNING id`,
    [tenantId, branchId, vikramInvoice],
  );
  const vikramWaiver = approval[0].id;

  // A uniform bought for Vikram from a marketplace vendor (S4-MKT-01): the
  // order is the school's row, the vendor and its SKU the platform's.
  const { rows: platform } = await owner.query(
    "INSERT INTO tenant (slug, name, kind) VALUES ('pm-platform', 'Campus OS', 'platform') RETURNING id",
  );
  const { rows: hq } = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'HQ', 'Platform') RETURNING id",
    [platform[0].id],
  );
  const { rows: vendor } = await owner.query(
    `INSERT INTO vendor (tenant_id, branch_id, display_name, kyc_entered_by, kyc_entered_by_label)
     VALUES ($1, $2, 'Threadline', $3, 'Ops') RETURNING id`,
    [platform[0].id, hq[0].id, randomUUID()],
  );
  const { rows: uniform } = await owner.query(
    `INSERT INTO vendor_sku (tenant_id, branch_id, vendor_id, sku_code, name, category, hsn, gst_rate_bp, unit_price_paise)
     VALUES ($1, $2, $3, 'TL-1', 'Winter uniform', 'uniforms', '6203', 500, 432100) RETURNING id`,
    [platform[0].id, hq[0].id, vendor[0].id],
  );
  await owner.query('BEGIN');
  const { rows: storeOrder } = await owner.query(
    `INSERT INTO store_order
       (tenant_id, branch_id, buyer_user_id, for_student_id, vendor_id, supplier_legal_name, supplier_gstin,
        supplier_state_code, place_of_supply_state_code, ship_to_name, ship_to_phone, ship_to_address,
        ship_to_pincode, taxable_paise, gst_paise, total_paise, vendor_account_ref, vendor_leg_paise,
        idempotency_key)
     VALUES ($1, $2, $3, $4, $5, 'Threadline Pvt Ltd', '29ABCDE1234F1Z5', '29', '29', 'Vikram Rao Senior',
             '+919000000077', '7 Vikram Street', '560001', 432100, 21605, 453705, 'acc_Threadline1', 453705, $6)
     RETURNING id`,
    [tenantId, branchId, people.vikramDad, students.vikram, vendor[0].id, randomUUID()],
  );
  await owner.query(
    `INSERT INTO store_order_line (tenant_id, order_id, vendor_id, sku_id, sku_code, description, hsn, quantity,
                                   unit_price_paise, taxable_paise, gst_rate_bp, gst_paise, total_paise)
     VALUES ($1, $2, $3, $4, 'TL-1', 'Winter uniform', '6203', 1, 432100, 432100, 500, 21605, 453705)`,
    [tenantId, storeOrder[0].id, vendor[0].id, uniform[0].id],
  );
  await owner.query('COMMIT');
  const vikramStoreOrder = storeOrder[0].id;

  return {
    tenantId,
    branchId,
    people,
    roles,
    students,
    linkedAccount,
    asha: { invoice: ashaInvoice, payment: ashaPayment, courseOrder: ashaOrder[0].id },
    vikram: {
      invoice: vikramInvoice,
      payment: vikramPayment,
      mandate: vikramMandate,
      debit: vikramDebit,
      mandatePayment: vikramMandatePayment,
      courseOrder: vikramCourseOrder,
      coursePayment: vikramCoursePayment,
      waiver: vikramWaiver,
      storeOrder: vikramStoreOrder,
    },
    settlement,
  };
}

/**
 * What must never appear in anything a parent of Asha is shown: the other
 * family's ids, names and amounts, and the school's own money - its payout,
 * the account it settles to, and totals that could only include another
 * family. Matched against the raw response body.
 */
function foreignMarkers() {
  const v = school.vikram;
  return [
    ['Vikram’s student id', school.students.vikram],
    ['Vikram’s name', 'Vikram'],
    ['Vikram’s invoice', v.invoice],
    ['Vikram’s invoice number', 'PM-VIKRAM-1'],
    ['Vikram’s bill amount', '888800'],
    ['Vikram’s bill, in rupees', '8,888'],
    ['Vikram’s receipt', v.payment],
    ['Vikram’s receipt amount', '777700'],
    ['Vikram’s receipt, in rupees', '7,777'],
    ['Vikram’s mandate', v.mandate],
    ['Vikram’s debit', v.debit],
    ['Vikram’s debit amount', '666600'],
    ['Vikram’s mandate rupee', v.mandatePayment],
    ['Vikram’s course order', v.courseOrder],
    ['Vikram’s course payment', v.coursePayment],
    ['Vikram’s course invoice number', 'PM-VIKRAM-CRS-1'],
    ['Vikram’s course', 'Quadratics for Vikram'],
    ['the waiver asked for Vikram', v.waiver],
    ['the waiver’s reason', 'lost his job'],
    ['Vikram’s store order', v.storeOrder],
    ['Vikram’s store order total', '453705'],
    ['Vikram’s delivery address', 'Vikram Street'],
    ['the school’s payout', school.settlement],
    ['the payout’s reference', 'setl_PMSCHOOLPAYOUT'],
    ['the payout’s amount', '5555500'],
    ['the school’s linked account', school.linkedAccount],
    ['the school’s collected total', '888800'],
  ];
}

function assertNothingForeign(label, response) {
  for (const [what, marker] of foreignMarkers()) {
    assert.ok(
      !response.text.includes(marker),
      `${label} (${response.status}) shows a parent ${what}: ${response.text.slice(0, 400)}`,
    );
  }
}

const refused = (label, response) => {
  assert.ok(
    response.status === 403 || response.status === 404,
    `${label}: expected a refusal, got ${response.status} ${response.text.slice(0, 300)}`,
  );
};

/**
 * Every money route at a level the parent preset holds, and what a parent of
 * Asha is shown on it - asked with Vikram's family's ids wherever the route
 * takes one, and without, where the id is optional and the list is narrowed
 * instead.
 *
 * A route on a money module that the parent holds the level for and that is
 * not here fails the walk below. Adding one is the moment to decide: a row
 * the guard checks, a list narrowed to the caller's reach, or a grant with no
 * scope (`unscoped: true`).
 */
const PROBES = {
  'GET /v1/payments/{id}': async (as) => {
    for (const id of [
      school.vikram.payment,
      school.vikram.mandatePayment,
      school.vikram.coursePayment,
      randomUUID(),
    ]) {
      const r = await call(as, 'GET', `/v1/payments/${id}`);
      assert.equal(r.status, 403, r.text);
      assert.equal(r.body.message, 'Not permitted for this student.');
      assertNothingForeign(`GET payment ${id}`, r);
    }
    // Their own child's receipt is theirs to read - the status a checkout polls.
    const own = await call(as, 'GET', `/v1/payments/${school.asha.payment}`);
    assert.equal(own.status, 200, own.text);
    assert.equal(own.body.amountPaise, 111100);
  },
  'GET /v1/finance/invoices/{invoiceId}/document': async (as) => {
    // Another family's bill, a draft-free one that exists: refused at the route,
    // with nothing of it in the answer. An id that names nothing is refused the same way.
    for (const id of [school.vikram.invoice, randomUUID()]) {
      const r = await call(as, 'GET', `/v1/finance/invoices/${id}/document`);
      assert.equal(r.status, 403, r.text);
      assertNothingForeign(`the bill document ${id}`, r);
      const hindi = await call(as, 'GET', `/v1/finance/invoices/${id}/document?lang=hi`);
      assert.equal(hindi.status, 403, hindi.text);
      assertNothingForeign(`the Hindi bill document ${id}`, hindi);
    }
    // Their own child's bill prints, and is theirs alone.
    const own = await call(as, 'GET', `/v1/finance/invoices/${school.asha.invoice}/document`);
    assert.equal(own.status, 200, own.text);
    assert.match(own.text, /PM-ASHA-1/);
    assertNothingForeign('their own child’s bill document', own);
  },
  'GET /v1/finance/students/{studentId}/bills/document': async (as) => {
    // Another family's child's year of bills, and a pupil who does not exist:
    // refused at the route, with nothing of it in the answer (S4-API-132).
    for (const id of [school.students.vikram, randomUUID()]) {
      const r = await call(as, 'GET', `/v1/finance/students/${id}/bills/document?academicYear=${YEAR}&copies=both`);
      refused(`the year of bills for ${id}`, r);
      assertNothingForeign(`the year of bills for ${id}`, r);
    }
    // Their own child's year prints, and is theirs alone.
    const own = await call(as, 'GET', `/v1/finance/students/${school.students.asha}/bills/document?academicYear=${YEAR}`);
    assert.equal(own.status, 200, own.text);
    assert.match(own.text, /PM-ASHA-1/);
    assertNothingForeign('their own child’s year of bills', own);
  },
  'GET /v1/finance/payments/{paymentId}/receipt': async (as) => {
    // Another family's receipt, and a payment that does not exist: refused at
    // the route, with nothing of it in the answer (S4-API-133).
    for (const id of [school.vikram.payment, randomUUID()]) {
      const r = await call(as, 'GET', `/v1/finance/payments/${id}/receipt?copies=both`);
      refused(`the receipt for ${id}`, r);
      assertNothingForeign(`the receipt for ${id}`, r);
    }
    // Their own child's receipt prints.
    const own = await call(as, 'GET', `/v1/finance/payments/${school.asha.payment}/receipt`);
    assert.equal(own.status, 200, own.text);
    assert.match(own.text, /PM-ASHA-1/);
    assertNothingForeign('their own child’s receipt', own);
  },
  'GET /v1/learning/purchases/{id}/document': async (as) => {
    // Another family's course invoice exists and is paid; a parent who did not
    // buy it is told it is not found, and sees none of it.
    for (const id of [school.vikram.courseOrder, randomUUID()]) {
      const r = await call(as, 'GET', `/v1/learning/purchases/${id}/document`);
      assert.equal(r.status, 404, r.text);
      assertNothingForeign(`the course invoice ${id}`, r);
    }
    // What they bought themselves prints.
    const own = await call(as, 'GET', `/v1/learning/purchases/${school.asha.courseOrder}/document`);
    assert.equal(own.status, 200, own.text);
    assert.match(own.text, /PM-ASHA-CRS-1/);
    assertNothingForeign('their own course invoice', own);
  },
  'GET /v1/settlements/account': async (as) => {
    const r = await call(as, 'GET', '/v1/settlements/account');
    assert.equal(r.status, 403, r.text);
    assertNothingForeign('the linked account', r);
  },
  'GET /v1/settlements/account/proposal': async (as) => {
    const r = await call(as, 'GET', '/v1/settlements/account/proposal');
    assert.equal(r.status, 403, r.text);
    assertNothingForeign('a proposed linked account', r);
  },
  'GET /v1/settlements': async (as) => {
    const r = await call(as, 'GET', '/v1/settlements');
    assert.equal(r.status, 403, r.text);
    assertNothingForeign('the payouts', r);
  },
  'GET /v1/settlements/{id}': async (as) => {
    const r = await call(as, 'GET', `/v1/settlements/${school.settlement}`);
    assert.equal(r.status, 403, r.text);
    assertNothingForeign('one payout', r);
  },
  'GET /v1/finance/settlements': async (as) => {
    const r = await call(as, 'GET', '/v1/finance/settlements');
    assert.equal(r.status, 403, r.text);
    assertNothingForeign('the escrow summary', r);
  },
  'GET /v1/finance/collection': async (as) => {
    // Narrowed to the children the caller reaches: their own child's bill.
    const r = await call(as, 'GET', `/v1/finance/collection?academicYear=${YEAR}`);
    assert.equal(r.status, 200, r.text);
    assert.equal(r.body.billed.paise, 222200, 'Asha’s bill and nobody else’s');
    assert.equal(r.body.collected.paise, 111100);
    assertNothingForeign('the collection summary', r);
  },
  'GET /v1/finance/outstanding': async (as) => {
    const r = await call(as, 'GET', `/v1/finance/outstanding?academicYear=${YEAR}`);
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(
      r.body.items.map((i) => i.studentId),
      [school.students.asha],
    );
    assertNothingForeign('the outstanding list', r);
  },
  'GET /v1/finance/invoices': async (as) => {
    const r = await call(as, 'GET', `/v1/finance/invoices?studentId=${school.students.vikram}`);
    assert.equal(r.status, 403, r.text);
    assertNothingForeign('another child’s bills', r);
    const own = await call(as, 'GET', `/v1/finance/invoices?studentId=${school.students.asha}`);
    assert.equal(own.status, 200, own.text);
    assertNothingForeign('their own child’s bills', own);
  },
  'GET /v1/finance/receipts': async (as) => {
    const r = await call(as, 'GET', `/v1/finance/receipts?studentId=${school.students.vikram}`);
    assert.equal(r.status, 403, r.text);
    assertNothingForeign('another child’s receipts', r);
    const own = await call(as, 'GET', `/v1/finance/receipts?studentId=${school.students.asha}`);
    assert.equal(own.status, 200, own.text);
    assert.deepEqual(
      own.body.map((p) => p.id),
      [school.asha.payment],
    );
    assertNothingForeign('their own child’s receipts', own);
  },
  // Payments still in progress (S2-PAY-12): the same row check as receipts.
  'GET /v1/finance/payments-in-progress': async (as) => {
    const r = await call(
      as,
      'GET',
      `/v1/finance/payments-in-progress?studentId=${school.students.vikram}`,
    );
    assert.equal(r.status, 403, r.text);
    assertNothingForeign('another child’s payments in progress', r);
    const own = await call(
      as,
      'GET',
      `/v1/finance/payments-in-progress?studentId=${school.students.asha}`,
    );
    assert.equal(own.status, 200, own.text);
    assertNothingForeign('their own child’s payments in progress', own);
  },
  'GET /v1/mandates': async (as) => {
    const named = await call(as, 'GET', `/v1/mandates?studentId=${school.students.vikram}`);
    assert.equal(named.status, 403, named.text);
    assertNothingForeign('another child’s mandates', named);
    const all = await call(as, 'GET', '/v1/mandates');
    assert.equal(all.status, 200, all.text);
    assert.deepEqual(all.body, []);
    assertNothingForeign('the mandate list', all);
  },
  'GET /v1/mandates/debits': async (as) => {
    const named = await call(as, 'GET', `/v1/mandates/debits?mandateId=${school.vikram.mandate}`);
    assert.equal(named.status, 403, named.text);
    assertNothingForeign('another family’s debits', named);
    const all = await call(as, 'GET', '/v1/mandates/debits');
    assert.equal(all.status, 200, all.text);
    assert.deepEqual(all.body, []);
    assertNothingForeign('the debit list', all);
  },
  'GET /v1/mandates/debits/{id}': async (as) => {
    const r = await call(as, 'GET', `/v1/mandates/debits/${school.vikram.debit}`);
    assert.equal(r.status, 403, r.text);
    assertNothingForeign('another family’s debit', r);
  },
  'GET /v1/workflows/settlement': async (as) => {
    const r = await call(as, 'GET', '/v1/workflows/settlement');
    assert.equal(r.status, 403, r.text);
  },
  'GET /v1/settings/gst': async (as) => {
    const r = await call(as, 'GET', '/v1/settings/gst');
    assert.equal(r.status, 403, r.text);
  },
  // The school's tax-invoice numbering (S2-API-22): unscoped, so refused.
  'GET /v1/settings/invoice-series': async (as) => {
    const r = await call(as, 'GET', '/v1/settings/invoice-series');
    assert.equal(r.status, 403, r.text);
  },
  // The platform's commission invoices to the school (S2-PAY-15): the school's
  // own tax documents, not a family's. Unscoped, so refused - the list and one
  // by id, whether the id names anything or not.
  'GET /v1/finance/commission-invoices': async (as) => {
    const r = await call(as, 'GET', '/v1/finance/commission-invoices');
    assert.equal(r.status, 403, r.text);
    assertNothingForeign('the school’s commission invoices', r);
  },
  'GET /v1/finance/commission-invoices/{id}': async (as) => {
    const r = await call(as, 'GET', `/v1/finance/commission-invoices/${randomUUID()}`);
    assert.equal(r.status, 403, r.text);
    assertNothingForeign('one commission invoice', r);
  },
  'POST /v1/finance/invoices/{invoiceId}/payments': async (as) => {
    const r = await call(as, 'POST', `/v1/finance/invoices/${school.vikram.invoice}/payments`);
    assert.equal(r.status, 403, r.text);
    assertNothingForeign('paying another family’s bill', r);
  },
  'POST /v1/learning/purchases': async (as) => {
    const r = await call(as, 'POST', '/v1/learning/purchases', {
      courseId: randomUUID(),
      studentId: school.students.vikram,
    });
    assert.equal(r.status, 403, r.text);
    assertNothingForeign('buying for another family’s child', r);
  },
};

/**
 * Routes that read money but are guarded by another module, widening inside
 * the service for "finance" - so the route table cannot find them by module.
 * Named here, each with what a parent must and must not see.
 */
const IN_SERVICE = {
  'GET /v1/learning/purchases/{id}': async (as) => {
    const r = await call(as, 'GET', `/v1/learning/purchases/${school.vikram.courseOrder}`);
    refused('another family’s purchase', r);
    assertNothingForeign('another family’s purchase', r);
  },
  'GET /v1/learning/sales': async (as) => {
    const r = await call(as, 'GET', '/v1/learning/sales');
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(r.body.items, [], 'a parent is nobody’s finance office');
    assertNothingForeign('the course sales', r);
  },
  'GET /v1/approvals': async (as) => {
    const r = await call(as, 'GET', '/v1/approvals');
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(
      r.body.filter((a) => a.module === 'invoicing_payments'),
      [],
      'no fee waiver in a parent’s queue',
    );
    assertNothingForeign('the approval queue', r);
  },
  'GET /v1/approvals/{id}': async (as) => {
    const r = await call(as, 'GET', `/v1/approvals/${school.vikram.waiver}`);
    refused('a fee waiver for another family', r);
    assertNothingForeign('a fee waiver for another family', r);
  },
  'GET /v1/dash/summary': async (as) => {
    const r = await call(as, 'GET', '/v1/dash/summary');
    assert.equal(r.status, 200, r.text);
    assertNothingForeign('the dashboard', r);
  },
  // Marketplace orders (S4-MKT-01) are guarded by school_store, which also
  // carries the catalogue (a price list), and narrowed in StoreService to the
  // buyer unless a grant with no scope carries the cell.
  'GET /v1/store/orders': async (as) => {
    const r = await call(as, 'GET', '/v1/store/orders');
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(r.body, [], 'Asha’s family has bought nothing');
    assertNothingForeign('the store orders', r);
  },
  'GET /v1/store/orders/{id}': async (as) => {
    for (const id of [school.vikram.storeOrder, randomUUID()]) {
      const r = await call(as, 'GET', `/v1/store/orders/${id}`);
      assert.equal(r.status, 404, r.text);
      assertNothingForeign(`a store order ${id}`, r);
    }
  },
  // The vendor portal's money (S4-MKT-02) is the platform's, behind the
  // vendor_portal and marketplace_vendors cells there: a parent - any school
  // user - is refused at the guard, whatever they hold at their school, and
  // moves nothing. The order a vendor would accept is Vikram's.
  'GET /v1/vendor/payouts': async (as) => {
    const r = await call(as, 'GET', '/v1/vendor/payouts');
    assert.equal(r.status, 403, r.text);
    assertNothingForeign('a vendor’s payouts', r);
  },
  'POST /v1/vendor/orders/{id}/status': async (as) => {
    const r = await call(as, 'POST', `/v1/vendor/orders/${school.vikram.storeOrder}/status`, { to: 'accepted' });
    assert.equal(r.status, 403, r.text);
    assertNothingForeign('accepting a store order', r);
    const { rows } = await owner.query('SELECT status FROM store_order WHERE id = $1', [school.vikram.storeOrder]);
    assert.notEqual(rows[0].status, 'accepted');
  },
  'POST /v1/vendor/bank-change': async (as) => {
    const r = await call(as, 'POST', '/v1/vendor/bank-change', {
      bankAccountHolder: 'Asha’s mother',
      bankIfsc: 'SBIN0001234',
      bankAccountNumber: '123456789012',
    });
    assert.equal(r.status, 403, r.text);
    assertNothingForeign('a vendor bank change', r);
  },
  'GET /v1/platform/vendor-bank-changes': async (as) => {
    const r = await call(as, 'GET', '/v1/platform/vendor-bank-changes');
    assert.equal(r.status, 403, r.text);
    assertNothingForeign('the vendors’ bank changes', r);
  },
};

// ================================================================ the walk

test('the walk reads the real route table and the shipped parent preset', async () => {
  assert.ok(routes.length > 100, `only ${routes.length} routes found`);
  const money = routes.filter((r) => moneyModules.has(r.requirement?.module));
  assert.ok(money.length >= 30, `only ${money.length} money routes found`);
  const held = await parentHolds();
  assert.equal(held.invoicing_payments, 'R');
  assert.equal(held.fee_payments, 'W');
  assert.equal(held.course_purchases, 'W');
  assert.equal(held.fee_structure, undefined);
  assert.equal(held.staff_hr_payroll, undefined);
  // Donations (S4-API-10) are the school's money: the parent preset holds nothing on them.
  assert.equal(held.donations, undefined);
});

async function parentHolds() {
  const { rows } = await owner.query(
    'SELECT module, level FROM role_permission WHERE role_id = $1',
    [school.roles.parent],
  );
  return Object.fromEntries(rows.map((r) => [r.module, r.level]));
}

test('every money route a parent holds the level for has a probe here', async () => {
  const held = await parentHolds();
  const reachable = routes.filter((r) => {
    const req = r.requirement;
    return req && moneyModules.has(req.module) && RANK[held[req.module]] >= RANK[req.level];
  });
  const missing = reachable.map((r) => r.key).filter((key) => !PROBES[key]);
  assert.deepEqual(
    missing,
    [],
    'A parent holds the level these need, and nothing here asks what they show a parent. ' +
      'Write a probe in PROBES - and make the route check its row, narrow its list, or ' +
      'declare `unscoped: true`.',
  );
  // And no probe for a route that is gone or that a parent no longer holds.
  const keys = new Set(reachable.map((r) => r.key));
  assert.deepEqual(
    Object.keys(PROBES).filter((key) => !keys.has(key)),
    [],
    'Remove these from PROBES - a parent cannot reach them any more.',
  );
});

test('a parent sees nothing of another family’s money, nor the school’s, on any money route', async () => {
  for (const [key, probe] of [...Object.entries(PROBES), ...Object.entries(IN_SERVICE)]) {
    try {
      await probe('ashaMum');
    } catch (error) {
      error.message = `${key}: ${error.message}`;
      throw error;
    }
  }
});

test('every money route a parent does not hold the level for refuses them, and writes nothing', async () => {
  const held = await parentHolds();
  const before = await written();
  const others = routes.filter((r) => {
    const req = r.requirement;
    return req && moneyModules.has(req.module) && !(RANK[held[req.module]] >= RANK[req.level]);
  });
  assert.ok(others.length >= 15, `only ${others.length} routes above a parent's level`);
  for (const route of others) {
    const path = `/${route.segments
      .map((s) => (s.startsWith(':') ? school.vikram.invoice : s))
      .join('/')}`;
    const r = await call('ashaMum', route.verb, path, route.verb === 'GET' ? undefined : {});
    assert.equal(r.status, 403, `${route.key}: ${r.status} ${r.text.slice(0, 200)}`);
    assertNothingForeign(route.key, r);
  }
  assert.deepEqual(await written(), before);
});

async function written() {
  const { rows } = await owner.query(
    `SELECT (SELECT count(*)::int FROM payment) AS payments,
            (SELECT count(*)::int FROM mandate_debit) AS debits,
            (SELECT count(*)::int FROM audit_event) AS audited`,
  );
  return rows[0];
}

// ======================================================= rows, not roles

test('every money route checks a row, narrows its list, or needs a grant with no scope', () => {
  /*
   * The static half. A route on a money module that does none of these
   * answers about the whole school to whoever holds the cell, and the cell
   * is held by grants narrowed to particular children. Lists narrowed in
   * their service are named, with where.
   */
  const NARROWED_IN_SERVICE = new Map([
    ['GET /v1/finance/collection', 'FinanceService.collection: studentFilter'],
    ['GET /v1/finance/outstanding', 'FinanceService.outstanding: studentFilter'],
    ['GET /v1/finance/fee-risk', 'FeeRiskService.list: studentFilter through invoicing_payments W'],
    ['POST /v1/finance/fee-risk/run', 'FeeRiskService.run: studentFilter through invoicing_payments W'],
    [
      'GET /v1/learning/purchases/{id}/document',
      'InvoiceDocumentsService.coursePurchase: buyer_user_id, unless invoicing_payments R with no scope',
    ],
  ]);
  const open = routes
    .filter((r) => moneyModules.has(r.requirement?.module))
    .filter((r) => !r.requirement.row && !r.requirement.unscoped && !NARROWED_IN_SERVICE.has(r.key))
    // A price list and the payroll are not a family's, and the parent holds
    // neither module; their reach is S2-API-15's and S2-API-11's.
    .filter((r) => !['fee_structure', 'staff_hr_payroll'].includes(r.requirement.module))
    .map((r) => r.key);
  assert.deepEqual(open, []);

  const stale = [...NARROWED_IN_SERVICE.keys()].filter((key) => {
    const route = routes.find((r) => r.key === key);
    return !route || route.requirement?.row || route.requirement?.unscoped;
  });
  assert.deepEqual(stale, [], 'Remove these from NARROWED_IN_SERVICE - the route says so itself.');
});

test('the cell is a row: a school that narrows its own role loses the school’s money, with no code change', async () => {
  /*
   * A school gives its class teachers R on invoicing_payments - authored, not
   * shipped - and the grant is narrowed to their own sections. They read
   * their own section's payments and nothing school-wide.
   */
  await owner.query(
    `INSERT INTO role_permission (tenant_id, role_id, module, level)
     VALUES ($1, $2, 'invoicing_payments', 'R')`,
    [school.tenantId, school.roles.class_teacher],
  );
  try {
    for (const path of [
      '/v1/settlements',
      '/v1/settlements/account',
      `/v1/settlements/${school.settlement}`,
      '/v1/finance/settlements',
      '/v1/settings/gst',
      `/v1/payments/${school.vikram.payment}`,
    ]) {
      const r = await call('teacherA', 'GET', path);
      assert.equal(r.status, 403, `${path}: ${r.text}`);
    }
    const own = await call('teacherA', 'GET', `/v1/payments/${school.asha.payment}`);
    assert.equal(own.status, 200, 'a payment in their own section');
    const sales = await call('teacherA', 'GET', '/v1/learning/sales');
    assert.deepEqual(sales.body.items, []);
    const queue = await call('teacherA', 'GET', '/v1/approvals');
    assert.deepEqual(queue.body.filter((a) => a.module === 'invoicing_payments'), []);
  } finally {
    await owner.query(
      `DELETE FROM role_permission WHERE role_id = $1 AND module = 'invoicing_payments'`,
      [school.roles.class_teacher],
    );
  }
});

test('donations are the school’s money: a parent role a school hands donations R still reaches none of it', async () => {
  /*
   * S4-API-10. Every donations route needs a grant with no scope, and a
   * guardian's grant is narrowed to their own children - so a school that
   * gives its parent role the cell, by mistake or on purpose, shows no donor,
   * no PAN and no amount to any parent, and lets none of them record one.
   */
  await owner.query(
    `INSERT INTO role_permission (tenant_id, role_id, module, level) VALUES ($1, $2, 'donations', 'W')`,
    [school.tenantId, school.roles.parent],
  );
  const before = await written();
  try {
    for (const [verb, path, body] of [
      ['GET', '/v1/donations'],
      ['GET', '/v1/donations/overview'],
      ['GET', '/v1/donations/campaigns'],
      ['GET', '/v1/donations/registration'],
      ['GET', `/v1/donations/${randomUUID()}`],
      ['GET', `/v1/donations/${randomUUID()}/receipt`],
      ['GET', '/v1/donations/form-10bd?financialYear=2026-27'],
      ['GET', '/v1/donations/form-10bd/csv?financialYear=2026-27'],
      ['POST', '/v1/donations', { branchId: school.branchId, donorName: 'X', amountPaise: 100000, mode: 'cash', idempotencyKey: 'parent-try-1' }],
      ['POST', '/v1/donations/checkout', { branchId: school.branchId, donorName: 'X', amountPaise: 100000, idempotencyKey: 'parent-try-2' }],
      ['POST', '/v1/donations/campaigns', { branchId: school.branchId, name: 'X', startsOn: '2026-10-01' }],
    ]) {
      const r = await call('ashaMum', verb, path, body);
      assert.equal(r.status, 403, `${verb} ${path}: ${r.text}`);
      assertNothingForeign(`${verb} ${path}`, r);
    }
    assert.deepEqual(await written(), before);
  } finally {
    await owner.query(`DELETE FROM role_permission WHERE role_id = $1 AND module = 'donations'`, [school.roles.parent]);
  }
});

// ===================================================== the office still works

test('the office still reads the school’s money: accounts at its campus, the principal across it', async () => {
  for (const who of ['accounts', 'principal']) {
    const account = await call(who, 'GET', '/v1/settlements/account');
    assert.equal(account.status, 200, `${who}: ${account.text}`);
    assert.equal(account.body.providerAccountRef, school.linkedAccount);

    const payouts = await call(who, 'GET', '/v1/settlements');
    assert.equal(payouts.status, 200, `${who}: ${payouts.text}`);
    assert.deepEqual(payouts.body.map((s) => s.id), [school.settlement]);

    const payout = await call(who, 'GET', `/v1/settlements/${school.settlement}`);
    assert.equal(payout.status, 200, `${who}: ${payout.text}`);

    const escrow = await call(who, 'GET', '/v1/finance/settlements');
    assert.equal(escrow.status, 200, `${who}: ${escrow.text}`);

    assert.equal((await call(who, 'GET', '/v1/settings/gst')).status, 200, who);

    // The platform's commission invoices to the school (S2-PAY-15): none yet,
    // but the office is let in to read them.
    const commission = await call(who, 'GET', '/v1/finance/commission-invoices');
    assert.equal(commission.status, 200, `${who}: ${commission.text}`);
    assert.deepEqual(commission.body, []);

    // Donations to the school (S4-API-10): accounts holds W and the principal
    // A as presets, through grants with no scope. None recorded yet.
    for (const path of ['/v1/donations', '/v1/donations/overview', '/v1/donations/campaigns']) {
      const r = await call(who, 'GET', path);
      assert.equal(r.status, 200, `${who} ${path}: ${r.text}`);
    }

    // Every kind of payment, by id: a bill's, a mandate's and a course's.
    for (const id of [
      school.asha.payment,
      school.vikram.payment,
      school.vikram.mandatePayment,
      school.vikram.coursePayment,
    ]) {
      const r = await call(who, 'GET', `/v1/payments/${id}`);
      assert.equal(r.status, 200, `${who} reading ${id}: ${r.text}`);
    }

    // The principal reads every course sale. The accounts preset holds only
    // course_purchases R (S3-API-49), so it opens invoices and not the LMS.
    if (who === 'principal') {
      const purchase = await call(who, 'GET', `/v1/learning/purchases/${school.vikram.courseOrder}`);
      assert.equal(purchase.status, 200, `${who}: ${purchase.text}`);
      const sales = await call(who, 'GET', '/v1/learning/sales');
      assert.equal(sales.status, 200);
      assert.deepEqual(
        sales.body.items.map((s) => s.id).sort(),
        [school.vikram.courseOrder, school.asha.courseOrder].sort(),
      );
    }

    const queue = await call(who, 'GET', '/v1/approvals');
    assert.ok(
      queue.body.some((a) => a.id === school.vikram.waiver),
      `${who} sees the waiver in the queue`,
    );
    assert.equal((await call(who, 'GET', `/v1/approvals/${school.vikram.waiver}`)).status, 200);
  }
});

test('a family still reads their own: Vikram’s father his son’s payments and purchase', async () => {
  for (const id of [
    school.vikram.payment,
    school.vikram.mandatePayment,
    school.vikram.coursePayment,
  ]) {
    const r = await call('vikramDad', 'GET', `/v1/payments/${id}`);
    assert.equal(r.status, 200, `${id}: ${r.text}`);
  }
  const purchase = await call('vikramDad', 'GET', `/v1/learning/purchases/${school.vikram.courseOrder}`);
  assert.equal(purchase.status, 200, purchase.text);
  const uniform = await call('vikramDad', 'GET', `/v1/store/orders/${school.vikram.storeOrder}`);
  assert.equal(uniform.status, 200, uniform.text);
  assert.equal(uniform.body.totalPaise, 453705);
  // And not Asha's.
  assert.equal((await call('vikramDad', 'GET', `/v1/payments/${school.asha.payment}`)).status, 403);
});

// ============================================ a teacher who is also a parent

/*
 * S3-API-43. Reach follows the grant that allowed the call, not the union of
 * everything somebody holds. Kavya teaches at the campus - a class teacher's
 * grant with no scope on it, so the whole campus, and no cell on payments -
 * and is Meera's mother, through the parent grant, narrowed to own_children,
 * that carries R on invoicing_payments. Read as one pool, the staff grant's
 * campus answered for the parent grant's permission and every family's
 * payment at the campus was hers.
 */
let kavya;

async function teacherParent() {
  if (kavya) return kavya;
  const { tenantId, branchId, roles } = school;
  const { AuthService, TokensService } = await import('../dist/auth/index.js');
  const { DatabaseService } = await import('../dist/database/index.js');
  const auth = new AuthService(new DatabaseService(), new TokensService(), {
    send: () => Promise.resolve(),
  });
  const { rows: u } = await owner.query(
    `INSERT INTO app_user (tenant_id, full_name, email, status)
     VALUES ($1, 'Kavya Iyer', 'kavya@parentmoney.example', 'active') RETURNING id`,
    [tenantId],
  );
  const userId = u[0].id;
  await auth.setPassword(tenantId, userId, PASSWORD);

  const { rows: s } = await owner.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name)
     VALUES ($1, $2, 'ADM-0009', 'Meera Iyer') RETURNING id`,
    [tenantId, branchId],
  );
  const meera = s[0].id;
  await owner.query(
    `INSERT INTO student_guardian (tenant_id, student_id, user_id, relationship)
     VALUES ($1, $2, $3, 'Mother')`,
    [tenantId, meera, userId],
  );

  const grants = {};
  for (const [name, role, scope] of [
    ['staff', roles.class_teacher, null],
    ['parent', roles.parent, { own_children: true }],
  ]) {
    const { rows } = await owner.query(
      `INSERT INTO role_grant (tenant_id, user_id, role_id, branch_id, scope)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [tenantId, userId, role, branchId, scope],
    );
    grants[name] = rows[0].id;
  }

  const { rows: head } = await owner.query(
    "SELECT id FROM fee_head WHERE tenant_id = $1 AND key = 'tuition'",
    [tenantId],
  );
  const { rows: inv } = await owner.query(
    `INSERT INTO invoice
       (tenant_id, branch_id, student_id, number, academic_year, instalment_no, due_on, status)
     VALUES ($1, $2, $3, 'PM-MEERA-1', $4, 1, current_date + 7, 'issued') RETURNING id`,
    [tenantId, branchId, meera, YEAR],
  );
  await owner.query(
    `INSERT INTO invoice_line (tenant_id, invoice_id, fee_head_id, description, amount_paise)
     VALUES ($1, $2, $3, 'Tuition', 333300)`,
    [tenantId, inv[0].id, head[0].id],
  );
  const { rows: pay } = await owner.query(
    `INSERT INTO payment
       (tenant_id, branch_id, invoice_id, amount_paise, method, status, paid_at,
        idempotency_key, receipt_no)
     VALUES ($1, $2, $3, 44400, 'cash', 'succeeded', now(), $4, $4) RETURNING id`,
    [tenantId, branchId, inv[0].id, `seed:${randomUUID()}`],
  );

  token.kavya = await signIn('parentmoney', 'kavya@parentmoney.example');
  kavya = { userId, meera, invoice: inv[0].id, payment: pay[0].id, grants };
  return kavya;
}

/** One payment at another school, which nothing here may reach. */
async function otherSchoolPayment() {
  const { rows: t } = await owner.query(
    "INSERT INTO tenant (slug, name) VALUES ('othermoney', 'Other') RETURNING id",
  );
  const tenantId = t[0].id;
  const { rows: b } = await owner.query(
    "INSERT INTO branch (tenant_id, code, name) VALUES ($1, 'MAIN', 'Main') RETURNING id",
    [tenantId],
  );
  const { rows: s } = await owner.query(
    `INSERT INTO student (tenant_id, branch_id, admission_no, full_name)
     VALUES ($1, $2, 'ADM-0001', 'Other Child') RETURNING id`,
    [tenantId, b[0].id],
  );
  const { rows: i } = await owner.query(
    `INSERT INTO invoice
       (tenant_id, branch_id, student_id, number, academic_year, instalment_no, due_on, status)
     VALUES ($1, $2, $3, 'OM-1', $4, 1, current_date + 7, 'issued') RETURNING id`,
    [tenantId, b[0].id, s[0].id, YEAR],
  );
  const { rows: p } = await owner.query(
    `INSERT INTO payment
       (tenant_id, branch_id, invoice_id, amount_paise, method, status, paid_at,
        idempotency_key, receipt_no)
     VALUES ($1, $2, $3, 5000, 'cash', 'succeeded', now(), 'om-seed', 'om-seed') RETURNING id`,
    [tenantId, b[0].id, i[0].id],
  );
  return { student: s[0].id, invoice: i[0].id, payment: p[0].id };
}

test('a teacher who is also a parent reads only their own child’s payments through the parent path', async () => {
  const k = await teacherParent();

  const own = await call('kavya', 'GET', `/v1/payments/${k.payment}`);
  assert.equal(own.status, 200, own.text);
  assert.equal(own.body.amountPaise, 44400);

  // Every other family's at the same campus: a bill's, a mandate's, a course's.
  for (const id of [
    school.asha.payment,
    school.vikram.payment,
    school.vikram.mandatePayment,
    school.vikram.coursePayment,
  ]) {
    const r = await call('kavya', 'GET', `/v1/payments/${id}`);
    assert.equal(r.status, 403, `${id}: ${r.text}`);
    assert.equal(r.body.message, 'Not permitted for this student.');
    assertNothingForeign(`a teacher-parent reading ${id}`, r);
  }

  // The lists are narrowed through the same grant: her child's bill, not the campus's.
  const collection = await call('kavya', 'GET', `/v1/finance/collection?academicYear=${YEAR}`);
  assert.equal(collection.status, 200, collection.text);
  assert.equal(collection.body.billed.paise, 333300, 'Meera’s bill and nobody else’s');
  assert.equal(collection.body.collected.paise, 44400);

  const outstanding = await call('kavya', 'GET', `/v1/finance/outstanding?academicYear=${YEAR}`);
  assert.equal(outstanding.status, 200, outstanding.text);
  assert.deepEqual(
    outstanding.body.items.map((i) => i.studentId),
    [k.meera],
  );
  assertNothingForeign('a teacher-parent’s outstanding list', outstanding);

  for (const kind of ['invoices', 'receipts', 'payments-in-progress']) {
    const other = await call(
      'kavya',
      'GET',
      `/v1/finance/${kind}?studentId=${school.students.vikram}`,
    );
    assert.equal(other.status, 403, `${kind}: ${other.text}`);
    assertNothingForeign(`another child’s ${kind}`, other);
    const mine = await call('kavya', 'GET', `/v1/finance/${kind}?studentId=${k.meera}`);
    assert.equal(mine.status, 200, `${kind}: ${mine.text}`);
  }

  const mandates = await call('kavya', 'GET', '/v1/mandates');
  assert.equal(mandates.status, 200, mandates.text);
  assert.deepEqual(mandates.body, [], 'Vikram’s mandate is not hers');
  const named = await call('kavya', 'GET', `/v1/mandates?studentId=${school.students.vikram}`);
  assert.equal(named.status, 403, named.text);
  const debits = await call('kavya', 'GET', '/v1/mandates/debits');
  assert.equal(debits.status, 200, debits.text);
  assert.deepEqual(debits.body, []);
  const debit = await call('kavya', 'GET', `/v1/mandates/debits/${school.vikram.debit}`);
  assert.equal(debit.status, 403, debit.text);

  // The dashboard's fees are her child's payment today, not the campus's.
  const dash = await call('kavya', 'GET', '/v1/dash/summary');
  assert.equal(dash.status, 200, dash.text);
  const fees = dash.body.kpis.find((kpi) => kpi.key === 'fees_collected');
  assert.ok(fees, dash.text);
  assert.match(fees.value, /444/, `only Meera’s ₹444: ${fees.value}`);
  assertNothingForeign('a teacher-parent’s dashboard fees', { ...dash, text: JSON.stringify(fees) });

  // And paying: her own child's bill, never another family's.
  const pay = await call('kavya', 'POST', `/v1/finance/invoices/${school.vikram.invoice}/payments`);
  assert.equal(pay.status, 403, pay.text);

  // The school's own money needs a grant with no scope that carries the cell.
  // Her staff grant has no scope but carries no cell on payments; her parent
  // grant carries it, narrowed - so neither answers, and the union must not.
  for (const path of [
    '/v1/finance/commission-invoices',
    `/v1/finance/commission-invoices/${randomUUID()}`,
    '/v1/settlements',
    '/v1/settlements/account',
    '/v1/finance/settlements',
    '/v1/donations',
    '/v1/donations/overview',
    '/v1/donations/form-10bd?financialYear=2026-27',
  ]) {
    const r = await call('kavya', 'GET', path);
    assert.equal(r.status, 403, `${path}: ${r.text}`);
    assertNothingForeign(`a teacher-parent reading ${path}`, r);
  }
});

test('the teacher-parent’s staff grant still gives what it carries, through the staff path', async () => {
  const k = await teacherParent();
  // The class teacher's grant, with no scope, reads the campus's student
  // records - Vikram's included. Only the money went through the wrong grant.
  const vikram = await call('kavya', 'GET', `/v1/students/${school.students.vikram}`);
  assert.equal(vikram.status, 200, vikram.text);

  /*
   * And when the school gives the staff role a cell on payments, the staff
   * grant carries it at its own scope - the campus. Rows, not roles: nothing
   * names class_teacher in the code that decides this.
   */
  await owner.query(
    `INSERT INTO role_permission (tenant_id, role_id, module, level)
     VALUES ($1, $2, 'invoicing_payments', 'R')`,
    [school.tenantId, school.roles.class_teacher],
  );
  try {
    for (const id of [k.payment, school.vikram.payment, school.vikram.coursePayment]) {
      const r = await call('kavya', 'GET', `/v1/payments/${id}`);
      assert.equal(r.status, 200, `${id}: ${r.text}`);
    }
  } finally {
    await owner.query(
      `DELETE FROM role_permission WHERE role_id = $1 AND module = 'invoicing_payments'`,
      [school.roles.class_teacher],
    );
  }
  // Taken away again, back to her own child's.
  assert.equal((await call('kavya', 'GET', `/v1/payments/${school.vikram.payment}`)).status, 403);
});

test('a teacher-parent reaches nothing at another school, and the failures say nothing', async () => {
  await teacherParent();
  const other = await otherSchoolPayment();
  const r = await call('kavya', 'GET', `/v1/payments/${other.payment}`);
  assert.equal(r.status, 403, r.text);
  assert.equal(r.body.message, 'Not permitted for this student.');
  assert.ok(!r.text.includes(other.payment));

  const bills = await call('kavya', 'GET', `/v1/finance/invoices?studentId=${other.student}`);
  assert.equal(bills.status, 403, bills.text);

  // An id that names no payment gets the same answer as another family's,
  // and one that is not an id at all is a malformed request.
  const none = await call('kavya', 'GET', `/v1/payments/${randomUUID()}`);
  assert.equal(none.status, 403, none.text);
  assert.equal(none.body.message, 'Not permitted for this student.');
  const malformed = await call('kavya', 'GET', '/v1/payments/not-a-uuid');
  assert.equal(malformed.status, 400, malformed.text);
});

test('when the parent grant lapses, the staff grant does not stand in for it', async () => {
  const k = await teacherParent();
  await owner.query(
    `UPDATE role_grant SET valid_from = now() - interval '2 days', valid_until = now() - interval '1 day'
      WHERE id = $1`,
    [k.grants.parent],
  );
  try {
    // Her own child's payment too: no live grant carries the cell.
    for (const id of [k.payment, school.vikram.payment]) {
      const r = await call('kavya', 'GET', `/v1/payments/${id}`);
      assert.equal(r.status, 403, `${id}: ${r.text}`);
    }
    const collection = await call('kavya', 'GET', `/v1/finance/collection?academicYear=${YEAR}`);
    assert.equal(collection.status, 403, collection.text);
  } finally {
    await owner.query('UPDATE role_grant SET valid_until = NULL WHERE id = $1', [k.grants.parent]);
  }
  assert.equal((await call('kavya', 'GET', `/v1/payments/${k.payment}`)).status, 200);
});

test('a guardian whose grant that carries the cell is not narrowed to own_children does not reach their child by being one', async () => {
  /*
   * Reach through the grant that carries the cell includes the family only
   * where that grant says own_children. A grant narrowed to named classes,
   * carrying R on payments, reaches those classes - and not the caller's own
   * child elsewhere just because student_guardian says they are a parent.
   */
  const k = await teacherParent();
  await owner.query('UPDATE role_grant SET scope = $2 WHERE id = $1', [
    k.grants.parent,
    { class_ids: [randomUUID()] },
  ]);
  try {
    const r = await call('kavya', 'GET', `/v1/payments/${k.payment}`);
    assert.equal(r.status, 403, r.text);
  } finally {
    await owner.query('UPDATE role_grant SET scope = $2 WHERE id = $1', [
      k.grants.parent,
      { own_children: true },
    ]);
  }
  assert.equal((await call('kavya', 'GET', `/v1/payments/${k.payment}`)).status, 200);
});
