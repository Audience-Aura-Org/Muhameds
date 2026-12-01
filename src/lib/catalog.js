'use strict';

const SELECT = `SELECT p.*, c.name AS category_name, c.slug AS category_slug
  FROM products p JOIN categories c ON c.id = p.category_id`;

const SORTS = {
  newest: 'p.created_at DESC, p.id DESC',
  'price-asc': 'p.price_cents ASC, p.id',
  'price-desc': 'p.price_cents DESC, p.id',
  name: 'p.name COLLATE NOCASE ASC',
};

// Reads a string from a query or form value. Repeated keys arrive as arrays, which are ignored.
const str = (value, max = 500) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

function escapeLike(text) {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`);
}

function searchProducts(db, { q = '', category = '', sort = 'newest', page = 1, perPage = 24 }) {
  const where = ['p.active = 1'];
  const params = [];
  if (q) {
    const like = `%${escapeLike(q)}%`;
    where.push(`(p.name LIKE ? ESCAPE '\\' OR p.notes LIKE ? ESCAPE '\\' OR p.short LIKE ? ESCAPE '\\')`);
    params.push(like, like, like);
  }
  if (category) {
    where.push('c.slug = ?');
    params.push(category);
  }
  const clause = where.join(' AND ');
  const { n: total } = db
    .prepare(`SELECT COUNT(*) AS n FROM products p JOIN categories c ON c.id = p.category_id WHERE ${clause}`)
    .get(...params);
  const pages = Math.max(1, Math.ceil(total / perPage));
  const current = Math.min(Math.max(1, page), pages);
  const order = SORTS[sort] || SORTS.newest;
  const products = db
    .prepare(`${SELECT} WHERE ${clause} ORDER BY ${order} LIMIT ? OFFSET ?`)
    .all(...params, perPage, (current - 1) * perPage);
  return { products, total, pages, page: current };
}

const getBySlug = (db, slug) => db.prepare(`${SELECT} WHERE p.slug = ? AND p.active = 1`).get(slug);

function getByIds(db, ids) {
  if (!ids.length) return [];
  const marks = ids.map(() => '?').join(',');
  const rows = db.prepare(`${SELECT} WHERE p.id IN (${marks}) AND p.active = 1`).all(...ids);
  return ids.map((id) => rows.find((row) => row.id === id)).filter(Boolean);
}

function homeSections(db, limit = 8) {
  const list = (clause, order) =>
    db.prepare(`${SELECT} WHERE p.active = 1 ${clause} ORDER BY ${order} LIMIT ?`).all(limit);
  return {
    sale: list('AND p.compare_cents > p.price_cents', 'p.id').slice(0, 4),
    newest: list('', 'p.created_at DESC, p.id DESC'),
    featured: list('AND p.featured = 1', 'p.id'),
    best: list(
      '',
      `(SELECT COALESCE(SUM(i.qty), 0) FROM order_items i JOIN orders o ON o.id = i.order_id
        WHERE i.product_id = p.id AND o.status != 'cancelled') DESC, p.featured DESC, p.id`,
    ),
    onSale: list('AND p.compare_cents > p.price_cents', 'p.price_cents'),
  };
}

function related(db, product, limit = 4) {
  return db
    .prepare(`${SELECT} WHERE p.active = 1 AND p.category_id = ? AND p.id != ? ORDER BY p.featured DESC, p.id LIMIT ?`)
    .all(product.category_id, product.id, limit);
}

module.exports = { searchProducts, getBySlug, getByIds, homeSections, related, str };
