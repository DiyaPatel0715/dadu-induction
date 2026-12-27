import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { query, withTransaction } from '../db/pool.js';
import { HttpError } from '../middleware/auth.js';

function signSession(user) {
  return jwt.sign({ sub: user.id, role: user.role, tv: user.token_version }, env.jwtSecret, {
    expiresIn: '7d',
  });
}

function publicUser(u) {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    bitsId: u.bits_id || null,
    phone: u.phone || null,
    college: u.college || null,
    clubId: u.club_id || null,
    clubSlug: u.club_slug || null,
    clubName: u.club_name || null,
    isActive: u.is_active,
  };
}

/** Public sign-up creates attendee accounts ONLY. */
export async function registerAttendee({ name, email, password, bitsId, phone, college }) {
  const normalizedEmail = email.trim().toLowerCase();
  const normalizedBitsId = bitsId ? bitsId.trim().toUpperCase() : null;
  const passwordHash = await bcrypt.hash(password, 10);

  const user = await withTransaction(async (client) => {
    const existing = await client.query('SELECT 1 FROM users WHERE LOWER(email) = $1', [
      normalizedEmail,
    ]);
    if (existing.rowCount > 0) {
      throw new HttpError(409, 'An account with this email already exists.', 'EMAIL_EXISTS');
    }

    const res = await client.query(
      `INSERT INTO users (name, email, password_hash, role, bits_id, phone, college)
       VALUES ($1, $2, $3, 'attendee', $4, $5, $6)
       RETURNING id, name, email, role, bits_id, phone, college, club_id, token_version, is_active`,
      [name.trim(), normalizedEmail, passwordHash, normalizedBitsId, phone?.trim() || null, college?.trim() || null]
    );
    const created = res.rows[0];
    await client.query('INSERT INTO wallets (user_id, balance_paise) VALUES ($1, 0)', [created.id]);
    await client.query(
      'INSERT INTO casino_chip_balances (user_id, chip_balance) VALUES ($1, 0)',
      [created.id]
    );
    return created;
  });

  return { token: signSession(user), user: publicUser(user) };
}

/** Admin-only account creation for club, vendor, admin (or attendee). */
export async function createUserByAdmin({ name, email, password, role, clubId, phone, college }) {
  if (role === 'club' && !clubId) {
    throw new HttpError(400, 'clubId is required when creating a club account.', 'CLUB_REQUIRED');
  }
  const normalizedEmail = email.trim().toLowerCase();
  const passwordHash = await bcrypt.hash(password, 10);

  const user = await withTransaction(async (client) => {
    if (role === 'club') {
      const clubCheck = await client.query('SELECT id, slug, name FROM clubs WHERE id = $1', [clubId]);
      if (clubCheck.rowCount === 0) {
        throw new HttpError(404, 'Referenced club does not exist.', 'CLUB_NOT_FOUND');
      }
    }

    const res = await client.query(
      `INSERT INTO users (name, email, password_hash, role, club_id, phone, college)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, name, email, role, bits_id, phone, college, club_id, token_version, is_active`,
      [name.trim(), normalizedEmail, passwordHash, role, role === 'club' ? clubId : null, phone || null, college || null]
    );
    const created = res.rows[0];
    await client.query('INSERT INTO wallets (user_id, balance_paise) VALUES ($1, 0)', [created.id]);
    await client.query(
      'INSERT INTO casino_chip_balances (user_id, chip_balance) VALUES ($1, 0)',
      [created.id]
    );
    return created;
  });

  return publicUser(user);
}

export async function login({ email, password }) {
  const res = await query(
    `SELECT u.id, u.name, u.email, u.password_hash, u.role, u.bits_id, u.phone, u.college,
            u.club_id, u.token_version, u.is_active, c.slug AS club_slug, c.name AS club_name
     FROM users u
     LEFT JOIN clubs c ON c.id = u.club_id
     WHERE LOWER(u.email) = $1`,
    [email.trim().toLowerCase()]
  );

  const user = res.rows[0];
  if (!user || !user.is_active) {
    throw new HttpError(401, 'Invalid email or password.', 'INVALID_CREDENTIALS');
  }
  const ok = await bcrypt.compare(password, user.password_hash);
  if (!ok) {
    throw new HttpError(401, 'Invalid email or password.', 'INVALID_CREDENTIALS');
  }
  return { token: signSession(user), user: publicUser(user) };
}

export function serializeUser(user) {
  return publicUser(user);
}
