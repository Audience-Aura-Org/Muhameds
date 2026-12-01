'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const nodemailer = require('nodemailer');
const { formatMoney } = require('./lib/pricing');

const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function layout(config, heading, body) {
  return `<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Poppins:wght@400;600&display=swap" rel="stylesheet"></head>
<body style="margin:0;background:#FBF7F2;font-family:Poppins,Arial,sans-serif;color:#1F1A24;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;">
<tr><td style="padding:28px 32px 0;font-size:20px;font-weight:600;color:#E2552B;">${esc(config.brand)}</td></tr>
<tr><td style="padding:12px 32px 32px;font-size:15px;line-height:1.6;">
<h1 style="font-size:22px;line-height:1.3;margin:8px 0 16px;">${esc(heading)}</h1>
${body}
</td></tr></table>
<p style="font-size:12px;color:#6F6775;margin:16px 0 0;">Questions? Write to ${esc(config.supportEmail)}</p>
</td></tr></table></body></html>`;
}

function itemsTable(order) {
  const row = (label, value, strong) =>
    `<tr><td style="padding:4px 0;${strong ? 'font-weight:600;' : ''}">${esc(label)}</td><td align="right" style="padding:4px 0;${strong ? 'font-weight:600;' : ''}">${esc(value)}</td></tr>`;
  const items = order.items.map((i) => row(`${i.qty} × ${i.name}`, formatMoney(i.price_cents * i.qty))).join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;border-top:1px solid #EFE7DD;border-bottom:1px solid #EFE7DD;padding:8px 0;margin:16px 0;">
${items}
${row('Subtotal', formatMoney(order.subtotal_cents))}
${order.discount_cents ? row(`Discount (${order.promo_code})`, `-${formatMoney(order.discount_cents)}`) : ''}
${row('Shipping', order.shipping_cents ? formatMoney(order.shipping_cents) : 'Free')}
${row('Total', formatMoney(order.total_cents), true)}
</table>`;
}

function addressLines(order) {
  return [order.name, order.address1, order.address2, `${order.city}, ${order.region} ${order.postcode}`, order.country]
    .filter(Boolean)
    .map(esc)
    .join('<br>');
}

const button = (href, label) =>
  `<p style="margin:20px 0;"><a href="${esc(href)}" style="background:#E2552B;color:#fff;text-decoration:none;padding:12px 22px;border-radius:999px;font-weight:600;display:inline-block;">${esc(label)}</a></p>`;

const PAYMENT_LABELS = { bank_transfer: 'Bank transfer', cash_on_delivery: 'Cash on delivery' };

const STATUS_COPY = {
  processing: ['Your order is being prepared', 'We are packing your order now. We will email you again when it ships.'],
  shipped: ['Your order is on its way', 'Your order has left us and is on its way to you.'],
  delivered: ['Your order has been delivered', 'Your order is marked as delivered. We hope you enjoy it.'],
  cancelled: ['Your order has been cancelled', 'Your order has been cancelled. If this is a surprise, please reply to this email.'],
};

function createMailer(config, db) {
  const useSmtp = Boolean(config.smtp.host);
  const transport = useSmtp
    ? nodemailer.createTransport({
        host: config.smtp.host,
        port: config.smtp.port,
        secure: config.smtp.port === 465,
        auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
      })
    : nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'windows' });

  const pending = new Set();
  const logInsert = db.prepare(
    'INSERT INTO email_log (order_id, kind, recipient, subject, status, error, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  );

  async function deliver({ to, subject, html, text, kind, orderId = null, replyTo }) {
    try {
      const info = await transport.sendMail({ from: config.mailFrom, to, subject, html, text, replyTo });
      if (!useSmtp) {
        fs.mkdirSync(config.outboxDir, { recursive: true });
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        const file = `${stamp}-${kind}-${crypto.randomBytes(3).toString('hex')}.eml`;
        fs.writeFileSync(path.join(config.outboxDir, file), info.message);
      }
      logInsert.run(orderId, kind, to, subject, useSmtp ? 'sent' : 'saved to outbox', '', new Date().toISOString());
    } catch (err) {
      // A mail problem must never lose an order. The failure shows on the admin order page.
      console.error(`Email "${kind}" to ${to} failed: ${err.message}`);
      logInsert.run(orderId, kind, to, subject, 'failed', err.message.slice(0, 500), new Date().toISOString());
    }
  }

  function send(message) {
    const job = deliver(message).finally(() => pending.delete(job));
    pending.add(job);
    return job;
  }

  const orderUrl = (order) => `${config.baseUrl}/track?number=${encodeURIComponent(order.number)}`;

  return {
    idle: () => Promise.all([...pending]),

    orderConfirmation(order) {
      const bank = order.payment_method === 'bank_transfer'
        ? `<p><strong>How to pay:</strong> ${esc(config.bankInstructions)}</p>`
        : '';
      send({
        to: order.email,
        kind: 'order_confirmation',
        orderId: order.id,
        subject: `Order ${order.number} confirmed`,
        text: `Thanks ${order.name}. We received order ${order.number}, total ${formatMoney(order.total_cents)}. Track it at ${orderUrl(order)}`,
        html: layout(config, 'Thanks, we have your order', `
          <p>Hi ${esc(order.name)}, your order number is <strong>${esc(order.number)}</strong>.</p>
          ${itemsTable(order)}
          <p><strong>Payment:</strong> ${esc(PAYMENT_LABELS[order.payment_method])}</p>${bank}
          <p><strong>Shipping to:</strong><br>${addressLines(order)}</p>
          ${button(orderUrl(order), 'Track your order')}`),
      });
    },

    newOrderAlert(order) {
      const adminUrl = `${config.baseUrl}/admin/orders/${order.id}`;
      send({
        to: config.adminNotifyEmail,
        kind: 'new_order_alert',
        orderId: order.id,
        replyTo: order.email,
        subject: `New order ${order.number}: ${formatMoney(order.total_cents)}`,
        text: `New order ${order.number} from ${order.name} (${order.email}), total ${formatMoney(order.total_cents)}. View it at ${adminUrl}`,
        html: layout(config, `New order ${order.number}`, `
          <p><strong>${esc(order.name)}</strong><br>${esc(order.email)}${order.phone ? `<br>${esc(order.phone)}` : ''}</p>
          ${itemsTable(order)}
          <p><strong>Payment:</strong> ${esc(PAYMENT_LABELS[order.payment_method])}</p>
          <p><strong>Ship to:</strong><br>${addressLines(order)}</p>
          ${order.notes ? `<p><strong>Customer note:</strong> ${esc(order.notes)}</p>` : ''}
          ${button(adminUrl, 'Open in dashboard')}`),
      });
    },

    orderStatus(order) {
      const copy = STATUS_COPY[order.status];
      if (!copy) return;
      const tracking = order.status === 'shipped' && order.tracking_number
        ? `<p><strong>Tracking number:</strong> ${esc(order.tracking_number)}</p>`
        : '';
      send({
        to: order.email,
        kind: `order_${order.status}`,
        orderId: order.id,
        subject: `Order ${order.number}: ${copy[0].toLowerCase()}`,
        text: `${copy[1]} Order ${order.number}. ${order.tracking_number ? `Tracking number: ${order.tracking_number}. ` : ''}${orderUrl(order)}`,
        html: layout(config, copy[0], `
          <p>Hi ${esc(order.name)}, this is an update on order <strong>${esc(order.number)}</strong>.</p>
          <p>${esc(copy[1])}</p>${tracking}
          ${button(orderUrl(order), 'View order status')}`),
      });
    },

    welcome(user) {
      send({
        to: user.email,
        kind: 'welcome',
        subject: `Welcome to ${config.brand}`,
        text: `Hi ${user.name}, your ${config.brand} account is ready: ${config.baseUrl}/account`,
        html: layout(config, `Welcome to ${config.brand}`, `
          <p>Hi ${esc(user.name)}, your account is ready. You can see your orders and save your details for next time.</p>
          ${button(`${config.baseUrl}/shop`, 'Start shopping')}`),
      });
    },

    passwordReset(user, token) {
      const url = `${config.baseUrl}/reset/${token}`;
      send({
        to: user.email,
        kind: 'password_reset',
        subject: `Reset your ${config.brand} password`,
        text: `Reset your password within one hour: ${url}\nIf you did not ask for this, you can ignore this email.`,
        html: layout(config, 'Reset your password', `
          <p>This link works for one hour. If you did not ask for it, you can ignore this email.</p>
          ${button(url, 'Choose a new password')}`),
      });
    },

    contactMessage(message) {
      send({
        to: config.adminNotifyEmail,
        kind: 'contact_message',
        replyTo: message.email,
        subject: `Contact form: ${message.subject || message.name}`,
        text: `${message.name} <${message.email}>\n\n${message.body}`,
        html: layout(config, 'New contact message', `
          <p><strong>${esc(message.name)}</strong><br>${esc(message.email)}</p>
          ${message.subject ? `<p><strong>${esc(message.subject)}</strong></p>` : ''}
          <p style="white-space:pre-wrap;">${esc(message.body)}</p>`),
      });
    },
  };
}

module.exports = { createMailer, PAYMENT_LABELS };
