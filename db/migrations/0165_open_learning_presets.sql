-- What a person in the open learning tenant may do, as rows on role_grant. S4-API-15.
--
-- ADR-0020 section 4: browse-only is a preset (open_minor_pending), swapped for
-- open_minor when a parent approves and back on withdrawal - never an age check
-- in a controller. A preset reaches something only through cells, so the open
-- tenant gets cells of its own and its people get presets that hold them.
--
-- Until now 0042 kept the open tenant at modules_enabled '[]' so that a stray
-- role grant there reached nothing, and gated every family route by ownership
-- alone. Ownership still decides WHOSE rows (the services check it on every
-- read); the cells now decide WHAT a person may do at all. The school matrix is
-- still closed here: these five modules are the open tenant's only ones, none of
-- them is a school module, and authz:sync never touches the roles below
-- because their keys are not in authz/default-matrix.json.
--
--   open_catalogue  R  browse the network catalogue
--   open_purchases  R  this account's purchases and refund requests
--                   W  buy a course, ask for a refund
--   open_progress   W  watch lessons of a course held, and keep progress
--   open_discussion W  take part in a course discussion
--   open_family     R  the family and its school links
--                   W  add a child with consent, withdraw it, link and unlink a school
--
-- Three presets:
--
--   open_adult          everything above. A parent, or a learner of 18 or over.
--   open_minor          catalogue, progress, discussion. Never purchases
--                       (ADR-0020 section 5: a minor never pays) and never a
--                       family of their own.
--   open_minor_pending  catalogue R. Browse only, until a parent approves.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE:
--
--   * Sets the open tenant's modules_enabled to the five modules above.
--   * Adds the three system roles to the open tenant, with their cells.
--   * Grants open_adult to every person already in the open tenant: before
--     this file, everybody there signed up as an adult, and without the grant
--     they would lose their own purchases and children on deploy.

ALTER TABLE tenant          NO FORCE ROW LEVEL SECURITY;
ALTER TABLE app_user        NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role            NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_grant      NO FORCE ROW LEVEL SECURITY;

UPDATE tenant
   SET modules_enabled = '["open_catalogue", "open_purchases", "open_progress", "open_discussion", "open_family"]'::jsonb
 WHERE kind = 'open';

INSERT INTO role (tenant_id, key, name, description, is_system)
SELECT t.id, v.key, v.name, v.description, true
  FROM tenant t
 CROSS JOIN (VALUES
   ('open_adult', 'Open learner (adult)',
    'A parent, or a learner of 18 or over. Buys, learns, keeps a family.'),
   ('open_minor', 'Open learner (under 18, consented)',
    'A learner aged 13-17 whose parent approved. Learns and discusses; never pays.'),
   ('open_minor_pending', 'Open learner (under 18, awaiting a parent)',
    'A learner aged 13-17 whose parent has not approved. Browse only.')
 ) AS v (key, name, description)
 WHERE t.kind = 'open'
ON CONFLICT (tenant_id, key) DO NOTHING;

INSERT INTO role_permission (tenant_id, role_id, module, level)
SELECT r.tenant_id, r.id, c.module, c.level
  FROM role r
  JOIN tenant t ON t.id = r.tenant_id AND t.kind = 'open'
  JOIN (VALUES
    ('open_adult', 'open_catalogue', 'R'),
    ('open_adult', 'open_purchases', 'W'),
    ('open_adult', 'open_progress', 'W'),
    ('open_adult', 'open_discussion', 'W'),
    ('open_adult', 'open_family', 'W'),
    ('open_minor', 'open_catalogue', 'R'),
    ('open_minor', 'open_progress', 'W'),
    ('open_minor', 'open_discussion', 'W'),
    ('open_minor_pending', 'open_catalogue', 'R')
  ) AS c (role_key, module, level) ON c.role_key = r.key
 WHERE r.is_system
ON CONFLICT (role_id, module) DO NOTHING;

INSERT INTO role_grant (tenant_id, user_id, role_id)
SELECT u.tenant_id, u.id, r.id
  FROM app_user u
  JOIN tenant t ON t.id = u.tenant_id AND t.kind = 'open'
  JOIN role r ON r.tenant_id = u.tenant_id AND r.key = 'open_adult'
ON CONFLICT DO NOTHING;

ALTER TABLE tenant          FORCE ROW LEVEL SECURITY;
ALTER TABLE app_user        FORCE ROW LEVEL SECURITY;
ALTER TABLE role            FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permission FORCE ROW LEVEL SECURITY;
ALTER TABLE role_grant      FORCE ROW LEVEL SECURITY;
