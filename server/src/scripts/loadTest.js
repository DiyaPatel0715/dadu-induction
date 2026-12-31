import os from 'node:os';
import http from 'node:http';
import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from '../config/env.js';
import { pool, query } from '../db/pool.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, '..', '..');

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx];
}

async function run() {
  const schema = 'pearl_loadtest';
  const u = new URL(env.databaseUrl);
  u.searchParams.set('options', `-c search_path=${schema},public`);
  const isoUrl = u.toString();

  await query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  await query(`CREATE SCHEMA ${schema}`);

  try {
    execSync('node src/db/migrate.js', { cwd: serverRoot, env: { ...process.env, DATABASE_URL: isoUrl }, stdio: 'pipe' });
    execSync('node src/db/seed.js', { cwd: serverRoot, env: { ...process.env, DATABASE_URL: isoUrl }, stdio: 'pipe' });

    const pgVer = (await query('SELECT version()')).rows[0].version.split(' on ')[0];
    console.log('=== MACHINE SPECS ===');
    console.log(`OS: ${os.type()} ${os.release()} (${os.arch()})`);
    console.log(`CPU: ${os.cpus()[0].model} (${os.cpus().length} logical cores)`);
    console.log(`RAM: ${(os.totalmem() / 1024 ** 3).toFixed(1)} GB`);
    console.log(`Node: ${process.version}`);
    console.log(`Postgres: ${pgVer}`);

    const script = `
      import http from 'node:http';
      import crypto from 'node:crypto';
      import { createApp } from './src/app.js';
      import { pool, query } from './src/db/pool.js';

      function pct(arr, p) {
        const s = [...arr].sort((a,b) => a-b);
        return s.length ? s[Math.min(s.length - 1, Math.ceil((p/100)*s.length) - 1)].toFixed(1) : '0.0';
      }

      const app = createApp();
      const srv = http.createServer(app);
      await new Promise(r => srv.listen(0, '127.0.0.1', r));
      const base = 'http://127.0.0.1:' + srv.address().port;

      try {
        const login = async (email) => {
          const r = await fetch(base + '/api/auth/login', {
            method:'POST', headers:{'Content-Type':'application/json', Connection:'close'},
            body: JSON.stringify({ email, password:'pearl2027' })
          });
          return r.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
        };
        const attCookie = await login('attendee@pearl.demo');
        const vendorCookie = await login('vendor@pearl.demo');

        // Top up attendee test wallet so 40 parallel/wave stall orders succeed cleanly
        await fetch(base + '/api/attendee/wallet/topup', {
          method:'POST',
          headers:{'Content-Type':'application/json', Cookie:attCookie, 'Idempotency-Key':'lt-topup-1', Connection:'close'},
          body: JSON.stringify({ amountPaise: 500000 })
        });

        const ev = (await query("SELECT id FROM events WHERE wallet_mode = 'free' LIMIT 1")).rows[0];
        const stall = (await query("SELECT id FROM stalls WHERE svg_group_id = 'stall-1'")).rows[0];
        const item = (await query("SELECT id, price_paise FROM menu_items WHERE stall_id = $1 LIMIT 1", [stall.id])).rows[0];

        const stats = {
          browse: { ok: 0, fail: 0, ms: [] },
          register: { ok: 0, fail: 0, ms: [] },
          pay: { ok: 0, fail: 0, ms: [] },
        };

        const tStart = performance.now();

        // Mixed concurrent workload: 120 browse + 30 register + 30 wallet QR pay
        const browseTasks = Array.from({ length: 120 }, (_, i) => async () => {
          const path = i % 3 === 0 ? '/api/schedule?day=1' : i % 3 === 1 ? '/api/stalls' : '/api/events';
          const t0 = performance.now();
          const r = await fetch(base + path, { headers: { Connection: 'close' } });
          stats.browse.ms.push(performance.now() - t0);
          if (r.ok) stats.browse.ok++; else stats.browse.fail++;
        });

        const registerTasks = Array.from({ length: 30 }, (_, i) => async () => {
          const t0 = performance.now();
          const r = await fetch(base + '/api/events/' + ev.id + '/register', {
            method:'POST', headers:{'Content-Type':'application/json', Connection:'close'},
            body: JSON.stringify({
              fullName: 'Load User ' + i,
              email: 'loaduser' + i + '@pearl.demo',
              phone: '9000100' + String(i).padStart(3, '0'),
              college: 'BITS Pilani Hyderabad'
            })
          });
          stats.register.ms.push(performance.now() - t0);
          if (r.status === 201) stats.register.ok++; else stats.register.fail++;
        });

        const payTasks = Array.from({ length: 30 }, (_, i) => async () => {
          const t0 = performance.now();
          const qrRes = await fetch(base + '/api/attendee/wallet/qr', {
            method:'POST', headers:{'Content-Type':'application/json', Cookie:attCookie, Connection:'close'},
            body: JSON.stringify({ maxAmountPaise: item.price_paise, targetScope:'stall', approved:true })
          });
          if (!qrRes.ok) { stats.pay.fail++; stats.pay.ms.push(performance.now() - t0); return; }
          const { qr } = await qrRes.json();
          const rd = await fetch(base + '/api/vendor/redeem', {
            method:'POST',
            headers:{'Content-Type':'application/json', Cookie:vendorCookie, 'Idempotency-Key':'lt-pay-' + i + '-' + crypto.randomUUID(), Connection:'close'},
            body: JSON.stringify({ stallId: stall.id, items:[{ menuItemId: item.id, quantity: 1 }], qrToken: qr.token })
          });
          stats.pay.ms.push(performance.now() - t0);
          if (rd.status === 201) stats.pay.ok++; else stats.pay.fail++;
        });

        const all = [...browseTasks, ...registerTasks, ...payTasks];
        // Run with concurrency pool of 20 simultaneous workers
        let cursor = 0;
        const workers = Array.from({ length: 20 }, async () => {
          while (cursor < all.length) {
            const idx = cursor++;
            await all[idx]();
          }
        });
        await Promise.all(workers);
        const totalSec = ((performance.now() - tStart) / 1000).toFixed(2);
        const totalReqs = stats.browse.ok + stats.browse.fail + stats.register.ok + stats.register.fail + stats.pay.ok + stats.pay.fail;

        console.log('\\n=== LOAD TEST RESULTS (concurrency=20, isolated schema) ===');
        console.log('Total wall time: ' + totalSec + 's | Total operations: ' + totalReqs + ' (' + (totalReqs / Number(totalSec)).toFixed(1) + ' ops/sec)');
        for (const [name, s] of Object.entries(stats)) {
          console.log(
            name.padEnd(10) +
            ' ok=' + s.ok + ' fail=' + s.fail +
            ' | p50=' + pct(s.ms, 50) + 'ms p95=' + pct(s.ms, 95) + 'ms p99=' + pct(s.ms, 99) + 'ms'
          );
        }
      } finally {
        srv.close();
        await pool.end();
      }
    `;

    const out = execSync('node --input-type=module', {
      cwd: serverRoot,
      env: { ...process.env, DATABASE_URL: isoUrl },
      input: script,
      encoding: 'utf8',
    });
    process.stdout.write(out);
  } finally {
    await query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await pool.end();
  }
}

run();
