-- Chunk A: Add avatar column to users (preset avatar id, e.g. 'default').
-- Safe, idempotent migration matching 006/007/008 conventions.
-- Existing rows and new registrations default to 'default'; the allowed
-- ids are validated in the application layer (see internal/user), so no
-- CHECK constraint is added here — adding a new preset stays a code change.

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS avatar TEXT NOT NULL DEFAULT 'default';

-- Rollback procedure (manual, do not auto-execute):
-- ALTER TABLE users DROP COLUMN IF EXISTS avatar;
