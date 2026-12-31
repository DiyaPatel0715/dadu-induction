import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { env } from '../config/env.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.resolve(__dirname, '../..');
const TEST_SCHEMA = 'pearl_test_bpe';

function withSearchPath(baseUrl, schemaName) {
  const u = new URL(baseUrl);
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

async function resetSchema(baseUrl, dropOnly) {
  const client = new pg.Client({ connectionString: baseUrl });
  await client.connect();
  try {
    await client.query(`DROP SCHEMA IF EXISTS ${TEST_SCHEMA} CASCADE`);
    if (!dropOnly) await client.query(`CREATE SCHEMA ${TEST_SCHEMA}`);
  } finally {
    await client.end();
  }
}

async function countsPublic(baseUrl) {
  const client = new pg.Client({ connectionString: baseUrl });
  await client.connect();
  try {
    const l = await client.query('SELECT COUNT(*)::int AS cnt FROM public.wallet_ledger');
    const e = await client.query('SELECT COUNT(*)::int AS cnt FROM public.events');
    return { ledger: l.rows[0].cnt, events: e.rows[0].cnt };
  } finally {
    await client.end();
  }
}

async function main() {
  const baseUrl = env.databaseUrl;
  const before = await countsPublic(baseUrl);
  const isolatedUrl = withSearchPath(baseUrl, TEST_SCHEMA);

  console.log(`[test-bpe] creating isolated schema "${TEST_SCHEMA}" (demo public untouched)...`);
  await resetSchema(baseUrl, false);
  try {
    await runNode('src/db/migrate.js', { DATABASE_URL: isolatedUrl });
    await runNode('src/db/seed.js', { DATABASE_URL: isolatedUrl });
    await runNode('src/scripts/runBookingPublicEventChecks.js', { DATABASE_URL: isolatedUrl });
  } finally {
    console.log(`[test-bpe] dropping isolated schema "${TEST_SCHEMA}"...`);
    await resetSchema(baseUrl, true);
    const after = await countsPublic(baseUrl);
    console.log(`[test-bpe] verified demo public unchanged: ledger=${after.ledger}, events=${after.events}`);
    assert.deepEqual(after, before, 'Demo public tables must stay untouched!');
  }
}

main().catch((err) => {
  console.error('[test-bpe] FAILED:', err);
  process.exit(1);
});
