/**
 * Quiet hours: the window outside which a message to a child or a parent is
 * held until morning.
 *
 * The prototype states the rule in the parent thread itself - "Messages outside
 * 7 AM - 8 PM are held until morning" - and the schema makes the decision
 * durable rather than scheduled: `chat_message.deliver_after` is a column, so a
 * message accepted at 21:40 is still held when the process that accepted it has
 * been restarted, and still held when a second instance serves the next read.
 *
 * Three things are deliberate here.
 *
 * **The hold is applied at read time, not by a release job.** A message whose
 * `deliver_after` has passed is simply deliverable; nothing has to wake up and
 * flip a flag. A sweep would be a second place where "is this message visible"
 * is decided, and the one that was wrong would be the one nobody was watching.
 * The partial index the schema builds for the held set is what keeps that read
 * cheap.
 *
 * **Only a channel a child or a parent can read is held.** Quiet hours protect
 * a family's evening, not a staffroom: two teachers sorting out tomorrow's
 * cover at 21:00 are not the thing the rule is about, and holding them until
 * 07:00 would make the product unusable for the people who run the school after
 * it closes. The test for "is this such a channel" is a current non-staff seat,
 * which is the same question the safeguarding trigger asks.
 *
 * **The window is deployment configuration, and should not be.** It is a
 * school's setting - a boarding school and a day school do not have the same
 * evening - and there is no table for it yet. The schema says as much and
 * declines to invent a column; this declines to invent a table. Until one
 * exists the window is read from the environment, defaulting to the 07:00-20:00
 * the prototype shows, in the timezone the deployment serves. When a school
 * settings table arrives, this file is the only place that has to change.
 */

/** The window, in local hours: open at `startHour`, closed from `endHour`. */
export interface QuietHours {
  readonly startHour: number;
  readonly endHour: number;
  readonly timezone: string;
}

const DEFAULTS: QuietHours = {
  startHour: 7,
  endHour: 20,
  // ap-south-1 serves Indian schools, and every clock a parent reads is this
  // one. Not the server's: a container in UTC would hold messages from 01:30
  // to 12:30 local and call it quiet hours.
  timezone: 'Asia/Kolkata',
};

const hour = (name: string, fallback: number): number => {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = Number(raw);
  // A malformed window is not a reason to deliver at 3 AM, and not a reason to
  // hold everything either: an unreadable setting falls back to the documented
  // default rather than to an accident.
  if (!Number.isInteger(value) || value < 0 || value > 24) return fallback;
  return value;
};

/**
 * Read per call rather than once at startup, so the window can be changed
 * without a deploy - and so a test can exercise both sides of it without
 * waiting for the clock.
 */
export const quietHours = (): QuietHours => ({
  startHour: hour('CHAT_QUIET_HOURS_START', DEFAULTS.startHour),
  endHour: hour('CHAT_QUIET_HOURS_END', DEFAULTS.endHour),
  timezone: process.env['CHAT_TIMEZONE']?.trim() || DEFAULTS.timezone,
});

/**
 * The SQL that decides the hold, given placeholders for the window.
 *
 * Computed by the database, not by this process, and that is the point: the
 * value has to sit beside `received_at` in the same row, and the schema's CHECK
 * refuses a hold that is not in that row's future. A timestamp worked out in
 * Node and sent over would be a different clock from the one that stamped the
 * message, and the constraint would fail for a reason nobody could read.
 *
 * NULL means deliver now. A timestamp means not before then - the next
 * occurrence of the opening hour, which is today's when the message arrived
 * before the school's morning and tomorrow's when it arrived after its evening.
 *
 * `held` is an EXISTS over the roster rather than a column: see the head of
 * this file for why a staff-only channel is never held.
 */
export const holdExpression = (tz: string, startHour: string, endHour: string): string => `
  CASE
    WHEN NOT EXISTS (
      SELECT 1 FROM chat_channel_member m
       WHERE m.tenant_id = c.tenant_id
         AND m.channel_id = c.id
         AND m.party_kind <> 'staff'
         AND m.left_at IS NULL
    ) THEN NULL
    WHEN extract(hour FROM (now() AT TIME ZONE ${tz})) >= ${startHour}
     AND extract(hour FROM (now() AT TIME ZONE ${tz})) <  ${endHour}
    THEN NULL
    ELSE (
      date_trunc('day', (now() AT TIME ZONE ${tz}))
      + make_interval(hours => ${startHour})
      + CASE
          WHEN extract(hour FROM (now() AT TIME ZONE ${tz})) < ${startHour}
          THEN interval '0'
          ELSE interval '1 day'
        END
    ) AT TIME ZONE ${tz}
  END`;
