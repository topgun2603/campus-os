-- Tombstones are pruned, and a phone that slept past the prune starts over.
-- S3-MOB-13.
--
-- sync_tombstone grows with every row that leaves anybody's reach, forever.
-- Keeping it bounded means deleting old tombstones - and a tombstone deleted
-- before a phone has heard it is a row that phone will hold for ever: nothing
-- will ever tell it the row went. A phone switched off for a term would come
-- back holding a child who left in the first week.
--
-- So pruning leaves a mark. sync_horizon records, per school, the newest
-- transaction whose tombstones have been pruned. A cursor that could still
-- have needed one of them - its position and its baseline both at or below
-- the horizon - is not answered from where it stands: the feed starts the
-- table over (`reset: true`), the phone re-receives everything it may hold,
-- and deletes whatever was not sent again. The deleted row is not resurrected
-- and not left behind; it is simply never sent. That is the forced full
-- resync, and it is the only thing that makes pruning safe.
--
-- Why the baseline counts. A cursor's baseline is the watermark when its table
-- was last started over; tombstones older than it are already reflected in
-- the rows that restart listed, so it never needs them. A phone that started
-- over after a prune holds a baseline above the horizon and carries on, even
-- while its position is still walking through old rows.
--
-- The rule lives in services/api/src/sync/sync.service.ts (pull). Chat is not
-- here: a withdrawn message is the message row itself, rewritten, and is
-- never pruned.

CREATE TABLE sync_horizon (
  tenant_id      uuid PRIMARY KEY REFERENCES tenant (id) ON DELETE RESTRICT,
  -- Every tombstone at or below this transaction may be gone.
  pruned_through xid8 NOT NULL,
  pruned_at      timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE sync_horizon ENABLE ROW LEVEL SECURITY;
ALTER TABLE sync_horizon FORCE  ROW LEVEL SECURITY;

-- The feed reads its own school's horizon. Nothing the request role runs
-- writes it.
CREATE POLICY sync_horizon_isolation ON sync_horizon
  FOR SELECT TO ai_school_app
  USING (tenant_id = app_current_tenant_id());

GRANT SELECT ON sync_horizon TO ai_school_app;

/*
 * Pruning is an operation, not a request: `pnpm --filter @ai-school/api
 * sync:prune` runs this as the database owner, across every school, and a
 * scheduler runs that (daily is plenty). ai_school_app may neither call it nor
 * delete a tombstone (0071).
 *
 * The horizon is the newest pruned tombstone's transaction, raised and never
 * lowered. Tombstones are chosen by age, but the horizon is a transaction, so
 * a younger tombstone sharing an older one's transaction may outlive it -
 * harmless: a tombstone kept is only ever a removal sent twice.
 *
 * Returns what it did, one row per school it pruned.
 */
CREATE FUNCTION sync_prune_tombstones(p_keep interval)
  RETURNS TABLE (tenant_id uuid, pruned bigint, pruned_through xid8)
  LANGUAGE plpgsql
  SET search_path = pg_catalog, public
AS $$
BEGIN
  IF p_keep IS NULL OR p_keep < interval '1 day' THEN
    RAISE EXCEPTION 'Keep tombstones for at least a day, not %', p_keep
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN QUERY
  WITH gone AS (
    DELETE FROM sync_tombstone t
     WHERE t.created_at < now() - p_keep
    RETURNING t.tenant_id, t.sync_xid
  ), per AS (
    SELECT g.tenant_id, count(*) AS n, max(g.sync_xid) AS x
      FROM gone g
     GROUP BY g.tenant_id
  ), marked AS (
    INSERT INTO sync_horizon AS h (tenant_id, pruned_through)
    SELECT per.tenant_id, per.x FROM per
    ON CONFLICT ON CONSTRAINT sync_horizon_pkey DO UPDATE
      SET pruned_through = greatest(h.pruned_through, EXCLUDED.pruned_through),
          pruned_at = now()
    RETURNING h.tenant_id, h.pruned_through
  )
  SELECT per.tenant_id, per.n, marked.pruned_through
    FROM per JOIN marked ON marked.tenant_id = per.tenant_id;
END;
$$;

REVOKE ALL ON FUNCTION sync_prune_tombstones(interval) FROM PUBLIC;

COMMENT ON FUNCTION sync_prune_tombstones(interval) IS
  'Deletes sync tombstones older than p_keep and raises each school''s sync_horizon. Run by the owner. See 0087.';

/*
 * The owner prunes every school, so on a managed database whose owner is not
 * a superuser it needs policies of its own on both tables (0072's pattern,
 * and its reasoning: the narrowest grant, on the two tables, for the commands
 * this uses).
 */
CREATE POLICY sync_tombstone_owner_prunes ON sync_tombstone
  FOR ALL TO CURRENT_USER
  USING (true) WITH CHECK (true);
CREATE POLICY sync_horizon_owner_marks ON sync_horizon
  FOR ALL TO CURRENT_USER
  USING (true) WITH CHECK (true);
