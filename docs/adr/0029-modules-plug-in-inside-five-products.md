# 29. Fourteen plug-in modules inside five products

Date: 2026-11-01 · Status: accepted · Owner decision · Builds on ADR-0026

## Context

ADR-0026 sells five products: ERP, LMS, Transport, Marketplace and Careers.
The owner, 2026-11-01:

> "I just need the 5 products, not 13 sellable products, but the 13 modules
> should be able to plug and play ... some schools do not need some of the
> modules. For example, hostel ... So we should be able to give those
> particular modules to the school, and we should be able to bring the cost
> down. And we should be able to make the application work faster."

The thirteen the owner named: administrative, academics, library, transport,
learning, events, sports, communication, accounts, examinations, careers,
store, inventory. Hostel was named as the example of what a school may not
have.

What exists today: `tenant.modules_enabled` ANDed with the plan's modules
gates every API route (`app_tenant_has_module`), and the console's rail and
the apps' tabs and home cards follow it (S4-MOB-13). What does not: a way to
switch a school's modules other than a migration; prices that follow the
switch; code that is not loaded for a module a school does not hold; chat
that does not hang off the LMS cell; and Sports and Inventory at all.

## Decision

**1. Five products are what we sell. Plug-in modules are what a school
holds.** A product is a named set of plug-in modules (S4-API-37); a school
holds one or more products and, inside them, any of their optional modules.

**2. Fourteen plug-in modules: the owner's thirteen, and Hostel.** Each is a
named group of permission module keys (the cells on `role_grant`), owned by
one product. Every permission key belongs to exactly one plug-in module, and
a test fails when a new key is not assigned (as ADR-0026 does for products).

| Plug-in module | Product | Core or optional | Permission keys (today, or to come) |
|---|---|---|---|
| Administrative | ERP | **core** | student_records, staff_hr_payroll (staff side), approvals, roles_audit, consent, support, alumni, donations |
| Academics | ERP | core | attendance, homework_submissions, ai_student_insights, appraisal, timetable (student_records today) |
| Examinations | ERP | optional | exams_grading |
| Accounts | ERP | optional | fee_structure, invoicing_payments, fee_payments, group_finance |
| Library | ERP | optional | library |
| Inventory | ERP | optional | inventory (new; non-book assets move here from library) |
| Hostel | ERP | optional | hostel, facilities |
| Events | ERP | optional | events |
| Sports | ERP | optional | sports (new) |
| Communication | all products | **core** | communication (new; chat, notices and push, split from smart_lms) |
| Learning | LMS | core of LMS | smart_lms, learning_progress, course_purchases |
| Transport | Transport | core of Transport | transport |
| Store | Marketplace | core of Marketplace | school_store, vendor keys |
| Careers | Careers | core of Careers | careers (new) |

The Administrative roster (students, guardians, staff) is under every
product: a Transport-only school still needs its pupils (ADR-0026's roster
import). Communication is under every product: a Transport-only parent is
messaged about the bus.

**3. A module has dependencies, and they are enforced.** Store needs
Accounts when the school collects through us; Hostel fees need Accounts;
Examinations' report cards need Academics. Switching a module off that
another one needs is refused with the reason, never silently allowed.

**4. Switching is an audited change from a date.** The operator switches a
school's optional modules on or off from a date (S4-API-42, S4-PLT-09), as
plans change today. A school admin sees its modules and can ask for one; it
lands in the operator's queue. No data is deleted when a module is switched
off - it is hidden and gated, and comes back when switched on, within the
retention rules each module already has.

**5. The price follows the modules.** A product has a per-student base price
for its core modules; every optional module has its own per-student add-on
price; switching one off takes it off the next invoice (S4-PAY-05). The
exact prices are the owner's (DEC-10).

**6. Not held means not loaded.** The console splits its code by module and
loads a module's screens only for a school that holds it (S4-WEB-34);
background jobs, reminders, sync feeds and the dashboard skip modules a
school does not hold (S4-API-44); the apps already draw no tab and no card
for one (S4-MOB-13). A school without a hostel downloads no hostel code and
runs no hostel query.

## Rejected

- **Thirteen products.** The owner sells five. Thirteen price lines would be
  thirteen things to explain to a principal.
- **Separate deployments per module.** One codebase, one API, one database;
  the gate and code splitting give the speed without running fourteen
  services.
- **Deleting a module's data when it is switched off.** A school that drops
  Hostel for a term and takes it back would lose its rooms. Hidden and gated
  is enough; retention rules still apply.

## Consequences

- Chat moves from the smart_lms cell to a new communication cell (S4-API-43),
  granted wherever smart_lms was, so nothing a person can do today is lost.
- Sports and Inventory are new modules to build (S4-API-45, S4-WEB-35,
  S4-API-46, S4-WEB-36). Careers stays where META-79 put it, last.
- S4-API-37 (products) and S4-PLT-07 (selling products) are re-noted: a
  product is a bundle of plug-in modules, sold with its optional modules.
