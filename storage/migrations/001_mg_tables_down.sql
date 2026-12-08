-- 001_mg_tables_down.sql — run by core on "Uninstall with Remove data".
DROP TABLE IF EXISTS mg_sync_state;
DROP INDEX IF EXISTS idx_mg_suppressions_when;
DROP TABLE IF EXISTS mg_suppressions;
DROP INDEX IF EXISTS idx_mg_breakdown_dim_date;
DROP TABLE IF EXISTS mg_breakdown_daily;
DROP INDEX IF EXISTS idx_mg_daily_date;
DROP TABLE IF EXISTS mg_daily;
DROP TABLE IF EXISTS mg_domains;
