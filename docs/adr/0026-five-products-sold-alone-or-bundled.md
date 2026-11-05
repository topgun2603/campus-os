# ADR-0026: Five products, sold alone or bundled, on a shared school roster

- Status: accepted
- Date: 2026-10-30
- Deciders: the owner
- Supersedes: [ADR-0025](0025-lms-separate-product-shared-core.md) on one point only - "it is not being made a separate company or sold to other ERPs". Everything else in ADR-0025 stands.

## Context

The owner wants to sell the parts of the platform separately, as well as together:

> "I like to sell the LMS, Vendor portal, and Career portal and the marketplace separately with the apps, because each one can be separately sold. For a school they can buy this as a package and we can link it. If anybody asks it we can sell separately." (2026-10-29)

> "Include the Transport module as well, because if most schools already have software, we can sell the transport and LMS alone." (2026-10-29)

Most of the mechanism already exists:

- **A module gate per school.** Every API route and screen belongs to a module. A school's plan lists the modules it includes, and `app_tenant_has_module` refuses anything outside it, whatever the school's roles say (S4-API-07, migration 0128).
- **An add-on switched on per school.** The Claude add-on (S4-WEB-12) already works this way.
- **The LMS as its own product** (ADR-0025): its own brand, app and tenants.

What does not exist:

- **More than one product per school.** A school is on one plan at a time.
- **A school using one of our products beside another vendor's ERP.** Transport-only and LMS-only schools are exactly this case. Both need the school's students, parents and staff, and those records live in the other software.

The owner's answers (2026-10-30):

1. Transport is priced **per student**.
2. **The school pays us**, and collects from its families in whatever way it already does. Transport-only does not bring our fees module with it.
3. Bus crew carry **a smartphone or an iPad**. No GPS device in the bus.
4. **White-labelling** is wanted.
5. **Vendors and the careers network are ours.** We hold the vendor catalogue and the careers network, and a school pays to plug into them if it wants them.
6. **The career portal comes last.** It is not a strong selling point.

## Decision

### The five products

| Product | What it covers | Sold to |
| --- | --- | --- |
| **School ERP** | The full suite: admissions, attendance, fees, exams, timetable, HR, and the rest | Schools |
| **LMS** | School courses and assignments, the Learn app, and the public marketplace | Schools. Also, white-labelled, coaching centres and other institutions. The public signs up free. |
| **Transport** | Routes, stops, vehicles, crew, live tracking, boarding and safety alerts | Schools |
| **Marketplace** | The vendor catalogue we run, and the vendor portal | Schools pay to offer it to their parents. Vendors pay commission (ADR-0022). |
| **Careers** | The careers network and candidate portal we run | Schools and colleges, if they want it. Built last. |

### How they are sold

1. **A product is a named set of module keys,** kept in code beside the module list. A plan becomes a bundle of products.
2. **A school holds products, each from a date.** It is insert-only, as plan changes are today. The modules a school can reach are all the modules of every product it holds. That set is then ANDed with the school's own switch, `modules_enabled`, exactly as now. A role cell is still needed for every module; a product never grants a permission.
3. **Every product is priced per student per month,** as a list price on the product. The MRR the console shows is the sum, and says so.
4. **Our own fees are billed monthly per school,** with GST, through Razorpay. This is our revenue, not a family's money, so ADR-0009's settlement rules do not apply to it.

### The shared roster

Every school product rests on **a roster**: campuses, classes and sections, students, guardians with their phone numbers, and staff. The roster comes free with any product. It is not the ERP.

- A school on our ERP already has its roster.
- A school with other software **fills it from a spreadsheet.** The student import exists (all or nothing, with a dry run). Guardians and staff are added the same way.
- **Re-importing updates people instead of duplicating them,** matched on the other system's own id for each person. A school can re-import every term, or every week.
- **A sync API for another ERP is built only when a customer asks for one,** for that ERP.
- Onboarding for a single product skips everything the product does not use. A Transport-only school is never asked for a fee structure.

### The apps follow the products

**The parent, student and teacher apps build their tabs from the school's products.** A Transport-only school's parent sees Bus and nothing else. An LMS + Transport school's parent sees Learn and Bus. Today those tabs are fixed per app.

### Transport runs on phones

**The bus crew's phone or iPad is the tracker.** A driver/attendant mode in the teacher app shares location during a trip and records boarding, offline-queued like attendance. The phone posts its location over HTTPS. The MQTT broker S4-TRA-02 planned for GPS devices is not built until a school brings devices.

### White-label

A white-label LMS customer gets their brand, colours and domain on the LMS site. They also get their own build of the Learn app, made from configuration rather than a fork. One codebase serves every brand, and the tenant draws the line between them, as it does today.

### The networks are ours

Vendors (ADR-0022) and the careers network live in the platform's tenants. A school does not own either; it is given a view into them when it holds the product. This was already true of vendors and stays true.

## Rejected options

- **Separate codebases or deployments per product.** Rejected for the same reasons ADR-0025 gave: two of everything (payments, KYC, GST, identity), and data synchronised between them. Per-product deployables, as `learn-api` is for the LMS, stay available if a product needs its own release cadence.
- **A free tier of the whole ERP to carry the roster.** Rejected: the ERP's screens would show to a Transport-only school, and the module gate exists precisely to stop that. The roster is its own small thing.
- **A GPS device in every bus.** Rejected for now: crew already carry phones (owner, 2026-10-30), and a device means hardware, SIMs and an MQTT broker. It comes back if a school brings devices.
- **Collecting the transport fee through us for a Transport-only school.** Rejected by the owner: the school pays us, and collects from families its own way.

## Consequences

- **Every module key belongs to exactly one product,** and a test fails when a new module is not assigned to one. Otherwise a product's price quietly starts covering, or missing, something new.
- Plans keep working: a school on a plan with no products behaves as today until the platform moves it.
- The school apps' shells change once, in all three apps.
- **White-label app builds are a store listing per customer.** Each is its own release: Play Console and App Store accounts, or the customer's own developer accounts.
- ~~**The careers network (S4-PLT-04) moves to the end of the plan.**~~ Reversed by the amendment below.
- **Subscription billing waits on the owner's Razorpay keys,** like everything else that charges a card.

## Amendment (META-90, owner 2026-11-03)

> "Can we do the vendor and career portals like the LMS we did... first we do the web." "Design like a beast... like an award winning portal." "Career portal should be dramatic and neat."

- **The vendor portal and the careers portal are standalone sites, as the LMS is:** `apps/vendor` and `apps/careers`, Next.js on their own hosts, Tailwind + shadcn/ui, light always (ADR-0023). Each sells on its own, as this ADR already intended.
  - The handoff drew the vendor portal as one more role in the console's shell. That is superseded. Only our side, the KYC and bank-change review queues, stays in the console (S4-MKT-04).
- **Vendors sign themselves up** (S4-API-48) and pass KYC review before they sell. They are no longer created only by an operator.
- **Careers is no longer last.** Candidates are teachers and school staff. Only schools holding the Careers product post jobs. Students and graduates are out of scope, which keeps minors' data out of the network.
- The rejected alternative, keeping both in the console, was faster to build. It was rejected because a portal sold on its own needs a front door of its own.

## Amendment (S4-API-49, owner 2026-11-05)

Where the careers network's rows live, decided while building it:

- **Candidates live in the open learning tenant, not the platform tenant.** The platform tenant holds our operators, and a stranger who signs up should not share a tenant with the people who run the platform. The open tenant already holds the LMS identity, so a teacher with an LMS account is one person on both, which is what META-90 asked for.
- **A school never reads a candidate's profile.** An application copies what the candidate chose to send, and the school reads that copy. It keeps the copy after a withdrawal or a later profile edit. How long a school may keep it is not decided: a retention rule is still owed.
- **A posting stays in the school's own tenant and campus,** and the public board reads across schools through one definer that returns only public columns of what is on the network now. Letting the product go takes a school's jobs off the board with no write to them.
- Rejected: a copy of each posting in a platform-owned table. It would be simpler to query, and a second place for a closed job to go on showing.
