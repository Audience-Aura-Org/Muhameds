'use strict';
const crypto = require('node:crypto');
const { promisify } = require('node:util');

const scrypt = promisify(crypto.scrypt);
const KEY_LENGTH = 64;
const DUMMY = `${'0'.repeat(32)}:${'0'.repeat(KEY_LENGTH * 2)}`;

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const key = await scrypt(password, salt, KEY_LENGTH);
  return `${salt}:${key.toString('hex')}`;
}

// Pass null for stored when the account does not exist, so timing does not reveal which emails exist.
async function verifyPassword(password, stored) {
  const [salt, hash] = (stored || DUMMY).split(':');
  const key = await scrypt(password, salt, KEY_LENGTH);
  const match = crypto.timingSafeEqual(key, Buffer.from(hash, 'hex'));
  return Boolean(stored) && match;
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function isEmail(value) {
  return typeof value === 'string' && value.length <= 254 && /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/.test(value);
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

// Only allow redirects to paths on this site.
function safePath(value, fallback = '/') {
  return typeof value === 'string' && /^\/(?![/\\])/.test(value) && !/[\r\n]/.test(value) ? value : fallback;
}

module.exports = { hashPassword, verifyPassword, sha256, isEmail, safeEqual, safePath };
