import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { env } from '../config/env.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.resolve(__dirname, '../..');
const TEST_SCHEMA = 'pearl_test_s5';

function withSearchPath(baseUrl, schemaName) {
  const u = new URL(baseUrl);
  // Keep `public` second solely so installed extensions (pgcrypto, btree_gist) remain visible.
  // All tables, sequences, triggers, and ledger rows are created inside `schemaName` only.
  u.searchParams.set('options', `-c search_path=${schemaName},public`);
  return u.toString();
}

function runNode(scriptRel, extraEnv = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [scriptRel], {
      cwd: serverDir,
      env: { ...process.env, ...extraEnv },
      stdio: 'inherit',
    });
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${scriptRel} exited with code ${code}`));
    });
  });
}

async function main() {
  const baseUrl = env.databaseUrl;
  const origLedgerBefore = await countPublicLedger(baseUrl);

  // If a dedicated TEST_DATABASE_URL is provided, use it directly; otherwise use an isolated schema.
  const useExternalDb = Boolean(process.env.TEST_DATABASE_URL);
  const isolatedUrl = useExternalDb
    ? process.env.TEST_DATABASE_URL
    : withSearchPath(baseUrl, TEST_SCHEMA);

  if (!useExternalDb) {
    console.log(`[test-s5] creating isolated schema "${TEST_SCHEMA}" (demo public schema untouched; public.wallet_ledger=${origLedgerBefore} rows)...`);
    await resetSchema(baseUrl, false);
  } else {
    console.log('[test-s5] using TEST_DATABASE_URL...');
  }

  try {
    await runNode('src/db/migrate.js', { DATABASE_URL: isolatedUrl });
    await runNode('src/db/seed.js', { DATABASE_URL: isolatedUrl });
    await runNode('src/scripts/runStage5Checks.js', { DATABASE_URL: isolatedUrl });
  } finally {
    if (!useExternalDb) {
      console.log(`[test-s5] dropping isolated schema "${TEST_SCHEMA}"...`);
      await resetSchema(baseUrl, true);
    }
    const origLedgerAfter = await countPublicLedger(baseUrl);
    console.log(`[test-s5] verified public.wallet_ledger unchanged: before=${origLedgerBefore}, after=${origLedgerAfter}`);
    assert.equal(origLedgerAfter, origLedgerBefore, 'Demo wallet_ledger must remain completely untouched!');
  }
}

async function resetSchema(baseUrl, dropOnly) {
  const client = new pg.Client({ connectionString: baseUrl });
  await client.connect();
  try {
    await client.query(`DROP SCHEMA IF EXISTS ${TEST_SCHEMA} CASCADE`);
    if (!dropOnly) {
      await client.query(`CREATE SCHEMA ${TEST_SCHEMA}`);
    }
  } finally {
    await client.end();
  }
}

async function countPublicLedger(baseUrl) {
  const client = new pg.Client({ connectionString: baseUrl });
  await client.connect();
  try {
    const r = await client.query('SELECT COUNT(*)::int AS cnt FROM public.wallet_ledger');
    return r.rows[0].cnt;
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error('[FAIL]', err);
  process.exitCode = 1;
});
