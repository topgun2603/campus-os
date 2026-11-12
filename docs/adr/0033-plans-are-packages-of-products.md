# 33. A plan is a package of products

Date: 2026-11-12 · Status: accepted · Owner decision · Settles DEC-10 · Builds on
[ADR-0026](0026-five-products-sold-alone-or-bundled.md) and
[ADR-0029](0029-modules-plug-in-inside-five-products.md)

## Context

ADR-0026 said "a plan becomes a bundle of products", and then plans were never
changed. Two systems ran side by side:

- **Plans** (S4-PLT-01): a name, a list of ~30 permission module keys, a price
  (one price a month, or per student per year) and message allowances. One plan
  per school. **Billing invoices from the plan** (S4-PLT-21).
- **Products** (S4-PLT-07, S4-API-37): five products, each with a per-student
  list price, held by a school from a date; optional plug-in modules switched
  per school (ADR-0029).

The module gate (`app_tenant_plan_modules`, migration 0236) reads the products
when a school holds any and falls back to the plan's module list when it holds
none. So a school could be open on products while billed on a plan whose
modules said something else, and the Schools screen added both figures to its
MRR.

The owner, 2026-11-12, starting a school from scratch: "why the products
section is there even the plans sections also there?" — then, of three options
(products only, plans as packages, plans only): "can we make plans as
packages."

## Decision

1. **A plan is a package: a named set of products, and of the optional
   plug-in modules inside them that it includes.** "Basic" can be the ERP
   without Hostel and Sports; "Complete" every product and every module. The
   plan's own module list is no longer chosen by hand; it is derived.
2. **The package's own price is what a school pays**, as the plan's price is
   today: one price a month or per student per year, entered by the operator.
   Billing does not change. The products' per-student list prices stay as
   reference figures (and for the quote builder); they are not added to a
   package's price.
3. **Every school is on a package.** Opening a school asks for one. Billing
   only ever invoiced schools on a plan; a school holding loose products and no
   plan would never be billed, so that state is not offered.
4. **Products decide access, alone.** Assigning a package to a school from a
   date writes the school's product holdings and module switches to match the
   package from the same date, in the same transaction, audited, with the
   existing acknowledgement when it closes a module that holds data. The gate's
   fall-back to a plan's module list goes.
5. **The MRR counts a school once**, at its package's price.

## Rejected

- **Products only, plans retired.** Matches ADR-0026's letter, but loses the
  flat-price and per-student-year terms and the message allowances that
  billing already reads, and makes every sale a sum of list prices.
- **Price as the sum of products less a discount.** Moves billing onto product
  prices: a change to money for no gain the owner asked for.
- **Plans only, products retired.** Reverses ADR-0026 and ADR-0029: no
  Transport-only or LMS-only school.

## Consequences

- S4-API-61: the API and data — plan products and included modules, assignment
  writes holdings, the gate reads products only, existing plans and schools
  converted, MRR once.
- S4-PLT-60: the plan form chooses products and optional modules, not keys.
- S4-PLT-61: opening a school picks a package; school cards show it and its
  products.
- DEC-10 is settled: prices are the operator's, on each package.

## Amended 2026-11-12: editing a package that schools are on

S4-API-61 refused a change to a package's products or optional modules while
any school was on it or scheduled to be (409 `plan_in_use`), leaving "make a
new package and move the schools" as the only way. The owner needs to add a
module to a package schools are on ("If I want to include a feature for
starter plan now its not allowing"), so the refusal goes (S4-API-62).

Editing a package now re-applies it to its schools in the same transaction as
the edit, audited: from now for every school whose plan in force is the
package, and from its moment for a school scheduled onto it. Only the products
and optional modules the edit changed are written, so a school's own extras
are left alone; a school on the package with a later move to another plan
keeps what that plan gives it from the move. A module that would close while a
school holds data in it closes only after the operator acknowledges it for
that school (409 `package_closes_modules`, listing each school and its
modules); the data is kept, as on any downgrade. Name, price, cap, retiring
and billing are unchanged. Making a new package and moving schools to it
remains the way to change some schools and not others.
