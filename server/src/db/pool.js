import pg from 'pg';
import { env } from '../config/env.js';

const { Pool, types } = pg;

// Keep PostgreSQL DATE columns (OID 1082) as plain 'YYYY-MM-DD' strings.
// By default node-postgres creates a local-midnight JS Date, which shifts to the
// previous calendar day in UTC-ahead timezones (e.g. IST +05:30) on JSON serialization.
types.setTypeParser(types.builtins.DATE, (val) => val);

export const pool = new Pool({
  connectionString: env.databaseUrl,
  max: 20,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
});

/**
 * Runs fn(client) inside a single PostgreSQL transaction.
 * Rolls back cleanly on any thrown error and always releases the client.
 */
export async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export function query(text, params) {
  return pool.query(text, params);
}
