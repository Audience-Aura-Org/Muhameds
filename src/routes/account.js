'use strict';
const crypto = require('node:crypto');
const express = require('express');
const { str } = require('../lib/catalog');
const { hashPassword, verifyPassword, sha256, isEmail, safePath } = require('../lib/auth');

const MIN_PASSWORD = 8;
const MAX_PASSWORD = 200;
const RESET_MINUTES = 60;

module.exports = function accountRoutes({ db, mailer, limiter }) {
  const router = express.Router();
  const authLimit = limiter(20);

  function signIn(req, user) {
    req.session.uid = user.id;
    req.session.sv = user.session_version;
    req.session.csrf = crypto.randomBytes(24).toString('hex');
  }

  router.get('/login', (req, res) => {
    if (req.user) return res.redirect('/account');
    res.render('login', { title: 'Log in', next: safePath(req.query.next, '/account'), email: '', error: null });
  });

  router.post('/login', authLimit, async (req, res) => {
    const email = str(req.body.email, 254).toLowerCase();
    const password = typeof req.body.password === 'string' ? req.body.password.slice(0, MAX_PASSWORD) : '';
    const next = safePath(req.body.next, '/account');
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    const ok = await verifyPassword(password, user ? user.password_hash : null);
    if (!ok) {
      return res.status(401).render('login', { title: 'Log in', next, email, error: 'That email or password is not correct.' });
    }
    signIn(req, user);
    res.redirect(next);
  });

  router.get('/register', (req, res) => {
    if (req.user) return res.redirect('/account');
    res.render('register', { title: 'Create an account', values: {}, error: null });
  });

  router.post('/register', authLimit, async (req, res) => {
    const values = { name: str(req.body.name, 120), email: str(req.body.email, 254).toLowerCase() };
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    const fail = (error) => res.status(400).render('register', { title: 'Create an account', values, error });

    if (!values.name) return fail('Please enter your name.');
    if (!isEmail(values.email)) return fail('Please enter a valid email address.');
    if (password.length < MIN_PASSWORD || password.length > MAX_PASSWORD) {
      return fail(`Please choose a password with at least ${MIN_PASSWORD} characters.`);
    }
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(values.email)) {
      return fail('We could not create that account. If you already have one, please log in.');
    }
    const hash = await hashPassword(password);
    const { lastInsertRowid } = db
      .prepare('INSERT INTO users (email, name, password_hash, created_at) VALUES (?, ?, ?, ?)')
      .run(values.email, values.name, hash, new Date().toISOString());
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(lastInsertRowid);
    signIn(req, user);
    mailer.welcome(user);
    res.redirect('/account');
  });

  router.post('/logout', (req, res) => {
    req.session = null;
    res.redirect('/');
  });

  router.get('/account', (req, res) => {
    if (!req.user) return res.redirect('/login?next=/account');
    const orders = db.prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC').all(req.user.id);
    res.render('account', { title: 'My account', orders });
  });

  router.get('/forgot', (req, res) => res.render('forgot', { title: 'Reset your password' }));

  router.post('/forgot', authLimit, (req, res) => {
    const email = str(req.body.email, 254).toLowerCase();
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (user) {
      const token = crypto.randomBytes(32).toString('hex');
      const expires = new Date(Date.now() + RESET_MINUTES * 60 * 1000).toISOString();
      db.prepare('DELETE FROM password_resets WHERE user_id = ?').run(user.id);
      db.prepare('INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
        .run(sha256(token), user.id, expires);
      mailer.passwordReset(user, token);
    }
    // The same reply either way, so this form cannot be used to find out who has an account.
    req.flash('info', 'If that email has an account, a reset link is on its way.');
    res.redirect('/login');
  });

  const findReset = (token) =>
    db.prepare('SELECT * FROM password_resets WHERE token_hash = ? AND expires_at > ?')
      .get(sha256(token), new Date().toISOString());

  router.get('/reset/:token', (req, res) => {
    if (!findReset(req.params.token)) {
      req.flash('error', 'That reset link has expired. Please request a new one.');
      return res.redirect('/forgot');
    }
    res.render('reset', { title: 'Choose a new password', token: req.params.token, error: null });
  });

  router.post('/reset/:token', authLimit, async (req, res) => {
    const reset = findReset(req.params.token);
    if (!reset) {
      req.flash('error', 'That reset link has expired. Please request a new one.');
      return res.redirect('/forgot');
    }
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    if (password.length < MIN_PASSWORD || password.length > MAX_PASSWORD) {
      return res.status(400).render('reset', {
        title: 'Choose a new password',
        token: req.params.token,
        error: `Please choose a password with at least ${MIN_PASSWORD} characters.`,
      });
    }
    const hash = await hashPassword(password);
    // Raising session_version signs this account out everywhere else.
    db.prepare('UPDATE users SET password_hash = ?, session_version = session_version + 1 WHERE id = ?')
      .run(hash, reset.user_id);
    db.prepare('DELETE FROM password_resets WHERE user_id = ?').run(reset.user_id);
    req.flash('success', 'Your password has been changed. Please log in.');
    res.redirect('/login');
  });

  return router;
};
