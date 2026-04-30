# Team Task Manager

Full-stack assignment project by **Bhumika Wadhwa** for creating projects, assigning tasks, tracking status and overdue work, and enforcing role-based access control.

This is a custom implementation built with Node.js REST APIs, a lightweight JSON document database, and a responsive vanilla HTML/CSS/JavaScript frontend.

## Features

- Signup and login with password hashing and signed bearer sessions
- Admin and member roles
- Admin project and team membership management
- Admin task creation, assignment, editing, and deletion
- Member task visibility limited to assigned work
- Member status updates for assigned tasks
- Dashboard totals for projects, tasks, completed tasks, overdue tasks, and status counts
- REST APIs backed by a document-style JSON database in `data/db.json`

## Original Implementation Notes

- Backend is implemented directly with Node's `http`, `fs`, `crypto`, and `url` modules.
- Authentication uses salted PBKDF2 password hashing and signed bearer tokens.
- Role-based access control is enforced at API level for admin-only project/task management.
- Members can only view assigned tasks and update their own task statuses.
- The frontend is hand-written without copied templates or UI frameworks.
- Railway support is included through `process.env.PORT` and optional persistent volume storage.

## Run Locally

```bash
npm start
```

Open `http://localhost:3000`.

Demo accounts are created automatically on first run:

- Admin: `admin@example.com` / `Admin@123`
- Member: `member@example.com` / `Member@123`

Admin signup code: `ADMIN2026`

## REST API

- `POST /api/auth/signup`
- `POST /api/auth/login`
- `GET /api/auth/me`
- `GET /api/users`
- `GET /api/dashboard`
- `GET /api/projects`
- `POST /api/projects`
- `PUT /api/projects/:id`
- `DELETE /api/projects/:id`
- `GET /api/tasks`
- `POST /api/tasks`
- `PUT /api/tasks/:id`
- `DELETE /api/tasks/:id`

## Railway Deployment

1. Push this folder to GitHub.
2. Create a new Railway project from the GitHub repo.
3. Set environment variables:
   - `SESSION_SECRET`: any long random string
   - `ADMIN_SIGNUP_CODE`: your admin invite code
4. Optional but recommended: add a Railway volume and mount it, or set `DATA_DIR` to the mounted folder, so `data/db.json` persists across restarts.
5. Railway will run `npm start` automatically.

The app uses `process.env.PORT`, so it works with Railway's assigned port.
