'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const compression = require('compression');
const helmet = require('helmet');
const cookieSession = require('cookie-session');
const multer = require('multer');
const { rateLimit } = require('express-rate-limit');
const { formatMoney } = require('./lib/pricing');
const { safeEqual } = require('./lib/auth');
const { NOINDEX_PATHS, jsonLdScript } = require('./lib/seo');
const shopRoutes = require('./routes/shop');
const cartRoutes = require('./routes/cart');
const accountRoutes = require('./routes/account');
const adminRoutes = require('./routes/admin');

function createApp(config, db, mailer) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  app.set('view engine', 'ejs');
  app.set('views', path.join(config.root, 'views'));

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'"],
          fontSrc: ["'self'"],
          imgSrc: ["'self'", 'data:'],
          formAction: ["'self'"],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          upgradeInsecureRequests: null,
        },
      },
      strictTransportSecurity: config.env === 'production',
    }),
  );

  app.use(compression());

  fs.mkdirSync(config.uploadDir, { recursive: true });
  app.use(express.static(path.join(config.root, 'public'), { maxAge: '1h' }));
  app.use('/fonts', express.static(path.join(config.root, 'node_modules/@fontsource/poppins/files'), { maxAge: '30d' }));
  app.use('/uploads', express.static(config.uploadDir, { maxAge: '1h' }));

  app.use(express.urlencoded({ extended: false, limit: '100kb' }));
  app.use(cookieSession({
    name: 'ef_session',
    keys: [config.sessionSecret],
    sameSite: 'lax',
    httpOnly: true,
    maxAge: 1000 * 60 * 60 * 24 * 14,
  }));

  const categories = db.prepare('SELECT * FROM categories ORDER BY position').all();
  const findUser = db.prepare('SELECT id, email, name, is_admin, session_version FROM users WHERE id = ?');

  app.use((req, res, next) => {
    const session = req.session;
    if (!session.csrf) session.csrf = crypto.randomBytes(24).toString('hex');

    req.user = null;
    if (session.uid) {
      const user = findUser.get(session.uid);
      if (user && user.session_version === session.sv) req.user = user;
      else { session.uid = null; session.sv = null; }
    }

    const cart = session.cart || {};
    res.locals.brand = config.brand;
    res.locals.supportEmail = config.supportEmail;
    res.locals.businessAddress = config.businessAddress;
    res.locals.freeShippingOver = config.freeShippingOverCents;
    res.locals.promoCode = config.promoCode;
    res.locals.promoPercent = config.promoPercent;
    res.locals.categories = categories;
    res.locals.user = req.user;
    res.locals.csrfToken = session.csrf;
    res.locals.money = formatMoney;
    res.locals.currentPath = req.originalUrl;
    res.locals.cartCount = Object.values(cart).reduce((sum, qty) => sum + qty, 0);
    res.locals.wishlistIds = session.wishlist || [];
    res.locals.compareIds = session.compare || [];
    res.locals.flash = session.flash || null;
    res.locals.title = '';
    res.locals.metaDescription = `Shop ${config.brand} candles, reed diffusers, room mists and gift sets, made in small batches to change how a room feels.`;
    res.locals.canonical = `${config.baseUrl}${req.path === '/' ? '/' : req.path.replace(/\/+$/, '')}`;
    res.locals.noindex = NOINDEX_PATHS.test(req.path);
    res.locals.ogType = 'website';
    res.locals.ogImage = `${config.baseUrl}/img/og.png`;
    res.locals.ogPrice = '';
    res.locals.structuredData = null;
    res.locals.jsonLdScript = jsonLdScript;
    res.locals.formatDate = (iso) =>
      new Date(iso).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
    session.flash = null;
    req.flash = (type, text) => { session.flash = { type, text }; };
    res.set('Cache-Control', 'no-store');
    next();
  });

  function verifyCsrf(req, res, next) {
    const token = req.body && req.body._csrf;
    if (typeof token === 'string' && safeEqual(token, req.session.csrf)) return next();
    res.status(403).render('error', {
      title: 'Please try again',
      heading: 'That page expired',
      message: 'Please go back, refresh the page and try again.',
    });
  }

  // Product forms are multipart, so those routes check the token after parsing the form.
  app.use((req, res, next) => {
    if (req.method !== 'POST') return next();
    const isMultipart = (req.headers['content-type'] || '').startsWith('multipart/form-data');
    if (isMultipart && req.path.startsWith('/admin/products')) return next();
    verifyCsrf(req, res, next);
  });

  const limiter = (limit, minutes = 15) =>
    config.rateLimit
      ? rateLimit({ windowMs: minutes * 60 * 1000, limit, standardHeaders: 'draft-7', legacyHeaders: false })
      : (req, res, next) => next();

  const ctx = { config, db, mailer, limiter, verifyCsrf };
  app.use(shopRoutes(ctx));
  app.use(cartRoutes(ctx));
  app.use(accountRoutes(ctx));
  app.use('/admin', adminRoutes(ctx));

  app.use((req, res) => {
    res.status(404).render('error', {
      title: 'Page not found',
      heading: 'We could not find that page',
      message: 'It may have moved, or the link may be out of date.',
    });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const isClientError = err instanceof multer.MulterError || (err.status >= 400 && err.status < 500);
    if (!isClientError) console.error(err);
    if (res.headersSent) return;
    const heading = isClientError ? 'We could not process that' : 'Something went wrong on our side';
    const message = err instanceof multer.MulterError ? 'That image is too large. The limit is 5 MB.' : 'Please go back and try again.';
    res.status(isClientError ? 400 : 500);
    // Errors can happen before the page data is ready, so fall back to plain text if the page cannot render.
    res.render('error', { title: 'Something went wrong', heading, message }, (renderErr, html) => {
      if (renderErr) res.type('text/plain').send(`${heading}. ${message}`);
      else res.send(html);
    });
  });

  return app;
}

module.exports = { createApp };
