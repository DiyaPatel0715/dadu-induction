import { query } from '../db/pool.js';

const FORBIDDEN_KEY_RE = /pass(word)?|token|secret|auth(orization)?|cookie|nonce|signature|cvv/i;

/** Recursively strips any key that could hold a password, token, cookie, nonce, or secret. */
export function sanitizeMeta(value, depth = 0) {
  if (depth > 4 || value === null || value === undefined) return value ?? null;
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => sanitizeMeta(v, depth + 1));
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (FORBIDDEN_KEY_RE.test(k)) continue;
      out[k] = sanitizeMeta(v, depth + 1);
    }
    return out;
  }
  if (typeof value === 'string') {
    return value.slice(0, 300);
  }
  return value;
}

/**
 * Writes an append-only security/business audit entry. Never logs passwords or raw tokens.
 * Pass `client` to log atomically inside an existing DB transaction.
 */
export async function logAuditEvent({
  client = null,
  actorId = null,
  action,
  entityType,
  entityId = null,
  severity = 'info',
  meta = {},
}) {
  const safeSeverity = ['info', 'warn', 'alert'].includes(severity) ? severity : 'info';
  const safeMeta = JSON.stringify(sanitizeMeta(meta) || {});
  const exec = client ? client.query.bind(client) : query;
  try {
    await exec(
      `INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, severity, meta)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [actorId || null, String(action), String(entityType), entityId ? String(entityId) : null, safeSeverity, safeMeta]
    );
  } catch (err) {
    // Do not break primary non-transactional flows if audit write fails unexpectedly
    if (client) throw err;
    console.error('[audit] failed to record event:', action, err.message);
  }
}

/**
 * Read-only security audit report for Admin:
 * - latest 120 audit log entries
 * - live flags for repeated failed logins, repeated failed scans, and unusually fast redemptions
 */
export async function getSecurityAuditReport() {
  const [logsRes, failedLoginsRes, failedScansRes, fastRedeemRes] = await Promise.all([
    query(`
      SELECT a.id, a.actor_id, a.action, a.entity_type, a.entity_id, a.severity, a.meta, a.created_at,
             u.name AS actor_name, u.role AS actor_role, u.email AS actor_email
      FROM audit_logs a
      LEFT JOIN users u ON u.id = a.actor_id
      ORDER BY a.created_at DESC
      LIMIT 120
    `),
    // Repeated failed logins (>= 3 in last 15 min)
    query(`
      SELECT COALESCE(meta->>'email', entity_id, 'unknown') AS target,
             COUNT(*)::int AS count,
             MAX(created_at) AS last_at
      FROM audit_logs
      WHERE action = 'login_failed'
        AND created_at >= NOW() - INTERVAL '15 minutes'
      GROUP BY 1
      HAVING COUNT(*) >= 3
      ORDER BY count DESC, last_at DESC
      LIMIT 20
    `),
    // Repeated failed QR scans / check-ins (>= 3 in last 10 min)
    query(`
      SELECT COALESCE(u.name, a.actor_id::text, 'unknown') AS actor_label,
             a.actor_id,
             COUNT(*)::int AS count,
             MAX(a.created_at) AS last_at
      FROM audit_logs a
      LEFT JOIN users u ON u.id = a.actor_id
      WHERE a.action IN ('event_checkin_failed', 'guest_checkin_failed', 'redeem_failed')
        AND a.created_at >= NOW() - INTERVAL '10 minutes'
      GROUP BY 1, 2
      HAVING COUNT(*) >= 3
      ORDER BY count DESC, last_at DESC
      LIMIT 20
    `),
    // Unusually fast redemptions (>= 3 within 10 seconds by the same actor/wallet in last hour)
    query(`
      WITH redemptions AS (
        SELECT actor_id,
               meta->>'walletUserId' AS wallet_user_id,
               created_at,
               LAG(created_at, 2) OVER (
                 PARTITION BY COALESCE(actor_id::text, meta->>'walletUserId', 'unknown')
                 ORDER BY created_at
               ) AS prev2_at
        FROM audit_logs
        WHERE action IN ('stall_redeem', 'event_redeem', 'wallet_debit')
          AND created_at >= NOW() - INTERVAL '1 hour'
      )
      SELECT COALESCE(u.name, r.actor_id::text, 'unknown') AS actor_label,
             r.actor_id,
             COUNT(*)::int AS burst_count,
             MAX(r.created_at) AS last_at
      FROM redemptions r
      LEFT JOIN users u ON u.id = r.actor_id
      WHERE r.prev2_at IS NOT NULL
        AND (r.created_at - r.prev2_at) <= INTERVAL '10 seconds'
      GROUP BY 1, 2
      ORDER BY last_at DESC
      LIMIT 20
    `),
  ]);

  const flags = [];
  for (const row of failedLoginsRes.rows) {
    flags.push({
      type: 'repeated_failed_logins',
      severity: 'alert',
      title: `Repeated failed logins: ${row.target}`,
      detail: `${row.count} failed attempts in the last 15 minutes.`,
      lastAt: row.last_at,
    });
  }
  for (const row of failedScansRes.rows) {
    flags.push({
      type: 'repeated_failed_scans',
      severity: 'warn',
      title: `Repeated failed scans: ${row.actor_label}`,
      detail: `${row.count} failed QR scans in the last 10 minutes.`,
      lastAt: row.last_at,
    });
  }
  for (const row of fastRedeemRes.rows) {
    flags.push({
      type: 'fast_redemptions',
      severity: 'alert',
      title: `Unusually fast redemptions: ${row.actor_label}`,
      detail: `3+ redemptions within 10 seconds detected (${row.burst_count} bursts in last hour).`,
      lastAt: row.last_at,
    });
  }

  return {
    flags,
    logs: logsRes.rows,
  };
}
