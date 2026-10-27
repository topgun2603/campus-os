# 12. Invoices carry the supplier's GSTIN and the place of supply

Date: 2026-10-22 · Status: accepted, with its assumptions open with the owner's
chartered accountant · `S3-API-19`

## Context

`0016` gave the fee invoice a `place_of_supply` column and `0043` gave the
course order one. Nothing ever wrote either, and nothing anywhere held a
school's GSTIN. So from `S3-API-11` onwards a taxable course sale was issued a
tax invoice that named neither its supplier's GSTIN nor its place of supply —
two of the particulars Rule 46 of the CGST Rules requires of every tax invoice,
and the two a GST return is keyed on. The `S3-API-16` design review found it.

Nobody on this project is a tax practitioner. What follows is built on a plain
reading of the CGST Rules and the IGST Act, and every place where it had to
assume something is listed at the end as a question for the owner's CA. The
code is written so that each answer changes one function or one constraint,
not the shape of the schema.

## Decision

**A registration is a state's, and it is recorded where it applies.** GST
registers a business once per state it supplies from, and a GSTIN's first two
digits are that state. So:

- the school records its GSTIN and its state (`tenant.gstin`,
  `tenant.state_code`);
- a campus in another state records its own state, and its own GSTIN if it is
  registered there; a campus registered separately in the school's own state
  records its own GSTIN too (`branch.gstin`, `branch.state_code`);
- the school's GSTIN covers only the campuses in its state. A campus across
  the border with no registration of its own has no GSTIN, rather than
  borrowing one that would put its sales on the wrong state's return.

`app_campus_gst(branch)` is the one place that rule is written. The API asks
it, and so does the trigger that stamps an invoice, so they cannot disagree.

The state is recorded without a GSTIN as well, because a school that makes
only exempt supplies need not register, and its invoices are still made
somewhere.

**A GSTIN is validated, not trusted.** Fifteen characters: the state, the
ten-character PAN, the entity number, `Z`, and a check character from the
standard GSTIN base-36 checksum. The database refuses a GSTIN that fails any of
it (`gstin_is_valid`), and refuses one recorded against a state it was not
issued in. The API checks the same things first so a person is told which of
four mistakes they made — and is not told what the check character "should"
be, because the mistyped character is usually another one.

**A taxable invoice is refused without the particulars, never issued
without them.** The API refuses a taxable course sale at a campus with no
GSTIN *before* the aggregator is asked for an order, so no money is taken for a
sale that cannot be invoiced. Under that, a trigger refuses to issue any
taxable invoice — fee or course — without a supplier GSTIN and a place of
supply, whatever path wrote the row.

**The place of supply is the buyer's state, else the campus's.** A buyer
gives their billing state when they buy (`buyerStateCode`); otherwise it is
the campus's state. That is section 12(2) of the IGST Act for a recipient who
is not registered: the recipient's location where their address is on record,
otherwise the supplier's. A buyer in another state than the supplier's GSTIN is
an inter-state supply — IGST rather than CGST and SGST — and the purchase says
so (`interState`). A room purchase (a section or a class) uses the campus's
state, because the seats are the campus's own pupils. A fee invoice uses the
campus's state, because nothing records a family's.

**An exempt invoice carries the particulars when they are known, and is not
refused without them.** An exempt supply — tuition — is billed on a bill of
supply (Rule 49), whose particulars include the supplier's GSTIN and do not
include a place of supply. A registered school's bill of supply carries its
GSTIN; an unregistered school's carries none, and is not refused for want of a
registration it is not required to hold. Refusing it would stop a school
billing tuition.

**The particulars are taken at the right moment and then fixed.** A course
order takes them when it is opened — the same snapshot rule as its price — and
a fee invoice when it leaves draft. Once an invoice is issued, its GSTIN and
place of supply cannot change; a school that re-registers next year does not
rewrite last year's invoices. Invoices issued before `0054` keep what they had,
which is nothing: they are not re-issued, and rewriting documents families
already hold is the thing `0016` refused to do to invoice numbers.

## Rejected

**One GSTIN per school.** Simpler, and wrong for exactly the schools worth
selling to: a group with campuses in two states holds two registrations, and
one GSTIN on both campuses' invoices files half its sales in the wrong state.

**A `gst_registration` table that campuses point at.** The honest model if a
school had many registrations shared across campuses in irregular ways. It has
at most one per state, and a column on the school and one on the campus says
that without a join, a foreign key and a table with no natural `branch_id`. If
the CA's answers make registrations richer — legal name, address, effective
dates — this is the shape to move to, in a new migration.

**The place of supply from the student's address.** Nothing records a
student's or a guardian's state; `student` has no address column with a state
in it. Inventing one for this item would be a data-entry burden on every
admission for a field the buyer can simply be asked for at checkout.

**Stamping only at capture.** The order would be opened, the money taken, and
the invoice then refused for want of a GSTIN — a capture rolled back and
retried for ever. Refusing at the open, and snapshotting there, means the
capture can always issue what the open promised.

**A `CHECK` instead of a trigger.** A check that a paid taxable order has a
GSTIN would be violated by every order paid before `0054` the first time it is
refunded. The rule is about the moment of issue, and a trigger is what can see
a moment.

## Questions for the owner's CA

Each is an assumption the code makes today. An answer that differs is a new
backlog item, not an edit here.

1. **Is a course sold by a school to a parent or a learner taxable, and at what
   rate and SAC?** The code does not decide: the listing carries a rate and an
   SAC code (`999293` in the tests) that the school sets. Is a premium course
   sold to the school's own enrolled students still "education by an
   educational institution to its students" and exempt, while the same course
   sold to an open learner is taxable at 18%?
2. **Which place-of-supply rule applies to an online course?** We use section
   12(2) of the IGST Act (the recipient's location if on record, else the
   supplier's). Does section 12(5) — training and performance appraisal, where
   the services are actually performed — apply instead, and if so where is an
   online course "performed"?
3. **Is the buyer's own declaration of their state enough to be "the address
   on record"?** We do not verify it, and record in the audit trail whether
   the place of supply came from the buyer or defaulted to the campus.
4. **When a school buys a course for a whole section or class, is there a
   supply at all, and to whom?** Today it is invoiced like any other sale,
   with the campus's state as the place of supply.
5. **Exempt fee invoices.** We assume a registered school issues a bill of
   supply carrying its GSTIN, an unregistered school issues one without, and
   neither needs a place of supply. Is that right, and does a bill of supply
   need wording ("Bill of Supply", "supply exempt from tax") the invoice does
   not yet carry?
6. **A school's GSTIN covers only its campuses in the same state.** A campus
   in another state without its own registration cannot make a taxable sale.
   Confirm — and whether a school ever registers a campus separately in its
   own state.
7. **The fourteenth character is always `Z`.** We refuse anything else. Is
   there any registration a school could hold whose GSTIN has another
   character there?
8. **The state codes.** We accept 01–24, 26, 27, 29–38 and 97. We refuse 25
   and 28 (merged into 26 and 37), 96 (a foreign country) and 99 (the Centre).
   Can a buyer abroad — a parent paying from outside India — buy a course, and
   is that an export of services with place of supply 96?
9. **The particulars we do not carry yet.** The invoice now has the supplier's
   GSTIN and the place of supply. Rule 46 also asks for the supplier's legal
   name and address (we have the school's name and the campus's address, which
   may not be the registered ones), the recipient's name and address for an
   unregistered recipient above ₹50,000 (a room purchase can pass that), the
   tax split into CGST and SGST or IGST, whether tax is payable on reverse
   charge, and a signature. Which of these must a course invoice carry, and is
   the school above the e-invoicing threshold?
10. **Splitting the tax.** Tax is computed once at the full rate, rounded half
    up to the paisa. On an intra-state sale it is CGST and SGST in halves: when
    the tax is an odd number of paise, which half takes the paisa — or should
    each half be computed and rounded on its own?
11. **A registration changed between the order and the payment.** A pending
    order keeps the GSTIN it was opened under, even if the school's
    registration changes before the money arrives. Is that acceptable, or must
    the invoice carry the registration in force on the invoice date?

## Consequences

- A school must record its GSTIN before it can sell anything taxable, and a
  campus in another state must record its own. The console has no screen for
  it yet; `PUT /v1/settings/gst` and `PUT /v1/settings/gst/campuses/{id}` are
  the way in.
- `invoice.supplier_gstin` and `course_order.supplier_gstin` exist and are
  written, and `S2-PAY-09` prints them: `GET /v1/finance/invoices/{id}/document`
  for a fee bill and `GET /v1/learning/purchases/{id}/document` for a course
  purchase. A taxable supply is a tax invoice (GSTIN, place of supply, CGST and
  SGST or IGST); an exempt one is a bill of supply carrying the GSTIN when the
  school has one. The odd paisa of an intra-state split goes to SGST until
  question 10 is answered.
- The state list is written twice — `gst_state_name()` in SQL and `GST_STATES`
  in the API — and a test holds them to each other.
