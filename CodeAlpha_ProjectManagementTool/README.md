# Project Management Tool — CodeAlpha

A full-stack **Project Management Tool** built for the CodeAlpha Full Stack Development internship.

Users can register and log in, create projects, add teammates by email, and manage work on a
**To Do / In Progress / Done** kanban board. Tasks support an assignee, an optional due date,
editing, deletion, drag-and-drop (or move buttons) between columns, and comments.

## Tech stack

- **Node.js ≥ 22** (required — the app uses the built-in `node:sqlite` module)
- **Zero npm dependencies** — nothing to install
- Built-in `node:http` server serving a REST JSON API + static frontend
- **SQLite** persistence via `node:sqlite` (`DatabaseSync`), database file at `data/app.db` (created at runtime)
- Passwords hashed with `crypto.scrypt`; auth via HMAC-SHA256-signed Bearer tokens
- Vanilla HTML / CSS / JavaScript frontend (no build step)

## Setup & run

Prerequisite: [Node.js](https://nodejs.org) **version 22 or newer** (`node --version` to check).

```bash
# No install step — there are no dependencies.
node server.js
# or
npm start
```

Then open <http://localhost:3101> in your browser.

To use a different port:

```bash
PORT=8080 node server.js
```

Optional: set `AUTH_SECRET` in the environment to sign auth tokens with your own secret
(recommended outside local development):

```bash
AUTH_SECRET=some-long-random-string node server.js
```

The SQLite database is created automatically at `data/app.db` on first run and is gitignored,
so each clone starts with a fresh database (plus the seeded demo data below).

## Demo account

On first run (empty database) a demo account with a sample project and tasks is seeded:

| Email | Password |
|---|---|
| `demo@example.com` | `demo1234` |

Seeding is idempotent — restarting the server does not duplicate the demo account or project.
You can also register your own account from the Register tab, then add the demo user (or any
other registered user) to your project by email.

## Features

- **Auth** — register, log in, session restore; scrypt-hashed passwords; Bearer-token protection on all project/task routes
- **Projects** — create projects; the sidebar lists every project you own or are a member of, with task progress
- **Members** — add any registered user to a project by email; member list shown on the board
- **Kanban board** — To Do / In Progress / Done columns with live counts
- **Tasks** — create (title, description, assignee from project members, optional due date), edit, delete
- **Move tasks** — drag-and-drop cards between columns, or use the ← Move / Move → buttons
- **Comments** — open any task to read and post comments
- **Extras** — overdue due-date highlighting, comment counts on cards, responsive layout

## API overview

All API routes are JSON. Protected routes require an `Authorization: Bearer <token>` header
(the token is returned by register/login).

| Method | Route | Description |
|---|---|---|
| POST | `/api/auth/register` | Register `{name, email, password}` → `{token, user}` |
| POST | `/api/auth/login` | Log in `{email, password}` → `{token, user}` |
| GET | `/api/auth/me` | Current user from token |
| GET | `/api/projects` | List projects you own or belong to |
| POST | `/api/projects` | Create project `{name, description}` |
| GET | `/api/projects/:id` | One project + its members |
| GET | `/api/projects/:id/members` | List project members |
| POST | `/api/projects/:id/members` | Add member by email `{email}` |
| GET | `/api/projects/:id/board` | Board: project, members, tasks, tasks grouped by column |
| GET | `/api/projects/:id/tasks` | Same payload as `/board` |
| POST | `/api/projects/:id/tasks` | Create task `{title, description, status, assigneeId, dueDate}` |
| GET | `/api/tasks/:id` | One task + its comments |
| PATCH | `/api/tasks/:id` | Update task fields (including `status` to move it) |
| DELETE | `/api/tasks/:id` | Delete a task (and its comments) |
| GET | `/api/tasks/:id/comments` | List comments on a task |
| POST | `/api/tasks/:id/comments` | Add a comment `{body}` |

Task `status` is one of `todo`, `in_progress`, `done`. `dueDate` is `YYYY-MM-DD` or `null`.
Only project members can view or modify a project's tasks, and assignees must be project members.

Example:

```bash
TOKEN=$(curl -s -X POST localhost:3101/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"demo@example.com","password":"demo1234"}' | node -pe "JSON.parse(require('fs').readFileSync(0)).token")

curl -s localhost:3101/api/projects -H "Authorization: Bearer $TOKEN"
```

## Project structure

```
CodeAlpha_ProjectManagementTool/
├── package.json        # name, start script, Node >=22 engine
├── server.js           # HTTP server, REST API, SQLite, auth, demo seed
├── public/
│   ├── index.html      # auth screen, sidebar, kanban board, task modal
│   ├── app.js          # frontend logic (fetch API, drag-and-drop, comments)
│   └── style.css       # styling
├── data/               # app.db created here at runtime (gitignored)
├── .gitignore
└── README.md
```

## Screenshots

<!-- Add screenshots here before submitting, e.g.:
![Login screen](screenshots/login.png)
![Kanban board](screenshots/board.png)
![Task detail and comments](screenshots/task.png)
-->

_Screenshots to be added: login screen, kanban board, and task detail/comments view._
