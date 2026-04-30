const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { URL } = require("url");

const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || path.join(__dirname, "data");
const DB_FILE = path.join(DATA_DIR, "db.json");
const PUBLIC_DIR = path.join(__dirname, "public");
const SESSION_SECRET = process.env.SESSION_SECRET || "replace-this-secret-before-production";
const ADMIN_SIGNUP_CODE = process.env.ADMIN_SIGNUP_CODE || "ADMIN2026";

const taskStatuses = ["todo", "in-progress", "review", "done"];
const roles = ["admin", "member"];

function ensureDatabase() {
  fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
  if (!fs.existsSync(DB_FILE)) {
    const now = new Date().toISOString();
    const admin = createUserRecord({
      name: "Demo Admin",
      email: "admin@example.com",
      password: "Admin@123",
      role: "admin",
      now
    });
    const member = createUserRecord({
      name: "Demo Member",
      email: "member@example.com",
      password: "Member@123",
      role: "member",
      now
    });
    const projectId = id("prj");
    const taskId = id("tsk");
    writeDb({
      users: [admin, member],
      projects: [
        {
          id: projectId,
          name: "Railway Launch",
          description: "Prepare the team task manager for submission and deployment.",
          ownerId: admin.id,
          memberIds: [admin.id, member.id],
          createdAt: now,
          updatedAt: now
        }
      ],
      tasks: [
        {
          id: taskId,
          projectId,
          title: "Finalize deployment checklist",
          description: "Confirm environment variables, live URL, and demo credentials.",
          assigneeId: member.id,
          creatorId: admin.id,
          status: "in-progress",
          priority: "high",
          dueDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
          createdAt: now,
          updatedAt: now
        }
      ]
    });
  }
}

function readDb() {
  ensureDatabase();
  return JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
}

function writeDb(db) {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}

function id(prefix) {
  return `${prefix}_${crypto.randomBytes(8).toString("hex")}`;
}

function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  const hash = crypto.pbkdf2Sync(password, salt, 120000, 32, "sha256").toString("hex");
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, expected] = String(stored).split(":");
  const actual = hashPassword(password, salt).split(":")[1];
  return crypto.timingSafeEqual(Buffer.from(actual), Buffer.from(expected));
}

function createUserRecord({ name, email, password, role, now = new Date().toISOString() }) {
  return {
    id: id("usr"),
    name: name.trim(),
    email: email.trim().toLowerCase(),
    passwordHash: hashPassword(password),
    role,
    createdAt: now,
    updatedAt: now
  };
}

function publicUser(user) {
  if (!user) return null;
  const { passwordHash, ...safeUser } = user;
  return safeUser;
}

function signToken(user) {
  const payload = Buffer.from(JSON.stringify({
    sub: user.id,
    role: user.role,
    exp: Date.now() + 1000 * 60 * 60 * 24 * 7
  })).toString("base64url");
  const signature = crypto.createHmac("sha256", SESSION_SECRET).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

function verifyToken(token) {
  try {
    if (!token || !token.includes(".")) return null;
    const [payload, signature] = token.split(".");
    const expected = crypto.createHmac("sha256", SESSION_SECRET).update(payload).digest("base64url");
    if (signature.length !== expected.length) return null;
    if (!crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null;
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (data.exp < Date.now()) return null;
    return data;
  } catch {
    return null;
  }
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { "Content-Type": "application/json", ...headers });
  res.end(JSON.stringify(body));
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", chunk => {
      raw += chunk;
      if (raw.length > 1_000_000) {
        reject(new Error("Request body is too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error("Invalid JSON body"));
      }
    });
  });
}

function getAuthUser(req, db) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  const session = verifyToken(token);
  if (!session) return null;
  return db.users.find(user => user.id === session.sub) || null;
}

function requireAuth(req, res, db) {
  const user = getAuthUser(req, db);
  if (!user) {
    send(res, 401, { error: "Authentication required" });
    return null;
  }
  return user;
}

function requireAdmin(req, res, db) {
  const user = requireAuth(req, res, db);
  if (!user) return null;
  if (user.role !== "admin") {
    send(res, 403, { error: "Admin access required" });
    return null;
  }
  return user;
}

function validateRequired(body, fields) {
  const missing = fields.filter(field => !String(body[field] || "").trim());
  return missing.length ? `${missing.join(", ")} required` : "";
}

function isProjectMember(project, userId) {
  return project && project.memberIds.includes(userId);
}

function canSeeProject(project, user) {
  return user.role === "admin" || isProjectMember(project, user.id);
}

function enrichTask(task, db) {
  const project = db.projects.find(item => item.id === task.projectId);
  const assignee = db.users.find(item => item.id === task.assigneeId);
  const creator = db.users.find(item => item.id === task.creatorId);
  return {
    ...task,
    projectName: project ? project.name : "Deleted project",
    assignee: publicUser(assignee),
    creator: publicUser(creator)
  };
}

function dashboardFor(user, db) {
  const visibleProjects = db.projects.filter(project => canSeeProject(project, user));
  const visibleProjectIds = new Set(visibleProjects.map(project => project.id));
  const visibleTasks = db.tasks.filter(task => {
    if (!visibleProjectIds.has(task.projectId)) return false;
    return user.role === "admin" || task.assigneeId === user.id;
  });
  const today = new Date().toISOString().slice(0, 10);
  const byStatus = taskStatuses.reduce((acc, status) => {
    acc[status] = visibleTasks.filter(task => task.status === status).length;
    return acc;
  }, {});
  return {
    totals: {
      projects: visibleProjects.length,
      tasks: visibleTasks.length,
      overdue: visibleTasks.filter(task => task.dueDate && task.dueDate < today && task.status !== "done").length,
      completed: visibleTasks.filter(task => task.status === "done").length
    },
    byStatus,
    upcoming: visibleTasks
      .filter(task => task.status !== "done")
      .sort((a, b) => String(a.dueDate || "9999").localeCompare(String(b.dueDate || "9999")))
      .slice(0, 6)
      .map(task => enrichTask(task, db))
  };
}

async function handleApi(req, res, url) {
  const db = readDb();
  const method = req.method;
  const parts = url.pathname.split("/").filter(Boolean);

  try {
    if (method === "POST" && url.pathname === "/api/auth/signup") {
      const body = await parseBody(req);
      const error = validateRequired(body, ["name", "email", "password", "role"]);
      if (error) return send(res, 400, { error });
      const email = String(body.email).trim().toLowerCase();
      if (!/^\S+@\S+\.\S+$/.test(email)) return send(res, 400, { error: "Valid email required" });
      if (String(body.password).length < 6) return send(res, 400, { error: "Password must be at least 6 characters" });
      if (!roles.includes(body.role)) return send(res, 400, { error: "Role must be admin or member" });
      if (body.role === "admin" && body.adminCode !== ADMIN_SIGNUP_CODE) return send(res, 403, { error: "Valid admin signup code required" });
      if (db.users.some(user => user.email === email)) return send(res, 409, { error: "Email already registered" });
      const user = createUserRecord({ name: body.name, email, password: body.password, role: body.role });
      db.users.push(user);
      writeDb(db);
      return send(res, 201, { user: publicUser(user), token: signToken(user) });
    }

    if (method === "POST" && url.pathname === "/api/auth/login") {
      const body = await parseBody(req);
      const user = db.users.find(item => item.email === String(body.email || "").trim().toLowerCase());
      if (!user || !verifyPassword(String(body.password || ""), user.passwordHash)) return send(res, 401, { error: "Invalid email or password" });
      return send(res, 200, { user: publicUser(user), token: signToken(user) });
    }

    if (method === "GET" && url.pathname === "/api/auth/me") {
      const user = requireAuth(req, res, db);
      if (!user) return;
      return send(res, 200, { user: publicUser(user) });
    }

    if (method === "GET" && url.pathname === "/api/users") {
      const user = requireAuth(req, res, db);
      if (!user) return;
      return send(res, 200, { users: db.users.map(publicUser) });
    }

    if (method === "GET" && url.pathname === "/api/dashboard") {
      const user = requireAuth(req, res, db);
      if (!user) return;
      return send(res, 200, dashboardFor(user, db));
    }

    if (method === "GET" && url.pathname === "/api/projects") {
      const user = requireAuth(req, res, db);
      if (!user) return;
      const projects = db.projects
        .filter(project => canSeeProject(project, user))
        .map(project => ({
          ...project,
          members: project.memberIds.map(id => publicUser(db.users.find(member => member.id === id))).filter(Boolean),
          taskCount: db.tasks.filter(task => task.projectId === project.id).length
        }));
      return send(res, 200, { projects });
    }

    if (method === "POST" && url.pathname === "/api/projects") {
      const user = requireAdmin(req, res, db);
      if (!user) return;
      const body = await parseBody(req);
      const error = validateRequired(body, ["name"]);
      if (error) return send(res, 400, { error });
      const memberIds = Array.isArray(body.memberIds) ? body.memberIds.filter(id => db.users.some(user => user.id === id)) : [];
      const project = {
        id: id("prj"),
        name: body.name.trim(),
        description: String(body.description || "").trim(),
        ownerId: user.id,
        memberIds: [...new Set([user.id, ...memberIds])],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      db.projects.push(project);
      writeDb(db);
      return send(res, 201, { project });
    }

    if (parts[0] === "api" && parts[1] === "projects" && parts[2] && method === "PUT") {
      const user = requireAdmin(req, res, db);
      if (!user) return;
      const project = db.projects.find(item => item.id === parts[2]);
      if (!project) return send(res, 404, { error: "Project not found" });
      const body = await parseBody(req);
      if (body.name !== undefined && !String(body.name).trim()) return send(res, 400, { error: "Project name cannot be empty" });
      const memberIds = Array.isArray(body.memberIds) ? body.memberIds.filter(id => db.users.some(user => user.id === id)) : project.memberIds;
      project.name = body.name ? body.name.trim() : project.name;
      project.description = body.description !== undefined ? String(body.description).trim() : project.description;
      project.memberIds = [...new Set([project.ownerId, ...memberIds])];
      project.updatedAt = new Date().toISOString();
      writeDb(db);
      return send(res, 200, { project });
    }

    if (parts[0] === "api" && parts[1] === "projects" && parts[2] && method === "DELETE") {
      const user = requireAdmin(req, res, db);
      if (!user) return;
      const exists = db.projects.some(project => project.id === parts[2]);
      if (!exists) return send(res, 404, { error: "Project not found" });
      db.projects = db.projects.filter(project => project.id !== parts[2]);
      db.tasks = db.tasks.filter(task => task.projectId !== parts[2]);
      writeDb(db);
      return send(res, 200, { ok: true });
    }

    if (method === "GET" && url.pathname === "/api/tasks") {
      const user = requireAuth(req, res, db);
      if (!user) return;
      const tasks = db.tasks.filter(task => {
        const project = db.projects.find(item => item.id === task.projectId);
        if (!canSeeProject(project, user)) return false;
        if (user.role === "admin") return true;
        return task.assigneeId === user.id;
      });
      return send(res, 200, { tasks: tasks.map(task => enrichTask(task, db)) });
    }

    if (method === "POST" && url.pathname === "/api/tasks") {
      const user = requireAdmin(req, res, db);
      if (!user) return;
      const body = await parseBody(req);
      const error = validateRequired(body, ["title", "projectId", "assigneeId", "status"]);
      if (error) return send(res, 400, { error });
      const project = db.projects.find(item => item.id === body.projectId);
      if (!project) return send(res, 400, { error: "Project does not exist" });
      if (!project.memberIds.includes(body.assigneeId)) return send(res, 400, { error: "Assignee must belong to the selected project" });
      if (!taskStatuses.includes(body.status)) return send(res, 400, { error: "Invalid status" });
      const now = new Date().toISOString();
      const task = {
        id: id("tsk"),
        projectId: body.projectId,
        title: body.title.trim(),
        description: String(body.description || "").trim(),
        assigneeId: body.assigneeId,
        creatorId: user.id,
        status: body.status,
        priority: ["low", "medium", "high"].includes(body.priority) ? body.priority : "medium",
        dueDate: body.dueDate || "",
        createdAt: now,
        updatedAt: now
      };
      db.tasks.push(task);
      writeDb(db);
      return send(res, 201, { task: enrichTask(task, db) });
    }

    if (parts[0] === "api" && parts[1] === "tasks" && parts[2] && method === "PUT") {
      const user = requireAuth(req, res, db);
      if (!user) return;
      const task = db.tasks.find(item => item.id === parts[2]);
      if (!task) return send(res, 404, { error: "Task not found" });
      const project = db.projects.find(item => item.id === task.projectId);
      if (!canSeeProject(project, user)) return send(res, 403, { error: "You cannot access this task" });
      const body = await parseBody(req);

      if (user.role !== "admin") {
        if (task.assigneeId !== user.id) return send(res, 403, { error: "Only your assigned tasks can be updated" });
        if (!taskStatuses.includes(body.status)) return send(res, 400, { error: "Invalid status" });
        task.status = body.status;
      } else {
        if (body.title !== undefined && !String(body.title).trim()) return send(res, 400, { error: "Task title cannot be empty" });
        if (body.projectId && !db.projects.some(project => project.id === body.projectId)) return send(res, 400, { error: "Project does not exist" });
        if (body.status && !taskStatuses.includes(body.status)) return send(res, 400, { error: "Invalid status" });
        const nextProject = db.projects.find(project => project.id === (body.projectId || task.projectId));
        if (body.assigneeId && !nextProject.memberIds.includes(body.assigneeId)) return send(res, 400, { error: "Assignee must belong to the selected project" });
        task.title = body.title ? body.title.trim() : task.title;
        task.description = body.description !== undefined ? String(body.description).trim() : task.description;
        task.projectId = body.projectId || task.projectId;
        task.assigneeId = body.assigneeId || task.assigneeId;
        task.status = body.status || task.status;
        task.priority = ["low", "medium", "high"].includes(body.priority) ? body.priority : task.priority;
        task.dueDate = body.dueDate !== undefined ? body.dueDate : task.dueDate;
      }
      task.updatedAt = new Date().toISOString();
      writeDb(db);
      return send(res, 200, { task: enrichTask(task, db) });
    }

    if (parts[0] === "api" && parts[1] === "tasks" && parts[2] && method === "DELETE") {
      const user = requireAdmin(req, res, db);
      if (!user) return;
      const exists = db.tasks.some(task => task.id === parts[2]);
      if (!exists) return send(res, 404, { error: "Task not found" });
      db.tasks = db.tasks.filter(task => task.id !== parts[2]);
      writeDb(db);
      return send(res, 200, { ok: true });
    }

    return send(res, 404, { error: "API route not found" });
  } catch (error) {
    return send(res, 400, { error: error.message || "Request failed" });
  }
}

function serveStatic(req, res, url) {
  const requested = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
  const filePath = path.normalize(path.join(PUBLIC_DIR, requested));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end("Forbidden");
  }
  fs.readFile(filePath, (err, content) => {
    if (err) {
      fs.readFile(path.join(PUBLIC_DIR, "index.html"), (indexErr, indexContent) => {
        if (indexErr) {
          res.writeHead(404);
          return res.end("Not found");
        }
        res.writeHead(200, { "Content-Type": "text/html" });
        res.end(indexContent);
      });
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const types = {
      ".html": "text/html",
      ".css": "text/css",
      ".js": "application/javascript",
      ".json": "application/json",
      ".svg": "image/svg+xml"
    };
    res.writeHead(200, { "Content-Type": types[ext] || "application/octet-stream" });
    res.end(content);
  });
}

ensureDatabase();

http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.pathname.startsWith("/api/")) {
    handleApi(req, res, url);
  } else {
    serveStatic(req, res, url);
  }
}).listen(PORT, () => {
  console.log(`Team Task Manager running on http://localhost:${PORT}`);
});
