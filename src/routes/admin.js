'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const multer = require('multer');
const { str } = require('../lib/catalog');
const { parseMoney } = require('../lib/pricing');
const { PAYMENT_LABELS } = require('../email');
const { ORDER_STATUSES, PAYMENT_STATUSES, OrderError, getOrderById, updateOrder } = require('../lib/orders');

const PER_PAGE = 25;

function slugify(text) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70) || 'product';
}

// Decides the file type from the file's own bytes, not the name or type the browser sent.
function imageExtension(buffer) {
  if (buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return '.jpg';
  if (buffer.length > 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return '.png';
  if (buffer.length > 12 && buffer.toString('latin1', 0, 4) === 'RIFF' && buffer.toString('latin1', 8, 12) === 'WEBP') return '.webp';
  return null;
}

// Stops a spreadsheet from running customer-entered text as a formula.
function csvCell(value) {
  let text = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

module.exports = function adminRoutes({ config, db, mailer, verifyCsrf }) {
  const router = express.Router();
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });

  router.use((req, res, next) => {
    if (!req.user) return res.redirect(`/login?next=${encodeURIComponent(req.originalUrl)}`);
    if (!req.user.is_admin) {
      return res.status(403).render('error', {
        title: 'Not allowed',
        heading: 'This area is for store admins',
        message: 'Your account does not have access to this page.',
      });
    }
    res.locals.paymentLabels = PAYMENT_LABELS;
    res.locals.adminPath = req.path;
    res.locals.newOrders = db.prepare(`SELECT COUNT(*) AS n FROM orders WHERE status = 'pending'`).get().n;
    next();
  });

  function orderFilter(query) {
    const status = ORDER_STATUSES.includes(str(query.status)) ? str(query.status) : '';
    const q = str(query.q, 100);
    const where = [];
    const params = [];
    if (status) { where.push('status = ?'); params.push(status); }
    if (q) {
      const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      where.push(`(number LIKE ? ESCAPE '\\' OR email LIKE ? ESCAPE '\\' OR name LIKE ? ESCAPE '\\')`);
      params.push(like, like, like);
    }
    return { status, q, clause: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
  }

  router.get('/', (req, res) => {
    const { status, q, clause, params } = orderFilter(req.query);
    const { n: total } = db.prepare(`SELECT COUNT(*) AS n FROM orders ${clause}`).get(...params);
    const pages = Math.max(1, Math.ceil(total / PER_PAGE));
    const page = Math.min(Math.max(1, Number.parseInt(str(req.query.page), 10) || 1), pages);
    const orders = db.prepare(`SELECT o.*, (SELECT SUM(qty) FROM order_items i WHERE i.order_id = o.id) AS item_count
        FROM orders o ${clause} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`)
      .all(...params, PER_PAGE, (page - 1) * PER_PAGE);
    const stats = db.prepare(`SELECT
        COUNT(*) AS orders,
        COALESCE(SUM(CASE WHEN status != 'cancelled' THEN total_cents END), 0) AS value,
        COALESCE(SUM(CASE WHEN status != 'cancelled' AND payment_status = 'paid' THEN total_cents END), 0) AS paid,
        COALESCE(SUM(CASE WHEN status IN ('pending', 'processing') THEN 1 END), 0) AS open
      FROM orders`).get();
    const pageUrl = (n) => {
      const search = new URLSearchParams();
      if (status) search.set('status', status);
      if (q) search.set('q', q);
      if (n > 1) search.set('page', n);
      const text = search.toString();
      return text ? `/admin?${text}` : '/admin';
    };
    res.render('admin/orders', { title: 'Orders', orders, stats, status, q, page, pages, total, pageUrl, statuses: ORDER_STATUSES });
  });

  router.get('/orders.csv', (req, res) => {
    const { clause, params } = orderFilter(req.query);
    const orders = db.prepare(`SELECT * FROM orders ${clause} ORDER BY created_at DESC, id DESC`).all(...params);
    const header = ['Order', 'Date', 'Customer', 'Email', 'Phone', 'Address', 'City', 'Region', 'Postcode', 'Country', 'Status', 'Payment method', 'Payment status', 'Tracking', 'Total'];
    const rows = orders.map((o) => [
      o.number, o.created_at, o.name, o.email, o.phone, [o.address1, o.address2].filter(Boolean).join(', '),
      o.city, o.region, o.postcode, o.country, o.status, o.payment_method, o.payment_status, o.tracking_number,
      (o.total_cents / 100).toFixed(2),
    ]);
    res.type('text/csv').attachment('orders.csv');
    res.send([header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n'));
  });

  router.get('/orders/:id', (req, res, next) => {
    const order = getOrderById(db, Number(req.params.id));
    if (!order) return next();
    const emails = db.prepare('SELECT * FROM email_log WHERE order_id = ? ORDER BY id DESC').all(order.id);
    res.render('admin/order', {
      title: `Order ${order.number}`, order, emails, statuses: ORDER_STATUSES, paymentStatuses: PAYMENT_STATUSES,
    });
  });

  router.post('/orders/:id', (req, res, next) => {
    const order = getOrderById(db, Number(req.params.id));
    if (!order) return next();
    const status = str(req.body.status);
    const paymentStatus = str(req.body.payment_status);
    const back = `/admin/orders/${order.id}`;
    if (!ORDER_STATUSES.includes(status) || !PAYMENT_STATUSES.includes(paymentStatus)) {
      req.flash('error', 'Please choose a valid status.');
      return res.redirect(back);
    }
    try {
      const result = updateOrder(db, order, { status, paymentStatus, trackingNumber: str(req.body.tracking_number, 100) });
      if (result.statusChanged) mailer.orderStatus(result.order);
      req.flash('success', result.statusChanged ? 'Order updated and customer notified.' : 'Order updated.');
    } catch (err) {
      if (!(err instanceof OrderError)) throw err;
      req.flash('error', err.message);
    }
    res.redirect(back);
  });

  router.get('/products', (req, res) => {
    const products = db.prepare(`SELECT p.*, c.name AS category_name FROM products p
      JOIN categories c ON c.id = p.category_id ORDER BY p.active DESC, c.position, p.name`).all();
    res.render('admin/products', { title: 'Products', products });
  });

  const blankProduct = {
    name: '', category_id: '', short: '', description: '', notes: '', size: '', burn_time: '',
    price: '', compare: '', stock: '0', featured: 0, active: 1, image: '',
  };

  const productValues = (p) => ({
    ...p,
    price: (p.price_cents / 100).toFixed(2),
    compare: p.compare_cents ? (p.compare_cents / 100).toFixed(2) : '',
  });

  function readProductForm(body) {
    const values = {
      name: str(body.name, 120), category_id: Number.parseInt(str(body.category_id), 10),
      short: str(body.short, 200), description: str(body.description, 4000), notes: str(body.notes, 200),
      size: str(body.size, 40), burn_time: str(body.burn_time, 40), price: str(body.price, 12),
      compare: str(body.compare, 12), stock: str(body.stock, 7),
      featured: body.featured ? 1 : 0, active: body.active ? 1 : 0,
    };
    const errors = [];
    const priceCents = parseMoney(values.price);
    const compareCents = values.compare ? parseMoney(values.compare) : null;
    const stock = /^\d+$/.test(values.stock) ? Number(values.stock) : null;
    if (!values.name) errors.push('Please enter a product name.');
    if (!db.prepare('SELECT 1 FROM categories WHERE id = ?').get(values.category_id)) errors.push('Please choose a category.');
    if (priceCents === null) errors.push('Please enter a price such as 24.00.');
    if (values.compare && (compareCents === null || compareCents <= priceCents)) {
      errors.push('The "was" price must be higher than the price.');
    }
    if (stock === null) errors.push('Stock must be a whole number.');
    return { values, errors, priceCents, compareCents, stock };
  }

  function saveImage(file) {
    if (!file) return { image: null };
    const ext = imageExtension(file.buffer);
    if (!ext) return { error: 'Please upload a JPG, PNG or WebP image.' };
    const name = `${crypto.randomBytes(16).toString('hex')}${ext}`;
    fs.writeFileSync(path.join(config.uploadDir, name), file.buffer);
    return { image: `/uploads/${name}` };
  }

  router.get('/products/new', (req, res) => {
    res.render('admin/product-form', { title: 'New product', values: blankProduct, errors: [], action: '/admin/products/new' });
  });

  router.post('/products/new', upload.single('image'), verifyCsrf, (req, res) => {
    const form = readProductForm(req.body);
    const saved = form.errors.length ? {} : saveImage(req.file);
    if (saved.error) form.errors.push(saved.error);
    if (form.errors.length) {
      return res.status(400).render('admin/product-form', {
        title: 'New product', values: { ...form.values, image: '' }, errors: form.errors, action: '/admin/products/new',
      });
    }
    const v = form.values;
    const base = slugify(v.name);
    const taken = db.prepare('SELECT 1 FROM products WHERE slug = ?').get(base);
    const slug = taken ? `${base}-${crypto.randomBytes(3).toString('hex')}` : base;
    db.prepare(`INSERT INTO products
      (slug, name, category_id, short, description, notes, size, burn_time, price_cents, compare_cents, stock, image, featured, active, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      slug, v.name, v.category_id, v.short, v.description, v.notes, v.size, v.burn_time, form.priceCents,
      form.compareCents, form.stock, saved.image || '/img/placeholder.svg', v.featured, v.active, new Date().toISOString(),
    );
    req.flash('success', `${v.name} was added.`);
    res.redirect('/admin/products');
  });

  router.get('/products/:id', (req, res, next) => {
    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(Number(req.params.id));
    if (!product) return next();
    res.render('admin/product-form', {
      title: `Edit ${product.name}`, values: productValues(product), errors: [], action: `/admin/products/${product.id}`,
    });
  });

  router.post('/products/:id', upload.single('image'), verifyCsrf, (req, res, next) => {
    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(Number(req.params.id));
    if (!product) return next();
    const action = `/admin/products/${product.id}`;
    const form = readProductForm(req.body);
    const saved = form.errors.length ? {} : saveImage(req.file);
    if (saved.error) form.errors.push(saved.error);
    if (form.errors.length) {
      return res.status(400).render('admin/product-form', {
        title: `Edit ${product.name}`, values: { ...form.values, image: product.image }, errors: form.errors, action,
      });
    }
    const v = form.values;
    db.prepare(`UPDATE products SET name = ?, category_id = ?, short = ?, description = ?, notes = ?, size = ?, burn_time = ?,
      price_cents = ?, compare_cents = ?, stock = ?, image = ?, featured = ?, active = ? WHERE id = ?`).run(
      v.name, v.category_id, v.short, v.description, v.notes, v.size, v.burn_time, form.priceCents, form.compareCents,
      form.stock, saved.image || product.image, v.featured, v.active, product.id,
    );
    req.flash('success', `${v.name} was saved.`);
    res.redirect('/admin/products');
  });

  router.get('/messages', (req, res) => {
    const messages = db.prepare('SELECT * FROM messages ORDER BY created_at DESC, id DESC LIMIT 200').all();
    res.render('admin/messages', { title: 'Messages', messages });
  });

  return router;
};
