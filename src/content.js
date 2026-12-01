'use strict';
// Starter policy text. Have it reviewed and edit it to match how your business really works before going live.

function pages(config) {
  const b = config.brand;
  const mail = config.supportEmail;
  return {
    'refund-returns': {
      title: 'Refund and Returns Policy',
      description: `How returns, refunds and damaged items work when you order from ${b}.`,
      html: `<p>If something isn't right, we want to fix it.</p>
<h2>Returns</h2><p>You can return unused items in their original packaging within 30 days of delivery. Candles that have been lit and diffusers that have been opened can't be returned unless they arrived faulty.</p>
<h2>Damaged or faulty items</h2><p>Email us at ${mail} within 7 days of delivery with your order number and a photo. We'll replace the item or refund it, and you won't pay for return shipping.</p>
<h2>Refunds</h2><p>Once we receive and check your return, we refund the original payment within 5 business days.</p>`,
    },
    shipping: {
      title: 'Shipping Policy',
      description: `Packing times, shipping costs and order tracking for ${b} orders.`,
      html: `<p>Orders are packed within 2 business days of payment.</p>
<h2>Cost</h2><p>Standard shipping is a flat rate shown at checkout, and it's free on larger orders. The current limit is shown at the top of the site.</p>
<h2>Tracking</h2><p>We email you when your order ships. You can check its status at any time on the <a href="/track">order tracking page</a>.</p>`,
    },
    privacy: {
      title: 'Privacy Policy',
      description: `What information ${b} collects, how it is used and the choices you have.`,
      html: `<p>${b} collects only what it needs to run the store.</p>
<h2>What we collect</h2><p>Your name, email address, phone number and shipping address when you order, and your account details if you register.</p>
<h2>How we use it</h2><p>To fulfil orders, send order updates and answer your messages. We don't sell your information.</p>
<h2>Cookies</h2><p>We use one essential cookie to keep you signed in and remember your cart. We don't use advertising cookies.</p>
<h2>Your choices</h2><p>To see or delete your information, email ${mail}.</p>`,
    },
    terms: {
      title: 'Terms & Conditions',
      description: `The terms that apply to orders and product use when you buy from ${b}.`,
      html: `<p>By ordering from ${b}, you agree to these terms.</p>
<h2>Orders</h2><p>Your order is confirmed when you receive our confirmation email. We may cancel an order if an item is unavailable or a price was listed in error, and we'll refund anything you've paid.</p>
<h2>Using our products</h2><p>Never leave a burning candle unattended. Keep candles, diffusers and room mists away from children and pets, and follow the care instructions on each product.</p>
<h2>Contact</h2><p>Questions about these terms can be sent to ${mail}.</p>`,
    },
    support: {
      title: 'Customer Support',
      description: `Answers about tracking, payment, order changes and candle care from ${b}.`,
      html: `<h2>Where is my order?</h2><p>Enter your order number and email on the <a href="/track">order tracking page</a>.</p>
<h2>How do I pay?</h2><p>Choose bank transfer or cash on delivery at checkout. If you pay by bank transfer, we send the details by email.</p>
<h2>Can I change my order?</h2><p>Write to ${mail} as soon as you can. We can change an order until it ships.</p>
<h2>How do I make a candle last?</h2><p>Trim the wick to 5 mm before each burn, and let the wax melt to the edge of the glass the first time.</p>
<p>Still stuck? <a href="/contact">Send us a message</a>.</p>`,
    },
  };
}

module.exports = { pages };
