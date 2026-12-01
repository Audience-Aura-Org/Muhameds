'use strict';
const crypto = require('node:crypto');
const { tx } = require('../db');
const { computeTotals } = require('./pricing');

const ORDER_STATUSES = ['pending', 'processing', 'shipped', 'delivered', 'cancelled'];
const PAYMENT_STATUSES = ['unpaid', 'paid', 'refunded'];
const PAYMENT_METHODS = ['bank_transfer', 'cash_on_delivery'];

class OrderError extends Error {}

function newOrderNumber() {
  const alphabet = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';
  let out = 'EF-';
  for (const byte of crypto.randomBytes(8)) out += alphabet[byte % alphabet.length];
  return out;
}

function promoAlreadyUsed(db, email, code) {
  return Boolean(
    db.prepare(`SELECT 1 FROM orders WHERE email = ? AND promo_code = ? AND status != 'cancelled' LIMIT 1`).get(email, code),
  );
}

function getOrderItems(db, orderId) {
  return db.prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY id').all(orderId);
}

function withItems(db, order) {
  return order ? { ...order, items: getOrderItems(db, order.id) } : null;
}

const getOrderById = (db, id) => withItems(db, db.prepare('SELECT * FROM orders WHERE id = ?').get(id));
const getOrderByNumber = (db, number) => withItems(db, db.prepare('SELECT * FROM orders WHERE number = ?').get(number));

// Reads prices and stock inside one transaction, so the browser cannot set a price and
// two customers cannot both buy the last item.
function createOrder(db, config, { cart, customer, paymentMethod, userId, promoCode }) {
  return tx(db, () => {
    const getProduct = db.prepare('SELECT * FROM products WHERE id = ? AND active = 1');
    const takeStock = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?');
    const lines = [];

    for (const [id, qty] of Object.entries(cart)) {
      const product = getProduct.get(Number(id));
      if (!product) throw new OrderError('An item in your cart is no longer available. Please review your cart.');
      if (product.stock < qty || takeStock.run(qty, product.id, qty).changes === 0) {
        throw new OrderError(`Sorry, we only have ${product.stock} of ${product.name} left. Please update your cart.`);
      }
      lines.push({ ...product, qty });
    }
    if (!lines.length) throw new OrderError('Your cart is empty.');

    let promoPercent = 0;
    if (promoCode) {
      if (promoCode !== config.promoCode) throw new OrderError('That discount code is not valid.');
      if (promoAlreadyUsed(db, customer.email, promoCode)) {
        throw new OrderError('This discount code has already been used with that email address. Please remove it to continue.');
      }
      promoPercent = config.promoPercent;
    }

    const totals = computeTotals(lines, {
      promoPercent,
      shippingCents: config.shippingCents,
      freeShippingOverCents: config.freeShippingOverCents,
    });
    const now = new Date().toISOString();
    const number = newOrderNumber();
    const { lastInsertRowid } = db.prepare(`INSERT INTO orders
      (number, user_id, email, name, phone, address1, address2, city, region, postcode, country, notes,
       payment_method, promo_code, subtotal_cents, discount_cents, shipping_cents, total_cents, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      number, userId, customer.email, customer.name, customer.phone, customer.address1, customer.address2,
      customer.city, customer.region, customer.postcode, customer.country, customer.notes,
      paymentMethod, promoCode || '', totals.subtotal, totals.discount, totals.shipping, totals.total, now, now,
    );
    const insertItem = db.prepare(
      'INSERT INTO order_items (order_id, product_id, name, image, price_cents, qty) VALUES (?, ?, ?, ?, ?, ?)',
    );
    for (const line of lines) {
      insertItem.run(lastInsertRowid, line.id, line.name, line.image, line.price_cents, line.qty);
    }
    return getOrderById(db, lastInsertRowid);
  });
}

// Returns the updated order and whether the customer should be told about a status change.
function updateOrder(db, order, { status, paymentStatus, trackingNumber }) {
  return tx(db, () => {
    const statusChanged = status !== order.status;
    if (statusChanged && order.status === 'cancelled') {
      throw new OrderError('A cancelled order cannot be reopened, because its stock has been returned.');
    }
    if (statusChanged && status === 'cancelled') {
      const restock = db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?');
      for (const item of order.items) if (item.product_id) restock.run(item.qty, item.product_id);
    }
    db.prepare('UPDATE orders SET status = ?, payment_status = ?, tracking_number = ?, updated_at = ? WHERE id = ?')
      .run(status, paymentStatus, trackingNumber, new Date().toISOString(), order.id);
    return { order: getOrderById(db, order.id), statusChanged };
  });
}

module.exports = {
  ORDER_STATUSES, PAYMENT_STATUSES, PAYMENT_METHODS, OrderError,
  createOrder, updateOrder, getOrderById, getOrderByNumber, promoAlreadyUsed,
};
