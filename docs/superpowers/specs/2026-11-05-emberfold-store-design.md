# Emberfold store design

## Goal

A hackathon-ready Node.js store with the same structure and features as the reference site, a new brand and design, Poppins throughout, email notifications and an admin view of orders.

## Scope decisions

- **Catalog:** home fragrance, with original products and illustrations. The reference site's THC vape listings, images, testimonials, ratings and lab claims are deliberately excluded.
- **Testimonials:** left out until there are real customer reviews.
- **Products:** one price per product, without size or pack options.
- **Payments:** bank transfer and cash on delivery, marked as paid by hand. No card processing.
- **Tax:** not calculated.

## Architecture

- **Server:** Express 5 with EJS templates, started from `src/server.js` and assembled in `src/app.js`.
- **Data:** SQLite through `node:sqlite`, stored in `data/`. Money is stored as integer cents.
- **Sessions:** signed cookies hold the cart, wishlist, compare list and login. Each user's `session_version` lets a password reset sign out other sessions.
- **Orders:** `src/lib/orders.js` reads prices and takes stock in a single transaction. Order items keep a copy of the name and price.
- **Email:** `src/email.js` sends through SMTP, or writes `.eml` files when SMTP is not set up. Every attempt is recorded in `email_log`. Failures never block an order.

## Security

- Security tokens on all forms, and rate limits on login, checkout, tracking and contact
- scrypt password hashes, and hashed single-use password reset tokens
- Strict Content Security Policy, with fonts and scripts served from this site
- Uploaded images checked by their file contents and given random names
- Tracking requires both the order number and the email
- CSV export protected against spreadsheet formulas
