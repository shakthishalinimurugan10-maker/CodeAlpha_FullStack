// Simple E-commerce Store — CodeAlpha Full Stack Development
// Zero npm dependencies. Requires Node.js >= 22 (built-in node:sqlite).
// Run: node server.js   (or: npm start)   -> http://localhost:3102
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const PORT = process.env.PORT || 3102;
const ROOT = __dirname;
const PUBLIC = path.join(ROOT, 'public');
const DATA = path.join(ROOT, 'data');
fs.mkdirSync(DATA, { recursive: true });
const db = new DatabaseSync(path.join(DATA, 'app.db'));
db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');
db.exec(`
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  is_admin INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS products(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price REAL NOT NULL,
  stock INTEGER NOT NULL DEFAULT 0,
  category TEXT NOT NULL DEFAULT 'General',
  emoji TEXT NOT NULL DEFAULT '🛍️',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS orders(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  total REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'Placed',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS order_items(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  price REAL NOT NULL,
  quantity INTEGER NOT NULL
);
`);

// ---- auth helpers ----
const SECRET = process.env.APP_SECRET || 'codealpha-ecommerce-dev-secret-change-in-production';
function hashPassword(pw, salt) {
  return crypto.scryptSync(pw, salt, 64).toString('hex');
}
function createUser(name, email, pw, isAdmin) {
  const salt = crypto.randomBytes(16).toString('hex');
  const info = db.prepare('INSERT INTO users(name,email,password_hash,salt,is_admin) VALUES(?,?,?,?,?)')
    .run(name, email.toLowerCase().trim(), hashPassword(pw, salt), salt, isAdmin ? 1 : 0);
  return Number(info.lastInsertRowid);
}
function signToken(user) {
  const payload = Buffer.from(JSON.stringify({ id: user.id, email: user.email, is_admin: !!user.is_admin, exp: Date.now() + 7 * 24 * 3600 * 1000 })).toString('base64url');
  const sig = crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
  return payload + '.' + sig;
}
function verifyToken(token) {
  if (!token || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
  const a = Buffer.from(sig), b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (!data.exp || data.exp < Date.now()) return null;
    return db.prepare('SELECT id,name,email,is_admin,created_at FROM users WHERE id=?').get(data.id) || null;
  } catch { return null; }
}
function publicUser(u) { return { id: u.id, name: u.name, email: u.email, is_admin: !!u.is_admin, created_at: u.created_at }; }

// ---- seed ----
function seed() {
  if (!db.prepare('SELECT id FROM users WHERE email=?').get('admin@example.com')) createUser('Admin', 'admin@example.com', 'admin1234', true);
  if (!db.prepare('SELECT id FROM users WHERE email=?').get('demo@example.com')) createUser('Demo Customer', 'demo@example.com', 'demo1234', false);
  const count = db.prepare('SELECT COUNT(*) AS c FROM products').get().c;
  if (count === 0) {
    const seedProducts = [
      ['Wireless Headphones', 'Bluetooth over-ear headphones with 40-hour battery, deep bass and a built-in mic for calls.', 2499, 25, 'Electronics', '🎧'],
      ['Smart Watch', 'Fitness smartwatch with heart-rate tracking, SpO2, sleep tracking and 7-day battery life.', 3999, 18, 'Electronics', '⌚'],
      ['Cotton T-Shirt', 'Soft breathable 100% cotton tee. Pre-shrunk, regular fit, machine washable.', 599, 100, 'Fashion', '👕'],
      ['Running Shoes', 'Lightweight cushioned running shoes with breathable mesh upper and grippy sole.', 2999, 40, 'Fashion', '👟'],
      ['Ceramic Mug Set (4)', 'Set of 4 hand-glazed ceramic mugs, 350 ml each. Microwave and dishwasher safe.', 899, 60, 'Home', '☕'],
      ['Desk Lamp', 'LED desk lamp with 3 brightness levels, warm-to-cool colour modes and USB charging port.', 1299, 35, 'Home', '💡'],
      ['Yoga Mat', '6 mm anti-skid yoga mat with carry strap. Extra grip for home and studio workouts.', 999, 50, 'Fitness', '🧘'],
      ['Dumbbell Pair 5 kg', 'Pair of 5 kg hex dumbbells with anti-roll design and comfortable grip.', 1799, 20, 'Fitness', '🏋️'],
      ['Notebook Pack (3)', 'Pack of 3 A5 ruled notebooks, 200 pages each, with a sturdy hard cover.', 349, 120, 'Stationery', '📓'],
      ['Mechanical Keyboard', 'Hot-swappable mechanical keyboard with RGB backlight and tactile blue switches.', 3499, 15, 'Electronics', '⌨️'],
    ];
    const ins = db.prepare('INSERT INTO products(name,description,price,stock,category,emoji) VALUES(?,?,?,?,?,?)');
    for (const p of seedProducts) ins.run(...p);
  }
}
seed();

// ---- http helpers ----
function send(res, status, body, type = 'application/json; charset=utf-8') {
  const data = type.startsWith('application/json') ? JSON.stringify(body) : body;
  res.writeHead(status, { 'Content-Type': type, 'Content-Length': Buffer.byteLength(data) });
  res.end(data);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', c => { raw += c; if (raw.length > 1e6) req.destroy(); });
    req.on('end', () => { try { resolve(raw ? JSON.parse(raw) : {}); } catch { reject(new Error('Invalid JSON')); } });
    req.on('error', reject);
  });
}
function authUser(req) {
  const h = req.headers.authorization || '';
  return h.startsWith('Bearer ') ? verifyToken(h.slice(7)) : null;
}
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  try {
    // ---------- API ----------
    if (p.startsWith('/api/')) {
      // Auth
      if (p === '/api/auth/register' && req.method === 'POST') {
        const { name, email, password } = await readBody(req);
        if (!name || !email || !password) return send(res, 400, { error: 'Name, email and password are required.' });
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return send(res, 400, { error: 'Please enter a valid email.' });
        if (String(password).length < 6) return send(res, 400, { error: 'Password must be at least 6 characters.' });
        if (db.prepare('SELECT id FROM users WHERE email=?').get(String(email).toLowerCase().trim()))
          return send(res, 409, { error: 'An account with this email already exists.' });
        const id = createUser(String(name).trim(), email, String(password), false);
        const user = db.prepare('SELECT * FROM users WHERE id=?').get(id);
        return send(res, 201, { token: signToken(user), user: publicUser(user) });
      }
      if (p === '/api/auth/login' && req.method === 'POST') {
        const { email, password } = await readBody(req);
        const user = db.prepare('SELECT * FROM users WHERE email=?').get(String(email || '').toLowerCase().trim());
        if (!user || hashPassword(String(password || ''), user.salt) !== user.password_hash)
          return send(res, 401, { error: 'Invalid email or password.' });
        return send(res, 200, { token: signToken(user), user: publicUser(user) });
      }
      if (p === '/api/auth/me' && req.method === 'GET') {
        const user = authUser(req);
        if (!user) return send(res, 401, { error: 'Not logged in.' });
        return send(res, 200, { user: publicUser(user) });
      }

      // Products
      if (p === '/api/products' && req.method === 'GET') {
        const q = (url.searchParams.get('q') || '').trim();
        const category = (url.searchParams.get('category') || '').trim();
        let sql = 'SELECT * FROM products WHERE 1=1', args = [];
        if (q) { sql += ' AND (name LIKE ? OR description LIKE ? OR category LIKE ?)'; const like = `%${q}%`; args.push(like, like, like); }
        if (category && category !== 'All') { sql += ' AND category=?'; args.push(category); }
        sql += ' ORDER BY id';
        const products = db.prepare(sql).all(...args);
        const categories = db.prepare('SELECT DISTINCT category FROM products ORDER BY category').all().map(r => r.category);
        return send(res, 200, { products, categories });
      }
      const prodMatch = p.match(/^\/api\/products\/(\d+)$/);
      if (prodMatch && req.method === 'GET') {
        const product = db.prepare('SELECT * FROM products WHERE id=?').get(Number(prodMatch[1]));
        if (!product) return send(res, 404, { error: 'Product not found.' });
        return send(res, 200, { product });
      }
      if (p === '/api/products' && req.method === 'POST') {
        const user = authUser(req);
        if (!user) return send(res, 401, { error: 'Login required.' });
        if (!user.is_admin) return send(res, 403, { error: 'Admin access required.' });
        const { name, description, price, stock, category, emoji } = await readBody(req);
        if (!name || price === undefined || Number(price) < 0) return send(res, 400, { error: 'Product name and a valid price are required.' });
        const info = db.prepare('INSERT INTO products(name,description,price,stock,category,emoji) VALUES(?,?,?,?,?,?)')
          .run(String(name).trim(), String(description || ''), Number(price), Math.max(0, parseInt(stock) || 0),
               String(category || 'General').trim() || 'General', String(emoji || '🛍️').slice(0, 4) || '🛍️');
        const product = db.prepare('SELECT * FROM products WHERE id=?').get(Number(info.lastInsertRowid));
        return send(res, 201, { product });
      }

      // Orders
      if (p === '/api/orders' && req.method === 'POST') {
        const user = authUser(req);
        if (!user) return send(res, 401, { error: 'Login required to place an order.' });
        const { items } = await readBody(req);
        if (!Array.isArray(items) || items.length === 0) return send(res, 400, { error: 'Your cart is empty.' });
        // Merge duplicates, validate + compute total server-side
        const merged = new Map();
        for (const it of items) {
          const id = Number(it.product_id ?? it.id), qty = parseInt(it.quantity);
          if (!id || !qty || qty < 1) return send(res, 400, { error: 'Invalid cart item.' });
          merged.set(id, (merged.get(id) || 0) + qty);
        }
        let total = 0; const lines = [];
        for (const [id, qty] of merged) {
          const product = db.prepare('SELECT * FROM products WHERE id=?').get(id);
          if (!product) return send(res, 404, { error: `Product #${id} not found.` });
          if (product.stock < qty) return send(res, 400, { error: `Only ${product.stock} left in stock for "${product.name}".` });
          total += product.price * qty;
          lines.push({ product, qty });
        }
        total = Math.round(total * 100) / 100;
        db.exec('BEGIN');
        try {
          const info = db.prepare('INSERT INTO orders(user_id,total,status) VALUES(?,?,?)').run(user.id, total, 'Placed');
          const orderId = Number(info.lastInsertRowid);
          const insItem = db.prepare('INSERT INTO order_items(order_id,product_id,name,price,quantity) VALUES(?,?,?,?,?)');
          const decStock = db.prepare('UPDATE products SET stock=stock-? WHERE id=?');
          for (const { product, qty } of lines) { insItem.run(orderId, product.id, product.name, product.price, qty); decStock.run(qty, product.id); }
          db.exec('COMMIT');
          return send(res, 201, { order: getOrder(orderId) });
        } catch (e) { db.exec('ROLLBACK'); throw e; }
      }
      if (p === '/api/orders' && req.method === 'GET') {
        const user = authUser(req);
        if (!user) return send(res, 401, { error: 'Login required.' });
        const rows = user.is_admin
          ? db.prepare('SELECT * FROM orders ORDER BY id DESC').all()
          : db.prepare('SELECT * FROM orders WHERE user_id=? ORDER BY id DESC').all(user.id);
        return send(res, 200, { orders: rows.map(o => getOrder(o.id)) });
      }
      return send(res, 404, { error: 'API route not found.' });
    }

    // ---------- Static ----------
    if (req.method !== 'GET') return send(res, 405, { error: 'Method not allowed.' });
    const file = p === '/' ? 'index.html' : p.slice(1);
    const full = path.normalize(path.join(PUBLIC, file));
    if (!full.startsWith(PUBLIC) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
      // SPA fallback
      return send(res, 200, fs.readFileSync(path.join(PUBLIC, 'index.html')), MIME['.html']);
    }
    return send(res, 200, fs.readFileSync(full), MIME[path.extname(full)] || 'application/octet-stream');
  } catch (err) {
    console.error(err);
    return send(res, 500, { error: 'Something went wrong on the server.' });
  }
});
function getOrder(id) {
  const order = db.prepare('SELECT * FROM orders WHERE id=?').get(id);
  if (!order) return null;
  order.items = db.prepare('SELECT * FROM order_items WHERE order_id=?').all(id);
  return order;
}
server.listen(PORT, () => console.log(`🛒 Simple E-commerce Store running at http://localhost:${PORT}`));
