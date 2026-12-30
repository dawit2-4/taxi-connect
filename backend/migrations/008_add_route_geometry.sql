-- Task 6: Add road geometry + OSRM baseline data to route_edges.
-- Safe, idempotent migration matching 006/007 conventions.
--
-- geometry: road path for the directed edge as a LineString ([lng, lat]
-- pairs), fetched from OSRM by backend/scripts/fetch_route_geometry.py and
-- applied via backend/scripts/seed_route_geometry.sql.
-- distance_meters / osrm_duration_seconds: the OSRM road distance and
-- free-flow car duration behind the seeded travel_time_minutes
-- (travel_time_minutes = max(5, round(osrm_car_minutes * CALIBRATION_FACTOR))).
--
-- All three columns are nullable: NULL means "not yet seeded". Clients fall
-- back to straight lines between terminals when geometry is absent, and
-- travel_time_minutes keeps its previous value until the seed is applied.
-- Apply order: backend boot (this migration) -> seed_addis_dev.sql ->
-- seed_route_geometry.sql.

ALTER TABLE route_edges
    ADD COLUMN IF NOT EXISTS geometry GEOGRAPHY(LineString, 4326);

ALTER TABLE route_edges
    ADD COLUMN IF NOT EXISTS distance_meters INTEGER;

ALTER TABLE route_edges
    ADD COLUMN IF NOT EXISTS osrm_duration_seconds INTEGER;

-- Rollback procedure (manual, do not auto-execute):
-- ALTER TABLE route_edges DROP COLUMN IF EXISTS osrm_duration_seconds;
-- ALTER TABLE route_edges DROP COLUMN IF EXISTS distance_meters;
-- ALTER TABLE route_edges DROP COLUMN IF EXISTS geometry;
