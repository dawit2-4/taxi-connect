-- Task 5.1: Queue reporting schema hardening, crowd level support, and cooldown indexing.
-- Safe, idempotent migration matching 004/005 conventions.

-- 1. Safely convert queue_reports.reported_at from TIMESTAMP (without time zone) to TIMESTAMPTZ.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'queue_reports'
          AND column_name = 'reported_at'
          AND data_type = 'timestamp without time zone'
    ) THEN
        ALTER TABLE queue_reports
            ALTER COLUMN reported_at TYPE TIMESTAMPTZ
            USING reported_at AT TIME ZONE 'UTC';
    END IF;
END $$;

-- 2. Add optional structured crowd_level column.
ALTER TABLE queue_reports
    ADD COLUMN IF NOT EXISTS crowd_level VARCHAR(16) NULL;

-- 3. Add numeric bounds and valid enum constraints idempotently.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.table_constraints
        WHERE constraint_schema = 'public'
          AND table_name = 'queue_reports'
          AND constraint_name = 'chk_queue_reports_wait_minutes'
    ) THEN
        ALTER TABLE queue_reports
            ADD CONSTRAINT chk_queue_reports_wait_minutes
            CHECK (reported_wait_minutes IS NULL OR (reported_wait_minutes >= 0 AND reported_wait_minutes <= 90));
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.table_constraints
        WHERE constraint_schema = 'public'
          AND table_name = 'queue_reports'
          AND constraint_name = 'chk_queue_reports_queue_length'
    ) THEN
        ALTER TABLE queue_reports
            ADD CONSTRAINT chk_queue_reports_queue_length
            CHECK (reported_queue_length IS NULL OR (reported_queue_length >= 0 AND reported_queue_length <= 200));
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.table_constraints
        WHERE constraint_schema = 'public'
          AND table_name = 'queue_reports'
          AND constraint_name = 'chk_queue_reports_crowd_level'
    ) THEN
        ALTER TABLE queue_reports
            ADD CONSTRAINT chk_queue_reports_crowd_level
            CHECK (crowd_level IS NULL OR crowd_level IN ('low', 'moderate', 'busy', 'very_busy'));
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.table_constraints
        WHERE constraint_schema = 'public'
          AND table_name = 'queue_reports'
          AND constraint_name = 'chk_queue_reports_distinct_terminals'
    ) THEN
        ALTER TABLE queue_reports
            ADD CONSTRAINT chk_queue_reports_distinct_terminals
            CHECK (from_terminal_id <> to_terminal_id);
    END IF;
END $$;

-- 4. Index for fast per-user per-corridor 5-minute cooldown lookups and recent report queries.
CREATE INDEX IF NOT EXISTS idx_queue_reports_user_corridor_recent
    ON queue_reports (user_id, from_terminal_id, to_terminal_id, reported_at DESC);

-- Rollback procedure (manual, do not auto-execute):
-- DROP INDEX IF EXISTS idx_queue_reports_user_corridor_recent;
-- ALTER TABLE queue_reports DROP CONSTRAINT IF EXISTS chk_queue_reports_distinct_terminals;
-- ALTER TABLE queue_reports DROP CONSTRAINT IF EXISTS chk_queue_reports_crowd_level;
-- ALTER TABLE queue_reports DROP CONSTRAINT IF EXISTS chk_queue_reports_queue_length;
-- ALTER TABLE queue_reports DROP CONSTRAINT IF EXISTS chk_queue_reports_wait_minutes;
-- ALTER TABLE queue_reports DROP COLUMN IF EXISTS crowd_level;
-- ALTER TABLE queue_reports ALTER COLUMN reported_at TYPE TIMESTAMP USING reported_at AT TIME ZONE 'UTC';
