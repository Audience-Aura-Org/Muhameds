'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

function intEnv(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function resolveSecret(env, dataDir) {
  if (env.SESSION_SECRET) return env.SESSION_SECRET;
  if (env.NODE_ENV === 'production') {
    throw new Error('SESSION_SECRET must be set in production. See .env.example.');
  }
  // Development only: keep one generated secret so logins survive restarts.
  const file = path.join(dataDir, '.session-secret');
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  const secret = crypto.randomBytes(32).toString('hex');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(file, secret, { mode: 0o600 });
  return secret;
}

function loadConfig(overrides = {}) {
  if (process.env.NODE_ENV !== 'test') {
    try {
      process.loadEnvFile(path.join(ROOT, '.env'));
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
  }
  const env = process.env;
  const dataDir = overrides.dataDir || path.join(ROOT, 'data');
  const port = intEnv(env.PORT, 3000);
  if (env.NODE_ENV === 'production' && !env.BASE_URL && !overrides.baseUrl) {
    throw new Error('BASE_URL must be set in production. Search engine and email links depend on it. See .env.example.');
  }

  return {
    root: ROOT,
    dataDir,
    dbPath: path.join(dataDir, 'store.db'),
    outboxDir: path.join(dataDir, 'outbox'),
    uploadDir: path.join(dataDir, 'uploads'),
    port,
    env: env.NODE_ENV || 'development',
    baseUrl: (env.BASE_URL || `http://localhost:${port}`).replace(/\/+$/, ''),
    trustProxy: intEnv(env.TRUST_PROXY, 0),
    sessionSecret: overrides.sessionSecret || resolveSecret(env, dataDir),
    brand: env.BRAND_NAME || 'Muhamedstore',
    supportEmail: env.SUPPORT_EMAIL || 'hello@muhamedstore.example',
    businessAddress: env.BUSINESS_ADDRESS || '',
    bankInstructions:
      env.BANK_INSTRUCTIONS ||
      'We will email you our bank details and your payment reference within one business day.',
    shippingCents: intEnv(env.SHIPPING_CENTS, 800),
    freeShippingOverCents: intEnv(env.FREE_SHIPPING_OVER_CENTS, 7500),
    promoCode: env.PROMO_CODE === undefined ? 'WELCOME10' : env.PROMO_CODE.trim().toUpperCase(),
    promoPercent: Math.min(intEnv(env.PROMO_PERCENT, 10), 100),
    adminEmail: (env.ADMIN_EMAIL || 'admin@muhamedstore.local').toLowerCase(),
    adminPassword: env.ADMIN_PASSWORD || '',
    adminNotifyEmail: env.ADMIN_NOTIFY_EMAIL || env.ADMIN_EMAIL || 'admin@muhamedstore.local',
    mailFrom: env.MAIL_FROM || 'Muhamedstore <hello@muhamedstore.example>',
    smtp: {
      host: env.SMTP_HOST || '',
      port: intEnv(env.SMTP_PORT, 587),
      user: env.SMTP_USER || '',
      pass: env.SMTP_PASS || '',
    },
    rateLimit: true,
    ...overrides,
  };
}

module.exports = { loadConfig, ROOT };
