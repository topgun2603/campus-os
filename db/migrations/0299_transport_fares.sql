-- What a seat on the school bus costs, by route or stop, by instalment.
-- S4-API-103, building on 0148 (transport_route, transport_stop,
-- transport_assignment) and 0011 (fee_head). Numbered 0299 rather than 0294:
-- three sessions shared the tree that day.
--
-- Owner, 2026-11-14 (META-120): the transport fee depends on where a child
-- boards, not on their class, so no class structure can carry it.
--
-- Three decisions.
--
-- **A route has a flat fare; a stop may override it.** A row with no stop is
-- the route's fare; a row with a stop is that stop's. A child is charged their
-- own stop's fare for an instalment when it has one, else the route's - the
-- far villages cost more, the rest pay the route price.
--
-- **Billed only on a seat held on the due date.** The issue run (S3-API-59)
-- charges an instalment's fare to a child whose transport_assignment covers
-- that instalment's due_on, which is why due_on is required here. A child who
-- leaves the bus in October is not billed for the January term.
--
-- **One fee head per route and year,** held by the API, so a fee slip says
-- "Transport" once rather than once per stop.

CREATE TABLE transport_fare (
  id             uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  tenant_id      uuid NOT NULL,
  branch_id      uuid NOT NULL,
  route_id       uuid NOT NULL,
  stop_id        uuid,
  academic_year  text NOT NULL,
  instalment_no  int NOT NULL,
  fee_head_id    uuid NOT NULL,
  amount_paise   bigint NOT NULL,
  due_on         date NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT transport_fare_tenant_fk FOREIGN KEY (tenant_id) REFERENCES tenant (id) ON DELETE RESTRICT,
  CONSTRAINT transport_fare_branch_same_tenant
    FOREIGN KEY (tenant_id, branch_id) REFERENCES branch (tenant_id, id) ON DELETE RESTRICT,
  -- The route is at the fare's campus, and the stop is on the route: the same
  -- composite keys transport_assignment uses. A route fare has no stop, and a
  -- null stop_id skips the second key, as MATCH SIMPLE does.
  CONSTRAINT transport_fare_route_at_campus
    FOREIGN KEY (tenant_id, route_id, branch_id) REFERENCES transport_route (tenant_id, id, branch_id) ON DELETE CASCADE,
  CONSTRAINT transport_fare_stop_on_route
    FOREIGN KEY (tenant_id, stop_id, route_id) REFERENCES transport_stop (tenant_id, id, route_id) ON DELETE CASCADE,
  CONSTRAINT transport_fare_head_same_tenant
    FOREIGN KEY (tenant_id, fee_head_id) REFERENCES fee_head (tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT transport_fare_amount_sane CHECK (amount_paise >= 0),
  CONSTRAINT transport_fare_instalment_sane CHECK (instalment_no BETWEEN 1 AND 12),
  CONSTRAINT transport_fare_year_shape CHECK (academic_year ~ '^[0-9]{4}-[0-9]{2}$'),
  -- One price per route (or stop) per instalment per year.
  CONSTRAINT transport_fare_once UNIQUE NULLS NOT DISTINCT (route_id, stop_id, academic_year, instalment_no)
);

CREATE INDEX transport_fare_by_route ON transport_fare (tenant_id, route_id, academic_year);

ALTER TABLE transport_fare ENABLE ROW LEVEL SECURITY;
ALTER TABLE transport_fare FORCE ROW LEVEL SECURITY;

CREATE POLICY transport_fare_isolation ON transport_fare
  FOR ALL TO campus_os_app
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

-- DELETE because a route's fares for a year are replaced as one grid.
GRANT SELECT, INSERT, DELETE ON transport_fare TO campus_os_app;
