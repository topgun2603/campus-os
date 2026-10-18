-- Smart LMS: the library, the courses children are enrolled in, how far they
-- got, and the transcript that makes a lesson searchable.
--
-- The handoff gives this screen one line - "Smart LMS /lms: Library tabs +
-- classroom channel" - and the prototype gives it four: a content library
-- filtered by All / Network / School / Premium, a lesson player whose subtitle
-- is "Watch, search the transcript, take the checkpoint - progress writes back
-- to the class record", a playlist in which the last item reads "Locked", and a
-- permission row granting the Smart LMS module W to a teacher and A to a
-- principal. Everything below is one of those four sentences made into rows.
--
-- Five decisions this file makes that the documents do not.
--
-- **"Transcript" here means the lesson's captions, not a school leaving
-- record.** The word appears in exactly one place in the design canvases - the
-- lesson player's "Search inside this lesson · Transcript + notes", with cues
-- at 4:22 and 5:58 - and that is what content_transcript_cue holds. The other
-- reading, a sealed record a school hands to a university, is deliberately not
-- built here; the long comment above that table says why, and what shape it
-- would have to take if it ever is.
--
-- **Moderation is two gates, not one.** The handoff leaves "is cross-school LMS
-- content moderated centrally by us or only by the uploading school?" open and
-- records the assumption: "School admin approves for their own tenant; we
-- moderate only what is marked public to the network." That assumption is still
-- open in docs/design/README.md, so it is encoded as two independent review
-- states with CHECKs between them rather than as one `approved boolean` - if
-- the answer comes back "central moderation only", one state becomes vestigial
-- and nothing has to be unpicked.
--
-- **Progress is clamped, not refused.** attendance_mark raises when a lower
-- ranked source tries to overrule a teacher, because a bus feed silently
-- failing to write is a feed nobody notices has stopped mattering. Progress is
-- the opposite case: a phone on a corridor wifi replaying a packet from three
-- minutes in after one from nine minutes in is entirely ordinary, and an error
-- there stalls a sync queue or teaches it to drop rows. So a late packet is
-- absorbed - the high-water mark only ever moves forward - and the replay is a
-- no-op rather than a failure. That is what "replays must be safe" means for
-- this table.
--
-- **Progress has no audit_event, and that is a judgement, not an oversight.**
-- CLAUDE.md requires every mutation to write one in the same transaction. A
-- lesson player heartbeat is a mutation by that reading, and nineteen hundred
-- children watching video would write millions of audit rows a day describing
-- nothing anybody will ever read. The auditable decisions in this module are
-- enrolling a child, approving content, publishing a course and marking a
-- checkpoint - those go through handlers that write audit_event as usual. The
-- heartbeat keeps first_opened_at, completed_at, synced_at and the device's own
-- idempotency key instead, so the shape of a dispute is still answerable. This
-- is worth the developer's explicit ruling; see the report for S3-DAT-03.
--
-- **Ratings are absent on purpose.** The prototype's cards carry "4.8", and a
-- cached average with no rows underneath it is a number nobody can recompute or
-- defend. Individual ratings are rows, and that is its own item rather than a
-- column smuggled in here.

-- ------------------------------------------------------------------ the library

/*
 * One thing in the library: a video, a page of notes, a question bank, a pack,
 * or a checkpoint. The five kinds the prototype's cards actually show.
 */
CREATE TABLE content_item (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,

  /*
   * NULL means every campus in the school.
   *
   * The same convention role_grant.branch_id uses, and for the same reason: the
   * group console reports "Content library · 1,840 items · Shared across all
   * four branches", so content that belongs to the school rather than to one
   * campus has to be expressible. A value means that campus alone - a lab
   * walkthrough filmed in one building, with one teacher's face in it.
   */
  branch_id     uuid,

  kind          text NOT NULL,

  title         text NOT NULL,
  description   text,

  /*
   * What this is pitched at.
   *
   * class_id is a real composite foreign key; subject_id is not one, because
   * `subject` does not exist in this schema yet. The same decision
   * attendance_mark made about period_id and student made about
   * transport_route_id: record the column now, because adding it later is a
   * migration plus a backfill of every row, and because the library's browse
   * index below has to account for it from the start. The foreign key arrives
   * with the subject table.
   */
  class_id      uuid,
  subject_id    uuid,

  /*
   * Who made it, and what kind of thing made it.
   *
   * The prototype shows all four: a teacher's chapter video, a student's Polity
   * summary that a teacher signed off, "Auto-notes from video" tagged AI notes,
   * and a vendor's premium crash pack. They are not interchangeable - the one
   * the model wrote is the one that must never reach a child unreviewed - so
   * the origin is a column rather than something inferred from who uploaded it.
   */
  origin        text NOT NULL DEFAULT 'staff',
  author_user_id uuid,

  /*
   * The object, not the bytes. Same rule as student.photo_key: the key is
   * opaque here, tenant-prefixed by the storage layer so a key leaked into a
   * log cannot be walked into another school's objects, and S3-API-03 owns the
   * upload and the signed playback URL. Notes and checkpoints have no media at
   * all, which is why both columns are nullable and constrained together.
   */
  media_key     text,
  media_content_type text,

  -- Length of the media, and the axis the transcript and the progress bar are
  -- measured against. Only timed media has one; see the CHECK.
  duration_seconds int,

  /*
   * BCP 47, lower case. The handoff's answer to "which languages ship first" is
   * "English + Hindi at launch, with the string layer ready for regional
   * languages", which makes language a property of each item rather than of the
   * school: a Chennai campus will hold the same chapter in two.
   */
  language      text NOT NULL DEFAULT 'en',

  /*
   * Who may see it. 'school' is this tenant only, 'network' is published to
   * every school on the platform, 'premium' is paid catalogue.
   *
   * Reaching 'network' is earned, not set - the CHECKs below require both
   * reviews to have passed first, which is the moderation assumption written
   * down in a form a handler cannot forget.
   */
  visibility    text NOT NULL DEFAULT 'school',

  -- Gate one: the uploading school's own administrator.
  school_review_state text NOT NULL DEFAULT 'pending',
  school_reviewed_by  uuid,
  school_reviewed_at  timestamptz,
  school_review_note  text,

  -- Gate two: us, and only for what is being pushed to the network. Most
  -- content never leaves its school and stays 'not_submitted' forever.
  network_review_state text NOT NULL DEFAULT 'not_submitted',

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT content_item_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT content_item_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT content_item_class_fk
    FOREIGN KEY (tenant_id, class_id) REFERENCES class (tenant_id, id) ON DELETE RESTRICT,
  -- A teacher leaving does not delete the chapter they filmed. It loses its
  -- byline, which is the same thing audit_event does with actor_user_id.
  CONSTRAINT content_item_author_fk
    FOREIGN KEY (tenant_id, author_user_id) REFERENCES app_user (tenant_id, id)
    ON DELETE SET NULL (author_user_id),
  CONSTRAINT content_item_reviewer_fk
    FOREIGN KEY (tenant_id, school_reviewed_by) REFERENCES app_user (tenant_id, id)
    ON DELETE SET NULL (school_reviewed_by),

  -- A subject belongs to a school, and so does the thing that teaches,
  -- examines or stores it. The composite key is what makes a reference to
  -- another school's subject unwritable rather than merely unlikely.
  CONSTRAINT content_item_subject_same_tenant
    FOREIGN KEY (tenant_id, subject_id) REFERENCES subject (tenant_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT content_item_tenant_scoped_key UNIQUE (tenant_id, id),

  CONSTRAINT content_item_kind_known
    CHECK (kind IN ('video', 'notes', 'question_bank', 'pack', 'checkpoint')),
  CONSTRAINT content_item_origin_known
    CHECK (origin IN ('staff', 'student', 'ai', 'vendor')),
  CONSTRAINT content_item_visibility_known
    CHECK (visibility IN ('school', 'network', 'premium')),
  CONSTRAINT content_item_school_review_state_known
    CHECK (school_review_state IN ('pending', 'approved', 'rejected')),
  CONSTRAINT content_item_network_review_state_known
    CHECK (network_review_state IN ('not_submitted', 'pending', 'approved', 'rejected')),

  CONSTRAINT content_item_title_present CHECK (btrim(title) <> ''),
  CONSTRAINT content_item_language_shape CHECK (language ~ '^[a-z]{2}(-[a-z0-9]{2,8})*$'),

  -- A key with no type cannot be served and a type with no key describes
  -- nothing, exactly as on student.photo_key.
  CONSTRAINT content_item_media_complete
    CHECK ((media_key IS NULL) = (media_content_type IS NULL)),

  /*
   * Timed media has a duration and nothing else does.
   *
   * Both directions. Without a duration the player cannot draw the progress
   * bar, the transcript cannot be checked for cues past the end of the film,
   * and the high-water mark below has nothing to clamp against. Without the
   * other half, a page of notes acquires a length in seconds that some report
   * will eventually average.
   */
  CONSTRAINT content_item_duration_is_for_timed_media
    CHECK ((kind = 'video') = (duration_seconds IS NOT NULL)),
  CONSTRAINT content_item_duration_positive
    CHECK (duration_seconds IS NULL OR duration_seconds > 0),

  /*
   * An approval names the human who gave it.
   *
   * This is "AI proposes, a human commits" as a constraint. The model can write
   * auto-notes all day and they sit at 'pending'; nothing in the database will
   * let a row become 'approved' without an app_user to answer for it, whatever
   * the handler believes it is doing.
   */
  CONSTRAINT content_item_approval_names_a_human
    CHECK (school_review_state <> 'approved' OR school_reviewed_by IS NOT NULL),
  -- Reviewed means reviewed at a time; pending means nobody has looked.
  CONSTRAINT content_item_review_has_a_time
    CHECK ((school_review_state = 'pending') = (school_reviewed_at IS NULL)),
  -- A teacher whose video was turned down gets told why.
  CONSTRAINT content_item_rejection_has_a_reason
    CHECK (school_review_state <> 'rejected' OR btrim(coalesce(school_review_note, '')) <> ''),

  /*
   * A school cannot push to the network what it has not approved itself.
   *
   * The first half of the handoff's assumption. Submitting to us is a second
   * step after the school's own administrator has said yes, so the network
   * state cannot leave 'not_submitted' while the school state has not reached
   * 'approved'.
   */
  CONSTRAINT content_item_network_needs_school_approval
    CHECK (network_review_state = 'not_submitted' OR school_review_state = 'approved'),

  /*
   * And the second half: network visibility requires both gates to have passed.
   *
   * Without this, `visibility` is a field a handler sets and the two review
   * states are decoration. With it, the only way a video becomes visible to
   * every school on the platform is for a named administrator and then a named
   * moderator to have approved it.
   */
  CONSTRAINT content_item_network_visibility_is_earned
    CHECK (visibility <> 'network'
           OR (school_review_state = 'approved' AND network_review_state = 'approved'))
);

CREATE TRIGGER content_item_touch BEFORE UPDATE ON content_item
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMENT ON TABLE content_item IS
  'One item in the LMS library. Two review gates: the school''s own, then ours for anything public to the network.';
COMMENT ON COLUMN content_item.media_key IS
  'Object key in the file store, tenant-prefixed. Never the media itself.';
COMMENT ON COLUMN content_item.subject_id IS
  'No foreign key yet: the subject table does not exist in this schema.';

-- The library screen: one campus, newest first, filtered by the kind tabs. The
-- school's own content and the content shared with it both live here, which is
-- why branch_id leads and visibility does not.
CREATE INDEX content_item_library_idx
  ON content_item (tenant_id, branch_id, kind, created_at DESC);

-- "What do we have for Grade 10 Maths", the question the teacher's attach-from-
-- library sheet asks.
CREATE INDEX content_item_syllabus_idx
  ON content_item (tenant_id, class_id, subject_id)
  WHERE class_id IS NOT NULL;

-- The administrator's approval queue. Partial, because almost everything in a
-- mature library is already approved and the queue is meant to be short.
CREATE INDEX content_item_review_queue_idx
  ON content_item (tenant_id, created_at)
  WHERE school_review_state = 'pending';

-- What this school has published to the network, which is the list its own
-- administrator is answerable for. tenant_id leads like every other index here:
-- the cross-tenant catalogue read is NOT served from this table, for the reason
-- set out above the RLS policies.
CREATE INDEX content_item_published_idx
  ON content_item (tenant_id, network_review_state, created_at DESC)
  WHERE visibility = 'network' OR network_review_state <> 'not_submitted';

-- ------------------------------------------------------------- the transcript

/*
 * What was said, and when.
 *
 * This is the table behind "Search inside this lesson · Transcript + notes" and
 * behind the empty state next to it: "Nothing in this lesson matches. Search
 * across the whole subject to look in other teachers' lessons." A cue is a line
 * of speech with a timecode, and clicking a hit seeks the player to it.
 *
 * ON MUTABILITY, which is the question this table exists to answer.
 *
 * These rows are mutable and deletable, deliberately, and that is the opposite
 * of the rule certificate and audit_event follow. The distinction is whether a
 * row records a decision somebody made or describes an artefact that exists
 * independently of it. A certificate number is immutable because a family is
 * holding the paper. An audit event is immutable because it is the record of
 * who did what. A transcript is neither: it is a machine's best reading of a
 * sound file, and the sound file is the thing of record. Re-running recognition
 * with a better model, or a teacher correcting "the discriminate" to "the
 * discriminant", must replace the text - a transcript frozen at the quality of
 * whichever model happened to run first is a search index that gets worse every
 * year while the lesson stays the same. So the API replaces a transcript
 * wholesale: delete the cues, insert the new ones, one audit_event saying the
 * transcript was regenerated and by what.
 *
 * ON THE OTHER READING OF THE WORD, which is not built here.
 *
 * "Transcript" also means the sealed record of a child's marks that a school
 * hands to a university, and that reading was considered and rejected for this
 * item. Two reasons. The design canvases use the word only for the lesson
 * player's caption search, and the registry puts exams, papers and results in
 * S3-DAT-02 - so the marks such a document would attest do not exist in this
 * schema yet, and a table of academic transcripts with nothing to compute them
 * from would be a shape somebody later has to fight. If it is built, it should
 * not be a new table at all: a school leaving record is a numbered document
 * issued once from a gapless per-branch series with a frozen snapshot of what
 * it said, which is precisely certificate and certificate_series, and the right
 * change is a certificate_type row plus a particulars shape. Immutable, for the
 * reason that whole migration exists: a university is holding the paper.
 */
CREATE TABLE content_transcript_cue (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  content_item_id uuid NOT NULL,

  -- Milliseconds from the start of the media. Integers rather than an interval,
  -- because the player seeks in milliseconds and every arithmetic comparison
  -- below is cheaper on an int than on an interval.
  starts_at_ms  int NOT NULL,
  ends_at_ms    int NOT NULL,

  -- "Ms. Bhatia", when diarisation produced one. The prototype shows it beside
  -- every hit, and "Pinned note · exam tip" where there is no speaker at all.
  speaker       text,

  body          text NOT NULL,

  /*
   * Where this line came from, and how sure it is.
   *
   * 'asr' is the model. 'human' is somebody who typed or corrected it. A
   * machine cue must carry a confidence, because the one place a model's output
   * lands in a tenant table is the one place a reader should be able to see how
   * much to trust it - and because a correction is worth telling from a guess
   * when a parent asks why the search found the wrong thing.
   *
   * This is not a breach of "AI proposes, a human commits": a caption is not
   * marks, money or a student record. Nothing downstream of this table changes
   * a child's results.
   */
  source        text NOT NULL,
  confidence    real,

  /*
   * The search index, maintained by the database rather than by whoever last
   * remembered to update it.
   *
   * 'simple' rather than 'english'. The library ships English and Hindi, and
   * English stemming applied to Hindi text produces tokens that match nothing
   * while looking like it worked. 'simple' folds case and splits on
   * punctuation, which is what "find the word discriminant in this lesson"
   * actually needs.
   */
  search        tsvector GENERATED ALWAYS AS (to_tsvector('simple'::regconfig, body)) STORED,

  created_at    timestamptz NOT NULL DEFAULT now(),
  -- A mutable table gets one, like every other mutable table here. A corrected
  -- cue and a freshly recognised one look identical without it, and "when was
  -- this transcript last touched" is the first question when a search starts
  -- returning the wrong timecodes.
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT content_transcript_cue_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  -- CASCADE: a transcript describes one media file and means nothing without
  -- it, which is the one place in this file where deleting the parent should
  -- take the children with it.
  CONSTRAINT content_transcript_cue_item_fk
    FOREIGN KEY (tenant_id, content_item_id) REFERENCES content_item (tenant_id, id)
    ON DELETE CASCADE,

  CONSTRAINT content_transcript_cue_tenant_scoped_key UNIQUE (tenant_id, id),

  /*
   * One cue per start time per lesson.
   *
   * This is what makes importing a transcript replay-safe. A recognition job
   * that is retried because nobody saw its reply would otherwise double every
   * line in the film, and the search results would show each hit twice with no
   * way to tell which was which.
   */
  CONSTRAINT content_transcript_cue_one_per_timecode
    UNIQUE (tenant_id, content_item_id, starts_at_ms),

  CONSTRAINT content_transcript_cue_starts_at_or_after_zero CHECK (starts_at_ms >= 0),
  -- A cue that ends when it starts is a zero-length caption nothing can display
  -- and nothing can seek to.
  CONSTRAINT content_transcript_cue_ordered CHECK (ends_at_ms > starts_at_ms),
  CONSTRAINT content_transcript_cue_body_present CHECK (btrim(body) <> ''),
  CONSTRAINT content_transcript_cue_source_known CHECK (source IN ('asr', 'human')),
  CONSTRAINT content_transcript_cue_confidence_range
    CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
  CONSTRAINT content_transcript_cue_machine_says_how_sure
    CHECK (source <> 'asr' OR confidence IS NOT NULL)
);

CREATE TRIGGER content_transcript_cue_touch BEFORE UPDATE ON content_transcript_cue
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE INDEX content_transcript_cue_search_idx
  ON content_transcript_cue USING gin (search);

-- Playing the transcript alongside the film, which is the read that happens on
-- every lesson open rather than only on a search.
CREATE INDEX content_transcript_cue_timeline_idx
  ON content_transcript_cue (tenant_id, content_item_id, starts_at_ms);

/*
 * A cue belongs to timed media and lies inside it.
 *
 * A CHECK cannot see the other table, so this is a trigger - but the rule is
 * the database's either way rather than something the import job remembers. A
 * caption at 14:30 of a fourteen-minute film is a transcript misaligned with
 * its media, and the symptom is a search hit that seeks the player to a point
 * that does not exist; a caption attached to a page of notes is a transcript of
 * nothing at all.
 */
CREATE FUNCTION content_transcript_cue_fits_its_media() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  item content_item%ROWTYPE;
BEGIN
  SELECT * INTO item FROM content_item WHERE id = NEW.content_item_id;

  IF item.duration_seconds IS NULL THEN
    RAISE EXCEPTION
      'content % is % and has no timeline to put a transcript cue on', item.id, item.kind
      USING ERRCODE = 'check_violation',
            HINT = 'Only timed media carries a transcript.';
  END IF;

  IF NEW.ends_at_ms > item.duration_seconds * 1000 THEN
    RAISE EXCEPTION
      'transcript cue ends at %ms, past the end of a %s media file',
      NEW.ends_at_ms, item.duration_seconds
      USING ERRCODE = 'check_violation',
            HINT = 'The cue timings and the media length disagree; the transcript is misaligned.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER content_transcript_cue_within_media
  BEFORE INSERT OR UPDATE OF starts_at_ms, ends_at_ms, content_item_id
  ON content_transcript_cue
  FOR EACH ROW EXECUTE FUNCTION content_transcript_cue_fits_its_media();

-- ----------------------------------------------------------------- the course

/*
 * An ordered run of content a class works through: the prototype's playlist,
 * "Recap · linear to quadratic" through "Checkpoint 4.2".
 *
 * This is the thing a child is enrolled in, which is why it exists as a table
 * rather than content being assigned to sections one item at a time: progress
 * through a sequence is the number the teacher's screen reports, and a bag of
 * assignments cannot answer it.
 */
CREATE TABLE course (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,

  -- NULL means the course is not tied to one class - a remedial track, a club,
  -- a reading programme that takes children from three year groups.
  class_id      uuid,
  -- No foreign key, for the reason given on content_item.subject_id.
  subject_id    uuid,

  title         text NOT NULL,
  summary       text,

  -- '2026-27'. A course is a course in a year, the same reason class carries
  -- one: next July is a different set of children and reusing the row would
  -- rewrite the progress of the ones who already finished it.
  academic_year text NOT NULL,

  owner_user_id uuid,

  status        text NOT NULL DEFAULT 'draft',
  published_at  timestamptz,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT course_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT course_branch_fk
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT course_class_fk
    FOREIGN KEY (tenant_id, class_id) REFERENCES class (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT course_owner_fk
    FOREIGN KEY (tenant_id, owner_user_id) REFERENCES app_user (tenant_id, id)
    ON DELETE SET NULL (owner_user_id),

  -- A subject belongs to a school, and so does the thing that teaches,
  -- examines or stores it. The composite key is what makes a reference to
  -- another school's subject unwritable rather than merely unlikely.
  CONSTRAINT course_subject_same_tenant
    FOREIGN KEY (tenant_id, subject_id) REFERENCES subject (tenant_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT course_tenant_scoped_key UNIQUE (tenant_id, id),

  /*
   * NULLS NOT DISTINCT, so two branch-wide courses cannot share a title in the
   * same year. Without it the class_id IS NULL rows are all distinct from each
   * other and "Remedial Maths" can be created any number of times, which is the
   * duplicate a teacher finds by enrolling half a class in the wrong one.
   */
  CONSTRAINT course_title_unique_per_class
    UNIQUE NULLS NOT DISTINCT (tenant_id, branch_id, class_id, academic_year, title),

  CONSTRAINT course_title_present CHECK (btrim(title) <> ''),
  CONSTRAINT course_status_known CHECK (status IN ('draft', 'published', 'archived')),

  /*
   * A draft has never been published; anything else has a date saying when.
   *
   * Both directions, because an archived course keeps the date it went live -
   * that is how a child who finished it in September can still be shown what
   * they finished. Clearing it on archive would make last year's completions
   * unexplainable.
   */
  CONSTRAINT course_published_at_matches_status
    CHECK ((status = 'draft') = (published_at IS NULL))
);

CREATE TRIGGER course_touch BEFORE UPDATE ON course
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- The course list on a campus, this year, published first.
CREATE INDEX course_catalogue_idx
  ON course (tenant_id, branch_id, academic_year, status);

-- ------------------------------------------------------------ what is in it

/*
 * The playlist. One row per item in one course, in order.
 */
CREATE TABLE course_item (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  course_id     uuid NOT NULL,
  content_item_id uuid NOT NULL,

  -- 1-based, and the order the player walks.
  position      int NOT NULL,

  -- Whether finishing the course requires finishing this. The prototype's
  -- playlist has a checkpoint that counts and a worked set that does not.
  is_required   boolean NOT NULL DEFAULT true,

  /*
   * The prototype's "Locked" badge on Checkpoint 4.2.
   *
   * A flag rather than a graph of prerequisites, because the one gate the
   * design shows is sequential - you do not sit the checkpoint before watching
   * the lesson - and a dependency graph is a feature nobody has asked for with
   * a cycle-detection problem attached.
   */
  locked_until_previous_complete boolean NOT NULL DEFAULT false,

  created_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT course_item_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT course_item_course_fk
    FOREIGN KEY (tenant_id, course_id) REFERENCES course (tenant_id, id) ON DELETE CASCADE,
  -- RESTRICT, not CASCADE. Content a course depends on cannot be deleted out
  -- from under the children working through it; it is archived or replaced.
  CONSTRAINT course_item_content_fk
    FOREIGN KEY (tenant_id, content_item_id) REFERENCES content_item (tenant_id, id)
    ON DELETE RESTRICT,

  CONSTRAINT course_item_tenant_scoped_key UNIQUE (tenant_id, id),

  -- The same lesson twice in one playlist is a mistake, not a repetition.
  CONSTRAINT course_item_content_once UNIQUE (tenant_id, course_id, content_item_id),

  CONSTRAINT course_item_position_positive CHECK (position >= 1)
);

/*
 * One item per position, and DEFERRABLE because reordering needs it.
 *
 * Dragging item five above item two renumbers a run of rows, and every
 * intermediate state of that UPDATE collides. Immediate checking forces the
 * caller into a shuffle through impossible positions - negative numbers, or
 * position + 1000 - which is the kind of workaround that eventually ships to
 * production and stays. DEFERRABLE INITIALLY IMMEDIATE keeps the ordinary
 * insert checked at once, and lets a reorder say SET CONSTRAINTS
 * course_item_position_once DEFERRED and be checked when it commits.
 */
ALTER TABLE course_item
  ADD CONSTRAINT course_item_position_once
  UNIQUE (tenant_id, course_id, position) DEFERRABLE INITIALLY IMMEDIATE;

-- "Which courses use this video", asked before anything is retired.
CREATE INDEX course_item_content_idx ON course_item (tenant_id, content_item_id);

/*
 * A course cannot contain content the school has not approved.
 *
 * Without this the approval gate is decoration: nothing would stop a teacher
 * dropping the model's unreviewed auto-notes straight into a playlist forty
 * children are enrolled in, and the administrator's queue would be a screen
 * that describes content already in use. Cross-table, so a trigger - and the
 * message names the content, because the teacher who hits this needs to know
 * what to go and get approved.
 */
CREATE FUNCTION course_item_content_is_approved() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  state text;
  name  text;
BEGIN
  SELECT school_review_state, title INTO state, name
    FROM content_item WHERE id = NEW.content_item_id;

  IF state <> 'approved' THEN
    RAISE EXCEPTION
      'content "%" is % and cannot be put in a course', name, state
      USING ERRCODE = 'check_violation',
            HINT = 'A school administrator approves library content before children are assigned it.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER course_item_approved_content_only
  BEFORE INSERT OR UPDATE OF content_item_id ON course_item
  FOR EACH ROW EXECUTE FUNCTION course_item_content_is_approved();

-- ------------------------------------------------------------- the enrolment

/*
 * A child working through a course.
 *
 * One row per child per course, which is what makes enrolling replay-safe: the
 * teacher's "assign to 8-C" pressed twice on a bad connection produces one
 * enrolment each, not two.
 */
CREATE TABLE course_enrolment (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  course_id     uuid NOT NULL,
  student_id    uuid NOT NULL,

  /*
   * How they came to be enrolled. 'section' is the whole class being assigned,
   * 'manual' is a teacher adding one child, 'self' is a student taking
   * something optional from the library.
   *
   * Worth a column because the three answer different questions: a course with
   * forty section enrolments and no self-enrolments is compulsory, and the
   * reverse is a course nobody was told to do and some chose to.
   */
  source        text NOT NULL DEFAULT 'section',

  enrolled_at   timestamptz NOT NULL DEFAULT now(),
  enrolled_by_user_id uuid,

  status        text NOT NULL DEFAULT 'active',
  completed_at  timestamptz,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT course_enrolment_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT course_enrolment_course_fk
    FOREIGN KEY (tenant_id, course_id) REFERENCES course (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT course_enrolment_student_fk
    FOREIGN KEY (tenant_id, student_id) REFERENCES student (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT course_enrolment_enroller_fk
    FOREIGN KEY (tenant_id, enrolled_by_user_id) REFERENCES app_user (tenant_id, id)
    ON DELETE SET NULL (enrolled_by_user_id),

  CONSTRAINT course_enrolment_tenant_scoped_key UNIQUE (tenant_id, id),
  CONSTRAINT course_enrolment_one_per_student UNIQUE (tenant_id, course_id, student_id),

  CONSTRAINT course_enrolment_source_known CHECK (source IN ('section', 'manual', 'self')),
  CONSTRAINT course_enrolment_status_known
    CHECK (status IN ('active', 'completed', 'withdrawn')),
  -- Completed means a date, and a date means completed. A withdrawn enrolment
  -- with a completion date reads as a child who both finished and did not.
  CONSTRAINT course_enrolment_completed_has_a_date
    CHECK ((status = 'completed') = (completed_at IS NOT NULL)),
  CONSTRAINT course_enrolment_completed_after_enrolled
    CHECK (completed_at IS NULL OR completed_at >= enrolled_at)
);

CREATE TRIGGER course_enrolment_touch BEFORE UPDATE ON course_enrolment
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- "What is this child enrolled in", the parent and student app's home screen.
CREATE INDEX course_enrolment_student_idx
  ON course_enrolment (tenant_id, student_id, status);

-- "Who is in this course and how many have finished", the teacher's screen.
CREATE INDEX course_enrolment_course_idx
  ON course_enrolment (tenant_id, course_id, status);

-- -------------------------------------------------------------- the progress

/*
 * How far a child got, written from a phone that may have been offline.
 *
 * Keyed on the child and the content rather than on the enrolment, because
 * "did this child watch the quadratics video" is one fact. The same video sits
 * in a Grade 10 course and in next term's revision course, and two progress
 * rows would give two answers to a question that has one. Course completion is
 * then a join: every required course_item with a completed progress row.
 *
 * Replays are safe by construction rather than by the caller's care. The
 * natural key prevents the duplicate; the high-water mark absorbs a packet that
 * arrives out of order; and once completed_at is set nothing clears it. The
 * idempotency key is kept for the same reason attendance_mark keeps one - to
 * tell "the same packet again" from "the child watched more" when somebody is
 * reading the trail during a dispute.
 */
CREATE TABLE content_progress (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  student_id    uuid NOT NULL,
  content_item_id uuid NOT NULL,

  /*
   * The furthest point reached, in milliseconds. A high-water mark, not a
   * cursor: the trigger below only ever lets it move forward, so a late packet
   * from earlier in the film cannot rewind a child's progress.
   *
   * Zero for untimed content, where completed_at carries the whole answer.
   */
  furthest_position_ms bigint NOT NULL DEFAULT 0,

  /*
   * Total time actually spent, which is a different number and the one the
   * dashboard reports as "LMS activity · 24 h" and the risk model reads as
   * "LMS time down 41% vs class median". It can exceed the media's length,
   * because a child who watches the hard part three times has spent that time.
   */
  watched_ms    bigint NOT NULL DEFAULT 0,

  first_opened_at timestamptz NOT NULL DEFAULT now(),
  completed_at  timestamptz,

  /*
   * The checkpoint result, where the content is a checkpoint. A percentage
   * rather than a mark out of the paper's total, because the total differs per
   * checkpoint and the only cross-checkpoint question anybody asks is "how did
   * this child do".
   *
   * This is auto-marked multiple choice inside a lesson, not an exam: exam
   * marks belong to S3-DAT-02 and go nowhere near this table.
   */
  score_percent int,
  attempts      int NOT NULL DEFAULT 0,

  /*
   * What the device said and when we heard it. client_ts is a phone's clock -
   * untrusted, never ordered by, kept because a child or a teacher disputing a
   * record needs to see what their own device claimed. Same reasoning, same
   * wording as attendance_mark.
   */
  last_client_ts timestamptz NOT NULL,
  synced_at     timestamptz NOT NULL DEFAULT now(),

  last_idempotency_key text NOT NULL,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT content_progress_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT content_progress_student_fk
    FOREIGN KEY (tenant_id, student_id) REFERENCES student (tenant_id, id) ON DELETE CASCADE,
  -- RESTRICT: content a child has worked through cannot be deleted. The
  -- engagement flag a teacher acts on is computed from these rows, and deleting
  -- the content would quietly change what the flag said last week.
  CONSTRAINT content_progress_content_fk
    FOREIGN KEY (tenant_id, content_item_id) REFERENCES content_item (tenant_id, id)
    ON DELETE RESTRICT,

  CONSTRAINT content_progress_tenant_scoped_key UNIQUE (tenant_id, id),
  -- The natural key, and what makes a replay a replay.
  CONSTRAINT content_progress_one_per_student
    UNIQUE (tenant_id, student_id, content_item_id),

  CONSTRAINT content_progress_position_not_negative CHECK (furthest_position_ms >= 0),
  CONSTRAINT content_progress_watched_not_negative CHECK (watched_ms >= 0),
  CONSTRAINT content_progress_score_is_a_percentage
    CHECK (score_percent IS NULL OR (score_percent >= 0 AND score_percent <= 100)),
  CONSTRAINT content_progress_attempts_not_negative CHECK (attempts >= 0),
  -- A score with no attempt is a mark from an exam nobody sat.
  CONSTRAINT content_progress_score_needs_an_attempt
    CHECK (score_percent IS NULL OR attempts > 0),
  CONSTRAINT content_progress_completed_after_opened
    CHECK (completed_at IS NULL OR completed_at >= first_opened_at),
  CONSTRAINT content_progress_idempotency_key_present
    CHECK (btrim(last_idempotency_key) <> ''),
  /*
   * A device whose clock has run away is a bug worth seeing rather than a row
   * worth keeping. The same year-either-side window attendance_mark uses, and
   * measured against synced_at because there is no date column here to anchor
   * it to.
   */
  CONSTRAINT content_progress_client_ts_plausible
    CHECK (last_client_ts > synced_at - interval '365 days'
       AND last_client_ts < synced_at + interval '365 days')
);

CREATE TRIGGER content_progress_touch BEFORE UPDATE ON content_progress
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMENT ON TABLE content_progress IS
  'One row per child per content item. Written from devices that may have been offline; a late packet is absorbed, never an error.';
COMMENT ON COLUMN content_progress.last_client_ts IS
  'The device clock. Untrusted, never ordered by, kept for disputes.';

-- "Who has watched this", which is how a teacher sees who has not.
CREATE INDEX content_progress_content_idx
  ON content_progress (tenant_id, content_item_id, completed_at);

-- The engagement number on the dashboard and in the risk model: what this
-- child has done recently.
CREATE INDEX content_progress_student_recent_idx
  ON content_progress (tenant_id, student_id, synced_at DESC);

-- "Started and not finished", the only list the student app's home screen
-- wants. Partial, because in a used library most rows are finished.
CREATE INDEX content_progress_unfinished_idx
  ON content_progress (tenant_id, student_id)
  WHERE completed_at IS NULL;

/*
 * Progress only moves forward, and a replay is a no-op rather than an error.
 *
 * Three guards, all silent, and the silence is the decision.
 * attendance_mark's equivalent trigger RAISEs when a bus feed tries to overrule
 * a teacher, because a feed that quietly stops writing is a feed nobody notices
 * has stopped mattering. Here the opposite holds: a phone on a corridor wifi
 * replaying a three-minute packet after a nine-minute one is the normal case,
 * not an anomaly, and an exception there either stalls the sync queue or
 * teaches it to drop rows - both of which lose data that clamping keeps.
 *
 * The clamp against the media's length is here too rather than in a CHECK,
 * because the length lives in another table. A player that reports a position
 * past the end of the film - a seek bug, a re-encoded shorter file - must not
 * leave a child showing 110% watched.
 */
CREATE FUNCTION content_progress_only_moves_forward() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  limit_ms bigint;
BEGIN
  SELECT duration_seconds::bigint * 1000 INTO limit_ms
    FROM content_item WHERE id = NEW.content_item_id;

  -- Untimed content has no ceiling to clamp against; completed_at is the whole
  -- answer there, and a position of zero is the honest value.
  IF limit_ms IS NOT NULL AND NEW.furthest_position_ms > limit_ms THEN
    NEW.furthest_position_ms := limit_ms;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.furthest_position_ms < OLD.furthest_position_ms THEN
      NEW.furthest_position_ms := OLD.furthest_position_ms;
    END IF;

    -- Time spent accumulates. A device re-sending a smaller total is a device
    -- that lost its local tally, not a child who un-watched a lesson.
    IF NEW.watched_ms < OLD.watched_ms THEN
      NEW.watched_ms := OLD.watched_ms;
    END IF;

    -- Finished is finished. The one-way door: a stale packet from before the
    -- end of the lesson cannot un-complete it, and neither can a handler that
    -- builds its UPDATE from a partial payload.
    IF NEW.completed_at IS NULL THEN
      NEW.completed_at := OLD.completed_at;
    END IF;

    -- And the best attempt stands, for the same reason.
    IF NEW.score_percent IS NULL
       OR (OLD.score_percent IS NOT NULL AND NEW.score_percent < OLD.score_percent) THEN
      NEW.score_percent := OLD.score_percent;
    END IF;

    IF NEW.attempts < OLD.attempts THEN
      NEW.attempts := OLD.attempts;
    END IF;
  END IF;

  /*
   * A completion that predates the row.
   *
   * first_opened_at defaults to now() - the moment we heard about this child
   * and this lesson - while completed_at comes from the device. A phone that
   * was in a bag all weekend reports on Monday that the lesson was finished on
   * Saturday, and that is the case this whole module is built for. So the open
   * time moves back to meet it: a lesson that was completed at a time was
   * opened no later than that, which is the only reading of those two facts
   * that is not a contradiction.
   *
   * This runs before content_progress_completed_after_opened is checked,
   * because BEFORE triggers fire first - and without it that constraint would
   * reject precisely the offline sync it was written to keep honest.
   */
  IF NEW.completed_at IS NOT NULL AND NEW.completed_at < NEW.first_opened_at THEN
    NEW.first_opened_at := NEW.completed_at;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER content_progress_monotonic
  BEFORE INSERT OR UPDATE ON content_progress
  FOR EACH ROW EXECUTE FUNCTION content_progress_only_moves_forward();

-- -------------------------------------------------------------------- RLS

/*
 * ENABLE and FORCE on all six, which rls.test.mjs checks for every table in the
 * schema. ENABLE exempts the table owner; FORCE does not. It changes nothing
 * while the owner is a superuser and it is what makes the schema correct the day
 * the owner is an ordinary role.
 */
ALTER TABLE content_item           ENABLE ROW LEVEL SECURITY;
ALTER TABLE content_item           FORCE  ROW LEVEL SECURITY;
ALTER TABLE content_transcript_cue ENABLE ROW LEVEL SECURITY;
ALTER TABLE content_transcript_cue FORCE  ROW LEVEL SECURITY;
ALTER TABLE course                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE course                 FORCE  ROW LEVEL SECURITY;
ALTER TABLE course_item            ENABLE ROW LEVEL SECURITY;
ALTER TABLE course_item            FORCE  ROW LEVEL SECURITY;
ALTER TABLE course_enrolment       ENABLE ROW LEVEL SECURITY;
ALTER TABLE course_enrolment       FORCE  ROW LEVEL SECURITY;
ALTER TABLE content_progress       ENABLE ROW LEVEL SECURITY;
ALTER TABLE content_progress       FORCE  ROW LEVEL SECURITY;

/*
 * All six get the same policy: this tenant's rows, and no others.
 *
 * INCLUDING content_item, AND THAT IS A DECISION WORTH READING.
 *
 * The prototype's library has a Network tab, it shows "Ms. Bhatia · Greenfield"
 * on a card in another school's console, and "open content network" is in the
 * screen's own subtitle. The obvious way to serve that is a second permissive
 * policy here - FOR SELECT, USING visibility = 'network' - because Postgres ORs
 * permissive policies together and it would take four lines.
 *
 * It is not done, on purpose. CLAUDE.md's floor is that a cross-tenant read
 * returns zero rows, and every test and every reviewer in this repository
 * checks that by asking whether a session can see a row it does not own. A
 * second policy on this table makes the answer "no, except here", and the next
 * person to add a column to content_item has to know that before they add it.
 * Worse, the handoff still lists "is cross-school LMS content moderated
 * centrally by us or only by the uploading school?" as an OPEN question, and
 * docs/design/README.md still carries it as open - so this would be settling a
 * decision somebody else owns by weakening the one invariant the whole schema
 * is built on. The review states above record the intent without acting on it:
 * a row can be marked approved-for-network today and nothing can read it across
 * a tenant boundary, which is the honest position while the question is open.
 *
 * The two ways to serve the Network tab once it is answered, for whoever picks
 * this up: a platform-owned catalogue table in the platform tenant that network
 * content is copied into on approval (0025 already established a platform
 * tenant), or copy-on-import, where a school adding a network video gets its
 * own content_item row with an imported_from reference. Both keep the floor
 * intact. Neither is this item's scope.
 */
CREATE POLICY content_item_isolation ON content_item
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY content_transcript_cue_isolation ON content_transcript_cue
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY course_isolation ON course
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY course_item_isolation ON course_item
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY course_enrolment_isolation ON course_enrolment
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY content_progress_isolation ON content_progress
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- ----------------------------------------------------------------- grants

-- A draft nobody approved and nobody used can be thrown away. The RESTRICT
-- foreign keys from course_item and content_progress are what stop that being
-- a way to delete something children are working through.
GRANT SELECT, INSERT, UPDATE, DELETE ON content_item TO ai_school_app;

-- DELETE on purpose. A transcript is regenerated wholesale, and the long
-- comment on the table says why that is right here and wrong for a certificate.
GRANT SELECT, INSERT, UPDATE, DELETE ON content_transcript_cue TO ai_school_app;

GRANT SELECT, INSERT, UPDATE, DELETE ON course TO ai_school_app;
-- A playlist is edited, which includes taking an item out of it.
GRANT SELECT, INSERT, UPDATE, DELETE ON course_item TO ai_school_app;

/*
 * No DELETE on an enrolment or on progress.
 *
 * A child who was taken off a course is status = 'withdrawn', which keeps the
 * fact that they were on it; deleting the row leaves a child who was never
 * enrolled and no way to tell that from one who never was. Progress is the same
 * argument with more at stake: "low LMS engagement" is a flag a teacher acts on
 * and a parent is told about, and a module that can delete the rows behind it
 * can change what it said last week.
 */
GRANT SELECT, INSERT, UPDATE ON course_enrolment TO ai_school_app;
GRANT SELECT, INSERT, UPDATE ON content_progress TO ai_school_app;
