'use strict';
/**
 * CodeAlpha — Project Management Tool
 * Zero npm dependencies. Requires Node.js >= 22 (built-in node:sqlite).
 * Run:  node server.js   (or: npm start)
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const PORT = Number(process.env.PORT) || 3101;
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
const DB_PATH = path.join(DATA_DIR, 'app.db');
const AUTH_SECRET = process.env.AUTH_SECRET || 'codealpha-dev-secret-change-me-in-production';
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const STATUSES = ['todo', 'in_progress', 'done'];
const STATUS_LABELS = { todo: 'To Do', in_progress: 'In Progress', done: 'Done' };

fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(DB_PATH);
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS project_members (
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL DEFAULT 'member',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (project_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo','in_progress','done')),
    assignee_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    due_date TEXT,
    created_by INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

/* ---------------- password + token helpers ---------------- */
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}
function verifyPassword(password, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
}
function b64url(buf) { return Buffer.from(buf).toString('base64url'); }
function signToken(user) {
  const payload = b64url(JSON.stringify({ sub: user.id, email: user.email, exp: Date.now() + TOKEN_TTL_MS }));
  const sig = crypto.createHmac('sha256', AUTH_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}
function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expected = crypto.createHmac('sha256', AUTH_SECRET).update(payload).digest('base64url');
  const a = Buffer.from(sig), b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data.sub || !data.exp || data.exp < Date.now()) return null;
    return data;
  } catch { return null; }
}

/* ---------------- seed demo data (idempotent) ---------------- */
function seedDemo() {
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get('demo@example.com');
  if (existing) return;
  const info = db.prepare('INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)')
    .run('Demo User', 'demo@example.com', hashPassword('demo1234'));
  const demoId = Number(info.lastInsertRowid);
  const p = db.prepare('INSERT INTO projects (name, description, owner_id) VALUES (?, ?, ?)')
    .run('Website Relaunch', 'Sample project seeded for the demo account. Drag cards between columns, open a task to comment, or add a teammate by email.', demoId);
  const projectId = Number(p.lastInsertRowid);
  db.prepare('INSERT INTO project_members (project_id, user_id, role) VALUES (?, ?, ?)').run(projectId, demoId, 'owner');
  const insertTask = db.prepare(
    'INSERT INTO tasks (project_id, title, description, status, assignee_id, due_date, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)');
  const soon = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
  const t1 = insertTask.run(projectId, 'Design homepage hero', 'Draft the new hero section: headline, CTA and illustration direction.', 'todo', demoId, soon(3), demoId);
  insertTask.run(projectId, 'Write launch announcement', 'Blog post + social copy announcing the relaunch.', 'todo', null, soon(7), demoId);
  const t3 = insertTask.run(projectId, 'Build navigation component', 'Responsive header with mobile menu and active-link states.', 'in_progress', demoId, soon(1), demoId);
  insertTask.run(projectId, 'Set up project repository', 'Repo, README and branching conventions are in place.', 'done', demoId, soon(-2), demoId);
  insertTask.run(projectId, 'Collect brand assets', 'Logo files, colours and fonts gathered in the shared folder.', 'done', demoId, soon(-1), demoId);
  const insertComment = db.prepare('INSERT INTO comments (task_id, user_id, body) VALUES (?, ?, ?)');
  insertComment.run(Number(t1.lastInsertRowid), demoId, 'Let us keep the hero copy short — one line plus a subheading.');
  insertComment.run(Number(t3.lastInsertRowid), demoId, 'Mobile menu animation is working; checking keyboard navigation next.');
  console.log('Seeded demo account demo@example.com / demo1234 with a sample project.');
}
seedDemo();

/* ---------------- http helpers ---------------- */
function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 1_000_000) { reject(new Error('Body too large')); req.destroy(); }
    });
    req.on('end', () => {
      if (!data) return resolve({});
      try { resolve(JSON.parse(data)); } catch { reject(new Error('Invalid JSON body')); }
    });
    req.on('error', reject);
  });
}
const clean = (v, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, createdAt: u.created_at });

function requireAuth(req, res) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  const payload = verifyToken(token);
  if (!payload) { sendJson(res, 401, { error: 'Authentication required. Please log in.' }); return null; }
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.sub);
  if (!user) { sendJson(res, 401, { error: 'Account no longer exists.' }); return null; }
  return user;
}
function getProjectForMember(projectId, userId) {
  return db.prepare(`
    SELECT p.*, u.name AS owner_name,
      (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id) AS task_count,
      (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.status = 'done') AS done_count,
      (SELECT COUNT(*) FROM project_members m WHERE m.project_id = p.id) AS member_count
    FROM projects p JOIN users u ON u.id = p.owner_id
    JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = ?
    WHERE p.id = ?`).get(userId, projectId) || null;
}
function projectJson(p) {
  return {
    id: p.id, name: p.name, description: p.description, ownerId: p.owner_id,
    ownerName: p.owner_name, createdAt: p.created_at,
    taskCount: p.task_count, doneCount: p.done_count, memberCount: p.member_count,
  };
}
function taskJson(t) {
  return {
    id: t.id, projectId: t.project_id, title: t.title, description: t.description,
    status: t.status, statusLabel: STATUS_LABELS[t.status],
    assigneeId: t.assignee_id, assigneeName: t.assignee_name || null,
    dueDate: t.due_date, createdBy: t.created_by, createdAt: t.created_at, updatedAt: t.updated_at,
    commentCount: t.comment_count ?? 0,
  };
}
const TASK_SELECT = `
  SELECT t.*, a.name AS assignee_name,
    (SELECT COUNT(*) FROM comments c WHERE c.task_id = t.id) AS comment_count
  FROM tasks t LEFT JOIN users a ON a.id = t.assignee_id`;
function getTaskForMember(taskId, userId) {
  return db.prepare(`${TASK_SELECT}
    JOIN project_members pm ON pm.project_id = t.project_id AND pm.user_id = ?
    WHERE t.id = ?`).get(userId, taskId) || null;
}
function listMembers(projectId) {
  return db.prepare(`
    SELECT u.id, u.name, u.email, pm.role FROM project_members pm
    JOIN users u ON u.id = pm.user_id WHERE pm.project_id = ?
    ORDER BY CASE pm.role WHEN 'owner' THEN 0 ELSE 1 END, u.name`).all(projectId);
}

/* ---------------- API ---------------- */
async function handleApi(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean); // ['api', ...]
  const method = req.method;

  // --- Auth ---
  if (parts[1] === 'auth' && parts[2] === 'register' && method === 'POST') {
    const body = await readBody(req);
    const name = clean(body.name, 80), email = clean(body.email, 160).toLowerCase(), password = String(body.password || '');
    if (!name || !email || !password) return sendJson(res, 400, { error: 'Name, email and password are required.' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return sendJson(res, 400, { error: 'Please enter a valid email address.' });
    if (password.length < 6) return sendJson(res, 400, { error: 'Password must be at least 6 characters.' });
    if (db.prepare('SELECT id FROM users WHERE email = ?').get(email)) {
      return sendJson(res, 409, { error: 'An account with this email already exists. Try logging in.' });
    }
    const info = db.prepare('INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)')
      .run(name, email, hashPassword(password));
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(info.lastInsertRowid));
    return sendJson(res, 201, { token: signToken(user), user: publicUser(user) });
  }
  if (parts[1] === 'auth' && parts[2] === 'login' && method === 'POST') {
    const body = await readBody(req);
    const email = clean(body.email, 160).toLowerCase(), password = String(body.password || '');
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!user || !verifyPassword(password, user.password_hash)) {
      return sendJson(res, 401, { error: 'Invalid email or password.' });
    }
    return sendJson(res, 200, { token: signToken(user), user: publicUser(user) });
  }
  if (parts[1] === 'auth' && parts[2] === 'me' && method === 'GET') {
    const user = requireAuth(req, res); if (!user) return;
    return sendJson(res, 200, { user: publicUser(user) });
  }

  // Everything below requires auth.
  const user = requireAuth(req, res); if (!user) return;

  // --- Projects ---
  if (parts[1] === 'projects' && parts.length === 2 && method === 'GET') {
    const rows = db.prepare(`
      SELECT p.*, u.name AS owner_name,
        (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id) AS task_count,
        (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.status = 'done') AS done_count,
        (SELECT COUNT(*) FROM project_members m WHERE m.project_id = p.id) AS member_count
      FROM projects p JOIN users u ON u.id = p.owner_id
      JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = ?
      ORDER BY p.created_at DESC, p.id DESC`).all(user.id);
    return sendJson(res, 200, { projects: rows.map(projectJson) });
  }
  if (parts[1] === 'projects' && parts.length === 2 && method === 'POST') {
    const body = await readBody(req);
    const name = clean(body.name, 120), description = clean(body.description, 1000);
    if (!name) return sendJson(res, 400, { error: 'Project name is required.' });
    const info = db.prepare('INSERT INTO projects (name, description, owner_id) VALUES (?, ?, ?)')
      .run(name, description, user.id);
    const id = Number(info.lastInsertRowid);
    db.prepare('INSERT INTO project_members (project_id, user_id, role) VALUES (?, ?, ?)').run(id, user.id, 'owner');
    return sendJson(res, 201, { project: projectJson(getProjectForMember(id, user.id)) });
  }

  const projectId = parts[1] === 'projects' ? Number(parts[2]) : null;
  if (projectId) {
    const project = getProjectForMember(projectId, user.id);
    if (!project) return sendJson(res, 404, { error: 'Project not found (or you are not a member).' });

    if (parts.length === 3 && method === 'GET') {
      return sendJson(res, 200, { project: projectJson(project), members: listMembers(projectId) });
    }
    if (parts[3] === 'members' && method === 'GET') {
      return sendJson(res, 200, { members: listMembers(projectId) });
    }
    if (parts[3] === 'members' && method === 'POST') {
      const body = await readBody(req);
      const email = clean(body.email, 160).toLowerCase();
      if (!email) return sendJson(res, 400, { error: 'Member email is required.' });
      const member = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
      if (!member) return sendJson(res, 404, { error: 'No registered user with that email. Ask them to register first.' });
      const already = db.prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?').get(projectId, member.id);
      if (already) return sendJson(res, 409, { error: 'That user is already a member of this project.' });
      db.prepare('INSERT INTO project_members (project_id, user_id, role) VALUES (?, ?, ?)').run(projectId, member.id, 'member');
      return sendJson(res, 201, { members: listMembers(projectId) });
    }
    if ((parts[3] === 'tasks' || parts[3] === 'board') && method === 'GET') {
      const rows = db.prepare(`${TASK_SELECT} WHERE t.project_id = ? ORDER BY t.created_at ASC, t.id ASC`).all(projectId);
      const tasks = rows.map(taskJson);
      const board = { todo: [], in_progress: [], done: [] };
      for (const t of tasks) board[t.status].push(t);
      return sendJson(res, 200, { project: projectJson(project), members: listMembers(projectId), tasks, board });
    }
    if (parts[3] === 'tasks' && method === 'POST') {
      const body = await readBody(req);
      const title = clean(body.title, 200), description = clean(body.description, 2000);
      const status = STATUSES.includes(body.status) ? body.status : 'todo';
      const dueDate = clean(body.dueDate, 10) || null;
      if (!title) return sendJson(res, 400, { error: 'Task title is required.' });
      if (dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) return sendJson(res, 400, { error: 'Due date must be YYYY-MM-DD.' });
      let assigneeId = body.assigneeId ? Number(body.assigneeId) : null;
      if (assigneeId) {
        const ok = db.prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?').get(projectId, assigneeId);
        if (!ok) return sendJson(res, 400, { error: 'Assignee must be a member of this project.' });
      } else assigneeId = null;
      const info = db.prepare(
        'INSERT INTO tasks (project_id, title, description, status, assignee_id, due_date, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(projectId, title, description, status, assigneeId, dueDate, user.id);
      const task = db.prepare(`${TASK_SELECT} WHERE t.id = ?`).get(Number(info.lastInsertRowid));
      return sendJson(res, 201, { task: taskJson(task) });
    }
  }

  // --- Tasks (by id) ---
  const taskId = parts[1] === 'tasks' ? Number(parts[2]) : null;
  if (taskId) {
    const task = getTaskForMember(taskId, user.id);
    if (!task) return sendJson(res, 404, { error: 'Task not found (or you are not a project member).' });

    if (parts.length === 3 && method === 'GET') {
      const comments = db.prepare(`
        SELECT c.id, c.body, c.created_at, u.id AS user_id, u.name AS author_name
        FROM comments c JOIN users u ON u.id = c.user_id WHERE c.task_id = ? ORDER BY c.created_at ASC, c.id ASC`).all(taskId);
      return sendJson(res, 200, {
        task: taskJson(task),
        comments: comments.map((c) => ({ id: c.id, body: c.body, createdAt: c.created_at, authorId: c.user_id, authorName: c.author_name })),
      });
    }
    if (parts.length === 3 && method === 'PATCH') {
      const body = await readBody(req);
      const title = body.title !== undefined ? clean(body.title, 200) : task.title;
      const description = body.description !== undefined ? clean(body.description, 2000) : task.description;
      const status = body.status !== undefined ? body.status : task.status;
      const dueDate = body.dueDate !== undefined ? (clean(body.dueDate, 10) || null) : task.due_date;
      let assigneeId = body.assigneeId !== undefined ? (body.assigneeId ? Number(body.assigneeId) : null) : task.assignee_id;
      if (!title) return sendJson(res, 400, { error: 'Task title cannot be empty.' });
      if (!STATUSES.includes(status)) return sendJson(res, 400, { error: `Status must be one of: ${STATUSES.join(', ')}.` });
      if (dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) return sendJson(res, 400, { error: 'Due date must be YYYY-MM-DD.' });
      if (assigneeId) {
        const ok = db.prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?').get(task.project_id, assigneeId);
        if (!ok) return sendJson(res, 400, { error: 'Assignee must be a member of this project.' });
      }
      db.prepare(`UPDATE tasks SET title = ?, description = ?, status = ?, assignee_id = ?, due_date = ?,
                  updated_at = datetime('now') WHERE id = ?`)
        .run(title, description, status, assigneeId, dueDate, taskId);
      return sendJson(res, 200, { task: taskJson(getTaskForMember(taskId, user.id)) });
    }
    if (parts.length === 3 && method === 'DELETE') {
      db.prepare('DELETE FROM tasks WHERE id = ?').run(taskId);
      return sendJson(res, 200, { ok: true, deletedTaskId: taskId });
    }
    if (parts[3] === 'comments' && method === 'GET') {
      const comments = db.prepare(`
        SELECT c.id, c.body, c.created_at, u.id AS user_id, u.name AS author_name
        FROM comments c JOIN users u ON u.id = c.user_id WHERE c.task_id = ? ORDER BY c.created_at ASC, c.id ASC`).all(taskId);
      return sendJson(res, 200, {
        comments: comments.map((c) => ({ id: c.id, body: c.body, createdAt: c.created_at, authorId: c.user_id, authorName: c.author_name })),
      });
    }
    if (parts[3] === 'comments' && method === 'POST') {
      const body = await readBody(req);
      const text = clean(body.body, 2000);
      if (!text) return sendJson(res, 400, { error: 'Comment cannot be empty.' });
      const info = db.prepare('INSERT INTO comments (task_id, user_id, body) VALUES (?, ?, ?)').run(taskId, user.id, text);
      const c = db.prepare(`
        SELECT c.id, c.body, c.created_at, u.id AS user_id, u.name AS author_name
        FROM comments c JOIN users u ON u.id = c.user_id WHERE c.id = ?`).get(Number(info.lastInsertRowid));
      return sendJson(res, 201, {
        comment: { id: c.id, body: c.body, createdAt: c.created_at, authorId: c.user_id, authorName: c.author_name },
      });
    }
  }

  return sendJson(res, 404, { error: 'API route not found.' });
}

/* ---------------- static files ---------------- */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
};
function serveStatic(req, res, url) {
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/index.html';
  const filePath = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!filePath.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end('Forbidden'); }
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  try {
    if (url.pathname.startsWith('/api/')) await handleApi(req, res, url);
    else serveStatic(req, res, url);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) sendJson(res, 400, { error: err.message || 'Something went wrong.' });
  }
});
server.listen(PORT, () => {
  console.log(`Project Management Tool running at http://localhost:${PORT}`);
  console.log('Demo login: demo@example.com / demo1234');
});
