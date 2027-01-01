# 🛒 Simple E-commerce Store — CodeAlpha

A complete e-commerce store built for the **CodeAlpha Full Stack Development internship**.
Browse products, search & filter by category, manage a cart, place orders, view order
history — plus an admin panel to add new products.

**Zero npm dependencies.** The backend uses only Node.js built-ins (`node:http`,
`node:sqlite`, `node:crypto`), so there is nothing to install.

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | HTML, CSS, vanilla JavaScript (no framework) |
| Backend | Node.js built-in `http` server (REST API) |
| Database | SQLite via built-in `node:sqlite` (`data/app.db`, created at runtime) |
| Auth | `crypto.scrypt` password hashing + HMAC-signed Bearer tokens |
| Cart | Client-side, persisted in `localStorage` |

> **Requires Node.js >= 22** (for the built-in `node:sqlite` module).

## Setup & Run

```bash
# No npm install needed — zero dependencies!
node server.js
# or
npm start
```

Then open **http://localhost:3102**

To use a different port: `PORT=8080 node server.js`

The database file `data/app.db` is created automatically on first run and seeded with
10 products and the demo accounts below. Delete `data/app.db` to reset everything.

## Demo Accounts

| Role | Email | Password |
|---|---|---|
| **Admin** (can add products) | `admin@example.com` | `admin1234` |
| **Customer** | `demo@example.com` | `demo1234` |

You can also register a new customer account from the UI.

## Features

- 🔐 **Auth** — register, login, session restore (`/api/auth/me`), admin flag on users
- 🛍️ **Product catalogue** — 10 seeded products (name, description, price in ₹, stock,
  category, emoji visual), seeded only when the table is empty
- 🔍 **Search & filter** — live search (`?q=`) and category chips
- 📄 **Product detail** — modal with quantity picker
- 🧺 **Cart** — add / remove / change quantity, live totals, persisted in `localStorage`,
  cart count badge in the header
- ✅ **Checkout** — server validates stock, computes the total server-side (client prices
  are never trusted), decrements stock and stores the order + order items in a transaction
- 📦 **My Orders** — order history with items, quantities, status and total
  (admin sees all orders)
- ➕ **Admin** — add a new product from the UI; enforced server-side (non-admins get `403`)

## API Reference

All responses are JSON. Authenticated routes need `Authorization: Bearer <token>`.

| Method | Route | Auth | Description |
|---|---|---|---|
| `POST` | `/api/auth/register` | — | `{name, email, password}` → `{token, user}` |
| `POST` | `/api/auth/login` | — | `{email, password}` → `{token, user}` |
| `GET` | `/api/auth/me` | User | Current user |
| `GET` | `/api/products?q=&category=` | — | List products (+ category list), optional search/filter |
| `GET` | `/api/products/:id` | — | Single product |
| `POST` | `/api/products` | **Admin** | `{name, description, price, stock, category, emoji}` |
| `POST` | `/api/orders` | User | `{items:[{product_id, quantity}]}` → order with items; stock validated & decremented |
| `GET` | `/api/orders` | User | My orders (admin: all orders) |

### Example

```bash
# Login as demo customer
TOKEN=$(curl -s -X POST localhost:3102/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"demo@example.com","password":"demo1234"}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).token')

# Place an order (2 × product 3)
curl -X POST localhost:3102/api/orders -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"items":[{"product_id":3,"quantity":2}]}'
```

## Project Structure

```
CodeAlpha_EcommerceStore/
├── package.json        # name: codealpha-ecommerce-store, start script, Node >=22
├── server.js           # HTTP server, REST API, SQLite, auth, seeding
├── public/
│   ├── index.html      # Storefront UI (shop, cart drawer, modals, orders)
│   ├── app.js          # Frontend logic + cart (localStorage)
│   └── style.css       # Styling
├── data/               # app.db created here at runtime (gitignored)
├── .gitignore
└── README.md
```

## Screenshots

<!-- Add screenshots here before submitting, e.g.: -->
<!-- ![Storefront](screenshots/storefront.png) -->
<!-- ![Cart](screenshots/cart.png) -->
<!-- ![Orders](screenshots/orders.png) -->

_Screenshots placeholder — add storefront / cart / orders screenshots here._

## Notes

- Prices are in Indian Rupees (₹). Delivery is free; payment is cash-on-delivery (demo).
- Set `APP_SECRET` in the environment to change the token-signing secret in production.
