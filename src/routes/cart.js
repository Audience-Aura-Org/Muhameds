'use strict';
const express = require('express');
const { str, getByIds } = require('../lib/catalog');
const { computeTotals } = require('../lib/pricing');
const { isEmail, safePath, safeEqual } = require('../lib/auth');
const { createOrder, getOrderByNumber, OrderError, PAYMENT_METHODS, promoAlreadyUsed } = require('../lib/orders');

const MAX_LINES = 30;

module.exports = function cartRoutes({ config, db, mailer, limiter }) {
  const router = express.Router();

  // Builds the cart from current database prices. Quantities are trimmed to what is in stock.
  function readCart(req) {
    const cart = req.session.cart || {};
    const products = getByIds(db, Object.keys(cart).map(Number));
    const lines = products
      .filter((p) => p.stock > 0)
      .map((p) => ({ ...p, qty: Math.min(cart[p.id], p.stock) }));
    const promo = req.session.promo && req.session.promo === config.promoCode ? req.session.promo : '';
    const totals = computeTotals(lines, {
      promoPercent: promo ? config.promoPercent : 0,
      shippingCents: config.shippingCents,
      freeShippingOverCents: config.freeShippingOverCents,
    });
    return { lines, totals, promo };
  }

  router.get('/cart', (req, res) => {
    res.render('cart', { ...readCart(req), title: 'Your cart' });
  });

  router.post('/cart/add', (req, res) => {
    const id = Number.parseInt(str(req.body.id), 10);
    const qty = Math.max(1, Math.min(Number.parseInt(str(req.body.qty), 10) || 1, 99));
    const back = safePath(req.body.back, '/cart');
    const product = db.prepare('SELECT * FROM products WHERE id = ? AND active = 1').get(id);
    if (!product || product.stock < 1) {
      req.flash('error', 'Sorry, that item is out of stock.');
      return res.redirect(back);
    }
    const cart = req.session.cart || {};
    if (!cart[id] && Object.keys(cart).length >= MAX_LINES) {
      req.flash('error', 'Your cart is full. Please check out or remove an item.');
      return res.redirect(back);
    }
    const wanted = (cart[id] || 0) + qty;
    cart[id] = Math.min(wanted, product.stock);
    req.session.cart = cart;
    req.flash(
      wanted > product.stock ? 'error' : 'success',
      wanted > product.stock ? `We only have ${product.stock} of ${product.name}, so we added all we have.` : `${product.name} added to your cart.`,
    );
    res.redirect(back);
  });

  router.post('/cart/update', (req, res) => {
    const id = Number.parseInt(str(req.body.id), 10);
    const qty = Number.parseInt(str(req.body.qty), 10);
    const cart = req.session.cart || {};
    if (cart[id] !== undefined && Number.isInteger(qty)) {
      const product = db.prepare('SELECT stock FROM products WHERE id = ?').get(id);
      if (qty <= 0 || !product) delete cart[id];
      else cart[id] = Math.min(qty, product.stock, 99);
      req.session.cart = { ...cart };
    }
    res.redirect('/cart');
  });

  router.post('/cart/promo', (req, res) => {
    const code = str(req.body.code, 40).toUpperCase();
    if (!code) {
      req.session.promo = null;
    } else if (config.promoCode && safeEqual(code, config.promoCode)) {
      req.session.promo = config.promoCode;
      req.flash('success', `Code applied: ${config.promoPercent}% off your first order.`);
    } else {
      req.flash('error', 'That discount code is not valid.');
    }
    res.redirect('/cart');
  });

  const emptyCheckoutValues = (user) => ({
    name: user ? user.name : '', email: user ? user.email : '', phone: '', address1: '', address2: '',
    city: '', region: '', postcode: '', country: 'United States', notes: '', payment_method: 'bank_transfer',
  });

  router.get('/checkout', (req, res) => {
    const cart = readCart(req);
    if (!cart.lines.length) return res.redirect('/cart');
    res.render('checkout', {
      ...cart, title: 'Checkout', values: emptyCheckoutValues(req.user), errors: [],
      bankInstructions: config.bankInstructions,
    });
  });

  router.post('/checkout', limiter(30), (req, res) => {
    const cart = readCart(req);
    if (!cart.lines.length) return res.redirect('/cart');

    const values = {
      name: str(req.body.name, 120),
      email: str(req.body.email, 254).toLowerCase(),
      phone: str(req.body.phone, 40),
      address1: str(req.body.address1, 200),
      address2: str(req.body.address2, 200),
      city: str(req.body.city, 120),
      region: str(req.body.region, 120),
      postcode: str(req.body.postcode, 20),
      country: str(req.body.country, 120),
      notes: str(req.body.notes, 1000),
      payment_method: str(req.body.payment_method, 40),
    };

    const errors = [];
    if (!values.name) errors.push('Please enter your full name.');
    if (!isEmail(values.email)) errors.push('Please enter a valid email address.');
    if (!values.address1) errors.push('Please enter your street address.');
    if (!values.city) errors.push('Please enter your city.');
    if (!values.region) errors.push('Please enter your state or region.');
    if (!values.postcode) errors.push('Please enter your ZIP or postal code.');
    if (!values.country) errors.push('Please enter your country.');
    if (!PAYMENT_METHODS.includes(values.payment_method)) errors.push('Please choose a payment method.');
    if (cart.promo && !errors.length && promoAlreadyUsed(db, values.email, cart.promo)) {
      errors.push('This discount code has already been used with that email address. Please remove it in your cart to continue.');
    }

    const renderErrors = (list) =>
      res.status(400).render('checkout', {
        ...cart, title: 'Checkout', values, errors: list, bankInstructions: config.bankInstructions,
      });
    if (errors.length) return renderErrors(errors);

    let order;
    try {
      order = createOrder(db, config, {
        // Use the quantities the customer was just shown, which leave out anything now sold out.
        cart: Object.fromEntries(cart.lines.map((line) => [line.id, line.qty])),
        customer: values,
        paymentMethod: values.payment_method,
        userId: req.user ? req.user.id : null,
        promoCode: cart.promo,
      });
    } catch (err) {
      if (err instanceof OrderError) return renderErrors([err.message]);
      throw err;
    }

    req.session.cart = {};
    req.session.promo = null;
    req.session.orders = [order.number, ...(req.session.orders || [])].slice(0, 5);
    mailer.orderConfirmation(order);
    mailer.newOrderAlert(order);
    res.redirect(`/order/${order.number}`);
  });

  router.get('/order/:number', (req, res, next) => {
    const order = getOrderByNumber(db, req.params.number);
    if (!order) return next();
    const allowed =
      (req.session.orders || []).includes(order.number) ||
      (req.user && (req.user.is_admin || req.user.id === order.user_id));
    if (!allowed) return res.redirect(`/track?number=${encodeURIComponent(order.number)}`);
    res.render('order', { order, title: `Order ${order.number}`, justPlaced: (req.session.orders || [])[0] === order.number });
  });

  router.get('/track', (req, res) => {
    res.render('track', { title: 'Track your order', number: str(req.query.number, 20), email: '', error: null });
  });

  router.post('/track', limiter(20), (req, res) => {
    const number = str(req.body.number, 20).toUpperCase();
    const email = str(req.body.email, 254).toLowerCase();
    const order = getOrderByNumber(db, number);
    if (!order || !safeEqual(order.email, email)) {
      return res.status(404).render('track', {
        title: 'Track your order', number, email,
        error: 'We could not find an order with that number and email address.',
      });
    }
    res.render('order', { order, title: `Order ${order.number}`, justPlaced: false });
  });

  return router;
};
