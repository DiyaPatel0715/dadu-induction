-- PEARL 2027 — Least-privilege runtime DB role setup
-- Run ONCE as PostgreSQL superuser (postgres) AFTER migrations have run as the owner role (pearl).
--
-- Windows PowerShell:
--   & "C:\Program Files\PostgreSQL\17\bin\psql.exe" -U postgres -d pearl_fest -f server\src\db\setupAppRole.sql
--
-- Then set in server/.env:
--   MIGRATE_DATABASE_URL=postgresql://pearl:<owner_password>@localhost:5432/pearl_fest
--   DATABASE_URL=postgresql://pearl_app:<app_password>@localhost:5432/pearl_fest

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pearl_app') THEN
    CREATE ROLE pearl_app WITH LOGIN PASSWORD 'change_me_pearl_app_dev_password'
      NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION;
  END IF;
END $$;

-- Lock down schema DDL so runtime app user cannot ALTER/DROP tables or disable triggers
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE CREATE ON SCHEMA public FROM pearl_app;
GRANT USAGE ON SCHEMA public TO pearl_app;

-- Operational tables: standard DML only (no DDL, no TRUNCATE, no TRIGGER)
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO pearl_app;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON ALL TABLES IN SCHEMA public TO pearl_app;

-- Append-only security & money tables: strictly SELECT + INSERT only
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE wallet_ledger FROM pearl_app;
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE audit_logs FROM pearl_app;
GRANT SELECT, INSERT ON TABLE wallet_ledger TO pearl_app;
GRANT SELECT, INSERT ON TABLE audit_logs TO pearl_app;

-- Sequences (if any serial columns exist)
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO pearl_app;

-- Default privileges for future tables created by migration owner
ALTER DEFAULT PRIVILEGES FOR ROLE pearl IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO pearl_app;
ALTER DEFAULT PRIVILEGES FOR ROLE pearl IN SCHEMA public
  REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLES FROM pearl_app;
