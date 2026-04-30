const state = {
  token: localStorage.getItem("ttm_token") || "",
  user: null,
  view: "dashboard",
  authMode: "login",
  data: {
    dashboard: null,
    users: [],
    projects: [],
    tasks: []
  },
  message: ""
};

const statuses = ["todo", "in-progress", "review", "done"];
const priorities = ["low", "medium", "high"];
const app = document.querySelector("#app");

async function api(path, options = {}) {
  const res = await fetch(path, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}),
      ...(options.headers || {})
    }
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Request failed");
  return data;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function initials(name) {
  return String(name || "?").split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase();
}

function formatStatus(status) {
  return status.split("-").map(word => word[0].toUpperCase() + word.slice(1)).join(" ");
}

function roleBadge(role) {
  return `<span class="pill">${escapeHtml(role)}</span>`;
}

function setMessage(message, type = "success") {
  state.message = message ? `<p class="${type}">${escapeHtml(message)}</p>` : "";
}

async function bootstrap() {
  if (!state.token) return renderAuth();
  try {
    const { user } = await api("/api/auth/me");
    state.user = user;
    await loadData();
    renderApp();
  } catch {
    logout();
  }
}

async function loadData() {
  const [dashboard, users, projects, tasks] = await Promise.all([
    api("/api/dashboard"),
    api("/api/users"),
    api("/api/projects"),
    api("/api/tasks")
  ]);
  state.data.dashboard = dashboard;
  state.data.users = users.users;
  state.data.projects = projects.projects;
  state.data.tasks = tasks.tasks;
}

function renderAuth() {
  app.innerHTML = `
    <section class="auth-shell">
      <div class="auth-panel">
        <h1>Team Task Manager</h1>
        <p>Create projects, assign work, track overdue tasks, and keep admin and member access clean from one live full-stack app.</p>
      </div>
      <div class="auth-card">
        <div>
          <h2>${state.authMode === "login" ? "Welcome back" : "Create account"}</h2>
          <p class="muted">Demo admin: admin@example.com / Admin@123<br>Demo member: member@example.com / Member@123</p>
        </div>
        <div class="auth-tabs">
          <button class="${state.authMode === "login" ? "active" : ""}" data-auth-tab="login">Login</button>
          <button class="${state.authMode === "signup" ? "active" : ""}" data-auth-tab="signup">Signup</button>
        </div>
        ${state.message}
        <form id="authForm" class="stack">
          ${state.authMode === "signup" ? `
            <label>Name <input name="name" required placeholder="Your name"></label>
          ` : ""}
          <label>Email <input name="email" type="email" required placeholder="you@example.com"></label>
          <label>Password <input name="password" type="password" required minlength="6" placeholder="Minimum 6 characters"></label>
          ${state.authMode === "signup" ? `
            <label>Role
              <select name="role" id="signupRole">
                <option value="member">Member</option>
                <option value="admin">Admin</option>
              </select>
            </label>
            <label id="adminCodeWrap" hidden>Admin signup code <input name="adminCode" placeholder="ADMIN2026"></label>
          ` : ""}
          <button type="submit">${state.authMode === "login" ? "Login" : "Create account"}</button>
        </form>
      </div>
    </section>
  `;
}

function renderApp() {
  const isAdmin = state.user.role === "admin";
  app.innerHTML = `
    <section class="layout">
      <aside class="sidebar">
        <div class="brand">
          <strong>TeamTask</strong>
          <span>Project operations</span>
        </div>
        <nav class="nav">
          ${navButton("dashboard", "Dashboard")}
          ${navButton("projects", "Projects")}
          ${navButton("tasks", "Tasks")}
          ${isAdmin ? navButton("users", "Team") : ""}
        </nav>
        <button class="secondary" id="logoutBtn">Logout</button>
      </aside>
      <div class="main">
        <header class="topbar">
          <div>
            <h1>${escapeHtml(titleForView())}</h1>
            <p class="muted">${isAdmin ? "Admin access: manage projects, team assignments, and all tasks." : "Member access: view your projects and update assigned task status."}</p>
          </div>
          <div class="profile">
            <div class="avatar">${escapeHtml(initials(state.user.name))}</div>
            <div><strong>${escapeHtml(state.user.name)}</strong><br><span>${escapeHtml(state.user.email)} ${roleBadge(state.user.role)}</span></div>
          </div>
        </header>
        ${state.message}
        ${renderView()}
      </div>
    </section>
  `;
}

function navButton(view, label) {
  return `<button class="${state.view === view ? "active" : ""}" data-view="${view}">${label}</button>`;
}

function titleForView() {
  return { dashboard: "Dashboard", projects: "Projects", tasks: "Tasks", users: "Team Members" }[state.view];
}

function renderView() {
  if (state.view === "projects") return renderProjects();
  if (state.view === "tasks") return renderTasks();
  if (state.view === "users") return renderUsers();
  return renderDashboard();
}

function renderDashboard() {
  const d = state.data.dashboard;
  return `
    <section class="cards">
      <div class="card"><span class="muted">Projects</span><b>${d.totals.projects}</b></div>
      <div class="card"><span class="muted">Tasks</span><b>${d.totals.tasks}</b></div>
      <div class="card"><span class="muted">Overdue</span><b>${d.totals.overdue}</b></div>
      <div class="card"><span class="muted">Completed</span><b>${d.totals.completed}</b></div>
    </section>
    <section class="grid-2">
      <div class="table-wrap">
        <div class="section-title"><h2>Status Overview</h2></div>
        <table>
          <thead><tr><th>Status</th><th>Tasks</th></tr></thead>
          <tbody>
            ${statuses.map(status => `<tr><td><span class="pill ${status}">${formatStatus(status)}</span></td><td>${d.byStatus[status] || 0}</td></tr>`).join("")}
          </tbody>
        </table>
      </div>
      <div class="table-wrap">
        <div class="section-title"><h2>Upcoming Work</h2></div>
        <table>
          <thead><tr><th>Task</th><th>Due</th></tr></thead>
          <tbody>${d.upcoming.map(task => `<tr><td>${escapeHtml(task.title)}<br><span class="muted">${escapeHtml(task.projectName)}</span></td><td>${escapeHtml(task.dueDate || "No date")}</td></tr>`).join("") || emptyRow(2)}</tbody>
        </table>
      </div>
    </section>
  `;
}

function renderProjects() {
  const adminAction = state.user.role === "admin" ? `<button data-open-project>New Project</button>` : "";
  return `
    <section class="table-wrap">
      <div class="section-title"><h2>Project & Team Management</h2>${adminAction}</div>
      <table>
        <thead><tr><th>Project</th><th>Members</th><th>Tasks</th><th>Updated</th><th></th></tr></thead>
        <tbody>
          ${state.data.projects.map(project => `
            <tr>
              <td><strong>${escapeHtml(project.name)}</strong><br><span class="muted">${escapeHtml(project.description || "No description")}</span></td>
              <td>${project.members.map(member => escapeHtml(member.name)).join(", ")}</td>
              <td>${project.taskCount}</td>
              <td>${new Date(project.updatedAt).toLocaleDateString()}</td>
              <td>${state.user.role === "admin" ? `<button class="secondary icon" title="Edit project" data-edit-project="${project.id}">✎</button> <button class="danger icon" title="Delete project" data-delete-project="${project.id}">×</button>` : ""}</td>
            </tr>
          `).join("") || emptyRow(5)}
        </tbody>
      </table>
    </section>
  `;
}

function renderTasks() {
  const adminAction = state.user.role === "admin" ? `<button data-open-task>New Task</button>` : "";
  return `
    <section class="table-wrap">
      <div class="section-title"><h2>Task Creation, Assignment & Tracking</h2>${adminAction}</div>
      <table>
        <thead><tr><th>Task</th><th>Project</th><th>Assignee</th><th>Status</th><th>Priority</th><th>Due</th><th></th></tr></thead>
        <tbody>
          ${state.data.tasks.map(task => `
            <tr>
              <td><strong>${escapeHtml(task.title)}</strong><br><span class="muted">${escapeHtml(task.description || "No description")}</span></td>
              <td>${escapeHtml(task.projectName)}</td>
              <td>${escapeHtml(task.assignee?.name || "Unassigned")}</td>
              <td>${renderStatusControl(task)}</td>
              <td><span class="pill ${task.priority}">${escapeHtml(task.priority)}</span></td>
              <td>${escapeHtml(task.dueDate || "No date")}</td>
              <td>${state.user.role === "admin" ? `<button class="secondary icon" title="Edit task" data-edit-task="${task.id}">✎</button> <button class="danger icon" title="Delete task" data-delete-task="${task.id}">×</button>` : ""}</td>
            </tr>
          `).join("") || emptyRow(7)}
        </tbody>
      </table>
    </section>
  `;
}

function renderStatusControl(task) {
  const canUpdate = state.user.role === "admin" || task.assigneeId === state.user.id;
  if (!canUpdate) return `<span class="pill ${task.status}">${formatStatus(task.status)}</span>`;
  return `
    <select data-task-status="${task.id}" aria-label="Update status">
      ${statuses.map(status => `<option value="${status}" ${task.status === status ? "selected" : ""}>${formatStatus(status)}</option>`).join("")}
    </select>
  `;
}

function renderUsers() {
  return `
    <section class="table-wrap">
      <div class="section-title"><h2>Registered Users</h2></div>
      <table>
        <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Joined</th></tr></thead>
        <tbody>
          ${state.data.users.map(user => `<tr><td>${escapeHtml(user.name)}</td><td>${escapeHtml(user.email)}</td><td>${roleBadge(user.role)}</td><td>${new Date(user.createdAt).toLocaleDateString()}</td></tr>`).join("")}
        </tbody>
      </table>
    </section>
  `;
}

function emptyRow(cols) {
  return `<tr><td colspan="${cols}" class="muted">No records yet.</td></tr>`;
}

function projectModal(project = null) {
  const selected = new Set(project?.memberIds || [state.user.id]);
  return `
    <div class="modal-backdrop" data-close-modal>
      <form class="modal stack" id="projectForm" data-id="${project?.id || ""}">
        <div class="section-title">
          <h2>${project ? "Edit Project" : "New Project"}</h2>
          <button type="button" class="secondary icon" data-close-modal>×</button>
        </div>
        <label>Project name <input name="name" required value="${escapeHtml(project?.name || "")}"></label>
        <label>Description <textarea name="description">${escapeHtml(project?.description || "")}</textarea></label>
        <label>Members</label>
        <div class="checkbox-list">
          ${state.data.users.map(user => `
            <label class="check"><input type="checkbox" name="memberIds" value="${user.id}" ${selected.has(user.id) ? "checked" : ""}> ${escapeHtml(user.name)} (${escapeHtml(user.role)})</label>
          `).join("")}
        </div>
        <div class="row"><button type="submit">Save Project</button><button type="button" class="secondary" data-close-modal>Cancel</button></div>
      </form>
    </div>
  `;
}

function taskModal(task = null) {
  return `
    <div class="modal-backdrop" data-close-modal>
      <form class="modal stack" id="taskForm" data-id="${task?.id || ""}">
        <div class="section-title">
          <h2>${task ? "Edit Task" : "New Task"}</h2>
          <button type="button" class="secondary icon" data-close-modal>×</button>
        </div>
        <div class="form-grid">
          <label class="full">Title <input name="title" required value="${escapeHtml(task?.title || "")}"></label>
          <label class="full">Description <textarea name="description">${escapeHtml(task?.description || "")}</textarea></label>
          <label>Project
            <select name="projectId" required>
              ${state.data.projects.map(project => `<option value="${project.id}" ${task?.projectId === project.id ? "selected" : ""}>${escapeHtml(project.name)}</option>`).join("")}
            </select>
          </label>
          <label>Assignee
            <select name="assigneeId" required>
              ${state.data.users.map(user => `<option value="${user.id}" ${task?.assigneeId === user.id ? "selected" : ""}>${escapeHtml(user.name)}</option>`).join("")}
            </select>
          </label>
          <label>Status
            <select name="status">${statuses.map(status => `<option value="${status}" ${task?.status === status ? "selected" : ""}>${formatStatus(status)}</option>`).join("")}</select>
          </label>
          <label>Priority
            <select name="priority">${priorities.map(priority => `<option value="${priority}" ${task?.priority === priority ? "selected" : ""}>${priority}</option>`).join("")}</select>
          </label>
          <label>Due date <input name="dueDate" type="date" value="${escapeHtml(task?.dueDate || "")}"></label>
        </div>
        <div class="row"><button type="submit">Save Task</button><button type="button" class="secondary" data-close-modal>Cancel</button></div>
      </form>
    </div>
  `;
}

async function refresh(message = "") {
  await loadData();
  setMessage(message);
  renderApp();
}

function logout() {
  localStorage.removeItem("ttm_token");
  state.token = "";
  state.user = null;
  setMessage("");
  renderAuth();
}

document.addEventListener("click", async event => {
  const authTab = event.target.closest("[data-auth-tab]");
  if (authTab) {
    state.authMode = authTab.dataset.authTab;
    setMessage("");
    renderAuth();
  }

  const nav = event.target.closest("[data-view]");
  if (nav) {
    state.view = nav.dataset.view;
    setMessage("");
    renderApp();
  }

  if (event.target.closest("#logoutBtn")) logout();

  if (event.target.closest("[data-open-project]")) app.insertAdjacentHTML("beforeend", projectModal());
  if (event.target.closest("[data-open-task]")) app.insertAdjacentHTML("beforeend", taskModal());

  const editProject = event.target.closest("[data-edit-project]");
  if (editProject) {
    const project = state.data.projects.find(item => item.id === editProject.dataset.editProject);
    app.insertAdjacentHTML("beforeend", projectModal(project));
  }

  const editTask = event.target.closest("[data-edit-task]");
  if (editTask) {
    const task = state.data.tasks.find(item => item.id === editTask.dataset.editTask);
    app.insertAdjacentHTML("beforeend", taskModal(task));
  }

  const deleteProject = event.target.closest("[data-delete-project]");
  if (deleteProject && confirm("Delete this project and its tasks?")) {
    await api(`/api/projects/${deleteProject.dataset.deleteProject}`, { method: "DELETE" });
    await refresh("Project deleted");
  }

  const deleteTask = event.target.closest("[data-delete-task]");
  if (deleteTask && confirm("Delete this task?")) {
    await api(`/api/tasks/${deleteTask.dataset.deleteTask}`, { method: "DELETE" });
    await refresh("Task deleted");
  }

  if (event.target.matches("[data-close-modal]")) {
    event.target.closest(".modal-backdrop")?.remove();
  }
});

document.addEventListener("change", async event => {
  if (event.target.id === "signupRole") {
    document.querySelector("#adminCodeWrap").hidden = event.target.value !== "admin";
  }

  const statusSelect = event.target.closest("[data-task-status]");
  if (statusSelect) {
    try {
      await api(`/api/tasks/${statusSelect.dataset.taskStatus}`, {
        method: "PUT",
        body: JSON.stringify({ status: statusSelect.value })
      });
      await refresh("Task status updated");
    } catch (error) {
      setMessage(error.message, "error");
      renderApp();
    }
  }
});

document.addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.target;
  const data = Object.fromEntries(new FormData(form).entries());

  try {
    if (form.id === "authForm") {
      const endpoint = state.authMode === "login" ? "/api/auth/login" : "/api/auth/signup";
      const result = await api(endpoint, { method: "POST", body: JSON.stringify(data) });
      state.token = result.token;
      state.user = result.user;
      localStorage.setItem("ttm_token", state.token);
      await refresh("Signed in successfully");
      return;
    }

    if (form.id === "projectForm") {
      data.memberIds = new FormData(form).getAll("memberIds");
      const id = form.dataset.id;
      await api(id ? `/api/projects/${id}` : "/api/projects", {
        method: id ? "PUT" : "POST",
        body: JSON.stringify(data)
      });
      form.closest(".modal-backdrop").remove();
      await refresh("Project saved");
      return;
    }

    if (form.id === "taskForm") {
      const id = form.dataset.id;
      await api(id ? `/api/tasks/${id}` : "/api/tasks", {
        method: id ? "PUT" : "POST",
        body: JSON.stringify(data)
      });
      form.closest(".modal-backdrop").remove();
      await refresh("Task saved");
    }
  } catch (error) {
    setMessage(error.message, "error");
    if (state.user) renderApp();
    else renderAuth();
  }
});

bootstrap();
