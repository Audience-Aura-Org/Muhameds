# Muhamedstore

A Node.js home fragrance store with an order dashboard and email notifications. Built with Express, EJS and SQLite, and set entirely in Poppins.

## Run it

You need Node.js 22.13 or newer.

```
npm install
npm start
```

- Store: http://localhost:3000
- Order dashboard: http://localhost:3000/admin

The first start creates the admin account and prints its email and password in the terminal. **The password is only shown once.** To choose your own, copy `.env.example` to `.env` and set `ADMIN_EMAIL` and `ADMIN_PASSWORD` before the first start.

Forgot the password, or want a clean demo? Stop the server, delete the `data` folder and start again. This erases all orders, accounts and product changes.

## Demo in two minutes

1. Add a product to the cart, apply the code `WELCOME10` and place an order.
2. Log in at `/admin` and open the new order.
3. Change its status to **Shipped**, add a tracking number and save.
4. See the emails listed on the order page, and open the `.eml` files in `data/outbox`.
5. Check the customer's view at `/track` with the order number and email.

## See orders

`/admin` lists every order with totals, search, status filters and CSV export. Open an order to see the items, customer, shipping address and email history, and to update its status, payment and tracking number.

## Email

| Email | Sent to | When |
| --- | --- | --- |
| Order confirmation | Customer | Order placed |
| New order alert | Admin | Order placed |
| Status update | Customer | Status changes to processing, shipped, delivered or cancelled |
| Welcome | Customer | Account created |
| Password reset | Customer | Reset requested |
| Contact message | Admin | Contact form sent |

Without SMTP settings, emails are saved to `data/outbox` as `.eml` files. To send real email, set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` and `ADMIN_NOTIFY_EMAIL` in `.env`, then run `npm run email:test` and restart the store. `.env.example` shows the Gmail settings. A failed email never blocks an order, and failures appear on the order page.

## Change the store

- **Products:** use `/admin/products` to add, edit or hide products and upload photos.
- **Brand and contact details:** set `BRAND_NAME`, `SUPPORT_EMAIL` and `BUSINESS_ADDRESS` in `.env`.
- **Shipping and discount:** set `SHIPPING_CENTS`, `FREE_SHIPPING_OVER_CENTS`, `PROMO_CODE` and `PROMO_PERCENT` in `.env`.
- **Policies:** edit `src/content.js`.
- **Colors:** edit the variables at the top of `public/css/styles.css`.

## SEO

Page titles, descriptions, canonical links, social previews, structured data, `/sitemap.xml` and `/robots.txt` are generated automatically. They use `BASE_URL`, so it must be your live address.

After going live, submit `https://your-domain/sitemap.xml` in Google Search Console.

If you change the brand name, also replace `public/img/og.png`, because the name is part of that image. Photos you upload are used for that product's share previews automatically.

## Before a real launch

- **Payments:** checkout offers bank transfer and cash on delivery, and you mark orders as paid by hand. There is no card payment.
- **Sales tax:** tax is not calculated.
- **Content:** the products, prices, brand name and policies are starter text. Replace them, and have the policies reviewed.
- **Production settings:** set `NODE_ENV=production`, `SESSION_SECRET` and `BASE_URL`, serve the site over HTTPS, and set `TRUST_PROXY=1` behind a proxy.
- **Backups:** back up the `data` folder. It holds the database and uploaded images.

## Tests

```
npm test
```
