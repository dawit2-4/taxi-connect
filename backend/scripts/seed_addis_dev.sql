-- ============================================================================
-- Taxi Connect — Development Seed & Coordinate Repair Script (Addis Ababa)
-- ============================================================================
-- PURPOSE:
--   1. Repair corrupted/approximate coordinates on the 5 existing terminals
--      while preserving their original UUIDs and all FK references.
--   2. Add 4 central/east Addis Ababa hubs to form a 9-terminal connected
--      development network.
--   3. Insert bidirectional provisional route edges so return trips and
--      multi-hop route alternatives work across the entire 9-terminal graph.
--
-- SAFETY & IDEMPOTENCY:
--   * Wrapped in BEGIN ... COMMIT (atomic: all-or-nothing on error).
--   * Terminals conflict on terminals_name_key (name): updates location and
--     updated_at in place without regenerating id (preserving existing UUIDs).
--   * Route edges conflict on route_edges_from_terminal_id_to_terminal_id_key
--     (from_terminal_id, to_terminal_id) with DO NOTHING: preserves all 7
--     existing 005 edges untouched and prevents duplicates on re-runs.
--   * Non-destructive: no DELETE or TRUNCATE statements; migrations untouched.
--
-- DATA PROVENANCE:
--   * Terminal coordinates: Verified against OpenStreetMap / Nominatim
--     (countrycodes=et) on 2026-12-03. Landmark/bus-stop/square coordinates
--     represent APPROXIMATE TERMINAL LOCATIONS, not confirmed minibus
--     terminal bay entrances.
--   * Route edges & travel_time_minutes: PROVISIONAL SIMULATED DEVELOPMENT
--     DATA computed directly in SQL from PostGIS geodesic distance:
--       GREATEST(5, ROUND((ST_Distance(from, to) / 1000.0) * 4.5 + 2.0)::INTEGER)
--     where 4.5 min/km = (1.35 road-detour factor / 18 km/h average corridor
--     speed) * 60 min/h, plus a 2.0 min boarding/stop buffer.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. APPROXIMATE TERMINAL LOCATIONS (OSM / Nominatim, verified 2026-12-03)
-- ----------------------------------------------------------------------------
INSERT INTO terminals (name, location) VALUES
    -- Existing 5 terminals (UUIDs preserved via ON CONFLICT (name) DO UPDATE)
    ('Megenagna',     ST_GeogFromText('POINT(38.8027160 9.0196828)')), -- OSM: Megenagna, Adwa Square (stop) [approx.]
    ('Bole',          ST_GeogFromText('POINT(38.7862428 8.9984556)')), -- OSM: Bole Medhanialem, Namibia Ave (bus_stop) [approx.]
    ('Mexico',        ST_GeogFromText('POINT(38.7444829 9.0103817)')), -- OSM: Mexico Square, Chad Street (bus_stop) [approx.]
    ('Saris Abo',     ST_GeogFromText('POINT(38.7692506 8.9460865)')), -- OSM: Saris Abo Area, Ring Road (bus_stop) [approx.]
    ('Garment',       ST_GeogFromText('POINT(38.7345511 8.9372283)')), -- OSM: Haile Garment Square, Hana (square) [approx.]

    -- 4 additional Addis Ababa hubs
    ('Meskel Square', ST_GeogFromText('POINT(38.7615027 9.0105962)')), -- OSM: Meskel Square, Kirkos (pedestrian/landmark) [approx.]
    ('Arat Kilo',     ST_GeogFromText('POINT(38.7633038 9.0322836)')), -- OSM: Arat Kilo, Niger Street (bus_stop) [approx.]
    ('Piassa',        ST_GeogFromText('POINT(38.7511477 9.0319297)')), -- OSM: Piassa (Downtown Cafe), Churchill Ave (bus_stop) [approx.]
    ('CMC',           ST_GeogFromText('POINT(38.8475773 9.0197660)'))  -- OSM: CMC, Bole (residential/hub) [approx.]
ON CONFLICT (name) DO UPDATE
SET
    location   = EXCLUDED.location,
    updated_at = NOW();

-- ----------------------------------------------------------------------------
-- 2. PROVISIONAL SIMULATED ROUTE EDGES (FORMULA-DERIVED, BIDIRECTIONAL)
-- ----------------------------------------------------------------------------
-- Existing 7 edges from 005_seed_terminals_and_routes.sql are preserved
-- untouched via ON CONFLICT (from_terminal_id, to_terminal_id) DO NOTHING.
WITH corridor_pairs(from_name, to_name) AS (
    VALUES
        -- Reverse directions for the 7 existing 005 edges
        ('Garment',       'Megenagna'),
        ('Bole',          'Megenagna'),
        ('Garment',       'Bole'),
        ('Mexico',        'Megenagna'),
        ('Garment',       'Mexico'),
        ('Saris Abo',     'Megenagna'),
        ('Garment',       'Saris Abo'),

        -- East corridor: CMC <-> Megenagna
        ('CMC',           'Megenagna'),
        ('Megenagna',     'CMC'),

        -- Central-East links: Megenagna <-> Meskel Square & Arat Kilo
        ('Megenagna',     'Meskel Square'),
        ('Meskel Square', 'Megenagna'),
        ('Megenagna',     'Arat Kilo'),
        ('Arat Kilo',     'Megenagna'),

        -- Bole <-> Meskel Square & Saris Abo
        ('Bole',          'Meskel Square'),
        ('Meskel Square', 'Bole'),
        ('Bole',          'Saris Abo'),
        ('Saris Abo',     'Bole'),

        -- Central spine: Meskel Square <-> Mexico, Arat Kilo, Saris Abo
        ('Meskel Square', 'Mexico'),
        ('Mexico',        'Meskel Square'),
        ('Meskel Square', 'Arat Kilo'),
        ('Arat Kilo',     'Meskel Square'),
        ('Meskel Square', 'Saris Abo'),
        ('Saris Abo',     'Meskel Square'),

        -- North loop: Arat Kilo <-> Piassa <-> Mexico
        ('Arat Kilo',     'Piassa'),
        ('Piassa',        'Arat Kilo'),
        ('Piassa',        'Mexico'),
        ('Mexico',        'Piassa')
)
INSERT INTO route_edges (from_terminal_id, to_terminal_id, travel_time_minutes)
SELECT
    t_from.id,
    t_to.id,
    GREATEST(
        5,
        ROUND((ST_Distance(t_from.location, t_to.location) / 1000.0) * 4.5 + 2.0)::INTEGER
    ) AS travel_time_minutes
FROM corridor_pairs cp
JOIN terminals t_from ON t_from.name = cp.from_name
JOIN terminals t_to   ON t_to.name   = cp.to_name
ON CONFLICT (from_terminal_id, to_terminal_id) DO NOTHING;

COMMIT;
