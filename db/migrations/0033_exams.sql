-- Exams, the papers they are set from, and the bank the questions come out of.
--
-- The handoff gives this area five steps and one route that matters:
--
--   POST /api/v1/exams/papers/:id/generate
--     "Returns draft items + blueprint match, unconfirmed"
--   PATCH /api/v1/ai/proposals/:id/confirm
--     "The only path that commits AI output"
--
-- and the walkthrough spells the wizard out: the teacher fixes the blueprint,
-- the model fills inside it, the teacher swaps and locks and rewords, the HOD
-- signs off, and the paper is sealed until the exam date. "Marks posted: never
-- committed without a named person."
--
-- That is the whole shape, and five departures from the obvious version follow
-- from it.
--
-- **A model cannot reach a signed-off paper.** This is the project's second
-- non-negotiable and the only place in the schema where it has teeth rather
-- than good intentions. Every question carries where it came from, and an item
-- a model drafted carries the proposal it came out of; the sign-off guard
-- counts the ones no person confirmed and refuses the transition while any
-- remain. The gate is at sign-off rather than at insert because a draft has to
-- be storable - that is what the teacher reviews - and a CHECK that demanded a
-- confirmation on the way in would mean the model's output could never be
-- written down at all, which is not the rule. The rule is that nothing a model
-- wrote becomes a paper a child sits without somebody's name on it.
--
-- **A signed-off paper is sealed by the database, not by a screen.** "No edits
-- after sign-off without a new version." A status column records that a paper
-- was signed off and stops nothing; a trigger refuses the UPDATE, refuses the
-- DELETE, and refuses adding, changing or removing a question. Changing one's
-- mind is a new version pointing back at the old one, which keeps both papers
-- and both signatures - the thing a board asks for when a paper leaks.
--
-- **The blueprint is columns and constrained, because "96% blueprint match" is
-- a number somebody reports.** A difficulty mix that does not sum to 100 and a
-- chapter weightage that does not sum to 100 are not blueprints, and a match
-- percentage computed against one is arithmetic on nonsense. The totals are
-- CHECKs. The total marks is checked against the sum of the questions at
-- sign-off, for the reason 0014 gives about payroll: a total that can disagree
-- with its lines eventually does, and here the person who notices is a child
-- holding an 80-mark paper worth 74.
--
-- **The bank keeps how each item behaved, not just what it says.** "Retired
-- items skipped - poor discrimination in past use" and "each keeps its
-- historical difficulty" are both claims about columns that have to exist
-- before the first paper is generated, because they are measured over years.
-- Authored difficulty and observed difficulty are separate columns on purpose:
-- the first is what a teacher thought, the second is what the children did,
-- and the gap between them is the only interesting thing in the table.
--
-- **The embedding is in the row and the model that made it is beside it.** A
-- vector column with no record of which model produced it is unusable the
-- first time the model changes: two embedding spaces in one column do not
-- error, they return confident nonsense. The dimension is in the type so that
-- a vector from the wrong model is refused by Postgres rather than stored and
-- searched.
--
-- ---------------------------------------------------------------------------
--
-- Two things this migration cannot do, written down rather than papered over.
--
-- **There is no `subject` table.** Grep the migrations: `class` and `section`
-- have been there since 0006, the thing they are taught has not. S1-DAT-10
-- owns it and has not shipped, and S3-DAT-02 does not declare a dependency on
-- it. A paper is for a subject, so `subject_id` is here as a bare uuid with no
-- foreign key - the same compromise `student.transport_route_id` made in 0006
-- for the same reason. It is a real hole: a uuid with no composite foreign key
-- can be written pointing at another school's subject and nothing stops it.
-- When S1-DAT-10 lands, the two ALTER TABLE statements that close it are named
-- in the comments on the columns below.
--
-- **There is no `ai_proposal` table either.** 0017 names 'ai_proposal' as an
-- approvable entity_type and nothing creates the table. `ai_proposal_id` is
-- likewise a bare uuid, NOT NULL for anything a model wrote, so the row that
-- commits the model's output always names the proposal it was committed from
-- even before there is a table to join to.

-- ---------------------------------------------------------------- pgvector

/*
 * Confirmed available: vector 0.8.6 on the 16.x image. IF NOT EXISTS because
 * this is the first migration to need it and should not be the last - 0014
 * does the same for btree_gist.
 */
CREATE EXTENSION IF NOT EXISTS vector;

-- ------------------------------------------------------- blueprint helpers

/*
 * The chapter weightage's total, so a CHECK can insist on one.
 *
 * A CHECK cannot contain a subquery, which is why this is a function rather
 * than three lines of SQL in the constraint. IMMUTABLE because it reads
 * nothing but its argument - a CHECK calling a volatile function would be
 * re-evaluated at times nobody intends.
 *
 * A value that is not a number raises invalid_text_representation from the
 * cast rather than a check violation. Deliberate: {"Quadratics": "lots"} is
 * not a weightage that failed to add up, it is not a weightage, and the error
 * should say so rather than being rounded into the arithmetic complaint.
 */
CREATE FUNCTION exam_blueprint_weightage_total(weightage jsonb) RETURNS numeric AS $$
  SELECT coalesce(sum(value::numeric), 0) FROM jsonb_each_text(weightage);
$$ LANGUAGE sql IMMUTABLE STRICT;

-- -------------------------------------------------------------------- exam

/*
 * An exam: one class, one term, one window of dates.
 *
 * No branch_id, following `section` in 0006 rather than `admission_application`
 * in 0013. An exam hangs off a class and a class carries the branch, so the
 * branch is one join away and answerable. Storing it here would create a
 * column the database cannot keep in agreement with the class's own branch -
 * `class` has a unique key on (tenant_id, id) and not on (tenant_id,
 * branch_id, id), so there is no composite foreign key that would tie the two
 * together, and a branch_id that can silently disagree with the class is worse
 * than a join.
 */
CREATE TABLE exam (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  class_id      uuid NOT NULL,

  -- "2026-27", the same string `class` carries, repeated here because an exam
  -- is reported by year and the join to get it is the one every report makes.
  academic_year text NOT NULL,

  -- "Term 2", "Unit Test 1", "Pre-board". Nullable, because a surprise unit
  -- test belongs to no term and inventing one for it is a lie in a column.
  term_label    text,

  -- What the school calls this exam on the notice board.
  name          text NOT NULL,

  starts_on     date NOT NULL,
  ends_on       date NOT NULL,

  /*
   * When marks for this exam went on the record, and whose name is on them.
   *
   * "Marks posted: after sign-off. Never committed without a named person."
   * The marks themselves are not here - they are S3-DAT-03's transcript - but
   * the moment somebody took responsibility for them is an exam-level fact and
   * belongs beside the exam. A label rather than a foreign key to app_user,
   * for the reason audit_event and approval_request both give: the record has
   * to stay readable after the account is deleted.
   */
  marks_posted_at       timestamptz,
  marks_posted_by_label text,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT exam_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT exam_class_same_tenant
    FOREIGN KEY (tenant_id, class_id) REFERENCES class (tenant_id, id) ON DELETE RESTRICT,

  CONSTRAINT exam_tenant_scoped_key UNIQUE (tenant_id, id),

  -- Two exams in one class and year cannot share a name, because a mark sheet
  -- headed "Term 2" that matches two exams is a mark sheet nobody can file.
  CONSTRAINT exam_unique_per_class UNIQUE (tenant_id, class_id, academic_year, name),

  CONSTRAINT exam_window_ordered CHECK (ends_on >= starts_on),

  -- Posted-and-nameless and named-but-not-posted are both half a fact.
  CONSTRAINT exam_marks_posted_names_a_person
    CHECK ((marks_posted_at IS NULL) = (marks_posted_by_label IS NULL))
);

CREATE TRIGGER exam_set_updated_at BEFORE UPDATE ON exam
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- The exams screen: one class, newest first.
CREATE INDEX exam_class_idx ON exam (tenant_id, class_id, starts_on DESC);

-- ---------------------------------------------------------- question bank

/*
 * The bank. "212 items, difficulty tagged" on the library card, and the place
 * step two of the wizard draws from before it generates anything.
 */
CREATE TABLE question_bank_item (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,

  /*
   * Which branch owns it, or NULL for the whole school.
   *
   * The library card says "Scope: School" against a bank, and a school with
   * four campuses genuinely shares a Mathematics bank while a campus that
   * writes its own Hindi items does not want them on the other three. NULL
   * means school-wide, the same way approval_request's nullable branch_id
   * means a decision that is not a branch's.
   */
  branch_id     uuid,

  /*
   * The subject.
   *
   * No foreign key: there is no subject table. S1-DAT-10 owns it. The ALTER
   * that closes this once it exists is
   *
   *   ALTER TABLE question_bank_item ADD CONSTRAINT question_bank_item_subject_same_tenant
   *     FOREIGN KEY (tenant_id, subject_id) REFERENCES subject (tenant_id, id) ON DELETE RESTRICT;
   *
   * and until then a uuid here can point at another school's subject. Said
   * plainly because the alternative is a reader assuming the composite key
   * pattern holds everywhere in this file, and it does not hold here.
   */
  subject_id    uuid NOT NULL,

  -- "Quadratics", "Surds and radicals". Free text: a chapter is the board's
  -- word for part of a syllabus, and the syllabus is not ours to enumerate.
  chapter       text NOT NULL,
  topic         text,

  question_type text NOT NULL,
  difficulty    text NOT NULL,

  -- Bloom's 1-6, which the wizard offers as "levels 2-5". Nullable because a
  -- bank imported from a textbook arrives without it and refusing the import
  -- is worse than an honest null.
  bloom_level   int,

  marks         int NOT NULL,

  /*
   * The language the item is written in, as an ISO 639-1 code.
   *
   * "Language simplified for Hindi medium" is a review action in the wizard,
   * and a Hindi-medium section sitting a paper drawn from an English bank is
   * the failure this column exists to make visible. Also the reason the
   * embedding below has to come from a multilingual model: an English vector
   * and a Hindi vector from different models are not comparable, and the
   * similarity search would quietly return only one medium's items.
   */
  medium        text NOT NULL DEFAULT 'en',

  prompt        text NOT NULL,

  -- MCQ choices, as an array of objects. jsonb because the shape varies -
  -- four options, five, one with an image reference - and because nothing
  -- queries inside it.
  options       jsonb,

  answer_key    text NOT NULL,
  -- The worked example the teacher pins in the class channel.
  solution      text,

  /*
   * Where this item came from. The first half of the non-negotiable.
   *
   * 'school_authored' is a teacher typing. 'imported' is a textbook or a
   * board's past paper. 'ai_drafted' is a model, and an item marked so must
   * name the proposal it came out of - see the CHECK below - so that the trail
   * from a question on a paper back to the generation that produced it is a
   * column rather than a guess.
   */
  origin        text NOT NULL,

  /*
   * The ai_proposal this item was committed from.
   *
   * No foreign key: there is no ai_proposal table. 0017 names 'ai_proposal' as
   * an approvable entity_type and the table itself is owed by the AI slice.
   * The ALTER that closes this is the obvious one, and the column is here now
   * because adding it later means a migration plus a backfill of rows whose
   * provenance has by then been lost.
   */
  ai_proposal_id uuid,

  /*
   * Whether anybody has accepted it. The second half of the non-negotiable.
   *
   * 'draft' is written and unreviewed - which is where everything a model
   * produced starts, and where it stays until a person with a name approves
   * it. 'approved' is in circulation. 'retired' is "skipped: poor
   * discrimination in past use" - kept rather than deleted, because a paper
   * from 2024 points at it and a mark sheet that cannot show its question is
   * not a mark sheet.
   */
  review_state  text NOT NULL DEFAULT 'draft',

  approved_by_label text,
  approved_at       timestamptz,

  retired_at     timestamptz,
  retired_reason text,

  /*
   * How the item has behaved, which is the half of a bank that cannot be
   * typed in.
   *
   * observed_difficulty_pct is the proportion of children who got it right,
   * which is the measured difficulty as against the authored `difficulty`
   * above. The two are separate columns because the gap between what a
   * teacher thought and what the class did is the only interesting number in
   * this table, and overwriting one with the other destroys it.
   *
   * discrimination is the point-biserial correlation between getting this item
   * right and doing well overall, in [-1, 1]. Near zero means the item sorts
   * nobody; negative means the children who understood the subject got it
   * wrong, which is almost always a badly worded question. This is the column
   * "retired items skipped" reads.
   */
  times_used              int NOT NULL DEFAULT 0,
  observed_difficulty_pct numeric(5, 2),
  discrimination          numeric(4, 3),

  /*
   * The embedding, and the model that produced it.
   *
   * 768 dimensions, fixed in the type. The wizard's "pulls from the bank
   * first, generates new items only for gaps" is a similarity search: given a
   * blueprint slot, find the bank items that already cover it. That is what
   * this column is for, and it is the only reason pgvector is in this schema.
   *
   * The dimension is in the type rather than left open (`vector` with no
   * length) so that a vector from a different model is refused by Postgres on
   * the way in. The failure it prevents is the quiet one: two embedding spaces
   * in one column do not error when queried, they return plausible-looking
   * neighbours that mean nothing, and nobody notices because the results are
   * still questions about mathematics. Changing models is therefore a
   * migration - a new column, a backfill, a swap - and that is the correct
   * amount of ceremony for an operation that invalidates every vector in the
   * table.
   *
   * embedding_model is the name and version of what produced it, kept beside
   * the vector rather than in a config file, because the question the day
   * after a model upgrade is "which rows still need re-embedding" and that is
   * a WHERE clause only if the answer is in the row.
   */
  embedding       vector(768),
  embedding_model text,
  embedded_at     timestamptz,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT question_bank_item_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT question_bank_item_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,

  -- A subject belongs to a school, and so does the thing that examines it.
  -- The composite key is what makes a reference to another school's subject
  -- unwritable rather than merely unlikely.
  CONSTRAINT question_bank_item_subject_same_tenant
    FOREIGN KEY (tenant_id, subject_id) REFERENCES subject (tenant_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT question_bank_item_tenant_scoped_key UNIQUE (tenant_id, id),

  CONSTRAINT question_bank_item_question_type_known
    CHECK (question_type IN ('mcq', 'short', 'long', 'case')),
  CONSTRAINT question_bank_item_difficulty_known
    CHECK (difficulty IN ('easy', 'medium', 'hard')),
  CONSTRAINT question_bank_item_bloom_level_range
    CHECK (bloom_level IS NULL OR bloom_level BETWEEN 1 AND 6),
  CONSTRAINT question_bank_item_marks_positive CHECK (marks > 0),
  CONSTRAINT question_bank_item_medium_shape CHECK (medium ~ '^[a-z]{2}$'),

  CONSTRAINT question_bank_item_origin_known
    CHECK (origin IN ('school_authored', 'imported', 'ai_drafted')),
  CONSTRAINT question_bank_item_review_state_known
    CHECK (review_state IN ('draft', 'approved', 'retired')),

  /*
   * Anything a model wrote names the proposal it came from.
   *
   * Without this, provenance is a word in a column: an item could claim
   * 'ai_drafted' and point at nothing, and the trail from a question on a
   * child's paper back to the generation that produced it would end here.
   */
  CONSTRAINT question_bank_item_ai_draft_names_its_proposal
    CHECK (origin <> 'ai_drafted' OR ai_proposal_id IS NOT NULL),

  /*
   * An approved item has a person's name on it.
   *
   * This is where "AI proposes, a human commits" stops being a slogan. A model
   * can write a row in this table; it cannot approve one, because approving
   * one means setting a label and a timestamp that only a person has.
   */
  CONSTRAINT question_bank_item_approval_names_a_person
    CHECK (review_state <> 'approved'
           OR (approved_by_label IS NOT NULL AND approved_at IS NOT NULL)),

  -- And the other direction, which is the half that is easy to leave out: a
  -- draft carrying an approval reads as reviewed and is not.
  CONSTRAINT question_bank_item_draft_carries_no_approval
    CHECK (review_state <> 'draft' OR approved_at IS NULL),

  CONSTRAINT question_bank_item_retired_has_a_time
    CHECK ((review_state = 'retired') = (retired_at IS NOT NULL)),

  -- An MCQ with one option is not a multiple choice question. Two is the
  -- floor a real paper never sits on, and it is the floor worth enforcing.
  CONSTRAINT question_bank_item_mcq_has_options
    CHECK (question_type <> 'mcq'
           OR (options IS NOT NULL
               AND jsonb_typeof(options) = 'array'
               AND jsonb_array_length(options) >= 2)),

  CONSTRAINT question_bank_item_times_used_not_negative CHECK (times_used >= 0),
  CONSTRAINT question_bank_item_observed_difficulty_range
    CHECK (observed_difficulty_pct IS NULL OR observed_difficulty_pct BETWEEN 0 AND 100),
  CONSTRAINT question_bank_item_discrimination_range
    CHECK (discrimination IS NULL OR discrimination BETWEEN -1 AND 1),

  /*
   * A vector, the model that made it and when: all three or none.
   *
   * An embedding whose model is unknown cannot be compared to anything, so it
   * is not an embedding, it is 768 numbers. num_nonnulls rather than three
   * pairwise CHECKs because the rule is about the group.
   */
  CONSTRAINT question_bank_item_embedding_names_its_model
    CHECK (num_nonnulls(embedding, embedding_model, embedded_at) IN (0, 3))
);

CREATE TRIGGER question_bank_item_set_updated_at BEFORE UPDATE ON question_bank_item
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Browsing the bank, which is how a teacher uses it: a subject, a chapter, a
-- difficulty, and nothing retired.
CREATE INDEX question_bank_item_browse
  ON question_bank_item (tenant_id, subject_id, chapter, difficulty)
  WHERE retired_at IS NULL;

-- The review queue: everything a model drafted and nobody has looked at. The
-- partial index is the whole point - the queue is tens of rows in a table of
-- thousands, and it is read on every visit to the screen.
CREATE INDEX question_bank_item_review_queue
  ON question_bank_item (tenant_id, created_at DESC)
  WHERE review_state = 'draft';

/*
 * The vector index: HNSW, cosine.
 *
 * **Why HNSW and not IVFFlat.** IVFFlat is trained: it clusters the vectors it
 * can see at build time into lists and searches the nearest few. Built here,
 * in a migration, against a table with no rows in it, it would produce a
 * single useless list and stay that way - every query scanning everything -
 * until somebody remembered to REINDEX after the bank was loaded. That is a
 * performance cliff with no error message and no owner, and this schema is
 * applied to empty databases by definition. HNSW builds incrementally: the
 * graph is correct after the first insert and after the hundred thousandth,
 * with no rebuild step for anybody to forget.
 *
 * The trade is real and worth naming. HNSW costs more to build per row, uses
 * more memory, and its index is larger than IVFFlat's for the same data. For a
 * question bank - thousands of items per school, written by hand over years,
 * read far more often than written - that is the cheap side of the trade. For
 * a table taking millions of rows a day it would not be.
 *
 * **Why cosine and not L2.** Sentence embeddings carry their meaning in
 * direction, not magnitude; L2 on vectors that are not unit-normalised ranks
 * partly by length, so a long question beats a relevant one. vector_cosine_ops
 * is the operator class `<=>` uses, and the index is only used by a query
 * written with that operator - an ORDER BY using `<->` against this index gets
 * a sequential scan and no warning.
 *
 * **What this index cannot do.** It is single-column: pgvector's HNSW takes no
 * leading scalar key, so tenant_id cannot be part of it. A top-k search is
 * therefore evaluated over every school's vectors and filtered to the caller's
 * tenant afterwards by row level security. That is correct - a cross-tenant
 * row cannot come back - but it is not complete: asking for the 10 nearest can
 * return fewer than 10 of your own, because the 10 nearest overall may belong
 * to somebody else. The query raises hnsw.ef_search and over-fetches to
 * compensate, which is a property of the query and not of the schema, so it is
 * written here where the next person looks.
 */
CREATE INDEX question_bank_item_embedding_hnsw
  ON question_bank_item USING hnsw (embedding vector_cosine_ops);

-- -------------------------------------------------------------- exam paper

/*
 * A paper: one exam, one subject, one set, one version.
 *
 * Sets A/B/C are the same blueprint shuffled, which is why set_label is on the
 * paper and not a column of booleans somewhere - three sets are three papers
 * that happen to agree about their blueprint.
 */
CREATE TABLE exam_paper (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  exam_id       uuid NOT NULL,

  /*
   * The subject. No foreign key, for the reason given at the top of this file
   * and on question_bank_item.subject_id. The ALTER owed once S1-DAT-10 lands:
   *
   *   ALTER TABLE exam_paper ADD CONSTRAINT exam_paper_subject_same_tenant
   *     FOREIGN KEY (tenant_id, subject_id) REFERENCES subject (tenant_id, id) ON DELETE RESTRICT;
   */
  subject_id    uuid NOT NULL,

  set_label     text NOT NULL DEFAULT 'A',

  /*
   * The version, and the paper it replaces.
   *
   * "No edits after sign-off without a new version." A signed-off paper is
   * sealed, so a correction is version 2 pointing at version 1 - which keeps
   * both papers, both sign-offs and both signatures. A mutable paper would
   * keep the last of those and lose the question of who sealed what.
   */
  version       int NOT NULL DEFAULT 1,
  supersedes_id uuid,

  -- ---- the blueprint: "teacher fixes the frame; the model only fills inside it"

  total_marks      int NOT NULL,
  duration_minutes int NOT NULL,

  /*
   * The difficulty mix, as whole percentages. The wizard's 30/50/20.
   *
   * Three columns rather than a jsonb blob because every one of them is read
   * by the generator and drawn as a bar on the screen, and because three
   * columns can be made to sum to 100 by a CHECK while a blob cannot be made
   * to without a function.
   */
  easy_pct      int NOT NULL DEFAULT 30,
  medium_pct    int NOT NULL DEFAULT 50,
  hard_pct      int NOT NULL DEFAULT 20,

  /*
   * Chapter weightage: {"Quadratics": 30, "Statistics": 20, ...}, percentages.
   *
   * jsonb because the keys are the board's chapter names and there is no table
   * of them - see the subject problem above, of which this is the next layer.
   * Empty by default, meaning a blueprint that does not constrain chapters;
   * non-empty it must sum to 100, because "chapter weightage within 2%" is
   * measured against it and a distribution that sums to 83 makes that number
   * meaningless rather than wrong.
   */
  chapter_weightage jsonb NOT NULL DEFAULT '{}'::jsonb,

  -- Which kinds of question the blueprint allows. An array rather than four
  -- booleans, so adding a kind is a value and not a column.
  question_types text[] NOT NULL DEFAULT ARRAY['mcq', 'short', 'long', 'case'],

  -- ---- the lifecycle

  /*
   * draft -> in_review -> signed_off, with withdrawn reachable from any of
   * them. The allowed moves are in the guard below rather than in a table of
   * transitions the way admissions does it, and the difference is deliberate:
   * admission pipelines genuinely differ between schools, which is why 0013
   * made them rows. A paper is either sealed or it is not. There is no school
   * for which sign-off means something else, and making it configurable would
   * be offering to switch the non-negotiable off.
   */
  status        text NOT NULL DEFAULT 'draft',

  drafted_by_label text,

  /*
   * The HOD's sign-off. "Sealed until 18 Sep. No edits after sign-off."
   *
   * sealed_until is the exam date, after which the paper may be shown. It is
   * required at sign-off because a sealed paper with no end to the seal is a
   * paper nobody can ever publish, and that failure is silent - the screen
   * just never offers the button.
   */
  signed_off_by_label text,
  signed_off_at       timestamptz,
  sealed_until        date,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT exam_paper_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT exam_paper_exam_same_tenant
    FOREIGN KEY (tenant_id, exam_id) REFERENCES exam (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT exam_paper_supersedes_same_tenant
    FOREIGN KEY (tenant_id, supersedes_id) REFERENCES exam_paper (tenant_id, id)
    ON DELETE RESTRICT,

  -- A subject belongs to a school, and so does the thing that examines it.
  -- The composite key is what makes a reference to another school's subject
  -- unwritable rather than merely unlikely.
  CONSTRAINT exam_paper_subject_same_tenant
    FOREIGN KEY (tenant_id, subject_id) REFERENCES subject (tenant_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT exam_paper_tenant_scoped_key UNIQUE (tenant_id, id),

  -- One version of one set of one subject's paper per exam. Without it, "set
  -- B version 2" names two documents and the invigilator photocopies either.
  CONSTRAINT exam_paper_version_unique
    UNIQUE (tenant_id, exam_id, subject_id, set_label, version),

  CONSTRAINT exam_paper_set_label_shape CHECK (set_label ~ '^[A-Z]$'),
  CONSTRAINT exam_paper_version_positive CHECK (version > 0),
  CONSTRAINT exam_paper_not_its_own_predecessor CHECK (supersedes_id IS DISTINCT FROM id),

  CONSTRAINT exam_paper_total_marks_positive CHECK (total_marks > 0),
  CONSTRAINT exam_paper_duration_positive CHECK (duration_minutes > 0),

  CONSTRAINT exam_paper_difficulty_mix_in_range
    CHECK (easy_pct BETWEEN 0 AND 100
           AND medium_pct BETWEEN 0 AND 100
           AND hard_pct BETWEEN 0 AND 100),
  -- A mix that does not sum to 100 is not a mix, and every number computed
  -- against it - starting with "blueprint match: 96%" - is arithmetic on it.
  CONSTRAINT exam_paper_difficulty_mix_sums
    CHECK (easy_pct + medium_pct + hard_pct = 100),

  CONSTRAINT exam_paper_weightage_is_an_object
    CHECK (jsonb_typeof(chapter_weightage) = 'object'),
  CONSTRAINT exam_paper_weightage_sums
    CHECK (chapter_weightage = '{}'::jsonb
           OR exam_blueprint_weightage_total(chapter_weightage) = 100),

  CONSTRAINT exam_paper_question_types_known
    CHECK (question_types <@ ARRAY['mcq', 'short', 'long', 'case']),
  CONSTRAINT exam_paper_question_types_present
    CHECK (cardinality(question_types) > 0),

  CONSTRAINT exam_paper_status_known
    CHECK (status IN ('draft', 'in_review', 'signed_off', 'withdrawn')),

  /*
   * A signed-off paper names who sealed it, when, and until when.
   *
   * One direction only. A paper withdrawn after sign-off keeps its signature -
   * that is the point of withdrawing rather than deleting - so the biconditional
   * would reject the row that records it most honestly.
   */
  CONSTRAINT exam_paper_signoff_names_a_person
    CHECK (status <> 'signed_off'
           OR (signed_off_by_label IS NOT NULL
               AND signed_off_at IS NOT NULL
               AND sealed_until IS NOT NULL)),

  -- And nothing before sign-off may carry one. A draft with a signature in it
  -- is a paper a screen can be tricked into treating as sealed.
  CONSTRAINT exam_paper_unsigned_carries_no_signature
    CHECK (status IN ('signed_off', 'withdrawn') OR signed_off_at IS NULL),

  CONSTRAINT exam_paper_seal_outlasts_signoff
    CHECK (sealed_until IS NULL OR signed_off_at IS NULL
           OR sealed_until >= signed_off_at::date)
);

CREATE TRIGGER exam_paper_set_updated_at BEFORE UPDATE ON exam_paper
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- The exam's papers, which is the list the studio screen draws.
CREATE INDEX exam_paper_exam_idx ON exam_paper (tenant_id, exam_id, status);
-- The sign-off queue: "HOD sign-off pending, R. Iyer notified 8 Sep".
CREATE INDEX exam_paper_review_queue
  ON exam_paper (tenant_id, created_at DESC)
  WHERE status = 'in_review';

-- --------------------------------------------------------- the paper's items

/*
 * One question on one paper.
 *
 * A row either points at a bank item or carries its own text, never both and
 * never neither. Both would be two questions in one row disagreeing about
 * which is printed; neither is a blank line on a paper worth marks.
 *
 * Carrying text rather than always pointing at the bank is not a shortcut. A
 * reworded item - "language simplified for Hindi medium" - is this paper's
 * wording and not a change to the bank, and writing it back to the bank would
 * silently alter every other paper that drew the same item. The bank item it
 * started from is kept in swapped_from_bank_item_id.
 */
CREATE TABLE exam_paper_item (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  paper_id      uuid NOT NULL,

  -- Q1, Q2, ... as printed.
  ordinal       int NOT NULL,

  bank_item_id  uuid,

  -- The question as it appears on this paper, when it is not a bank item.
  prompt        text,
  options       jsonb,
  answer_key    text,

  marks         int NOT NULL,

  /*
   * 'bank' - drawn from question_bank_item, which has its own review state.
   * 'teacher_written' - somebody typed it onto this paper.
   * 'ai_drafted' - a model wrote it, and nobody may sit it until a person
   * confirms it. The sign-off guard below is what makes that true.
   */
  origin        text NOT NULL,
  ai_proposal_id uuid,

  /*
   * "Locked items survive a regenerate. Everything else can be redrawn."
   *
   * A column rather than a client-side list, because regeneration is a server
   * operation against the same blueprint and the set of items the teacher
   * decided to keep has to outlive the browser tab they decided it in.
   */
  locked        boolean NOT NULL DEFAULT false,

  -- "Q18 Geometry proof: swapped, replaced with bank item #4471." What it was
  -- before, so a regenerate history is answerable from the paper.
  swapped_from_bank_item_id uuid,

  /*
   * The person who accepted this question onto the paper, and when.
   *
   * This is the single column the second non-negotiable rests on. An
   * ai_drafted item with this null is a model's output sitting in a draft,
   * which is allowed and necessary - it is what the teacher reviews. An
   * ai_drafted item with this null on a paper somebody tried to sign off is
   * the thing exam_paper_seal_guard refuses.
   *
   * Not enforced as a CHECK, deliberately. A CHECK demanding a confirmation on
   * every ai_drafted row would mean the model's draft could never be written
   * down at all, and the rule is not "a model may not write" - it is that
   * nothing a model wrote becomes a paper a child sits without a name on it.
   * That is a condition on the transition, so it lives in the trigger.
   */
  confirmed_by_label text,
  confirmed_at       timestamptz,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT exam_paper_item_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  /*
   * CASCADE, unlike everything else in this file.
   *
   * A paper's questions are part of the paper and mean nothing without it, so
   * deleting a draft paper takes its items with it rather than leaving the
   * caller to delete thirty rows in the right order. A signed-off paper cannot
   * be deleted at all - the guard below refuses it - so the cascade can never
   * reach a sealed item.
   */
  CONSTRAINT exam_paper_item_paper_same_tenant
    FOREIGN KEY (tenant_id, paper_id) REFERENCES exam_paper (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT exam_paper_item_bank_item_same_tenant
    FOREIGN KEY (tenant_id, bank_item_id)
    REFERENCES question_bank_item (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT exam_paper_item_swapped_from_same_tenant
    FOREIGN KEY (tenant_id, swapped_from_bank_item_id)
    REFERENCES question_bank_item (tenant_id, id) ON DELETE SET NULL (swapped_from_bank_item_id),

  CONSTRAINT exam_paper_item_tenant_scoped_key UNIQUE (tenant_id, id),

  /*
   * Q7 appears once on a paper.
   *
   * DEFERRABLE because reordering is the ordinary operation here - "swap,
   * reword, lock or reorder any question" - and swapping two ordinals in one
   * transaction collides at the first UPDATE against an immediate constraint.
   * INITIALLY IMMEDIATE so the ordinary single-row insert still fails at the
   * statement that caused it; a reorder asks for SET CONSTRAINTS DEFERRED and
   * is checked at COMMIT.
   */
  CONSTRAINT exam_paper_item_ordinal_unique
    UNIQUE (tenant_id, paper_id, ordinal) DEFERRABLE INITIALLY IMMEDIATE,

  CONSTRAINT exam_paper_item_ordinal_positive CHECK (ordinal > 0),
  CONSTRAINT exam_paper_item_marks_positive CHECK (marks > 0),

  CONSTRAINT exam_paper_item_origin_known
    CHECK (origin IN ('bank', 'teacher_written', 'ai_drafted')),

  -- A bank reference or a body, exactly one.
  CONSTRAINT exam_paper_item_bank_item_or_body
    CHECK ((bank_item_id IS NOT NULL) <> (prompt IS NOT NULL)),
  -- And the origin has to agree with which it is, so a row cannot claim it
  -- came from the bank while carrying text nobody reviewed.
  CONSTRAINT exam_paper_item_bank_origin_has_a_bank_item
    CHECK ((origin = 'bank') = (bank_item_id IS NOT NULL)),
  -- A question printed here needs its answer here. The answer key is an output
  -- of the wizard, and an item whose answer lives nowhere cannot be marked.
  CONSTRAINT exam_paper_item_body_has_an_answer
    CHECK (prompt IS NULL OR answer_key IS NOT NULL),

  CONSTRAINT exam_paper_item_ai_draft_names_its_proposal
    CHECK (origin <> 'ai_drafted' OR ai_proposal_id IS NOT NULL),

  CONSTRAINT exam_paper_item_confirmation_names_a_person
    CHECK ((confirmed_by_label IS NULL) = (confirmed_at IS NULL))
);

CREATE TRIGGER exam_paper_item_set_updated_at BEFORE UPDATE ON exam_paper_item
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- "Where else has this bank item been used?" - asked before retiring one, and
-- asked by the generator when it is avoiding repetition across sets.
CREATE INDEX exam_paper_item_bank_item_idx
  ON exam_paper_item (tenant_id, bank_item_id)
  WHERE bank_item_id IS NOT NULL;

-- ------------------------------------------------------------- the seal

/*
 * What sign-off means, enforced.
 *
 * Three jobs, in one function because they are one rule looked at from two
 * sides: a paper becomes sealed under conditions, and afterwards it does not
 * change.
 *
 *   1. The moves the lifecycle allows, and no others.
 *   2. At sign-off: no question a model wrote and nobody confirmed; no bank
 *      item that is not approved; and the marks adding up to the blueprint.
 *   3. After sign-off: nothing changes but withdrawal.
 *
 * Job 2 is the second non-negotiable. The handoff says the confirm endpoint is
 * "the only path that commits AI output", and an endpoint is a promise about
 * one deployment of one service. This is the same promise written where a
 * misrouted handler, a migration script and a psql session all have to keep
 * it.
 */
CREATE OR REPLACE FUNCTION exam_paper_seal_guard() RETURNS trigger AS $$
DECLARE
  unconfirmed int;
  unapproved  int;
  line_total  int;
BEGIN
  IF TG_OP = 'DELETE' THEN
    /*
     * A sealed paper is not deletable, which is also what protects its items:
     * exam_paper_item cascades from here, so without this the whole sealed
     * paper could be removed by deleting its parent and the cascade would
     * carry the questions out with it.
     */
    IF OLD.status = 'signed_off' THEN
      RAISE EXCEPTION 'A signed-off exam paper cannot be deleted'
        USING ERRCODE = 'check_violation',
              HINT = 'Withdraw it and supersede it with a new version. Both signatures are the record.';
    END IF;
    RETURN OLD;
  END IF;

  -- ---- after sign-off, nothing moves but withdrawal

  IF OLD.status = 'signed_off' THEN
    IF NEW.status NOT IN ('signed_off', 'withdrawn') THEN
      RAISE EXCEPTION 'A signed-off exam paper cannot go back to %', NEW.status
        USING ERRCODE = 'check_violation',
              HINT = 'No edits after sign-off without a new version.';
    END IF;

    /*
     * Column by column rather than NEW.* IS DISTINCT FROM OLD.*, because
     * set_updated_at has already moved updated_at by the time this runs and a
     * whole-row comparison would therefore reject every update including the
     * withdrawal this clause exists to allow.
     */
    IF (NEW.exam_id, NEW.subject_id, NEW.set_label, NEW.version, NEW.supersedes_id,
        NEW.total_marks, NEW.duration_minutes,
        NEW.easy_pct, NEW.medium_pct, NEW.hard_pct,
        NEW.chapter_weightage, NEW.question_types,
        NEW.signed_off_by_label, NEW.signed_off_at, NEW.sealed_until)
       IS DISTINCT FROM
       (OLD.exam_id, OLD.subject_id, OLD.set_label, OLD.version, OLD.supersedes_id,
        OLD.total_marks, OLD.duration_minutes,
        OLD.easy_pct, OLD.medium_pct, OLD.hard_pct,
        OLD.chapter_weightage, OLD.question_types,
        OLD.signed_off_by_label, OLD.signed_off_at, OLD.sealed_until)
    THEN
      RAISE EXCEPTION 'A signed-off exam paper is sealed'
        USING ERRCODE = 'check_violation',
              HINT = 'Supersede it with a new version. The sealed paper and its sign-off stay as they are.';
    END IF;

    RETURN NEW;
  END IF;

  -- ---- the moves the lifecycle allows

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NOT (
      (OLD.status = 'draft'     AND NEW.status IN ('in_review', 'withdrawn')) OR
      -- Sent back for more work: the ordinary outcome of a review.
      (OLD.status = 'in_review' AND NEW.status IN ('draft', 'signed_off', 'withdrawn')) OR
      (OLD.status = 'withdrawn' AND NEW.status = 'withdrawn')
    ) THEN
      RAISE EXCEPTION 'An exam paper cannot go from % to %', OLD.status, NEW.status
        USING ERRCODE = 'check_violation',
              HINT = 'draft -> in_review -> signed_off, and withdrawn from any of them.';
    END IF;
  END IF;

  -- ---- the gate

  IF NEW.status = 'signed_off' AND OLD.status <> 'signed_off' THEN
    SELECT count(*) INTO unconfirmed
      FROM exam_paper_item i
     WHERE i.tenant_id = NEW.tenant_id
       AND i.paper_id = NEW.id
       AND i.origin = 'ai_drafted'
       AND i.confirmed_at IS NULL;

    IF unconfirmed > 0 THEN
      RAISE EXCEPTION
        'An exam paper cannot be signed off with % question(s) a model wrote and nobody confirmed', unconfirmed
        USING ERRCODE = 'check_violation',
              HINT = 'Confirm each drafted question - exam_paper_item.confirmed_by_label - or take it off the paper.';
    END IF;

    /*
     * The same rule one level down. A bank item still in draft is a question
     * nobody approved, and drawing it onto a paper does not approve it - which
     * is exactly the hole an "it came from the bank, so it must be fine"
     * assumption leaves open. A retired item is caught by the same clause, and
     * "retired items skipped" becomes a refusal rather than a preference.
     */
    SELECT count(*) INTO unapproved
      FROM exam_paper_item i
      JOIN question_bank_item q
        ON q.tenant_id = i.tenant_id AND q.id = i.bank_item_id
     WHERE i.tenant_id = NEW.tenant_id
       AND i.paper_id = NEW.id
       AND q.review_state <> 'approved';

    IF unapproved > 0 THEN
      RAISE EXCEPTION
        'An exam paper cannot be signed off with % bank question(s) that are not approved', unapproved
        USING ERRCODE = 'check_violation',
              HINT = 'question_bank_item.review_state must be approved. A retired item counts here too.';
    END IF;

    /*
     * The total and its lines.
     *
     * 0014 makes the same argument about a payroll run: a total that can
     * disagree with its lines eventually does. Here the person who notices is
     * a child holding an 80-mark paper worth 74, in the hall, with no way to
     * raise it.
     */
    SELECT coalesce(sum(i.marks), 0) INTO line_total
      FROM exam_paper_item i
     WHERE i.tenant_id = NEW.tenant_id AND i.paper_id = NEW.id;

    IF line_total <> NEW.total_marks THEN
      RAISE EXCEPTION
        'The paper''s questions come to % marks and the blueprint says %', line_total, NEW.total_marks
        USING ERRCODE = 'check_violation',
              HINT = 'Fix the questions or the blueprint before sign-off. A child cannot be asked to.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql
/*
 * SECURITY DEFINER, so row level security cannot blind the guard.
 *
 * A trigger function runs as the caller, and the caller here is ai_school_app
 * under a policy on exam_paper_item. A guard that counts rows it is not
 * permitted to see counts zero and passes - which would make the whole thing
 * decorative in exactly the case it exists for. Running as the owner, it sees
 * every item; the queries above filter on NEW.tenant_id explicitly so the
 * wider view it gets cannot reach another school's paper.
 *
 * search_path is pinned for the usual reason: a SECURITY DEFINER function that
 * resolves names against the caller's path hands over the owner's privileges
 * to anybody who can create a table called exam_paper_item in a schema earlier
 * on that path.
 */
SECURITY DEFINER
SET search_path = public, pg_temp;

CREATE TRIGGER exam_paper_seal
  BEFORE UPDATE OR DELETE ON exam_paper
  FOR EACH ROW EXECUTE FUNCTION exam_paper_seal_guard();

/*
 * And the questions of a sealed paper do not move either.
 *
 * Without this the seal is on the cover and not the contents: the paper row
 * would be immutable while Q12 was quietly replaced the night before the exam,
 * and the sign-off would still be sitting there saying somebody had read it.
 *
 * A paper that no longer exists is the cascade from exam_paper doing its work,
 * and that path is already guarded - a signed-off paper cannot be deleted - so
 * a null status here is a draft paper on its way out and is allowed.
 */
CREATE OR REPLACE FUNCTION exam_paper_item_seal_guard() RETURNS trigger AS $$
DECLARE
  row_in_hand exam_paper_item;
  paper_status text;
BEGIN
  /*
   * IF rather than a CASE expression over OLD and NEW: those are plpgsql
   * record variables, and only one of them is populated for a given operation -
   * a CASE would have to be able to evaluate both branches' types.
   */
  IF TG_OP = 'DELETE' THEN
    row_in_hand := OLD;
  ELSE
    row_in_hand := NEW;
  END IF;

  SELECT p.status INTO paper_status
    FROM exam_paper p
   WHERE p.tenant_id = row_in_hand.tenant_id AND p.id = row_in_hand.paper_id;

  IF paper_status = 'signed_off' THEN
    RAISE EXCEPTION 'The questions of a signed-off exam paper cannot be changed'
      USING ERRCODE = 'check_violation',
            HINT = 'No edits after sign-off without a new version.';
  END IF;

  RETURN row_in_hand;
END;
$$ LANGUAGE plpgsql
-- Same reasoning as above: the paper it is checking is behind a policy, and a
-- guard that cannot see the paper lets everything through.
SECURITY DEFINER
SET search_path = public, pg_temp;

CREATE TRIGGER exam_paper_item_seal
  BEFORE INSERT OR UPDATE OR DELETE ON exam_paper_item
  FOR EACH ROW EXECUTE FUNCTION exam_paper_item_seal_guard();

-- -------------------------------------------------------------------- RLS

/*
 * ENABLE and FORCE on all four, which rls.test.mjs asserts for every table in
 * the schema including the ones nobody has written yet.
 *
 * ENABLE exempts the table owner; FORCE does not. It changes nothing today,
 * because the owner is a superuser in both environments and superusers bypass
 * row level security regardless, and it is what makes the schema correct the
 * day the owner is an ordinary role.
 */
ALTER TABLE exam               ENABLE ROW LEVEL SECURITY;
ALTER TABLE exam               FORCE  ROW LEVEL SECURITY;
ALTER TABLE question_bank_item ENABLE ROW LEVEL SECURITY;
ALTER TABLE question_bank_item FORCE  ROW LEVEL SECURITY;
ALTER TABLE exam_paper         ENABLE ROW LEVEL SECURITY;
ALTER TABLE exam_paper         FORCE  ROW LEVEL SECURITY;
ALTER TABLE exam_paper_item    ENABLE ROW LEVEL SECURITY;
ALTER TABLE exam_paper_item    FORCE  ROW LEVEL SECURITY;

CREATE POLICY exam_isolation ON exam
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

/*
 * One policy for the bank, keyed on tenant_id alone and not on branch_id.
 *
 * A bank item with a null branch_id is school-wide and every branch reads it,
 * so branch is not an isolation boundary here - it is a scope the screen
 * filters on. Whether a particular teacher may read a particular branch's bank
 * is a role_grant question, which is where branch and class scope belong; row
 * level security's job is the one it can do absolutely, which is that no
 * school ever sees another's.
 */
CREATE POLICY question_bank_item_isolation ON question_bank_item
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY exam_paper_isolation ON exam_paper
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY exam_paper_item_isolation ON exam_paper_item
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE
  ON exam, question_bank_item, exam_paper, exam_paper_item
  TO ai_school_app;

-- ---------------------------------------------------------------- comments

COMMENT ON COLUMN exam.marks_posted_by_label IS
  'Who put these marks on the record. Never a model: marks are not written by this schema at all.';

COMMENT ON COLUMN question_bank_item.subject_id IS
  'No foreign key until S1-DAT-10 creates subject. A uuid here can point outside the tenant.';
COMMENT ON COLUMN question_bank_item.ai_proposal_id IS
  'The ai_proposal this item was committed from. No foreign key until the AI slice creates the table.';
COMMENT ON COLUMN question_bank_item.embedding IS
  '768-dimension embedding of the prompt. Dimension fixed in the type so a vector from another model is refused, not stored.';
COMMENT ON COLUMN question_bank_item.observed_difficulty_pct IS
  'Measured: the proportion of children who answered it correctly. Distinct from the authored difficulty.';
COMMENT ON COLUMN question_bank_item.discrimination IS
  'Point-biserial correlation in [-1, 1]. Near zero sorts nobody; negative is usually a badly worded item.';

COMMENT ON COLUMN exam_paper.subject_id IS
  'No foreign key until S1-DAT-10 creates subject. A uuid here can point outside the tenant.';
COMMENT ON COLUMN exam_paper.sealed_until IS
  'The exam date. A signed-off paper is sealed and only a new version changes it.';

COMMENT ON COLUMN exam_paper_item.confirmed_by_label IS
  'The person who accepted this question onto the paper. Required at sign-off for anything a model drafted.';
COMMENT ON COLUMN exam_paper_item.locked IS
  'Survives a regenerate. The blueprint and difficulty mix stay fixed either way.';
