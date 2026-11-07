-- The compliance register, and the service and fuel log. S4-TRA-08 (META-83).
--
--   transport_paper        one paper of one bus or one crew member: its number, its
--                          expiry and a scan. One row per paper: renewing replaces it,
--                          and the trail keeps what it said before.
--   transport_vehicle_log  odometer, fuel and service entries. Added and never changed:
--                          cost per km is worked out from them.
--
-- transport_vehicle already holds fitness, permit and insurance dates, and
-- transport_crew a licence date, and route flags read them. They stay, and stay true:
-- a new bus or driver gets its rows from the triggers below, and the API writes the
-- paper and the column in one transaction.
--
-- An expired paper never blocks anything. It is flagged, and the school decides.
--
-- WHAT THIS DOES TO AN EXISTING DATABASE: copies each vehicle's three dates and each
-- driver's licence into transport_paper, and adds the paper_due notification kind.

CREATE TABLE transport_paper (
  id                 uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id          uuid NOT NULL,
  branch_id          uuid NOT NULL,
  vehicle_id         uuid,
  crew_id            uuid,
  paper              text NOT NULL,
  number             text,
  expires_on         date NOT NULL,
  scan_key           text,
  scan_content_type  text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT transport_paper_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT transport_paper_vehicle_fk
    FOREIGN KEY (tenant_id, vehicle_id, branch_id) REFERENCES transport_vehicle (tenant_id, id, branch_id) ON DELETE RESTRICT,
  CONSTRAINT transport_paper_crew_fk
    FOREIGN KEY (tenant_id, crew_id, branch_id) REFERENCES transport_crew (tenant_id, id, branch_id) ON DELETE RESTRICT,
  CONSTRAINT transport_paper_one_subject CHECK ((vehicle_id IS NULL) <> (crew_id IS NULL)),
  CONSTRAINT transport_paper_known CHECK (
    (vehicle_id IS NOT NULL AND paper IN ('fitness', 'insurance', 'permit', 'puc', 'road_tax'))
    OR (crew_id IS NOT NULL AND paper IN ('licence', 'police_verification', 'medical', 'first_aid'))
  ),
  CONSTRAINT transport_paper_number_length CHECK (number IS NULL OR char_length(number) <= 60),
  CONSTRAINT transport_paper_scan_together CHECK ((scan_key IS NULL) = (scan_content_type IS NULL)),
  CONSTRAINT transport_paper_tenant_scoped_key UNIQUE (tenant_id, id)
);

CREATE UNIQUE INDEX transport_paper_one_per_vehicle
  ON transport_paper (tenant_id, vehicle_id, paper) WHERE vehicle_id IS NOT NULL;
CREATE UNIQUE INDEX transport_paper_one_per_crew
  ON transport_paper (tenant_id, crew_id, paper) WHERE crew_id IS NOT NULL;
CREATE INDEX transport_paper_expiry_idx ON transport_paper (tenant_id, expires_on);

CREATE TRIGGER transport_paper_touch BEFORE UPDATE ON transport_paper
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

INSERT INTO transport_paper (tenant_id, branch_id, vehicle_id, paper, expires_on)
SELECT v.tenant_id, v.branch_id, v.id, p.paper, p.expires_on
  FROM transport_vehicle v
 CROSS JOIN LATERAL (VALUES ('fitness', v.fitness_expires_on),
                            ('insurance', v.insurance_expires_on),
                            ('permit', v.permit_expires_on)) AS p (paper, expires_on);

INSERT INTO transport_paper (tenant_id, branch_id, crew_id, paper, number, expires_on)
SELECT c.tenant_id, c.branch_id, c.id, 'licence', c.licence_no, c.licence_expires_on
  FROM transport_crew c
 WHERE c.licence_expires_on IS NOT NULL;

CREATE FUNCTION transport_vehicle_papers() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO transport_paper (tenant_id, branch_id, vehicle_id, paper, expires_on)
  VALUES (NEW.tenant_id, NEW.branch_id, NEW.id, 'fitness', NEW.fitness_expires_on),
         (NEW.tenant_id, NEW.branch_id, NEW.id, 'insurance', NEW.insurance_expires_on),
         (NEW.tenant_id, NEW.branch_id, NEW.id, 'permit', NEW.permit_expires_on);
  RETURN NEW;
END;
$$;

CREATE TRIGGER transport_vehicle_papers AFTER INSERT ON transport_vehicle
  FOR EACH ROW EXECUTE FUNCTION transport_vehicle_papers();

CREATE FUNCTION transport_crew_licence_paper() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.licence_expires_on IS NOT NULL THEN
    INSERT INTO transport_paper (tenant_id, branch_id, crew_id, paper, number, expires_on)
    VALUES (NEW.tenant_id, NEW.branch_id, NEW.id, 'licence', NEW.licence_no, NEW.licence_expires_on);
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER transport_crew_licence_paper AFTER INSERT ON transport_crew
  FOR EACH ROW EXECUTE FUNCTION transport_crew_licence_paper();

CREATE TABLE transport_vehicle_log (
  id                 uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id          uuid NOT NULL,
  branch_id          uuid NOT NULL,
  vehicle_id         uuid NOT NULL,
  kind               text NOT NULL,
  on_date            date NOT NULL,
  odometer_km        int NOT NULL,
  litres             numeric(8, 2),
  cost_paise         bigint,
  note               text,
  next_service_on    date,
  next_service_km    int,
  recorded_by        uuid NOT NULL,
  recorded_by_label  text NOT NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT transport_vehicle_log_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT transport_vehicle_log_vehicle_fk
    FOREIGN KEY (tenant_id, vehicle_id, branch_id) REFERENCES transport_vehicle (tenant_id, id, branch_id) ON DELETE RESTRICT,
  CONSTRAINT transport_vehicle_log_by_fk
    FOREIGN KEY (tenant_id, recorded_by) REFERENCES app_user (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT transport_vehicle_log_kind CHECK (kind IN ('odometer', 'fuel', 'service')),
  CONSTRAINT transport_vehicle_log_km CHECK (odometer_km >= 0),
  CONSTRAINT transport_vehicle_log_litres CHECK (litres IS NULL OR litres > 0),
  CONSTRAINT transport_vehicle_log_cost CHECK (cost_paise IS NULL OR cost_paise >= 0),
  CONSTRAINT transport_vehicle_log_note_length CHECK (note IS NULL OR char_length(note) <= 300),
  CONSTRAINT transport_vehicle_log_next_km CHECK (next_service_km IS NULL OR next_service_km >= odometer_km),
  CONSTRAINT transport_vehicle_log_next_only_on_service CHECK (kind = 'service' OR (next_service_on IS NULL AND next_service_km IS NULL))
);

CREATE INDEX transport_vehicle_log_vehicle_idx
  ON transport_vehicle_log (tenant_id, vehicle_id, on_date DESC, id DESC);

DO $$
DECLARE
  relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['transport_paper', 'transport_vehicle_log'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', relation);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', relation);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR ALL TO campus_os_app
         USING (tenant_id = app_current_tenant_id())
         WITH CHECK (tenant_id = app_current_tenant_id())',
      relation || '_isolation', relation);
  END LOOP;
END;
$$;

GRANT SELECT, INSERT, UPDATE ON transport_paper TO campus_os_app;
GRANT SELECT, INSERT ON transport_vehicle_log TO campus_os_app;

ALTER TABLE notification_preference
  DROP CONSTRAINT notification_preference_kind_known,
  ADD CONSTRAINT notification_preference_kind_known
    CHECK (event_kind IN ('chat_message', 'notice', 'homework', 'fee_due', 'payment_receipt',
                          'absence_alert', 'pupil_login', 'pre_trip_failed', 'stop_change_decided', 'paper_due'));

ALTER TABLE notification
  DROP CONSTRAINT notification_kind_known,
  ADD CONSTRAINT notification_kind_known
    CHECK (event_kind IN ('chat_message', 'notice', 'homework', 'fee_due', 'payment_receipt',
                          'absence_alert', 'pupil_login', 'pre_trip_failed', 'stop_change_decided', 'paper_due'));

COMMENT ON TABLE transport_paper IS
  'One paper of one bus or crew member, with its expiry and a scan. S4-TRA-08.';
COMMENT ON TABLE transport_vehicle_log IS
  'Odometer, fuel and service entries for a bus. Added and never changed. S4-TRA-08.';
