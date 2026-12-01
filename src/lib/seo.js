'use strict';

const MAX_DESCRIPTION = 160;

// Pages that are private or only useful to one visitor should stay out of search results.
const NOINDEX_PATHS = /^\/(admin|cart|checkout|account|login|register|forgot|reset|order|track|wishlist|compare)(\/|$)/;

function clip(text, max = MAX_DESCRIPTION) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 3);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 1))}...`;
}

// Social sites generally do not display SVG, so starter images have a PNG copy with the same name.
function shareImagePath(image) {
  return image.startsWith('/img/') ? image.replace(/\.svg$/, '.png') : image;
}

// Safe to place inside a script tag: "<" cannot close the tag early.
function jsonLdScript(data) {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

function organizationSchema(config) {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': `${config.baseUrl}/#organization`,
        name: config.brand,
        url: `${config.baseUrl}/`,
        logo: `${config.baseUrl}/img/logo-512.png`,
        email: config.supportEmail,
      },
      {
        '@type': 'WebSite',
        '@id': `${config.baseUrl}/#website`,
        name: config.brand,
        url: `${config.baseUrl}/`,
        publisher: { '@id': `${config.baseUrl}/#organization` },
      },
    ],
  };
}

function productSchema(config, product, url) {
  const crumb = (position, name, item) => ({ '@type': 'ListItem', position, name, item });
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Product',
        name: product.name,
        description: clip(product.description || product.short, 5000),
        image: `${config.baseUrl}${shareImagePath(product.image)}`,
        sku: product.slug,
        category: product.category_name,
        brand: { '@type': 'Brand', name: config.brand },
        offers: {
          '@type': 'Offer',
          url,
          priceCurrency: 'USD',
          price: (product.price_cents / 100).toFixed(2),
          availability: product.stock > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
          itemCondition: 'https://schema.org/NewCondition',
        },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          crumb(1, 'Shop', `${config.baseUrl}/shop`),
          crumb(2, product.category_name, `${config.baseUrl}/shop?category=${product.category_slug}`),
          crumb(3, product.name, url),
        ],
      },
    ],
  };
}

function xmlEscape(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);
}

function sitemapXml(urls) {
  const entries = urls.map((url) => `  <url><loc>${xmlEscape(url)}</loc></url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries}\n</urlset>\n`;
}

function robotsTxt(baseUrl) {
  return ['User-agent: *', 'Disallow: /admin', 'Disallow: /cart', 'Disallow: /checkout', 'Disallow: /account',
    'Disallow: /order/', 'Disallow: /reset/', '', `Sitemap: ${baseUrl}/sitemap.xml`, ''].join('\n');
}

module.exports = { NOINDEX_PATHS, clip, shareImagePath, jsonLdScript, organizationSchema, productSchema, sitemapXml, robotsTxt };
