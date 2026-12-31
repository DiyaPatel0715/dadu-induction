import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';

// Always load server/.env regardless of whether node is invoked from repo root or server/
dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)) });

const isProd = process.env.NODE_ENV === 'production';

function required(name, devFallback) {
  const value = process.env[name];
  if (value && value.trim() !== '') return value.trim();
  if (isProd) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return devFallback;
}

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd,
  port: Number(process.env.PORT || 4000),
  databaseUrl: required(
    'DATABASE_URL',
    'postgresql://pearl:pearl_dev_password@localhost:5432/pearl_fest'
  ),
  migrateDatabaseUrl: process.env.MIGRATE_DATABASE_URL?.trim() || '',
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  allowedOrigins: (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  jwtSecret: required('JWT_SECRET', 'dev-only-change-me-jwt-secret-pearl-2027'),
  qrSigningSecret: required('QR_SIGNING_SECRET', 'dev-only-change-me-qr-secret-pearl-2027'),
  cookieName: process.env.COOKIE_NAME || 'pearl_session',
  cookieSecure:
    process.env.COOKIE_SECURE !== undefined && process.env.COOKIE_SECURE.trim() !== ''
      ? process.env.COOKIE_SECURE.trim().toLowerCase() === 'true'
      : isProd,
  trustProxy: process.env.TRUST_PROXY === '1' || process.env.TRUST_PROXY === 'true',
  qrTtlSeconds: Number(process.env.QR_TTL_SECONDS || 60),
};
