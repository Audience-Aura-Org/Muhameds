'use strict';
process.env.NODE_ENV = 'test';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { after, before, test } = require('node:test');
const { loadConfig } = require('../src/config');
const { openDb } = require('../src/db');
const { createMailer } = require('../src/email');
const { createApp } = require('../src/app');
const { computeTotals, parseMoney } = require('../src/lib/pricing');
const { safePath } = require('../src/lib/auth');

const ADMIN = { email: 'owner@example.com', password: 'correct-horse-battery' };
let dir, config, db, mailer, server, base;

class Client {
  jar = new Map();

  async request(url, options = {}) {
    const cookie = [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(base + url, {
      redirect: 'manual',
      ...options,
      headers: { ...(options.headers || {}), cookie },
    });
    for (const line of res.headers.getSetCookie()) {
      const [pair] = line.split(';');
      const index = pair.indexOf('=');
      this.jar.set(pair.slice(0, index), pair.slice(index + 1));
    }
    return res;
  }

  async page(url) {
    const res = await this.request(url);
    return { res, html: await res.text() };
  }

  async token(url = '/contact') {
    const { html } = await this.page(url);
    return html.match(/name="_csrf" value="([^"]+)"/)[1];
  }

  async post(url, fields = {}, tokenFrom = '/contact') {
    const _csrf = fields._csrf ?? (await this.token(tokenFrom));
    return this.request(url, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ _csrf, ...fields }).toString(),
    });
  }

  login(email, password) {
    return this.post('/login', { email, password });
  }
}

const product = (slug) => db.prepare('SELECT * FROM products WHERE slug = ?').get(slug);
const lastOrder = () => db.prepare('SELECT * FROM orders ORDER BY id DESC LIMIT 1').get();
const emailsFor = (id) => db.prepare('SELECT * FROM email_log WHERE order_id = ? ORDER BY id').all(id);

const customer = (email = 'sam@example.com') => ({
  name: 'Sam Reader', email, phone: '', address1: '1 Main St', address2: '', city: 'Austin',
  region: 'TX', postcode: '78701', country: 'United States', notes: '', payment_method: 'bank_transfer',
});

async function placeOrder(client, slug = 'amber-hour', qty = 1, email) {
  await client.post('/cart/add', { id: product(slug).id, qty });
  const res = await client.post('/checkout', customer(email));
  await mailer.idle();
  return res;
}

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muhamedstore-test-'));
  config = loadConfig({
    dataDir: dir,
    dbPath: path.join(dir, 'store.db'),
    outboxDir: path.join(dir, 'outbox'),
    uploadDir: path.join(dir, 'uploads'),
    sessionSecret: 'test-secret',
    env: 'test',
    baseUrl: 'http://shop.test',
    brand: 'Muhamedstore',
    smtp: { host: '', port: 587, user: '', pass: '' },
    adminEmail: ADMIN.email,
    adminPassword: ADMIN.password,
    adminNotifyEmail: 'alerts@example.com',
    promoCode: 'WELCOME10',
    promoPercent: 10,
    shippingCents: 800,
    freeShippingOverCents: 7500,
    rateLimit: false,
  });
  db = await openDb(config, () => {});
  mailer = createMailer(config, db);
  const app = createApp(config, db, mailer);
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); });
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('pricing: free shipping limit, discount and money parsing', () => {
  const line = (price_cents, qty) => ({ price_cents, qty });
  const rules = { shippingCents: 800, freeShippingOverCents: 7500 };
  assert.deepEqual(computeTotals([line(1000, 2)], rules), { subtotal: 2000, discount: 0, shipping: 800, total: 2800 });
  assert.equal(computeTotals([line(7500, 1)], rules).shipping, 0);
  assert.equal(computeTotals([line(3333, 1)], { ...rules, promoPercent: 10 }).discount, 333);
  assert.equal(parseMoney('12.5'), 1250);
  assert.equal(parseMoney('19.99'), 1999);
  assert.equal(parseMoney('-1'), null);
  assert.equal(parseMoney('1.234'), null);
});

test('safePath only allows paths on this site', () => {
  assert.equal(safePath('/shop?q=a'), '/shop?q=a');
  for (const bad of ['//evil.test', '/\\evil.test', 'https://evil.test', '/a\r\nSet-Cookie: x']) {
    assert.equal(safePath(bad, '/'), '/');
  }
});

test('public pages load, and the catalog has none of the original store products', async () => {
  const client = new Client();
  for (const url of ['/', '/shop', '/cart', '/track', '/wishlist', '/compare', '/contact', '/login', '/register',
    '/forgot', '/refund-returns', '/shipping', '/privacy', '/terms', '/support', '/product/amber-hour']) {
    const { res } = await client.page(url);
    assert.equal(res.status, 200, url);
  }
  const names = db.prepare('SELECT name FROM products').all().map((p) => p.name).join(' ');
  assert.doesNotMatch(names, /muha|boutiq|disposable|sativa|indica/i);
  assert.equal((await client.page('/nope')).res.status, 404);
});

test('Poppins is the only font in the stylesheet, and fonts are served locally', async () => {
  const css = fs.readFileSync(path.join(config.root, 'public/css/styles.css'), 'utf8');
  const families = [...css.matchAll(/font-family:\s*([^;}]+)/g)].map((m) => m[1].trim());
  assert.ok(families.length > 0);
  for (const family of families) assert.match(family, /^Poppins/);
  const res = await new Client().request('/fonts/poppins-latin-400-normal.woff2');
  assert.equal(res.status, 200);
  await res.arrayBuffer();
});

test('search finds products and treats wildcard characters as plain text', async () => {
  const client = new Client();
  assert.match((await client.page('/shop?q=amber')).html, /Amber Hour/);
  assert.match((await client.page('/shop?q=%25%25')).html, /No products found/);
  assert.doesNotMatch((await client.page('/shop?category=candles')).html, /Quiet Linen/);
});

test('search text is escaped in the page', async () => {
  const { html } = await new Client().page(`/shop?q=${encodeURIComponent('<script>alert(1)</script>')}`);
  assert.doesNotMatch(html, /<script>alert/);
});

test('form posts without a valid security token are rejected', async () => {
  const client = new Client();
  await client.page('/');
  const res = await client.request('/cart/add', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: `id=${product('amber-hour').id}&_csrf=wrong`,
  });
  assert.equal(res.status, 403);
});

test('checkout creates an order, reduces stock and emails the customer and the admin', async () => {
  const client = new Client();
  const before = product('amber-hour').stock;
  const res = await placeOrder(client, 'amber-hour', 2, 'buyer@example.com');
  assert.equal(res.status, 302);
  assert.match(res.headers.get('location'), /^\/order\/EF-/);

  const order = lastOrder();
  assert.equal(order.subtotal_cents, 6800);
  assert.equal(order.shipping_cents, 800);
  assert.equal(order.total_cents, 7600);
  assert.equal(product('amber-hour').stock, before - 2);

  const emails = emailsFor(order.id);
  assert.deepEqual(emails.map((e) => e.kind).sort(), ['new_order_alert', 'order_confirmation']);
  assert.equal(emails.find((e) => e.kind === 'new_order_alert').recipient, 'alerts@example.com');
  assert.equal(emails.find((e) => e.kind === 'order_confirmation').recipient, 'buyer@example.com');
  assert.ok(fs.readdirSync(config.outboxDir).some((f) => f.includes('new_order_alert')));

  assert.match((await client.page(res.headers.get('location'))).html, /We have your order/);
  assert.match((await client.page('/cart')).html, /Your cart is empty/);
});

test('prices posted by the browser are ignored', async () => {
  const client = new Client();
  await client.post('/cart/add', { id: product('wick-trimmer').id, price_cents: 1 });
  await client.post('/checkout', { ...customer('sneaky@example.com'), total_cents: 1, price_cents: 1 });
  await mailer.idle();
  assert.equal(lastOrder().subtotal_cents, product('wick-trimmer').price_cents);
});

test('an order cannot take more stock than exists', async () => {
  const id = product('three-rooms-set').id;
  db.prepare('UPDATE products SET stock = 1 WHERE id = ?').run(id);
  const first = new Client();
  const second = new Client();
  await first.post('/cart/add', { id });
  await second.post('/cart/add', { id });
  assert.equal((await first.post('/checkout', customer('one@example.com'))).status, 302);
  // The second shopper's cart is now out of stock, so there is nothing to check out.
  const res = await second.post('/checkout', customer('two@example.com'));
  assert.equal(res.headers.get('location'), '/cart');
  assert.equal(product('three-rooms-set').stock, 0);
  await mailer.idle();
});

test('checkout still works when one cart item has sold out', async () => {
  const soldOut = product('garden-after-rain').id;
  const client = new Client();
  await client.post('/cart/add', { id: soldOut });
  await client.post('/cart/add', { id: product('long-matches').id });
  db.prepare('UPDATE products SET stock = 0 WHERE id = ?').run(soldOut);
  assert.equal((await client.post('/checkout', customer('partial@example.com'))).status, 302);
  await mailer.idle();
  const items = db.prepare('SELECT name FROM order_items WHERE order_id = ?').all(lastOrder().id);
  assert.deepEqual(items.map((i) => i.name), ['Long Stem Matches']);
});

test('a discount code works once per email', async () => {
  const email = 'promo@example.com';
  const client = new Client();
  await client.post('/cart/add', { id: product('long-matches').id });
  await client.post('/cart/promo', { code: 'welcome10' });
  await client.post('/checkout', customer(email));
  await mailer.idle();
  const order = lastOrder();
  assert.equal(order.promo_code, 'WELCOME10');
  assert.equal(order.discount_cents, 90);

  await client.post('/cart/add', { id: product('long-matches').id });
  await client.post('/cart/promo', { code: 'WELCOME10' });
  const again = await client.post('/checkout', customer(email));
  assert.equal(again.status, 400);
  assert.match(await again.text(), /already been used/);

  const bad = new Client();
  await bad.post('/cart/add', { id: product('long-matches').id });
  await bad.post('/cart/promo', { code: 'FAKE' });
  assert.match((await bad.page('/cart')).html, /not valid/);
});

test('order tracking needs the matching email', async () => {
  const client = new Client();
  await placeOrder(client, 'wick-trimmer', 1, 'track@example.com');
  const { number } = lastOrder();
  const stranger = new Client();
  assert.equal((await stranger.post('/track', { number, email: 'other@example.com' })).status, 404);
  const ok = await stranger.post('/track', { number, email: 'TRACK@example.com' });
  assert.equal(ok.status, 200);
  assert.match(await ok.text(), new RegExp(number));
  // Without tracking details, the order page sends a stranger to the tracking form.
  assert.match((await stranger.request(`/order/${number}`)).headers.get('location'), /^\/track/);
});

test('only admins can open the dashboard', async () => {
  const guest = new Client();
  const res = await guest.request('/admin');
  assert.equal(res.status, 302);
  assert.match(res.headers.get('location'), /^\/login/);

  const shopper = new Client();
  await shopper.post('/register', { name: 'Pat', email: 'pat@example.com', password: 'long-enough-1' }, '/register');
  for (const url of ['/admin', '/admin/orders.csv', '/admin/products', '/admin/messages']) {
    assert.equal((await shopper.request(url)).status, 403, url);
  }
  await mailer.idle();
});

test('admin sees orders, and a status change emails the customer', async () => {
  const buyer = new Client();
  await placeOrder(buyer, 'cedar-study', 1, 'status@example.com');
  const order = lastOrder();

  const admin = new Client();
  assert.equal((await admin.login(ADMIN.email, ADMIN.password)).status, 302);
  const list = (await admin.page('/admin')).html;
  assert.match(list, new RegExp(order.number));
  assert.match(list, /status@example\.com/);
  assert.match((await admin.page(`/admin?q=${order.number}`)).html, new RegExp(order.number));

  const detail = (await admin.page(`/admin/orders/${order.id}`)).html;
  assert.match(detail, /Cedar Study/);
  assert.match(detail, /1 Main St/);

  const res = await admin.post(`/admin/orders/${order.id}`, {
    status: 'shipped', payment_status: 'paid', tracking_number: 'TRK123',
  }, `/admin/orders/${order.id}`);
  assert.equal(res.status, 302);
  await mailer.idle();

  const updated = db.prepare('SELECT * FROM orders WHERE id = ?').get(order.id);
  assert.equal(updated.status, 'shipped');
  assert.equal(updated.payment_status, 'paid');
  assert.equal(updated.tracking_number, 'TRK123');
  const shipped = emailsFor(order.id).find((e) => e.kind === 'order_shipped');
  assert.equal(shipped.recipient, 'status@example.com');
});

test('cancelling returns stock once, and a cancelled order cannot reopen', async () => {
  const buyer = new Client();
  const start = product('open-window').stock;
  await placeOrder(buyer, 'open-window', 3, 'cancel@example.com');
  const order = lastOrder();
  assert.equal(product('open-window').stock, start - 3);

  const admin = new Client();
  await admin.login(ADMIN.email, ADMIN.password);
  const update = (status) => admin.post(`/admin/orders/${order.id}`, {
    status, payment_status: 'unpaid', tracking_number: '',
  }, `/admin/orders/${order.id}`);
  await update('cancelled');
  assert.equal(product('open-window').stock, start);
  await update('cancelled');
  assert.equal(product('open-window').stock, start);
  await update('processing');
  assert.equal(db.prepare('SELECT status FROM orders WHERE id = ?').get(order.id).status, 'cancelled');
  await mailer.idle();
});

test('CSV export neutralises spreadsheet formulas', async () => {
  const buyer = new Client();
  await buyer.post('/cart/add', { id: product('long-matches').id });
  await buyer.post('/checkout', { ...customer('csv@example.com'), name: '=HYPERLINK("http://evil.test")' });
  await mailer.idle();
  const admin = new Client();
  await admin.login(ADMIN.email, ADMIN.password);
  const csv = await (await admin.request('/admin/orders.csv')).text();
  assert.match(csv, /"'=HYPERLINK/);
});

test('admin can add a product with an image, and non-images are refused', async () => {
  const admin = new Client();
  await admin.login(ADMIN.email, ADMIN.password);
  const _csrf = await admin.token('/admin/products/new');
  const send = (name, blob, filename) => {
    const form = new FormData();
    Object.entries({
      _csrf, name, category_id: '1', price: '12.50', compare: '', stock: '4', short: 'Test', description: '', notes: '', size: '', burn_time: '', active: 'on',
    }).forEach(([k, v]) => form.set(k, v));
    form.set('image', blob, filename);
    return admin.request('/admin/products/new', { method: 'POST', body: form });
  };

  const fake = await send('Bad File', new Blob(['<script>alert(1)</script>'], { type: 'image/png' }), 'x.png');
  assert.equal(fake.status, 400);
  assert.match(await fake.text(), /JPG, PNG or WebP/);

  const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
  assert.equal((await send('Test Candle', new Blob([png], { type: 'image/png' }), 'x.png')).status, 302);
  const saved = product('test-candle');
  assert.equal(saved.price_cents, 1250);
  assert.match(saved.image, /^\/uploads\/[0-9a-f]+\.png$/);
  assert.equal((await new Client().request(saved.image)).status, 200);
  assert.match((await new Client().page('/shop?q=test+candle')).html, /Test Candle/);
});

test('password reset works once and signs out other sessions', async () => {
  const email = 'reset@example.com';
  const user = new Client();
  await user.post('/register', { name: 'Reset', email, password: 'first-password' }, '/register');
  assert.equal((await user.page('/account')).res.status, 200);
  await user.post('/forgot', { email });
  await mailer.idle();

  const file = fs.readdirSync(config.outboxDir).filter((f) => f.includes('password_reset')).at(-1);
  const raw = fs.readFileSync(path.join(config.outboxDir, file), 'utf8').replace(/=\r?\n/g, '');
  const token = raw.match(/\/reset\/([0-9a-f]{64})/)[1];

  const other = new Client();
  const url = `/reset/${token}`;
  assert.equal((await other.page(url)).res.status, 200);
  assert.equal((await other.post(url, { password: 'second-password' }, url)).headers.get('location'), '/login');

  assert.equal((await user.request('/account')).status, 302);
  assert.equal((await other.request(url)).headers.get('location'), '/forgot');
  assert.equal((await new Client().login(email, 'first-password')).status, 401);
  assert.equal((await new Client().login(email, 'second-password')).status, 302);
});

test('forgot password gives the same reply for unknown emails', async () => {
  const res = await new Client().post('/forgot', { email: 'nobody@example.com' });
  assert.equal(res.headers.get('location'), '/login');
});

test('a mail failure does not lose the order, and is logged', async () => {
  const failing = createMailer({ ...config, smtp: { host: '127.0.0.1', port: 1, user: '', pass: '' } }, db);
  const order = db.prepare('SELECT * FROM orders ORDER BY id DESC LIMIT 1').get();
  const originalError = console.error;
  console.error = () => {};
  try {
    failing.orderConfirmation({ ...order, items: [] });
    await failing.idle();
  } finally {
    console.error = originalError;
  }
  const log = emailsFor(order.id).at(-1);
  assert.equal(log.status, 'failed');
  assert.ok(log.error);
});

test('every visible product is on the first shop page, with a working page and image', async () => {
  const client = new Client();
  const { html } = await client.page('/shop');
  const products = db.prepare('SELECT slug, image FROM products WHERE active = 1').all();
  assert.ok(products.length >= 16);
  for (const p of products) {
    assert.ok(html.includes(`/product/${p.slug}"`), `${p.slug} missing from /shop`);
    assert.equal((await client.page(`/product/${p.slug}`)).res.status, 200, p.slug);
    const image = await client.request(p.image);
    assert.equal(image.status, 200, p.image);
    await image.arrayBuffer();
  }
});

test('placing an order delivers the full order details to the admin over SMTP', async () => {
  const delivered = [];
  const smtp = net.createServer((socket) => {
    let inData = false;
    let data = '';
    let to = '';
    socket.write('220 test ESMTP\r\n');
    socket.on('error', () => {});
    socket.on('data', (chunk) => {
      const text = chunk.toString();
      if (inData) {
        data += text;
        if (data.endsWith('\r\n.\r\n')) {
          inData = false;
          delivered.push({ to, data: data.replace(/=\r\n/g, '') });
          data = '';
          socket.write('250 stored\r\n');
        }
        return;
      }
      for (const line of text.split('\r\n').filter(Boolean)) {
        const match = line.match(/^RCPT TO:<(.+?)>/i);
        if (match) to = match[1];
        if (/^DATA/i.test(line)) { inData = true; socket.write('354 go\r\n'); }
        else if (/^QUIT/i.test(line)) socket.end('221 bye\r\n');
        else socket.write('250 ok\r\n');
      }
    });
  });
  await new Promise((resolve) => { smtp.listen(0, '127.0.0.1', resolve); });

  const smtpConfig = { ...config, smtp: { host: '127.0.0.1', port: smtp.address().port, user: '', pass: '' } };
  const smtpMailer = createMailer(smtpConfig, db);
  const shop = createApp(smtpConfig, db, smtpMailer);
  const shopServer = await new Promise((resolve) => { const s = shop.listen(0, () => resolve(s)); });
  const savedBase = base;
  base = `http://127.0.0.1:${shopServer.address().port}`;
  try {
    const client = new Client();
    await client.post('/cart/add', { id: product('amber-hour').id, qty: 2 });
    await client.post('/cart/add', { id: product('wick-trimmer').id });
    await client.post('/checkout', { ...customer('smtp@example.com'), phone: '555-0100', notes: 'Leave at the door' });
    await smtpMailer.idle();
    const order = lastOrder();

    const alert = delivered.find((m) => m.to === 'alerts@example.com');
    assert.ok(alert, 'admin alert was not delivered');
    for (const text of [order.number, 'Amber Hour', 'Brass Wick Trimmer', 'Sam Reader', 'smtp@example.com', '555-0100',
      '1 Main St', 'Austin', '78701', 'Bank transfer', 'Leave at the door']) {
      assert.ok(alert.data.includes(text), `alert is missing "${text}"`);
    }
    assert.ok(delivered.some((m) => m.to === 'smtp@example.com'), 'customer confirmation was not delivered');
    assert.deepEqual(emailsFor(order.id).map((e) => e.status), ['sent', 'sent']);
  } finally {
    base = savedBase;
    shopServer.closeAllConnections();
    await new Promise((resolve) => { shopServer.close(resolve); });
    await new Promise((resolve) => { smtp.close(resolve); });
  }
});

const metaContent = (html, attr, name) => {
  const tag = html.match(new RegExp(`<meta ${attr}="${name}" content="([^"]*)"`));
  return tag && tag[1];
};
const canonicalOf = (html) => {
  const tag = html.match(/<link rel="canonical" href="([^"]+)"/);
  return tag && tag[1];
};
const structuredDataOf = (html) => JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)[1]);

test('SEO: every indexable page has its own title and description', async () => {
  const client = new Client();
  const paths = ['/', '/shop', '/shop?category=candles', '/product/amber-hour', '/contact', '/refund-returns', '/shipping', '/privacy', '/terms', '/support'];
  const titles = new Set();
  const descriptions = new Set();
  for (const url of paths) {
    const { html } = await client.page(url);
    titles.add(html.match(/<title>(.*?)<\/title>/)[1]);
    const description = metaContent(html, 'name', 'description');
    assert.ok(description && description.length >= 40 && description.length <= 160, `${url}: ${description}`);
    descriptions.add(description);
    assert.match(metaContent(html, 'name', 'robots'), /^index/, url);
    assert.match(canonicalOf(html), /^http:\/\/shop\.test\//, url);
    assert.ok(metaContent(html, 'property', 'og:title'), url);
    assert.match(metaContent(html, 'property', 'og:image'), /^http:\/\/shop\.test\/.+\.(png|jpg|webp)$/, url);
    assert.equal((html.match(/<h1[ >]/g) || []).length, 1, `${url} should have one h1`);
  }
  assert.equal(titles.size, paths.length);
  assert.equal(descriptions.size, paths.length);
});

test('SEO: private pages, search results and errors stay out of the index', async () => {
  const client = new Client();
  for (const url of ['/cart', '/login', '/register', '/forgot', '/track', '/wishlist', '/compare', '/shop?q=amber', '/nope']) {
    const { html } = await client.page(url);
    assert.equal(metaContent(html, 'name', 'robots'), 'noindex, follow', url);
    assert.equal(canonicalOf(html), null, url);
  }
  assert.equal((await client.page('/shop?category=not-real')).res.status, 404);
});

test('SEO: sorted shop views point to one canonical address', async () => {
  const { html } = await new Client().page('/shop?category=candles&sort=price-asc');
  assert.equal(canonicalOf(html), 'http://shop.test/shop?category=candles');
});

test('SEO: product pages have accurate structured data and share images', async () => {
  const client = new Client();
  const p = product('fig-and-smoke');
  const { html } = await client.page('/product/fig-and-smoke');
  assert.equal(metaContent(html, 'property', 'og:type'), 'product');
  const image = metaContent(html, 'property', 'og:image');
  assert.equal(image, 'http://shop.test/img/products/fig-and-smoke.png');
  const png = await client.request(new URL(image).pathname);
  assert.equal(png.status, 200);
  await png.arrayBuffer();

  const schema = structuredDataOf(html)['@graph'];
  const item = schema.find((s) => s['@type'] === 'Product');
  assert.equal(item.offers.price, (p.price_cents / 100).toFixed(2));
  assert.equal(item.offers.availability, 'https://schema.org/InStock');
  assert.equal(item.aggregateRating, undefined);
  assert.equal(item.review, undefined);
  assert.equal(schema.find((s) => s['@type'] === 'BreadcrumbList').itemListElement.length, 3);
});

test('SEO: structured data cannot break out of its script tag', async () => {
  const id = product('long-matches').id;
  db.prepare('UPDATE products SET short = ?, description = ? WHERE id = ?').run('x</script><script>alert(1)</script>', 'x</script>', id);
  const { html } = await new Client().page('/product/long-matches');
  assert.doesNotMatch(html, /<script>alert/);
  assert.match(structuredDataOf(html)['@graph'][0].description, /<\/script>/);
  db.prepare('UPDATE products SET short = ?, description = ? WHERE id = ?').run('Long matches.', 'Long matches for any jar.', id);
});

test('SEO: the sitemap lists public pages only, and robots.txt points to it', async () => {
  const client = new Client();
  const hidden = product('cedar-study').id;
  db.prepare('UPDATE products SET active = 0 WHERE id = ?').run(hidden);
  try {
    const res = await client.request('/sitemap.xml');
    assert.match(res.headers.get('content-type'), /xml/);
    const xml = await res.text();
    for (const url of ['/</loc>', '/shop</loc>', '/shop?category=candles</loc>', '/product/amber-hour</loc>', '/privacy</loc>']) {
      assert.ok(xml.includes(`http://shop.test${url}`), url);
    }
    assert.doesNotMatch(xml, /cedar-study|\/admin|\/cart|\/checkout/);
  } finally {
    db.prepare('UPDATE products SET active = 1 WHERE id = ?').run(hidden);
  }
  const robots = await (await client.request('/robots.txt')).text();
  assert.match(robots, /Disallow: \/admin/);
  assert.match(robots, /Sitemap: http:\/\/shop\.test\/sitemap\.xml/);
});

test('pages are served compressed', async () => {
  const res = await new Client().request('/shop', { headers: { 'accept-encoding': 'gzip' } });
  assert.equal(res.headers.get('content-encoding'), 'gzip');
  await res.arrayBuffer();
});

test('the contact form saves the message and alerts the admin', async () => {
  const client = new Client();
  const res = await client.post('/contact', { name: 'Ana', email: 'ana@example.com', subject: 'Hello', body: 'Do you ship to Canada?' });
  assert.equal(res.status, 302);
  await mailer.idle();
  assert.equal(db.prepare('SELECT body FROM messages ORDER BY id DESC LIMIT 1').get().body, 'Do you ship to Canada?');
  assert.ok(fs.readdirSync(config.outboxDir).some((f) => f.includes('contact_message')));
});
