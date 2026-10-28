# 19. Transport geography without PostGIS, and 90 days of location history

Date: 2026-10-28 · Status: accepted · Item: S4-TRA-01

## Context

S4-TRA-01 asked for routes, stops, vehicles and boardings "with PostGIS
geofences". The database image is `pgvector/pgvector:pg16` (compose.yaml),
chosen for question embeddings. It ships no PostGIS: on the running image,
`pg_available_extensions` lists `vector`, `cube`, `earthdistance` and
`btree_gist`, and no `postgis`. Switching the image is not a schema item's
call. It changes every developer's database and the RDS parameter group, and
the extension would need a version pinned against pgvector's.

A stop's geofence has one job in this slice: given the position a bus
attendant's phone reported when a pupil tapped on, was the phone at the stop?
S4-TRA-02 (live positions) and S4-TRA-04 (safety signals) will ask the same
question of a stream of positions.

A pupil's stop and boarding events also say where a child is, and when. That
needs a retention horizon written down before the first row exists.

## Decision

**1. A stop is `lat`/`lng` as `numeric(9,6)` plus `radius_m`, and the geofence
is a circle.** `geo_distance_m(lat1, lng1, lat2, lng2)` (0148) is the haversine
distance in metres on a sphere of the mean Earth radius. It is plain SQL,
immutable, and needs no extension. On a boarding insert, a trigger stores
`inside_geofence` as distance <= radius, so a device cannot claim it. Six
decimal places is about 11 cm, far finer than a phone's GPS. Over a few
hundred metres the haversine error is well under 0.5%.

**2. No polygons yet.** A polygon fence without PostGIS means owning a
point-in-polygon routine and its edge cases (antimeridian, self-intersection,
winding). A circle covers a bus stop, and a school gate too if the radius is
set wide enough. When a school needs a shaped fence, that is the moment to adopt
PostGIS rather than hand-roll it.

**3. Retention: 90 days.** `transport_location_retention()` returns
`interval '90 days'` and is the only place the number lives.

- A **boarding event** may be deleted once it is older than 90 days. A trigger
  refuses deleting a younger one, whoever asks.
- An **assignment** (which stop a pupil boards at) is kept while it is open
  and for 90 days after it ends. A trigger likewise refuses an earlier delete.
- `transport_purge_expired()` deletes what has passed the horizon for the
  school in the transaction's tenant. It is `SECURITY INVOKER` and runs under
  row level security, so it cannot reach another school. Nothing schedules it
  yet: the job that calls it, per school, nightly, belongs with S4-TRA-02's
  telemetry retention, which will have the same horizon for GPS positions.
- Ninety days covers a term's complaint ("was my child on the bus on the 3rd?")
  and a fee dispute about a route. It is the default; a school wanting a
  shorter horizon is a later item, not a reason to hold data longer.

**4. Who reads it** is in the permission layer, not here: the transport module,
a campus-wide grant for the office, `own_children` for a guardian, and the new
`own_route` scope (0149) for a driver or attendant, who sees only the route they
crew and only today. See `authz/default-matrix.json` `$transport_crew_note`.

## Rejected

- **Switch the image to `postgis/postgis` and add pgvector to it.** That is the
  right move eventually, but it is an infrastructure change to every developer
  machine and to RDS, made inside a schema item. It is not to be done quietly.
- **`earthdistance` and `cube`.** Both are available, but `earth_distance`
  depends on `earth()`, whose radius is a function a superuser can redefine.
  It also adds two extensions to keep in step for one formula we can write in
  five lines.
- **Keep location history indefinitely and let the school delete it.** "Where a
  child was" with no horizon is a liability to the school, which is the data
  fiduciary (ADR-0018), and to the platform as processor.

## Moving to PostGIS later

Add a `geography(Point, 4326)` column generated from `lat`/`lng` (or backfill
it), index it with GiST, and replace `geo_distance_m` calls with `ST_DWithin`.
The radius column stays valid, and a nullable polygon column can be added
beside it. No API shape changes: the API speaks `lat`, `lng` and `radiusM`.
