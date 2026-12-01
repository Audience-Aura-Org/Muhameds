'use strict';
const express = require('express');
const catalog = require('../lib/catalog');
const { isEmail, safePath } = require('../lib/auth');
const { pages } = require('../content');
const seo = require('../lib/seo');

const { str } = catalog;
const WISHLIST_MAX = 50;
const COMPARE_MAX = 4;

module.exports = function shopRoutes({ config, db, mailer, limiter }) {
  const router = express.Router();
  const staticPages = pages(config);

  router.get('/', (req, res) => {
    res.render('home', { sections: catalog.homeSections(db), structuredData: seo.organizationSchema(config) });
  });

  router.get('/robots.txt', (req, res) => {
    res.set('Cache-Control', 'public, max-age=3600').type('text/plain').send(seo.robotsTxt(config.baseUrl));
  });

  router.get('/sitemap.xml', (req, res) => {
    const productSlugs = db.prepare('SELECT slug FROM products WHERE active = 1 ORDER BY id').all();
    const categorySlugs = db.prepare(`SELECT c.slug FROM categories c WHERE EXISTS
      (SELECT 1 FROM products p WHERE p.category_id = c.id AND p.active = 1) ORDER BY c.position`).all();
    const paths = [
      '/', '/shop',
      ...categorySlugs.map((c) => `/shop?category=${c.slug}`),
      ...productSlugs.map((p) => `/product/${p.slug}`),
      '/contact',
      ...Object.keys(staticPages).map((slug) => `/${slug}`),
    ];
    res.set('Cache-Control', 'public, max-age=3600').type('application/xml')
      .send(seo.sitemapXml(paths.map((p) => `${config.baseUrl}${p}`)));
  });

  router.get('/favicon.ico', (req, res) => res.redirect(301, '/img/favicon-48.png'));

  router.get('/shop', (req, res, next) => {
    const q = str(req.query.q, 100);
    const category = str(req.query.category, 60);
    // An unknown category is a real "not found", not an empty page for search engines to index.
    if (category && !res.locals.categories.some((c) => c.slug === category)) return next();
    const sort = str(req.query.sort, 20) || 'newest';
    const page = Number.parseInt(str(req.query.page), 10) || 1;
    const result = catalog.searchProducts(db, { q, category, sort, page });
    const active = res.locals.categories.find((c) => c.slug === category);
    const pageUrl = (n) => {
      const params = new URLSearchParams();
      if (q) params.set('q', q);
      if (category) params.set('category', category);
      if (sort !== 'newest') params.set('sort', sort);
      if (n > 1) params.set('page', n);
      const text = params.toString();
      return text ? `/shop?${text}` : '/shop';
    };
    // Sorted views share one canonical address. Search results stay out of the index.
    const canonicalQuery = new URLSearchParams();
    if (category) canonicalQuery.set('category', category);
    if (result.page > 1) canonicalQuery.set('page', result.page);
    const queryText = canonicalQuery.toString();
    res.render('shop', {
      ...result, q, category, sort, active, pageUrl,
      title: active ? active.name : 'Shop All Products',
      metaDescription: active
        ? seo.clip(`${active.blurb} Shop ${active.name.toLowerCase()} from ${config.brand}.`)
        : `Browse every ${config.brand} candle, reed diffuser, room mist and gift set.`,
      canonical: `${config.baseUrl}/shop${queryText ? `?${queryText}` : ''}`,
      noindex: Boolean(q) || result.total === 0,
    });
  });

  router.get('/product/:slug', (req, res, next) => {
    const product = catalog.getBySlug(db, req.params.slug);
    if (!product) return next();
    const url = `${config.baseUrl}/product/${product.slug}`;
    res.render('product', {
      product,
      related: catalog.related(db, product),
      title: `${product.name} | ${product.category_name}`,
      metaDescription: seo.clip([product.short, product.notes && `Notes: ${product.notes}.`].filter(Boolean).join(' ') || product.description),
      canonical: url,
      ogType: 'product',
      ogImage: `${config.baseUrl}${seo.shareImagePath(product.image)}`,
      ogPrice: (product.price_cents / 100).toFixed(2),
      structuredData: seo.productSchema(config, product, url),
    });
  });

  function toggleList(key, max, label) {
    return (req, res) => {
      const id = Number.parseInt(str(req.body.id), 10);
      const list = req.session[key] || [];
      const back = safePath(req.body.back, '/shop');
      if (!db.prepare('SELECT 1 FROM products WHERE id = ? AND active = 1').get(id)) return res.redirect(back);
      if (list.includes(id)) {
        req.session[key] = list.filter((item) => item !== id);
        req.flash('info', `Removed from your ${label}.`);
      } else if (list.length >= max) {
        req.flash('error', `Your ${label} can hold up to ${max} items.`);
      } else {
        req.session[key] = [...list, id];
        req.flash('info', `Added to your ${label}.`);
      }
      res.redirect(back);
    };
  }

  router.get('/wishlist', (req, res) => {
    res.render('wishlist', { products: catalog.getByIds(db, req.session.wishlist || []), title: 'Wishlist' });
  });
  router.post('/wishlist', toggleList('wishlist', WISHLIST_MAX, 'wishlist'));

  router.get('/compare', (req, res) => {
    res.render('compare', { products: catalog.getByIds(db, req.session.compare || []), title: 'Compare' });
  });
  router.post('/compare', toggleList('compare', COMPARE_MAX, 'compare list'));

  router.get('/contact', (req, res) => {
    res.render('contact', {
      title: 'Contact',
      metaDescription: `Contact ${config.brand} about an order or get help choosing a scent.`,
      values: { subject: str(req.query.subject, 120) },
      error: null,
    });
  });

  router.post('/contact', limiter(10, 60), (req, res) => {
    const values = {
      name: str(req.body.name, 120),
      email: str(req.body.email, 254).toLowerCase(),
      subject: str(req.body.subject, 120),
      body: str(req.body.body, 5000),
    };
    if (!values.name || !isEmail(values.email) || !values.body) {
      return res.status(400).render('contact', {
        title: 'Contact',
        values,
        error: 'Please enter your name, a valid email and a message.',
      });
    }
    db.prepare('INSERT INTO messages (name, email, subject, body, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(values.name, values.email, values.subject, values.body, new Date().toISOString());
    mailer.contactMessage(values);
    req.flash('success', 'Thanks, your message has been sent. We will reply by email.');
    res.redirect('/contact');
  });

  for (const [slug, page] of Object.entries(staticPages)) {
    router.get(`/${slug}`, (req, res) => res.render('page', { page, title: page.title, metaDescription: page.description }));
  }

  return router;
};
