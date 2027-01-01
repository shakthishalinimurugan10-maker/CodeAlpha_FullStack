'use strict';
/**
 * CodeAlpha — Social Media Platform
 * Zero npm dependencies. Node.js >= 22 built-ins only:
 *  - http server + static files
 *  - node:sqlite (DatabaseSync) -> data/app.db
 *  - crypto.scrypt password hashing, HMAC Bearer tokens
 * Run: node server.js   (or npm start)   PORT env overrides 3103.
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const PORT = Number(process.env.PORT || 3103);
const ROOT = __dirname;
const PUBLIC = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'app.db'));
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  bio TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS posts(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS comments(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS likes(
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY(post_id, user_id)
);
CREATE TABLE IF NOT EXISTS follows(
  follower_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  following_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY(follower_id, following_id),
  CHECK(follower_id != following_id)
);
`);

// ---- auth helpers -------------------------------------------------------
const SECRET_FILE = path.join(DATA_DIR, '.secret');
let SECRET;
try { SECRET = fs.readFileSync(SECRET_FILE, 'utf8').trim(); } catch { SECRET = ''; }
if (!SECRET) { SECRET = crypto.randomBytes(32).toString('hex'); fs.writeFileSync(SECRET_FILE, SECRET, { mode: 0o600 }); }

function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pw, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}
function verifyPassword(pw, stored) {
  const [salt, hash] = String(stored || '').split(':');
  if (!salt || !hash) return false;
  const candidate = crypto.scryptSync(pw, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
}
const b64u = (s) => Buffer.from(s).toString('base64url');
function makeToken(user) {
  const payload = b64u(JSON.stringify({ sub: user.id, email: user.email, exp: Date.now() + 7 * 24 * 3600 * 1000 }));
  const sig = crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}
function authUser(req) {
  const m = /^Bearer\s+(.+)$/.exec(req.headers.authorization || '');
  if (!m) return null;
  const [payload, sig] = m[1].split('.');
  if (!payload || !sig) return null;
  const expected = crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  let data; try { data = JSON.parse(Buffer.from(payload, 'base64url').toString()); } catch { return null; }
  if (!data.sub || data.exp < Date.now()) return null;
  return db.prepare('SELECT id,name,email,bio,created_at FROM users WHERE id=?').get(data.sub) || null;
}

// ---- seed (only if DB empty) -------------------------------------------
function seed() {
  const { c } = db.prepare('SELECT COUNT(*) c FROM users').get();
  if (c > 0) return;
  const insU = db.prepare('INSERT INTO users(name,email,password_hash,bio) VALUES(?,?,?,?)');
  const demo = insU.run('Demo User', 'demo@example.com', hashPassword('demo1234'), 'Hello! I am the demo account. Exploring this social platform.').lastInsertRowid;
  const aisha = insU.run('Aisha Khan', 'aisha@example.com', hashPassword('demo1234'), 'Frontend developer • design lover • coffee first ☕').lastInsertRowid;
  const rohan = insU.run('Rohan Mehta', 'rohan@example.com', hashPassword('demo1234'), 'Building full-stack projects with Node.js.').lastInsertRowid;
  const priya = insU.run('Priya Sharma', 'priya@example.com', hashPassword('demo1234'), 'Photographer & traveller 📸').lastInsertRowid;
  const insP = db.prepare('INSERT INTO posts(user_id,content) VALUES(?,?)');
  const p1 = insP.run(aisha, 'Just shipped my first full-stack project! Learning in public really works 🚀').lastInsertRowid;
  const p2 = insP.run(rohan, 'Node.js built-ins are underrated — http, sqlite and crypto can build a whole app with zero dependencies.').lastInsertRowid;
  const p3 = insP.run(priya, 'Golden hour hits different. What is your favourite place to watch the sunset? 🌅').lastInsertRowid;
  insP.run(demo, 'Welcome to the platform! Create a post, like, comment and follow people from the sidebar.');
  const insC = db.prepare('INSERT INTO comments(post_id,user_id,content) VALUES(?,?,?)');
  insC.run(p1, rohan, 'Congrats! What did you build?');
  insC.run(p1, demo, 'Amazing work 👏');
  insC.run(p3, aisha, 'The beach, always!');
  const insL = db.prepare('INSERT OR IGNORE INTO likes(post_id,user_id) VALUES(?,?)');
  insL.run(p1, demo); insL.run(p1, rohan); insL.run(p2, demo); insL.run(p3, demo); insL.run(p3, aisha);
  const insF = db.prepare('INSERT OR IGNORE INTO follows(follower_id,following_id) VALUES(?,?)');
  insF.run(demo, aisha); insF.run(demo, rohan); insF.run(aisha, demo); insF.run(rohan, demo); insF.run(priya, aisha);
  console.log('Seeded demo users (demo@example.com / demo1234).');
}
seed();

// ---- helpers ------------------------------------------------------------
function send(res, status, body, type = 'application/json; charset=utf-8') {
  const data = type.startsWith('application/json') ? JSON.stringify(body) : body;
  res.writeHead(status, { 'Content-Type': type, 'Content-Length': Buffer.byteLength(data) });
  res.end(data);
}
const err = (res, status, message) => send(res, status, { error: message });
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (ch) => { size += ch.length; if (size > 1_000_000) { reject(new Error('Body too large')); req.destroy(); } else chunks.push(ch); });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString())); } catch { reject(new Error('Invalid JSON')); }
    });
    req.on('error', reject);
  });
}
const publicUser = (u) => u && ({ id: u.id, name: u.name, email: u.email, bio: u.bio || '', created_at: u.created_at });
function counts(userId) {
  const f = db.prepare('SELECT COUNT(*) c FROM follows WHERE following_id=?').get(userId).c;
  const g = db.prepare('SELECT COUNT(*) c FROM follows WHERE follower_id=?').get(userId).c;
  const p = db.prepare('SELECT COUNT(*) c FROM posts WHERE user_id=?').get(userId).c;
  return { followers: f, following: g, posts: p };
}
function postRows(meId, where = '', params = []) {
  return db.prepare(`
    SELECT p.id, p.content, p.created_at, p.user_id AS author_id,
           u.name AS author_name, u.email AS author_email,
           (SELECT COUNT(*) FROM likes l WHERE l.post_id=p.id) AS like_count,
           (SELECT COUNT(*) FROM comments c WHERE c.post_id=p.id) AS comment_count,
           EXISTS(SELECT 1 FROM likes l WHERE l.post_id=p.id AND l.user_id=?) AS liked_by_me
    FROM posts p JOIN users u ON u.id=p.user_id ${where}
    ORDER BY p.id DESC`).all(meId, ...params)
    .map((r) => ({ ...r, liked_by_me: !!r.liked_by_me }));
}
function userWithState(meId, u) {
  return { ...publicUser(u), ...counts(u.id),
    is_following: meId ? !!db.prepare('SELECT 1 FROM follows WHERE follower_id=? AND following_id=?').get(meId, u.id) : false,
    is_me: meId === u.id };
}

// ---- API ----------------------------------------------------------------
async function api(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean); // ['api',...]
  const method = req.method;
  let body = {};
  if (['POST', 'PATCH', 'PUT'].includes(method)) {
    try { body = await readBody(req); } catch (e) { return err(res, 400, e.message); }
  }
  const me = authUser(req);
  const needAuth = () => { if (!me) { err(res, 401, 'Login required'); return false; } return true; };

  // Auth
  if (url.pathname === '/api/auth/register' && method === 'POST') {
    const name = String(body.name || '').trim(), email = String(body.email || '').trim().toLowerCase(), pw = String(body.password || '');
    if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || pw.length < 6) return err(res, 400, 'Name, a valid email and a password of 6+ characters are required.');
    if (db.prepare('SELECT 1 FROM users WHERE email=?').get(email)) return err(res, 409, 'An account with this email already exists.');
    const id = db.prepare('INSERT INTO users(name,email,password_hash,bio) VALUES(?,?,?,?)')
      .run(name, email, hashPassword(pw), String(body.bio || '').trim().slice(0, 280)).lastInsertRowid;
    const user = db.prepare('SELECT * FROM users WHERE id=?').get(id);
    return send(res, 201, { token: makeToken(user), user: userWithState(user.id, user) });
  }
  if (url.pathname === '/api/auth/login' && method === 'POST') {
    const email = String(body.email || '').trim().toLowerCase(), pw = String(body.password || '');
    const user = db.prepare('SELECT * FROM users WHERE email=?').get(email);
    if (!user || !verifyPassword(pw, user.password_hash)) return err(res, 401, 'Invalid email or password.');
    return send(res, 200, { token: makeToken(user), user: userWithState(user.id, user) });
  }
  if (url.pathname === '/api/auth/me' && method === 'GET') {
    if (!needAuth()) return;
    return send(res, 200, { user: userWithState(me.id, me) });
  }
  if (url.pathname === '/api/profile' && method === 'PATCH') {
    if (!needAuth()) return;
    const name = body.name !== undefined ? String(body.name).trim() : me.name;
    const bio = body.bio !== undefined ? String(body.bio).trim().slice(0, 280) : me.bio;
    if (!name) return err(res, 400, 'Name cannot be empty.');
    db.prepare('UPDATE users SET name=?, bio=? WHERE id=?').run(name, bio, me.id);
    const user = db.prepare('SELECT id,name,email,bio,created_at FROM users WHERE id=?').get(me.id);
    return send(res, 200, { user: userWithState(me.id, user) });
  }

  // Feed / posts
  if (url.pathname === '/api/posts' && method === 'GET') {
    if (!needAuth()) return;
    return send(res, 200, { posts: postRows(me.id) });
  }
  if (url.pathname === '/api/posts' && method === 'POST') {
    if (!needAuth()) return;
    const content = String(body.content || '').trim();
    if (!content) return err(res, 400, 'Post content cannot be empty.');
    if (content.length > 1000) return err(res, 400, 'Post is too long (max 1000 characters).');
    const id = db.prepare('INSERT INTO posts(user_id,content) VALUES(?,?)').run(me.id, content).lastInsertRowid;
    return send(res, 201, { post: postRows(me.id, 'WHERE p.id=?', [id])[0] });
  }
  const postMatch = /^\/api\/posts\/(\d+)$/.exec(url.pathname);
  if (postMatch && method === 'DELETE') {
    if (!needAuth()) return;
    const post = db.prepare('SELECT * FROM posts WHERE id=?').get(Number(postMatch[1]));
    if (!post) return err(res, 404, 'Post not found.');
    if (post.user_id !== me.id) return err(res, 403, 'You can only delete your own posts.');
    db.prepare('DELETE FROM posts WHERE id=?').run(post.id);
    return send(res, 200, { ok: true, deleted: post.id });
  }
  const likeMatch = /^\/api\/posts\/(\d+)\/like$/.exec(url.pathname);
  if (likeMatch && method === 'POST') {
    if (!needAuth()) return;
    const id = Number(likeMatch[1]);
    if (!db.prepare('SELECT 1 FROM posts WHERE id=?').get(id)) return err(res, 404, 'Post not found.');
    const existing = db.prepare('SELECT 1 FROM likes WHERE post_id=? AND user_id=?').get(id, me.id);
    if (existing) db.prepare('DELETE FROM likes WHERE post_id=? AND user_id=?').run(id, me.id);
    else db.prepare('INSERT INTO likes(post_id,user_id) VALUES(?,?)').run(id, me.id);
    const like_count = db.prepare('SELECT COUNT(*) c FROM likes WHERE post_id=?').get(id).c;
    return send(res, 200, { post_id: id, liked: !existing, like_count });
  }
  const commentMatch = /^\/api\/posts\/(\d+)\/comments$/.exec(url.pathname);
  if (commentMatch && method === 'GET') {
    if (!needAuth()) return;
    const id = Number(commentMatch[1]);
    if (!db.prepare('SELECT 1 FROM posts WHERE id=?').get(id)) return err(res, 404, 'Post not found.');
    const comments = db.prepare(`SELECT c.id,c.content,c.created_at,c.user_id AS author_id,u.name AS author_name
      FROM comments c JOIN users u ON u.id=c.user_id WHERE c.post_id=? ORDER BY c.id ASC`).all(id);
    return send(res, 200, { comments });
  }
  if (commentMatch && method === 'POST') {
    if (!needAuth()) return;
    const id = Number(commentMatch[1]);
    const content = String(body.content || '').trim();
    if (!content) return err(res, 400, 'Comment cannot be empty.');
    if (!db.prepare('SELECT 1 FROM posts WHERE id=?').get(id)) return err(res, 404, 'Post not found.');
    const cid = db.prepare('INSERT INTO comments(post_id,user_id,content) VALUES(?,?,?)').run(id, me.id, content.slice(0, 500)).lastInsertRowid;
    const comment = db.prepare(`SELECT c.id,c.content,c.created_at,c.user_id AS author_id,u.name AS author_name
      FROM comments c JOIN users u ON u.id=c.user_id WHERE c.id=?`).get(cid);
    const comment_count = db.prepare('SELECT COUNT(*) c FROM comments WHERE post_id=?').get(id).c;
    return send(res, 201, { comment, comment_count });
  }

  // People / profiles / follow
  if (url.pathname === '/api/users' && method === 'GET') {
    if (!needAuth()) return;
    const q = String(url.searchParams.get('q') || '').trim();
    const rows = q
      ? db.prepare('SELECT id,name,email,bio,created_at FROM users WHERE name LIKE ? OR email LIKE ? ORDER BY name').all(`%${q}%`, `%${q}%`)
      : db.prepare('SELECT id,name,email,bio,created_at FROM users ORDER BY name').all();
    return send(res, 200, { users: rows.map((u) => userWithState(me.id, u)) });
  }
  const userMatch = /^\/api\/users\/(\d+)$/.exec(url.pathname);
  if (userMatch && method === 'GET') {
    if (!needAuth()) return;
    const u = db.prepare('SELECT id,name,email,bio,created_at FROM users WHERE id=?').get(Number(userMatch[1]));
    if (!u) return err(res, 404, 'User not found.');
    return send(res, 200, { user: userWithState(me.id, u), posts: postRows(me.id, 'WHERE p.user_id=?', [u.id]) });
  }
  const followMatch = /^\/api\/users\/(\d+)\/follow$/.exec(url.pathname);
  if (followMatch && method === 'POST') {
    if (!needAuth()) return;
    const id = Number(followMatch[1]);
    if (id === me.id) return err(res, 400, 'You cannot follow yourself.');
    if (!db.prepare('SELECT 1 FROM users WHERE id=?').get(id)) return err(res, 404, 'User not found.');
    const existing = db.prepare('SELECT 1 FROM follows WHERE follower_id=? AND following_id=?').get(me.id, id);
    if (existing) db.prepare('DELETE FROM follows WHERE follower_id=? AND following_id=?').run(me.id, id);
    else db.prepare('INSERT INTO follows(follower_id,following_id) VALUES(?,?)').run(me.id, id);
    const c = counts(id);
    return send(res, 200, { user_id: id, following: !existing, followers: c.followers, following_count: c.following, posts: c.posts });
  }

  if (url.pathname === '/api/health') return send(res, 200, { ok: true, app: 'codealpha-social-media-platform' });
  return err(res, 404, 'Not found');
}

// ---- static + server ----------------------------------------------------
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    const rel = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '');
    const file = path.join(PUBLIC, rel);
    if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      // SPA fallback
      return send(res, 200, fs.readFileSync(path.join(PUBLIC, 'index.html')), MIME['.html']);
    }
    return send(res, 200, fs.readFileSync(file), MIME[path.extname(file)] || 'application/octet-stream');
  } catch (e) {
    console.error(e);
    if (!res.headersSent) err(res, 500, 'Internal server error');
  }
});
server.listen(PORT, () => console.log(`Social Media Platform running at http://localhost:${PORT}`));
