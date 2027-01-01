# Connect — Social Media Platform

A complete full-stack social media platform built for the **CodeAlpha Full Stack Development Internship**.

Users can register/login, edit their profile and bio, create and delete posts, view a feed, like/unlike posts, comment, follow/unfollow other users, search people, and view profiles with follower/following counts and that user's posts.

## Tech Stack

- **Node.js >= 22** (required — uses the built-in `node:sqlite` module)
- **Zero npm dependencies** — no `npm install` needed
  - Built-in `http` server + static file serving
  - Built-in `node:sqlite` (`DatabaseSync`) with database at `data/app.db` (created at runtime, gitignored)
  - `crypto.scrypt` password hashing
  - HMAC-signed Bearer tokens for authentication
- **Frontend:** plain HTML, CSS and vanilla JavaScript (`public/`)

## Setup & Run

Requires Node.js 22 or newer. Check with `node -v`.

```bash
# from this folder — no install step
node server.js
# or
npm start
```

Then open <http://localhost:3103>

To use a different port:

```bash
PORT=8080 node server.js
```

The SQLite database is created automatically at `data/app.db` on first run. Delete that file to reset the app to a fresh seeded state.

## Demo Accounts

Seeded automatically **only if the database is empty** (no duplicate seeding on restart). All demo accounts use the same password:

| Name | Email | Password |
|---|---|---|
| Demo User | `demo@example.com` | `demo1234` |
| Aisha Khan | `aisha@example.com` | `demo1234` |
| Rohan Mehta | `rohan@example.com` | `demo1234` |
| Priya Sharma | `priya@example.com` | `demo1234` |

Demo users come with sample posts, comments, likes and follows so the feed is alive on first login.

## Features

- **Auth:** register, login, current-user (`/me`), persistent login via Bearer token in `localStorage`
- **Profile:** editable name and bio, profile view with post/follower/following counts and the user's posts
- **Posts:** create posts (composer with character count), delete your own posts, feed of all posts newest-first with author, like count, comment count and whether you liked each post
- **Likes:** toggle like/unlike
- **Comments:** add and list comments per post
- **Follow system:** follow/unfollow toggle, follower/following counts, people list with live search and follow state
- **UI:** clean social layout — gradient header, composer, feed cards, people sidebar, profile view, responsive on mobile

## API

All API routes are JSON. Authenticated routes require header `Authorization: Bearer <token>`.

| Method | Route | Description |
|---|---|---|
| POST | `/api/auth/register` | Register `{name, email, password}` → `{token, user}` |
| POST | `/api/auth/login` | Login `{email, password}` → `{token, user}` |
| GET | `/api/auth/me` | Current user with counts |
| PATCH | `/api/profile` | Update own `{name, bio}` |
| GET | `/api/posts` | Feed: all posts, newest first (author, like/comment counts, `liked_by_me`) |
| POST | `/api/posts` | Create post `{content}` |
| DELETE | `/api/posts/:id` | Delete own post |
| POST | `/api/posts/:id/like` | Toggle like → `{liked, like_count}` |
| GET | `/api/posts/:id/comments` | List comments for a post |
| POST | `/api/posts/:id/comments` | Add comment `{content}` |
| GET | `/api/users?q=` | People list / search, with counts and follow state |
| GET | `/api/users/:id` | Profile: user info, counts, their posts |
| POST | `/api/users/:id/follow` | Toggle follow → `{following (bool), followers, following_count, posts}` |
| GET | `/api/health` | Health check |

Example:

```bash
curl -X POST http://localhost:3103/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"demo@example.com","password":"demo1234"}'
```

## Project Structure

```
CodeAlpha_SocialMediaPlatform/
├── package.json
├── server.js          # API + static server (Node built-ins only)
├── public/
│   ├── index.html
│   ├── app.js
│   └── style.css
├── data/              # runtime SQLite DB (gitignored)
├── .gitignore
└── README.md
```

## Screenshots

<!-- TODO: add screenshots here, e.g. ![Feed](screenshots/feed.png) -->
_Screenshots to be added: login page, feed, profile view._
