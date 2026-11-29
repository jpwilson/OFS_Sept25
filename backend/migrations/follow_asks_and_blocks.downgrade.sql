-- follow_asks_and_blocks (downgrade), Alembic revision d5e2a7c41f90 (revises c0c2591525d3).
--
-- NOT APPLIED AUTOMATICALLY; paste into the Supabase SQL editor.
--
-- Rollback only. Revert the code first if it should stop counting asks and blocking
-- (it also runs without the tables). This drops every block and every count of asks.
-- The follows status check keeps 'cancelled', which withdrawing a request needs.
--
-- Generated offline; do not edit by hand (tests/test_follow_blocks_migration.py compares it):
--   cd backend && DATABASE_URL='postgresql://offline@localhost/offline' alembic downgrade d5e2a7c41f90:c0c2591525d3 --sql

BEGIN;

-- Running downgrade d5e2a7c41f90 -> c0c2591525d3

SET LOCAL lock_timeout = '5s';

DROP INDEX IF EXISTS ix_user_blocks_blocked_id;

DROP TABLE IF EXISTS user_blocks;

DROP TABLE IF EXISTS follow_asks;

UPDATE alembic_version SET version_num='c0c2591525d3' WHERE alembic_version.version_num = 'd5e2a7c41f90';

COMMIT;

