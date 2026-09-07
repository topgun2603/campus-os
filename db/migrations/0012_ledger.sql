-- The ledger. Double entry, and the "double" is enforced rather than intended.
--
-- The handoff says only "marketplace orders and hostel/transport fees post to
-- the same ledger", and the registry adds the sentence that shapes this:
-- "tuition exempt, marketplace taxable. Both post here from day one."
--
-- That is the whole reason a school ERP needs real double entry rather than a
-- payments table with a running total. A school takes money it owns (tuition),
-- money it merely collects (a board's examination fee), and a commission on
-- money that is somebody else's (a marketplace order). Those three are not the
-- same event, they are taxed differently, and a single "amount received"
-- column cannot tell them apart afterwards - which is exactly when somebody
-- needs it to.
--
-- Four decisions.
--
-- **An entry balances or it does not commit.** Not "the application takes care
-- to balance it": a deferred constraint trigger checks the sum at commit, so
-- lines can be inserted one at a time and a half-written entry can never
-- survive. An unbalanced ledger is not a ledger with a bug in it; it is not a
-- ledger.
--
-- **A posted entry is immutable.** Corrections are reversals - a new entry
-- that undoes the old one and says why. Editing a posted entry is how a set of
-- books stops being evidence of anything.
--
-- **Tax is a line, not a column.** GST on a commission posts to a tax
-- liability account like any other credit. What the line carries is the
-- *treatment* - exempt, taxable, nil rated - because "why was there no tax on
-- this" is the question an assessment asks, and a zero in a tax column is not
-- an answer.
--
-- **The source is recorded, not joined.** An entry names the invoice or
-- payment it came from by id and type, with no foreign key, for the same
-- reason audit_event does: the books have to outlive the documents. A student
-- leaves and their invoice is deleted; the year's accounts do not change.

-- ------------------------------------------------------- the chart of accounts

CREATE TABLE ledger_account (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,

  -- '1100', '4000'. The school's own numbering, because their auditor already
  -- has one and will not adopt ours.
  code          text NOT NULL,
  name          text NOT NULL,

  -- The five. Everything a school does lands in one of them, and which one
  -- decides whether a debit increases the balance or reduces it.
  kind          text NOT NULL,

  /*
   * Money the school is holding for somebody else.
   *
   * A board's examination fee and a vendor's share of a marketplace order are
   * both liabilities the moment they arrive, not income. Marking the account
   * says so once, rather than every posting having to remember - and it is
   * what makes "how much of our bank balance is actually ours" answerable.
   */
  is_pass_through boolean NOT NULL DEFAULT false,

  -- A closed account keeps its history and takes no new postings.
  active        boolean NOT NULL DEFAULT true,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT ledger_account_tenant_fk FOREIGN KEY (tenant_id) REFERENCES tenant(id) ON DELETE RESTRICT,
  CONSTRAINT ledger_account_kind_known
    CHECK (kind IN ('asset', 'liability', 'income', 'expense', 'equity')),
  CONSTRAINT ledger_account_code_shape CHECK (code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$'),
  CONSTRAINT ledger_account_code_unique UNIQUE (tenant_id, code),
  CONSTRAINT ledger_account_tenant_scoped_key UNIQUE (tenant_id, id)
);

CREATE INDEX ledger_account_kind_idx ON ledger_account (tenant_id, kind) WHERE active;

CREATE TRIGGER ledger_account_set_updated_at BEFORE UPDATE ON ledger_account
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

/**
 * Whether a debit increases this kind of account.
 *
 * Assets and expenses go up on the debit side; liabilities, income and equity
 * go up on the credit side. Written down once here rather than remembered in
 * every report, because getting it backwards produces numbers that look
 * plausible and are the wrong sign.
 */
CREATE FUNCTION ledger_debit_is_positive(kind text) RETURNS boolean
  LANGUAGE sql IMMUTABLE STRICT
AS $$ SELECT kind IN ('asset', 'expense') $$;

COMMENT ON FUNCTION ledger_debit_is_positive(text) IS
  'True where a debit increases the balance: assets and expenses.';

-- ------------------------------------------------------------------ entries

CREATE TABLE journal_entry (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  branch_id     uuid NOT NULL,

  -- The date the school books it to, which is not always today: a fee received
  -- on the 1st for the term beginning on the 1st is booked on the 1st even if
  -- it is keyed in on the 4th.
  entry_date    date NOT NULL DEFAULT current_date,

  -- What a person reads in the day book.
  narration     text NOT NULL,

  /*
   * Where this came from. Recorded, not joined.
   *
   * The books have to outlive the documents: a student leaves and their
   * invoice is deleted, and the year's accounts do not change. Same reasoning
   * as audit_event's entity ids, and the same deliberate absence of a foreign
   * key.
   */
  source_type   text,
  source_id     uuid,

  -- A draft may be edited; a posted entry may not. Posting is the moment the
  -- entry becomes part of the books.
  posted_at     timestamptz,
  posted_by_user_id uuid,
  posted_by_label   text,

  -- The entry this one reverses, where it is a correction. A reversal is how
  -- a mistake is fixed, because editing a posted entry is how a set of books
  -- stops being evidence.
  reverses_id   uuid,
  reversal_reason text,

  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT journal_entry_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT journal_entry_poster_same_tenant
    FOREIGN KEY (tenant_id, posted_by_user_id) REFERENCES app_user (tenant_id, id)
    ON DELETE SET NULL (posted_by_user_id),
  CONSTRAINT journal_entry_reverses_same_tenant
    FOREIGN KEY (tenant_id, reverses_id) REFERENCES journal_entry (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT journal_entry_narration_present CHECK (btrim(narration) <> ''),
  CONSTRAINT journal_entry_source_type_shape
    CHECK (source_type IS NULL OR source_type ~ '^[a-z][a-z0-9_]{1,47}$'),
  -- A source names both halves or neither. An id with no type is unreadable
  -- and a type with no id points at nothing.
  CONSTRAINT journal_entry_source_is_whole
    CHECK ((source_type IS NULL) = (source_id IS NULL)),
  -- A posted entry says who posted it, in a form that survives their leaving.
  CONSTRAINT journal_entry_posted_is_attributed
    CHECK (posted_at IS NULL OR btrim(coalesce(posted_by_label, '')) <> ''),
  -- A reversal says what it reverses and why.
  CONSTRAINT journal_entry_reversal_has_a_reason
    CHECK (reverses_id IS NULL OR btrim(coalesce(reversal_reason, '')) <> ''),
  CONSTRAINT journal_entry_reverses_unique UNIQUE (reverses_id),
  CONSTRAINT journal_entry_tenant_scoped_key UNIQUE (tenant_id, id)
);

-- The day book: what was posted, in date order.
CREATE INDEX journal_entry_book_idx ON journal_entry (tenant_id, branch_id, entry_date DESC)
  WHERE posted_at IS NOT NULL;
-- "Show me the accounting for this invoice", asked whenever a parent disputes.
CREATE INDEX journal_entry_source_idx ON journal_entry (tenant_id, source_type, source_id)
  WHERE source_id IS NOT NULL;

CREATE TRIGGER journal_entry_set_updated_at BEFORE UPDATE ON journal_entry
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- -------------------------------------------------------------------- lines

CREATE TABLE journal_line (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id     uuid NOT NULL,
  entry_id      uuid NOT NULL,
  account_id    uuid NOT NULL,

  -- One side or the other, never both, never neither. Two columns rather than
  -- a signed amount because that is how a person reads a ledger and how every
  -- accountant will check it.
  debit_paise   bigint NOT NULL DEFAULT 0,
  credit_paise  bigint NOT NULL DEFAULT 0,

  /*
   * Why this line was or was not taxed.
   *
   * "Tuition exempt, marketplace taxable." A zero in a tax column is not an
   * answer to "why was there no tax on this" - an assessment wants the
   * treatment, and the treatment is a property of what was supplied rather
   * than of the amount.
   *
   * The tax itself is not a column: it is another line, credited to a tax
   * liability account, exactly as double entry handles everything else.
   */
  tax_treatment text NOT NULL DEFAULT 'not_applicable',
  -- Basis points, so 18% is 1800 and nothing is ever stored as 0.18.
  tax_rate_bps  int NOT NULL DEFAULT 0,

  -- What this line is about, when the entry as a whole is about several things.
  memo          text,

  created_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT journal_line_entry_same_tenant
    FOREIGN KEY (tenant_id, entry_id) REFERENCES journal_entry (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT journal_line_account_same_tenant
    FOREIGN KEY (tenant_id, account_id) REFERENCES ledger_account (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT journal_line_amounts_sane CHECK (debit_paise >= 0 AND credit_paise >= 0),
  -- Exactly one side, and it is not zero. A line for nothing is a line nobody
  -- meant to write.
  CONSTRAINT journal_line_one_side
    CHECK ((debit_paise = 0) <> (credit_paise = 0)),
  CONSTRAINT journal_line_tax_treatment_known
    CHECK (tax_treatment IN ('not_applicable', 'exempt', 'nil_rated', 'taxable')),
  CONSTRAINT journal_line_rate_sane CHECK (tax_rate_bps BETWEEN 0 AND 10000),
  -- A taxable line carries a rate; an exempt one must not pretend to.
  CONSTRAINT journal_line_rate_matches_treatment
    CHECK ((tax_treatment = 'taxable') = (tax_rate_bps > 0))
);

CREATE INDEX journal_line_entry_idx ON journal_line (tenant_id, entry_id);
-- The account ledger: every movement on one account, which is what a trial
-- balance and every statement are built from.
CREATE INDEX journal_line_account_idx ON journal_line (tenant_id, account_id);

-- ------------------------------------------------------- the double in double

/*
 * An entry balances, or the transaction does not commit.
 *
 * A CONSTRAINT TRIGGER deferred to commit rather than an ordinary one: a
 * posting inserts its lines one at a time, and after the first of them the
 * entry is unbalanced by definition. Checking per statement would make
 * double-entry impossible to write; checking at commit makes it impossible to
 * get wrong.
 *
 * Draft entries are exempt while they are drafts. The moment one is posted it
 * is checked, and posting is the only door into the books.
 */
CREATE FUNCTION journal_entry_must_balance() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  v_entry_id uuid := coalesce(NEW.entry_id, OLD.entry_id);
  v_posted   timestamptz;
  v_debit    bigint;
  v_credit   bigint;
  v_lines    int;
BEGIN
  SELECT e.posted_at INTO v_posted FROM journal_entry e WHERE e.id = v_entry_id;
  -- The entry was deleted in the same transaction; its lines went with it.
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF v_posted IS NULL THEN RETURN NULL; END IF;

  SELECT coalesce(sum(l.debit_paise), 0), coalesce(sum(l.credit_paise), 0), count(*)
    INTO v_debit, v_credit, v_lines
    FROM journal_line l WHERE l.entry_id = v_entry_id;

  IF v_lines < 2 THEN
    RAISE EXCEPTION 'journal entry % has % line(s); double entry needs at least two', v_entry_id, v_lines;
  END IF;

  IF v_debit <> v_credit THEN
    RAISE EXCEPTION 'journal entry % does not balance: debits % paise, credits % paise',
      v_entry_id, v_debit, v_credit
      USING HINT = 'Every posting has an equal and opposite side. A missing side is a missing account, not a rounding difference.';
  END IF;

  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER journal_line_balances
  AFTER INSERT OR UPDATE OR DELETE ON journal_line
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION journal_entry_must_balance();

-- The same check when the entry itself is posted, since posting can happen
-- after every line is already in place.
CREATE FUNCTION journal_entry_check_on_post() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  v_debit  bigint;
  v_credit bigint;
  v_lines  int;
BEGIN
  IF NEW.posted_at IS NULL THEN RETURN NULL; END IF;

  SELECT coalesce(sum(l.debit_paise), 0), coalesce(sum(l.credit_paise), 0), count(*)
    INTO v_debit, v_credit, v_lines
    FROM journal_line l WHERE l.entry_id = NEW.id;

  IF v_lines < 2 OR v_debit <> v_credit THEN
    RAISE EXCEPTION 'journal entry % cannot be posted: % line(s), debits % paise, credits % paise',
      NEW.id, v_lines, v_debit, v_credit;
  END IF;

  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER journal_entry_balances_on_post
  AFTER INSERT OR UPDATE ON journal_entry
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION journal_entry_check_on_post();

-- ------------------------------------------------------------ once posted

/*
 * A posted entry is finished.
 *
 * Its narration, its date, its amounts and its lines are what the books say
 * happened. A correction is a reversal: a second entry that undoes the first
 * and names its reason, which leaves both the mistake and the fix visible.
 * Editing the original leaves neither.
 *
 * Posting itself is allowed, and so is recording that this entry has since
 * been reversed - that is the one field a posted entry may gain.
 */
CREATE FUNCTION journal_entry_is_final() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.posted_at IS NOT NULL THEN
      RAISE EXCEPTION 'journal entry % is posted and cannot be deleted', OLD.id
        USING HINT = 'Post a reversing entry instead. The books keep both.';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.posted_at IS NOT NULL THEN
    IF NEW.entry_date IS DISTINCT FROM OLD.entry_date
       OR NEW.narration IS DISTINCT FROM OLD.narration
       OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
       OR NEW.source_type IS DISTINCT FROM OLD.source_type
       OR NEW.source_id IS DISTINCT FROM OLD.source_id
       OR NEW.posted_at IS DISTINCT FROM OLD.posted_at THEN
      RAISE EXCEPTION 'journal entry % is posted; only a reversal may change what the books say', OLD.id
        USING HINT = 'Post a reversing entry instead. The books keep both.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER journal_entry_final
  BEFORE UPDATE OR DELETE ON journal_entry
  FOR EACH ROW EXECUTE FUNCTION journal_entry_is_final();

CREATE FUNCTION journal_line_is_final() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  v_posted timestamptz;
BEGIN
  SELECT e.posted_at INTO v_posted
    FROM journal_entry e WHERE e.id = coalesce(NEW.entry_id, OLD.entry_id);

  -- The entry is going, and its lines with it. Only an unposted entry can be
  -- deleted at all, and the trigger above is what says so.
  IF NOT FOUND THEN RETURN coalesce(NEW, OLD); END IF;

  IF v_posted IS NOT NULL THEN
    RAISE EXCEPTION 'journal entry % is posted; its lines cannot be changed',
      coalesce(NEW.entry_id, OLD.entry_id)
      USING HINT = 'Post a reversing entry instead. The books keep both.';
  END IF;

  RETURN coalesce(NEW, OLD);
END;
$$;

CREATE TRIGGER journal_line_final
  BEFORE UPDATE OR DELETE ON journal_line
  FOR EACH ROW EXECUTE FUNCTION journal_line_is_final();

-- Lines may only be added to an entry that is not yet posted.
CREATE FUNCTION journal_line_entry_is_open() RETURNS trigger
  LANGUAGE plpgsql
AS $$
DECLARE
  v_posted timestamptz;
BEGIN
  SELECT e.posted_at INTO v_posted FROM journal_entry e WHERE e.id = NEW.entry_id;
  IF v_posted IS NOT NULL THEN
    RAISE EXCEPTION 'journal entry % is posted; no line may be added to it', NEW.entry_id
      USING HINT = 'Post a reversing entry instead. The books keep both.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER journal_line_only_into_open_entries
  BEFORE INSERT ON journal_line
  FOR EACH ROW EXECUTE FUNCTION journal_line_entry_is_open();

-- ----------------------------------------------------------------- balances

/*
 * What an account stands at.
 *
 * A function over the lines rather than a running total on the account. A
 * stored balance is a second copy of the truth, and the day it disagrees with
 * the lines nobody can tell which is wrong - which is the failure a ledger
 * exists to make impossible. Sums over an indexed column are cheap at the size
 * a school's books actually are, and a materialised view is the answer if they
 * ever are not.
 */
CREATE FUNCTION ledger_balance(p_account_id uuid, p_as_at date DEFAULT NULL) RETURNS bigint
  LANGUAGE sql STABLE
AS $$
  SELECT coalesce(sum(
    CASE WHEN ledger_debit_is_positive(a.kind)
         THEN l.debit_paise - l.credit_paise
         ELSE l.credit_paise - l.debit_paise
    END), 0)
    FROM journal_line l
    JOIN journal_entry e ON e.id = l.entry_id
    JOIN ledger_account a ON a.id = l.account_id
   WHERE l.account_id = p_account_id
     AND e.posted_at IS NOT NULL
     AND (p_as_at IS NULL OR e.entry_date <= p_as_at)
$$;

COMMENT ON FUNCTION ledger_balance(uuid, date) IS
  'Balance of an account from its posted lines, in its own natural direction.';

/*
 * The books balance, or they are not books.
 *
 * Every posted entry balances individually, so the whole ledger sums to zero.
 * This is the one number worth checking on a schedule: if it is ever not zero,
 * something has bypassed the constraint triggers and the accounts are no
 * longer evidence of anything.
 */
CREATE FUNCTION ledger_is_balanced(p_tenant_id uuid) RETURNS boolean
  LANGUAGE sql STABLE
AS $$
  SELECT coalesce(sum(l.debit_paise) = sum(l.credit_paise), true)
    FROM journal_line l
    JOIN journal_entry e ON e.id = l.entry_id
   WHERE l.tenant_id = p_tenant_id AND e.posted_at IS NOT NULL
$$;

COMMENT ON FUNCTION ledger_is_balanced(uuid) IS
  'False means something bypassed the posting rules. Worth alerting on.';

-- ------------------------------------------------------ isolation and grants

ALTER TABLE ledger_account ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger_account FORCE  ROW LEVEL SECURITY;
ALTER TABLE journal_entry  ENABLE ROW LEVEL SECURITY;
ALTER TABLE journal_entry  FORCE  ROW LEVEL SECURITY;
ALTER TABLE journal_line   ENABLE ROW LEVEL SECURITY;
ALTER TABLE journal_line   FORCE  ROW LEVEL SECURITY;

CREATE POLICY ledger_account_isolation ON ledger_account
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY journal_entry_isolation ON journal_entry
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

CREATE POLICY journal_line_isolation ON journal_line
  FOR ALL TO ai_school_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- No DELETE on either half of the journal from the application. An unposted
-- draft is deleted by the owner during migrations and fixtures; the runtime
-- has no reason to remove a journal row and every reason not to be able to.
GRANT SELECT, INSERT, UPDATE ON journal_entry, journal_line TO ai_school_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ledger_account TO ai_school_app;
GRANT EXECUTE ON FUNCTION ledger_balance(uuid, date) TO ai_school_app;
GRANT EXECUTE ON FUNCTION ledger_is_balanced(uuid) TO ai_school_app;
GRANT EXECUTE ON FUNCTION ledger_debit_is_positive(text) TO ai_school_app;
