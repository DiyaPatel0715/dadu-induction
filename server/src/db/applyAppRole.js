import pg from 'pg';
import { env } from '../config/env.js';

/**
 * Idempotently creates/updates the least-privilege runtime DB role (pearl_app)
 * using the owner/superuser connection (MIGRATE_DATABASE_URL).
 * Mirrors server/src/db/setupAppRole.sql so Docker Compose and local setups enforce
 * identical privileges without hardcoding passwords.
 */
async function applyAppRole() {
  const appUser = (process.env.PEARL_APP_USER || 'pearl_app').trim();
  const appPassword = (process.env.PEARL_APP_PASSWORD || '').trim();
  if (!appPassword) {
    console.log('[app-role] PEARL_APP_PASSWORD not set; skipping restricted role setup.');
    return;
  }
  if (!/^[a-z_][a-z0-9_]*$/i.test(appUser)) {
    throw new Error(`Invalid PEARL_APP_USER identifier: ${appUser}`);
  }

  const ownerUrl = env.migrateDatabaseUrl || env.databaseUrl;
  const ownerUser = new URL(ownerUrl).username || 'pearl';
  if (!/^[a-z_][a-z0-9_]*$/i.test(ownerUser)) {
    throw new Error(`Invalid owner role identifier: ${ownerUser}`);
  }

  const client = new pg.Client({ connectionString: ownerUrl });
  await client.connect();
  try {
    const escapedPass = client.escapeLiteral(appPassword);
    const exists = await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [appUser]);
    if (exists.rowCount === 0) {
      await client.query(
        `CREATE ROLE "${appUser}" WITH LOGIN PASSWORD ${escapedPass} NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION`
      );
      console.log(`[app-role] created restricted role "${appUser}"`);
    } else {
      await client.query(
        `ALTER ROLE "${appUser}" WITH LOGIN PASSWORD ${escapedPass} NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION`
      );
      console.log(`[app-role] updated restricted role "${appUser}"`);
    }

    await client.query(`REVOKE CREATE ON SCHEMA public FROM PUBLIC`);
    await client.query(`REVOKE CREATE ON SCHEMA public FROM "${appUser}"`);
    await client.query(`GRANT USAGE ON SCHEMA public TO "${appUser}"`);

    await client.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "${appUser}"`);
    await client.query(`REVOKE TRUNCATE, REFERENCES, TRIGGER ON ALL TABLES IN SCHEMA public FROM "${appUser}"`);

    await client.query(`REVOKE UPDATE, DELETE, TRUNCATE ON TABLE wallet_ledger FROM "${appUser}"`);
    await client.query(`REVOKE UPDATE, DELETE, TRUNCATE ON TABLE audit_logs FROM "${appUser}"`);
    await client.query(`GRANT SELECT, INSERT ON TABLE wallet_ledger TO "${appUser}"`);
    await client.query(`GRANT SELECT, INSERT ON TABLE audit_logs TO "${appUser}"`);

    await client.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO "${appUser}"`);

    await client.query(
      `ALTER DEFAULT PRIVILEGES FOR ROLE "${ownerUser}" IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO "${appUser}"`
    );
    await client.query(
      `ALTER DEFAULT PRIVILEGES FOR ROLE "${ownerUser}" IN SCHEMA public REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLES FROM "${appUser}"`
    );
    console.log(`[app-role] least-privilege grants applied to "${appUser}".`);
  } finally {
    await client.end();
  }
}

applyAppRole().catch((err) => {
  console.error('[app-role] failed:', err.message);
  process.exit(1);
});
