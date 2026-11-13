import type { ReactElement } from 'react';

/**
 * The rail's glyphs, drawn here rather than installed.
 *
 * Nine icons is not a reason to take on an icon set - a dependency, a licence,
 * a download and a naming scheme somebody has to learn - and a set chosen for
 * breadth gives you a generic "document" where this product means "an answer
 * sheet". Drawn by hand they can be specific: Exams is a sheet with answer
 * bubbles, Invoices is a receipt with a torn foot, and the two are
 * distinguishable at 20px, which a pair of generic documents would not be.
 *
 * All of them are one grid and one stroke: a 24 viewBox, no fill, stroke from
 * currentColor so the rail's own colour rules apply, and round caps. The
 * stroke width is set in CSS rather than here, so a collapsed rail can draw
 * them very slightly heavier without nine separate edits.
 */

/** Every glyph is the inside of an <svg>; the wrapper is the same for all of them. */
const PATHS = {
  /* Unequal tiles. A four-square grid reads as "apps"; a dashboard is panels
     of different heights, which is what the screen actually is. */
  dashboard: (
    <>
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.8" />
      <rect x="13.5" y="3.5" width="7" height="4.5" rx="1.8" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.8" />
      <rect x="13.5" y="11" width="7" height="9.5" rx="1.8" />
    </>
  ),

  /* A mortarboard rather than the usual pair of shoulders. Two people is
     "users" in every admin tool ever built; this list is specifically of
     children at a school. */
  students: (
    <>
      <path d="M12 4 21 8.2 12 12.4 3 8.2 12 4Z" />
      <path d="M6.8 10v4.6c0 1.6 2.3 2.9 5.2 2.9s5.2-1.3 5.2-2.9V10" />
      <path d="M20.4 8.7v4.6" />
    </>
  ),

  /* A calendar with a mark in it. Attendance is a date and a decision, and
     the tick is the decision. */
  attendance: (
    <>
      <rect x="3.5" y="5" width="17" height="15.5" rx="2.4" />
      <path d="M8 3.2v3.6M16 3.2v3.6M3.5 10h17" />
      <path d="m8.8 14.6 2.2 2.2 4.2-4.2" />
    </>
  ),

  /* A sheet with a seal on it.
   *
   * Invoices is a receipt and Exams is an answer sheet, so a plain
   * document would be the third indistinguishable rectangle in the rail.
   * The seal and its ribbon are the part that says this is a document a
   * school signs and numbers rather than one it prints. */
  certificates: (
    <>
      <path d="M19.4 12.4V5.2a1.6 1.6 0 0 0-1.6-1.6H6.2a1.6 1.6 0 0 0-1.6 1.6v13.6a1.6 1.6 0 0 0 1.6 1.6h5" />
      <path d="M8.2 7.8h7.6M8.2 11.4h4.4" />
      <circle cx="16.8" cy="16.4" r="2.8" />
      <path d="M15.2 18.7 14.6 21.4l2.2-1.2 2.2 1.2-.6-2.7" />
    </>
  ),

  /* A lanyard badge.
   *
   * Students is a mortarboard, so staff cannot be a person - the two would
   * be a hat and a head at 20px. A badge on a cord is what distinguishes
   * somebody who works at the school from somebody who attends it, and it
   * is the same object a school actually issues them. */
  staff: (
    <>
      <path d="M9.4 3.4h5.2" />
      <path d="M12 3.4v3" />
      <rect x="4.6" y="6.4" width="14.8" height="14.2" rx="2.4" />
      <circle cx="12" cy="11.6" r="2.1" />
      <path d="M8.4 17.8c.5-1.7 1.9-2.6 3.6-2.6s3.1.9 3.6 2.6" />
    </>
  ),

  /* A doorway with somebody arriving through it.
   *
   * Not a form and not a person. A form is Exams or Invoices at 20px, and a
   * person is "users" in every admin tool ever built - whereas admissions is
   * specifically about getting in, and the arrow through the opening is the
   * only part of this glyph that carries that. */
  admissions: (
    <>
      <path d="M13.4 3.6H18a1.6 1.6 0 0 1 1.6 1.6v13.6a1.6 1.6 0 0 1-1.6 1.6h-4.6" />
      <path d="M9.6 8.2 13.4 12l-3.8 3.8" />
      <path d="M13.4 12H4.4" />
    </>
  ),

  /* An answer sheet: bubbles down the left, questions to the right. */
  exams: (
    <>
      <rect x="4.5" y="3" width="15" height="18" rx="2.2" />
      <circle cx="8.6" cy="8.4" r="1.1" />
      <circle cx="8.6" cy="13" r="1.1" />
      <circle cx="8.6" cy="17.6" r="1.1" />
      <path d="M12 8.4h4.4M12 13h4.4M12 17.6h4.4" />
    </>
  ),

  /* An open book. Closed, it is indistinguishable from Invoices at this size. */
  learning: (
    <>
      <path d="M12 6.4C10.4 5.2 8.3 4.6 5.6 4.6c-.9 0-1.6.7-1.6 1.6v10.3c0 .9.7 1.6 1.6 1.6 2.7 0 4.8.6 6.4 1.8 1.6-1.2 3.7-1.8 6.4-1.8.9 0 1.6-.7 1.6-1.6V6.2c0-.9-.7-1.6-1.6-1.6-2.7 0-4.8.6-6.4 1.8Z" />
      <path d="M12 6.4v13.5" />
    </>
  ),

  /* A speech bubble holding a question. Not a plain bubble, which is every
     chat app; the question mark is what makes it a doubt and not a message. */
  doubts: (
    <>
      <path d="M5.6 4.8h12.8a1.6 1.6 0 0 1 1.6 1.6v8.8a1.6 1.6 0 0 1-1.6 1.6H11l-4.2 3.2v-3.2H5.6A1.6 1.6 0 0 1 4 15.2V6.4a1.6 1.6 0 0 1 1.6-1.6Z" />
      <path d="M10.1 9a1.9 1.9 0 1 1 2.6 1.8c-.5.2-.7.6-.7 1.1v.4" />
      <circle cx="12" cy="14.4" r=".55" />
    </>
  ),

  /* A playlist: a lesson with a play mark, and the ones after it. A course is
     lessons in order, which is the thing a book (Learning) does not say. */
  courses: (
    <>
      <rect x="3.5" y="4" width="17" height="11" rx="2" />
      <path d="M10.4 7.4v4.2l3.6-2.1-3.6-2.1Z" />
      <path d="M5 18.2h14M7.5 20.6h9" />
    </>
  ),

  /* A price tag: what a thing costs, before anybody has been billed for it.
     Invoices is the bill; this is the schedule the bill is calculated from. */
  fees: (
    <>
      <path d="M4 11.2V5.4C4 4.6 4.6 4 5.4 4h5.8c.4 0 .7.1 1 .4l7 7a1.4 1.4 0 0 1 0 2l-5.8 5.8a1.4 1.4 0 0 1-2 0l-7-7a1.4 1.4 0 0 1-.4-1Z" />
      <circle cx="8.3" cy="8.3" r="1.3" />
    </>
  ),

  /* A receipt, torn off at the bottom. The zigzag is the whole reason this is
     not the same glyph as Exams. */
  invoices: (
    <>
      <path d="M5.5 3.4h13v15.6l-2.17 1.6-2.16-1.6-2.17 1.6-2.16-1.6-2.17 1.6-2.17-1.6Z" />
      <path d="M9 8.6h6M9 12.4h6" />
    </>
  ),

  /* A clipboard with a tick: a review that has been read and signed off. */
  appraisal: (
    <>
      <path d="M8.2 4.4h7.6v2.6H8.2z" />
      <path d="M6.4 5.8H5.2v14.6h13.6V5.8h-1.2" />
      <path d="M8.8 13.2l2.2 2.2 4.2-4.6" />
    </>
  ),

  /* A shield with a tick: a guardian's consent, on record. */
  consent: (
    <>
      <path d="M12 3.4l7 2.6v5.6c0 4.3-2.9 7.6-7 9-4.1-1.4-7-4.7-7-9V6z" />
      <path d="M8.9 12l2.3 2.3 4-4.4" />
    </>
  ),

  /* Three bars of different lengths on a baseline: campuses compared. */
  benchmark: (
    <>
      <path d="M3.6 20.4h16.8" />
      <path d="M6.4 20.4v-6.2M12 20.4V6.4M17.6 20.4v-9.6" />
    </>
  ),

  /* An open ledger with a total line under its columns: a group's accounts. */
  ledger: (
    <>
      <path d="M4.8 4.8h14.4v14.4H4.8z" />
      <path d="M12 4.8v14.4M7.2 9h2.4M7.2 12h2.4M14.4 9h2.4M14.4 12h2.4M7.2 15.6h9.6" />
    </>
  ),

  /* A building with a door and a bed-sized window row: a hostel block. Kept
     to the same stroke weights as the rest so it reads as one set. */
  facilities: (
    <>
      <path d="M4 20.4V8.2L12 3.6l8 4.6v12.2" />
      <path d="M2.8 20.4h18.4" />
      <path d="M9.6 20.4v-4.8h4.8v4.8" />
      <path d="M7.4 10.6h2.2M14.4 10.6h2.2M7.4 13.4h2.2M14.4 13.4h2.2" />
    </>
  ),

  /* A mortarboard over an open hand: alumni who give back. Same stroke
     weights as the rest of the set. */
  alumni: (
    <>
      <path d="M3 7.6 12 4l9 3.6-9 3.6-9-3.6Z" />
      <path d="M6.6 9.2v3.4c1.4 1.1 3.3 1.6 5.4 1.6s4-.5 5.4-1.6V9.2" />
      <path d="M3.6 19.4h4.2l3.4 1.2 6.6-2.4c.8-.3.8-1.4-.1-1.5l-4.5.6" />
      <path d="M3.6 16.6h3.6l3.2 1.2" />
    </>
  ),

  /* A month page with a star pinned to one day. The calendar's glyph is the
     register's; an event is the day that is marked. */
  events: (
    <>
      <rect x="3.5" y="5" width="17" height="15.5" rx="2.4" />
      <path d="M3.5 10h17" />
      <path d="M8 3.2v3.6M16 3.2v3.6" />
      <path d="m12 12.2.9 1.9 2.1.3-1.5 1.5.4 2.1-1.9-1-1.9 1 .4-2.1-1.5-1.5 2.1-.3Z" />
    </>
  ),

  /* Books standing on a shelf, one leaning. Learning is an open book; a
     library is several, and the lean is what stops it reading as a bar chart. */
  library: (
    <>
      <path d="M3.5 20.4h17" />
      <rect x="4.6" y="5" width="3.6" height="13.4" rx="1" />
      <rect x="9.6" y="7.4" width="3.6" height="11" rx="1" />
      <path d="m15.2 8.6 3.4-1 2.6 10.6-3.4 1Z" />
    </>
  ),

  /* Two boxes, one stacked on the other: stock on a shelf, which is not a
     book. The lid line is what makes it a carton and not a plain square. */
  inventory: (
    <>
      <rect x="3.5" y="12.6" width="8" height="7.8" rx="1" />
      <rect x="12.5" y="12.6" width="8" height="7.8" rx="1" />
      <rect x="8" y="4.2" width="8" height="7.8" rx="1" />
      <path d="M10.2 7.4h3.6" />
    </>
  ),

  /* A bus. Wheels below the body rather than inside it, so it is a bus at
     20px and not a window. */
  transport: (
    <>
      <path d="M4 16.6V6.4A2.4 2.4 0 0 1 6.4 4h11.2A2.4 2.4 0 0 1 20 6.4v10.2" />
      <path d="M4 10.8h16M4 16.6h16" />
      <circle cx="8" cy="18.8" r="1.6" />
      <circle cx="16" cy="18.8" r="1.6" />
    </>
  ),

  /* A shield with a mark. Roles and audit are both about what was allowed and
     by whom, which is a shield rather than a padlock - a padlock says
     "locked", and most of what this screen does is grant. */
  // Sliders rather than the usual cog: this screen sets the lists a school
  // chooses from, and a row of adjustable settings says that better than a
  // gear, which everywhere else means "machinery".
  settings: (
    <>
      <path d="M4 7h10M18 7h2M4 12h4M12 12h8M4 17h8M16 17h4" />
      <circle cx="16" cy="7" r="2" />
      <circle cx="10" cy="12" r="2" />
      <circle cx="14" cy="17" r="2" />
    </>
  ),
  governance: (
    <>
      <path d="M12 3.2 4.8 6v5.6c0 4.3 2.9 8.3 7.2 9.2 4.3-.9 7.2-4.9 7.2-9.2V6Z" />
      <path d="m9.2 12.2 2 2 3.6-3.6" />
    </>
  ),
  /*
   * A building with its rooms marked out.
   *
   * Not the open book that Learning uses, and not the calendar that Attendance
   * uses: this screen is not about what is taught or when, it is about the
   * shape of the school - which classes exist, how they divide into sections.
   * The row of openings along the front is the part that carries "rooms rather
   * than one hall", and it is what keeps this distinguishable from Governance's
   * shield at 20px.
   */
  academic: (
    <>
      <path d="M12 3.4 3.6 7.6h16.8L12 3.4Z" />
      <path d="M5.2 7.6v10.8M9.7 7.6v10.8M14.3 7.6v10.8M18.8 7.6v10.8" />
      <path d="M3.2 18.4h17.6M4.6 20.8h14.8" />
    </>
  ),

  /*
   * S4-WEB-20: one glyph per section.
   *
   * The owner's reference look gives every section its own icon, and the rail
   * had three calendars, four shields and three receipts - which collapsed is
   * three identical squares a person has to hover to tell apart. Same grid and
   * stroke as the rest.
   */

  /* A month page with its days dotted in: the whole year, not one register. */
  calendar: (
    <>
      <rect x="3.5" y="5" width="17" height="15.5" rx="2.4" />
      <path d="M8 3.2v3.6M16 3.2v3.6M3.5 10h17" />
      <path d="M8 13.6h.01M12 13.6h.01M16 13.6h.01M8 17h.01M12 17h.01" strokeWidth="2.2" />
    </>
  ),

  /* A clock over a grid line: periods in a day. */
  timetable: (
    <>
      <circle cx="12" cy="12" r="8.4" />
      <path d="M12 7.4V12l3 1.9" />
    </>
  ),

  /* A pen on a line: a course being written rather than taken. */
  author: (
    <>
      <path d="M4 20h4.4L19 9.4a2.1 2.1 0 0 0-3-3L5.4 17 4 20Z" />
      <path d="m14.4 8 2.9 2.9" />
    </>
  ),

  /* A warning triangle: a bill a model thinks will not be paid. */
  risk: (
    <>
      <path d="M10.3 4.6 3.1 17.2a2 2 0 0 0 1.7 3h14.4a2 2 0 0 0 1.7-3L13.7 4.6a2 2 0 0 0-3.4 0Z" />
      <path d="M12 9.6v4.2" />
      <circle cx="12" cy="16.9" r=".6" />
    </>
  ),

  /* A percent sign in a box: the tax a GSTIN is registered for. */
  tax: (
    <>
      <rect x="3.6" y="3.6" width="16.8" height="16.8" rx="3" />
      <path d="m8.6 15.4 6.8-6.8" />
      <circle cx="9" cy="9" r="1.3" />
      <circle cx="15" cy="15" r="1.3" />
    </>
  ),

  /* A four-point spark: the AI add-on. Not lime - lime is for a proposal waiting on a person. */
  sparkle: (
    <>
      <path d="M12 3.4c.6 4.4 2.2 6 6.6 6.6-4.4.6-6 2.2-6.6 6.6-.6-4.4-2.2-6-6.6-6.6 4.4-.6 6-2.2 6.6-6.6Z" />
      <path d="M18.6 15.4c.2 1.6.8 2.2 2.4 2.4-1.6.2-2.2.8-2.4 2.4-.2-1.6-.8-2.2-2.4-2.4 1.6-.2 2.2-.8 2.4-2.4Z" />
    </>
  ),

  /* A lifebuoy: asking for help. */
  support: (
    <>
      <circle cx="12" cy="12" r="8.4" />
      <circle cx="12" cy="12" r="3.4" />
      <path d="m6.1 6.1 3.5 3.5M14.4 14.4l3.5 3.5M17.9 6.1l-3.5 3.5M9.6 14.4l-3.5 3.5" />
    </>
  ),

  /* Stacked layers: schools on plans. */
  plans: (
    <>
      <path d="M12 3.6 3.4 8 12 12.4 20.6 8 12 3.6Z" />
      <path d="m3.4 12 8.6 4.4 8.6-4.4M3.4 16l8.6 4.4 8.6-4.4" />
    </>
  ),

  /* A star with a tick under it: a course reviewed for the network. */
  review: (
    <>
      <path d="m12 3.6 2.4 4.9 5.4.8-3.9 3.8.9 5.4-4.8-2.5-4.8 2.5.9-5.4-3.9-3.8 5.4-.8L12 3.6Z" />
    </>
  ),

  /* A phone held upright with a play mark: a short, vertical clip. */
  shorts: (
    <>
      <rect x="7" y="2.8" width="10" height="18.4" rx="2.4" />
      <path d="m10.6 9.4 4 2.6-4 2.6V9.4Z" />
    </>
  ),

  /* A speech bubble with a flag in it: what learners write, reported. */
  community: (
    <>
      <path d="M5.6 4.8h12.8a1.6 1.6 0 0 1 1.6 1.6v8.8a1.6 1.6 0 0 1-1.6 1.6H11l-4.2 3.2v-3.2H5.6A1.6 1.6 0 0 1 4 15.2V6.4a1.6 1.6 0 0 1 1.6-1.6Z" />
      <path d="M9.4 13.4V8.2m0 0h4.8l-1.1 1.5 1.1 1.5H9.4" />
    </>
  ),

  /* An open book with a flag over it: a course someone reported. */
  reported: (
    <>
      <path d="M12 7.2c-1.9-1.3-4.4-1.8-7.6-1.6v12.2c3.2-.2 5.7.3 7.6 1.6 1.9-1.3 4.4-1.8 7.6-1.6V5.6c-3.2-.2-5.7.3-7.6 1.6Zm0 0v12.2" />
      <path d="M15 3.4v6m0-6h3.4l-.9 1.4.9 1.4H15" />
    </>
  ),

  /* A briefcase with a flag over it: the careers network, watched (S4-PLT-04). */
  careersWatch: (
    <>
      <rect x="3.5" y="9.5" width="17" height="10.5" rx="2" />
      <path d="M9 9.5V8.6a1.6 1.6 0 0 1 1.6-1.6h2.8A1.6 1.6 0 0 1 15 8.6v.9" />
      <path d="M3.5 14h17" />
      <path d="M18 2.6v4m0-4h3l-.8 1.2.8 1.2h-3" />
    </>
  ),

  /* A banknote with an arrow out of it: money paid on to a creator. */
  payouts: (
    <>
      <rect x="3.4" y="6.4" width="13.2" height="9.2" rx="1.6" />
      <circle cx="10" cy="11" r="2.1" />
      <path d="M15.4 18.4h5.2m0 0-2-2m2 2-2 2" />
    </>
  ),

  /* A painter's palette: a white-label customer's own colours. */
  brands: (
    <>
      <path d="M12 3.6a8.4 8.4 0 1 0 0 16.8c1.2 0 1.9-.8 1.9-1.7 0-1-.8-1.4-.8-2.3 0-.9.7-1.6 1.6-1.6h2.1a3.8 3.8 0 0 0 3.8-3.8c0-4.1-3.8-7.4-8.6-7.4Z" />
      <circle cx="7.6" cy="11.4" r="1.2" />
      <circle cx="9.8" cy="7.6" r="1.2" />
      <circle cx="14.4" cy="7.4" r="1.2" />
    </>
  ),

  /* An ID card with a face on it: a creator, and their KYC. */
  creators: (
    <>
      <rect x="3.4" y="5.4" width="17.2" height="13.2" rx="2.2" />
      <circle cx="9" cy="11" r="2.1" />
      <path d="M5.9 16.2c.6-1.6 1.7-2.4 3.1-2.4s2.5.8 3.1 2.4M14.4 10h3.4M14.4 13.2h2.4" />
    </>
  ),

  /* Rising bars on a baseline: the marketplace, in numbers. */
  analytics: (
    <>
      <path d="M4 20h16" />
      <rect x="5.6" y="12.4" width="3" height="5.6" rx="0.8" />
      <rect x="10.5" y="8.6" width="3" height="9.4" rx="0.8" />
      <rect x="15.4" y="4.8" width="3" height="13.2" rx="0.8" />
    </>
  ),

  /* A coin with a slice taken: the platform's share. */
  commission: (
    <>
      <path d="M20.4 12A8.4 8.4 0 1 1 12 3.6V12h8.4Z" />
      <path d="M15 3.9A8.4 8.4 0 0 1 20.1 9H15V3.9Z" />
    </>
  ),

  /* Scales: a refund in dispute. */
  dispute: (
    <>
      <path d="M12 4v16M7 20h10M5 7h14" />
      <path d="m5 7-2.4 6a2.4 2.4 0 0 0 4.8 0L5 7ZM19 7l-2.4 6a2.4 2.4 0 0 0 4.8 0L19 7Z" />
    </>
  ),

  /* A pulse line: how well a school has taken to the product. */
  health: (
    <>
      <path d="M3.4 12.4h4l2.2-5 4 10 2.4-5h4.6" />
    </>
  ),

  /* The platform's own front door: a house, not the school's dashboard panels. */
  home: (
    <>
      <path d="M3.8 11 12 4.2l8.2 6.8" />
      <path d="M5.8 9.6v9.2a1.4 1.4 0 0 0 1.4 1.4h9.6a1.4 1.4 0 0 0 1.4-1.4V9.6" />
      <path d="M10 20.2v-5.4h4v5.4" />
    </>
  ),

  /* A school building with a flag: one school among many, for the platform. */
  school: (
    <>
      <path d="M3.6 20.4h16.8" />
      <path d="M5.4 20.4V11l6.6-3.8 6.6 3.8v9.4" />
      <path d="M12 7.2V3.4l3.2 1.3-3.2 1.3" />
      <path d="M10 20.4v-4.2h4v4.2" />
      <path d="M8.2 12.6h.01M15.8 12.6h.01" strokeWidth="2.4" />
    </>
  ),

  /* A bill with a rupee: what the platform charges a school. */
  billing: (
    <>
      <path d="M6 3.6h12v16.8l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4-2 1.4Z" />
      <path d="M9.4 8.2h5.2M9.4 10.6h5.2M11.4 8.2c1.8 0 1.8 4.6-1.8 4.6l4 3.6" />
    </>
  ),

  /* A flag on a pole: a feature switched on for some schools. */
  flag: (
    <>
      <path d="M5.4 20.6V3.8" />
      <path d="M5.4 4.4h11.4l-2.4 3.8 2.4 3.8H5.4" />
    </>
  ),

  /* A phone with an arrow up its face: the build it is on, and the update. */
  phone: (
    <>
      <rect x="6.4" y="2.8" width="11.2" height="18.4" rx="2.4" />
      <path d="M12 15.2V8.6M9.4 11.2 12 8.6l2.6 2.6" />
      <path d="M10.6 18.4h2.8" />
    </>
  ),

  /* A rocket leaving the ground: a school getting going. */
  rocket: (
    <>
      <path d="M12 3.2c3.4 2.2 5 5.6 4.6 10.2l-2.2 2.2H9.6l-2.2-2.2C7 8.8 8.6 5.4 12 3.2Z" />
      <circle cx="12" cy="9.6" r="1.6" />
      <path d="M9.6 15.6 8 20l3-1.6M14.4 15.6 16 20l-3-1.6" />
    </>
  ),

  /* A gauge with its needle up: how likely they are to recommend us. */
  gauge: (
    <>
      <path d="M3.6 16.4a8.4 8.4 0 1 1 16.8 0" />
      <path d="m12 16.4 3.6-5.2" />
      <circle cx="12" cy="16.4" r="1.2" />
    </>
  ),

  /* A page laid out in blocks: a school's starting shape. */
  layout: (
    <>
      <rect x="3.6" y="3.6" width="16.8" height="16.8" rx="2.4" />
      <path d="M3.6 9h16.8M10 9v11.4" />
    </>
  ),

  /* A funnel with a coin under it: leads narrowing to a sale. */
  funnel: (
    <>
      <path d="M3.6 4.4h16.8l-6.4 7.6v5.2l-4 2.4v-7.6Z" />
      <path d="M8.4 8.2h7.2" />
    </>
  ),

  /* Two arrows chasing round a year: a plan renewing. */
  renew: (
    <>
      <path d="M19.4 12a7.4 7.4 0 0 1-12.9 4.9" />
      <path d="M4.6 12a7.4 7.4 0 0 1 12.9-4.9" />
      <path d="M17.6 3.6v3.6H14M6.4 20.4v-3.6H10" />
    </>
  ),

  /* A calendar page with an arrow onward: the year turning over. */
  rollover: (
    <>
      <rect x="3.6" y="5" width="12.4" height="14" rx="2" />
      <path d="M3.6 9h12.4M7.4 3.4V6.4M12.2 3.4V6.4" />
      <path d="M17.6 12h3.2M19.2 10.4l1.6 1.6-1.6 1.6" />
    </>
  ),

  /* A briefcase: a job, for the school's postings (S4-WEB-50). */
  briefcase: (
    <>
      <rect x="3.5" y="7.5" width="17" height="12" rx="2" />
      <path d="M9 7.5V6a1.6 1.6 0 0 1 1.6-1.6h2.8A1.6 1.6 0 0 1 15 6v1.5" />
      <path d="M3.5 12.5h17M10.5 12.5v1.6h3v-1.6" />
    </>
  ),

  /* A sheet with an arrow going into it: a spreadsheet brought in. */
  upload: (
    <>
      <path d="M6 3.6h8.4L18 7.2v13.2H6Z" />
      <path d="M14.4 3.6v3.6H18" />
      <path d="M12 9.6v6.6M9.4 13.6 12 16.2l2.6-2.6" />
    </>
  ),

  /* A speech bubble with a count: messages sent, against an allowance. */
  message: (
    <>
      <path d="M4 5.6h16v10.2H9.6L5.6 19.4v-3.6H4Z" />
      <path d="M8 9.4h8M8 12.4h5" />
    </>
  ),

  /* A person with a magnifier: who this number belongs to, and where. */
  findPerson: (
    <>
      <circle cx="9.6" cy="8" r="3.2" />
      <path d="M3.6 19.4c.6-3.4 3-5.4 6-5.4 1.2 0 2.3.3 3.2.8" />
      <circle cx="16.6" cy="15.6" r="2.6" />
      <path d="m18.5 17.5 2.1 2.1" />
    </>
  ),

  /* An invoice with a clock on it: payment past due. */
  overdue: (
    <>
      <path d="M5.4 3.6h9.2v8" />
      <path d="M5.4 3.6v16.8l2.2-1.4 2.2 1.4 1.6-1" />
      <path d="M8 8h4M8 11h3" />
      <circle cx="16.8" cy="16.6" r="4" />
      <path d="M16.8 14.6v2.2l1.4 1" />
    </>
  ),

  /* A stopwatch: how long a school waited for an answer. */
  stopwatch: (
    <>
      <circle cx="12" cy="13.4" r="7" />
      <path d="M12 13.4V9.6M9.8 3.4h4.4M12 3.4v3" />
      <path d="m18 7.4 1.4-1.4" />
    </>
  ),

  /* A shopfront with a tick: a seller checked before they can sell. */
  sellerReview: (
    <>
      <path d="M4.5 9.5 6 4.5h12l1.5 5" />
      <path d="M4.5 9.5c0 1.5 1.2 2.5 2.5 2.5s2.5-1 2.5-2.5c0 1.5 1.2 2.5 2.5 2.5s2.5-1 2.5-2.5c0 1.5 1.2 2.5 2.5 2.5s2.5-1 2.5-2.5" />
      <path d="M6 12v7.5h12V12" />
      <path d="m9.4 15.7 1.8 1.8 3.4-3.6" />
    </>
  ),

  /* A shield with a keyhole: a person's data, asked about under the law. */
  privacy: (
    <>
      <path d="M12 3.4 5 6v5.6c0 4.4 3 7.6 7 9 4-1.4 7-4.6 7-9V6Z" />
      <circle cx="12" cy="11" r="1.8" />
      <path d="M12 12.8v3" />
    </>
  ),

  /* Two linked rings: the outside services the platform talks to. */
  connections: (
    <>
      <path d="M10 13.5a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
      <path d="M14 10.5a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
    </>
  ),
  /* A page with a rupee on it: a price offered, not yet a bill. */
  quote: (
    <>
      <path d="M6 3h9l4 4v14H6z" />
      <path d="M15 3v4h4" />
      <path d="M9.5 11h5M9.5 13.5h5M11 11c2.5 0 2.5 2.5 0 2.5l3 3.5" />
    </>
  ),
  /* A plug: what the deployment is connected to. */
  plug: (
    <>
      <path d="M9 3.6v4.2M15 3.6v4.2" />
      <path d="M6.6 7.8h10.8v3.4a5.4 5.4 0 0 1-10.8 0Z" />
      <path d="M12 16.6v3.8" />
    </>
  ),

  /* A monitor with a heartbeat: how the platform itself is doing. */
  pulse: (
    <>
      <rect x="3.4" y="4.4" width="17.2" height="12" rx="2" />
      <path d="M6.6 10.6h2.6l1.4-2.6 2.4 5.2 1.4-2.6h3" />
      <path d="M9 20h6" />
    </>
  ),

  /* A magnifier over lines: reading back what was done. */
  trail: (
    <>
      <path d="M4 5.6h10M4 9.6h7M4 13.6h5" />
      <circle cx="15.6" cy="14.4" r="3.4" />
      <path d="m18.2 17 2.4 2.4" />
    </>
  ),

  /* Two people: the platform's own team. */
  /* People & access (S4-WEB-61): a person and the key they are given. */
  access: (
    <>
      <circle cx="9" cy="8.4" r="3.2" />
      <path d="M3.6 19.4c.6-3.2 2.9-5 5.4-5 1 0 1.9.2 2.7.6" />
      <circle cx="16.4" cy="14.2" r="2.2" />
      <path d="M17.9 15.8 20.6 18.5" />
      <path d="m19.4 17.3.9-.9" />
    </>
  ),

  team: (
    <>
      <circle cx="9" cy="8.6" r="3" />
      <path d="M3.6 19.4c.6-3 2.8-4.6 5.4-4.6s4.8 1.6 5.4 4.6" />
      <circle cx="16.6" cy="9.6" r="2.4" />
      <path d="M15.8 14.8c2.4-.2 4.2 1.2 4.8 3.8" />
    </>
  ),

  /* A megaphone: telling every school at once. */
  megaphone: (
    <>
      <path d="M4 10.2v3.6a1.2 1.2 0 0 0 1.2 1.2H7l8.6 4V5L7 9H5.2A1.2 1.2 0 0 0 4 10.2Z" />
      <path d="M7.4 15l1 4.4" />
      <path d="M18.6 9.6a3.4 3.4 0 0 1 0 4.8" />
    </>
  ),

  /* A map pin: one of a school's campuses, each its own place. */
  campus: (
    <>
      <path d="M12 21s-6.4-5.6-6.4-11a6.4 6.4 0 0 1 12.8 0c0 5.4-6.4 11-6.4 11Z" />
      <path d="M9.4 11.4V9l2.6-1.6L14.6 9v2.4" />
      <path d="M11.2 11.4v-1.4h1.6v1.4" />
    </>
  ),

  /* A rising line on a chart: how much Claude the schools use. */
  usage: (
    <>
      <path d="M4 4v16h16" />
      <path d="m7.4 15.2 3.6-4 2.8 2.6 5-6" />
      <path d="M15.4 7.8h3.4v3.4" />
    </>
  ),
} as const;

/**
 * The name of a glyph.
 *
 * Derived from the table rather than declared separately, so the two cannot
 * disagree: adding a glyph widens the type, and naming one that does not exist
 * is a compile error at the nav item that named it.
 */
export type IconName = keyof typeof PATHS;

export const ICON_NAMES = Object.keys(PATHS) as readonly IconName[];

/**
 * aria-hidden, always.
 *
 * Every icon here sits beside - or, collapsed, behind - a text label that is
 * the accessible name. An icon that announced itself as well would have a
 * screen reader read "Students students".
 */
export function Icon({ name }: { name: IconName }): ReactElement {
  return (
    <svg
      className="rail-glyph"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  );
}

/**
 * The three theme positions.
 *
 * A monitor for "follow the system", because the thing being followed is the
 * machine and a half-filled circle - the usual choice - says "in between",
 * which is not what it means.
 */
const THEME_PATHS = {
  system: (
    <>
      <rect x="2.8" y="4" width="18.4" height="12.4" rx="2.2" />
      <path d="M8.5 20h7M12 16.4V20" />
    </>
  ),
  light: (
    <>
      <circle cx="12" cy="12" r="4.2" />
      <path d="M12 2.6v2.4M12 19v2.4M4.35 4.35l1.7 1.7M17.95 17.95l1.7 1.7M2.6 12H5M19 12h2.4M4.35 19.65l1.7-1.7M17.95 6.05l1.7-1.7" />
    </>
  ),
  dark: <path d="M20.2 13.6A8.4 8.4 0 0 1 10.4 3.8a8.4 8.4 0 1 0 9.8 9.8Z" />,
} as const;

export type ThemeIconName = keyof typeof THEME_PATHS;

export function ThemeIcon({ name }: { name: ThemeIconName }): ReactElement {
  return (
    <svg
      className="theme-glyph"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {THEME_PATHS[name]}
    </svg>
  );
}
