'use strict';

// All amounts are integer cents. Totals are always calculated on the server.
function computeTotals(lines, { promoPercent = 0, shippingCents = 0, freeShippingOverCents = 0 } = {}) {
  const subtotal = lines.reduce((sum, line) => sum + line.price_cents * line.qty, 0);
  const discount = Math.round((subtotal * promoPercent) / 100);
  const shipping = subtotal === 0 || subtotal >= freeShippingOverCents ? 0 : shippingCents;
  return { subtotal, discount, shipping, total: subtotal - discount + shipping };
}

function formatMoney(cents) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
}

// Turns "12.50" into 1250. Returns null when the input is not a valid amount.
function parseMoney(value) {
  const text = String(value ?? '').trim();
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(text)) return null;
  const [whole, fraction = ''] = text.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

module.exports = { computeTotals, formatMoney, parseMoney };
