-- The library's non-book stock moves into Inventory. S4-WEB-36, ADR-0029.
--
-- 0106 held equipment as one line per campus with a total and a working count
-- (inventory_asset). 0280 gave Inventory items and a ledger, and said the move
-- was this item's. Each asset line becomes a returnable inventory_item on the
-- same campus, with an opening ledger so on_hand is what worked:
--
--   received     total_qty units            'Moved from the library asset list'
--   written_off  total - working units      'Not working when moved from the
--                                            library asset list' (only if any)
--
-- The receipt is for the whole total, not only the working part: the ledger then
-- adds up to on_hand (total - written off = working) instead of going negative.
--
-- A name that is already an item on that campus (compared the way the item's
-- own unique index does) keeps both: the moved line is called "<name> (asset)",
-- or "(asset 2)" and on when that too is taken. The asset's location is not
-- carried: items have none, and the library screen never showed it.
--
-- Then inventory_asset is dropped, and with it the library's asset routes.
-- Nothing else references the table.

-- 0107's pattern: FORCE off for this transaction, back on at the end. The
-- migration runs as the owner and sees no rows through a FORCEd policy.
ALTER TABLE inventory_asset    NO FORCE ROW LEVEL SECURITY;
ALTER TABLE inventory_item     NO FORCE ROW LEVEL SECURITY;
ALTER TABLE inventory_movement NO FORCE ROW LEVEL SECURITY;

DO $$
DECLARE
  a        record;
  new_name text;
  n        int;
  item_id  uuid;
BEGIN
  FOR a IN SELECT * FROM inventory_asset ORDER BY created_at, id LOOP
    new_name := a.name;
    n := 1;
    WHILE EXISTS (
      SELECT 1 FROM inventory_item i
       WHERE i.tenant_id = a.tenant_id AND i.branch_id = a.branch_id
         AND lower(btrim(i.name)) = lower(btrim(new_name))
    ) LOOP
      n := n + 1;
      new_name := left(a.name, 120 - 12) || CASE WHEN n = 2 THEN ' (asset)' ELSE ' (asset ' || (n - 1) || ')' END;
    END LOOP;

    INSERT INTO inventory_item (tenant_id, branch_id, name, category, unit, kind, reorder_level, on_hand, issued_out)
    VALUES (a.tenant_id, a.branch_id, new_name, COALESCE(NULLIF(btrim(a.category), ''), 'Equipment'),
            'piece', 'returnable', 0, a.working_qty, 0)
    RETURNING id INTO item_id;

    IF a.total_qty > 0 THEN
      -- inventory_item has no location; the asset's is kept on its opening receipt.
      INSERT INTO inventory_movement (tenant_id, branch_id, item_id, kind, qty, reason, occurred_on, actor_label)
      VALUES (a.tenant_id, a.branch_id, item_id, 'received', a.total_qty,
              CASE WHEN NULLIF(btrim(a.location), '') IS NOT NULL THEN left('Kept at ' || btrim(a.location), 500) END,
              current_date, 'Moved from the library asset list');
    END IF;
    IF a.total_qty > a.working_qty THEN
      INSERT INTO inventory_movement (tenant_id, branch_id, item_id, kind, qty, reason, occurred_on, actor_label)
      VALUES (a.tenant_id, a.branch_id, item_id, 'written_off', a.total_qty - a.working_qty,
              'Not working when moved from the library asset list', current_date,
              'Moved from the library asset list');
    END IF;
  END LOOP;
END
$$;

DROP TABLE inventory_asset;

ALTER TABLE inventory_movement FORCE ROW LEVEL SECURITY;
ALTER TABLE inventory_item     FORCE ROW LEVEL SECURITY;
