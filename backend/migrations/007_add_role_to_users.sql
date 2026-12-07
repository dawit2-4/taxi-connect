-- Task 3.3: Add role column to users (admin/user) for terminal-management authorization.
-- Safe, idempotent migration matching 006 conventions.
-- The first admin is created by SQL promotion (UPDATE users SET role = 'admin' WHERE email = ...);
-- registration always creates regular users, so the DEFAULT 'user' is the safe value here.

-- 1. Add the role column, defaulting existing rows to 'user'.
ALTER TABLE users
    ADD COLUMN IF NOT EXISTS role VARCHAR(16) NOT NULL DEFAULT 'user';

-- 2. Constrain role to the known values, only if the constraint is absent.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.table_constraints
        WHERE constraint_schema = 'public'
          AND table_name = 'users'
          AND constraint_name = 'chk_users_role'
    ) THEN
        ALTER TABLE users
            ADD CONSTRAINT chk_users_role
            CHECK (role IN ('user', 'admin'));
    END IF;
END $$;

-- Rollback procedure (manual, do not auto-execute):
-- ALTER TABLE users DROP CONSTRAINT IF EXISTS chk_users_role;
-- ALTER TABLE users DROP COLUMN IF EXISTS role;
