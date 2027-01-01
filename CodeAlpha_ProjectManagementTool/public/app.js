'use strict';
const $ = (id) => document.getElementById(id);
const STATUSES = ['todo', 'in_progress', 'done'];
const STATUS_LABELS = { todo: 'To Do', in_progress: 'In Progress', done: 'Done' };

let token = localStorage.getItem('pmt_token') || null;
let currentUser = null;
let projects = [];
let currentProject = null;
let members = [];
let tasks = [];
let openTaskId = null;
let authMode = 'login';

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
async function api(path, options = {}) {
  const res = await fetch(path, {
    method: options.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}
function showError(id, msg) {
  const el = $(id);
  el.textContent = msg || '';
  el.classList.toggle('hidden', !msg);
}

/* ---------- auth ---------- */
function setAuthMode(mode) {
  authMode = mode;
  $('tabLogin').classList.toggle('active', mode === 'login');
  $('tabRegister').classList.toggle('active', mode === 'register');
  $('nameField').classList.toggle('hidden', mode === 'login');
  $('authSubmit').textContent = mode === 'login' ? 'Log in' : 'Create account';
  $('authPassword').autocomplete = mode === 'login' ? 'current-password' : 'new-password';
  showError('authError', '');
}
$('tabLogin').onclick = () => setAuthMode('login');
$('tabRegister').onclick = () => setAuthMode('register');
$('demoBtn').onclick = () => {
  setAuthMode('login');
  $('authEmail').value = 'demo@example.com';
  $('authPassword').value = 'demo1234';
  $('authForm').requestSubmit();
};
$('authForm').onsubmit = async (e) => {
  e.preventDefault();
  showError('authError', '');
  try {
    const body = { email: $('authEmail').value.trim(), password: $('authPassword').value };
    if (authMode === 'register') body.name = $('authName').value.trim();
    const data = await api(`/api/auth/${authMode}`, { method: 'POST', body });
    token = data.token;
    localStorage.setItem('pmt_token', token);
    currentUser = data.user;
    await enterApp();
  } catch (err) { showError('authError', err.message); }
};
$('logoutBtn').onclick = () => {
  token = null; currentUser = null; currentProject = null;
  localStorage.removeItem('pmt_token');
  $('appView').classList.add('hidden');
  $('authView').classList.remove('hidden');
  $('userBadge').classList.add('hidden');
  $('logoutBtn').classList.add('hidden');
};

async function enterApp() {
  $('authView').classList.add('hidden');
  $('appView').classList.remove('hidden');
  $('userBadge').textContent = `${currentUser.name} (${currentUser.email})`;
  $('userBadge').classList.remove('hidden');
  $('logoutBtn').classList.remove('hidden');
  await loadProjects();
  if (projects.length && !currentProject) await selectProject(projects[0].id);
  else renderBoard();
}

/* ---------- projects ---------- */
async function loadProjects() {
  const data = await api('/api/projects');
  projects = data.projects;
  const list = $('projectList');
  list.innerHTML = '';
  $('noProjects').classList.toggle('hidden', projects.length > 0);
  for (const p of projects) {
    const li = document.createElement('li');
    li.className = 'project-item' + (currentProject && currentProject.id === p.id ? ' active' : '');
    const pct = p.taskCount ? Math.round((p.doneCount / p.taskCount) * 100) : 0;
    li.innerHTML = `<strong>${esc(p.name)}</strong>
      <span class="muted small">${p.doneCount}/${p.taskCount} tasks done · ${p.memberCount} member${p.memberCount === 1 ? '' : 's'}</span>
      <div class="progress"><div style="width:${pct}%"></div></div>`;
    li.onclick = () => selectProject(p.id);
    list.appendChild(li);
  }
}
$('newProjectBtn').onclick = () => { $('projectForm').classList.remove('hidden'); $('projectName').focus(); };
$('cancelProjectBtn').onclick = () => $('projectForm').classList.add('hidden');
$('projectForm').onsubmit = async (e) => {
  e.preventDefault();
  try {
    const data = await api('/api/projects', {
      method: 'POST',
      body: { name: $('projectName').value.trim(), description: $('projectDesc').value.trim() },
    });
    $('projectName').value = ''; $('projectDesc').value = '';
    $('projectForm').classList.add('hidden');
    await loadProjects();
    await selectProject(data.project.id);
  } catch (err) { alert(err.message); }
};

async function selectProject(id) {
  const data = await api(`/api/projects/${id}/board`);
  currentProject = data.project;
  members = data.members;
  tasks = data.tasks;
  await loadProjects();
  renderBoard();
}
async function refreshBoard() {
  if (!currentProject) return;
  const data = await api(`/api/projects/${currentProject.id}/board`);
  currentProject = data.project; members = data.members; tasks = data.tasks;
  await loadProjects();
  renderBoard();
}

/* ---------- board rendering ---------- */
function assigneeOptions(selectedId) {
  let html = '<option value="">Unassigned</option>';
  for (const m of members) {
    html += `<option value="${m.id}"${Number(selectedId) === m.id ? ' selected' : ''}>${esc(m.name)}</option>`;
  }
  return html;
}
function renderBoard() {
  const has = Boolean(currentProject);
  $('emptyState').classList.toggle('hidden', has);
  $('boardSection').classList.toggle('hidden', !has);
  if (!has) return;
  $('boardTitle').textContent = currentProject.name;
  $('boardDesc').textContent = currentProject.description || '';
  $('boardMeta').textContent =
    `Owner: ${currentProject.ownerName} · ${currentProject.doneCount}/${currentProject.taskCount} tasks done`;
  $('memberChips').innerHTML = members
    .map((m) => `<span class="chip" title="${esc(m.email)}">${esc(m.name)}${m.role === 'owner' ? ' (owner)' : ''}</span>`)
    .join('');
  $('taskAssignee').innerHTML = assigneeOptions(null);

  const today = new Date().toISOString().slice(0, 10);
  for (const status of STATUSES) {
    const colTasks = tasks.filter((t) => t.status === status);
    $(`count-${status}`).textContent = colTasks.length;
    const col = $(`col-${status}`);
    col.innerHTML = colTasks.length ? '' : '<div class="empty-col">No tasks here yet</div>';
    for (const t of colTasks) {
      const idx = STATUSES.indexOf(t.status);
      const overdue = t.dueDate && t.dueDate < today && t.status !== 'done';
      const card = document.createElement('article');
      card.className = 'card';
      card.draggable = true;
      card.dataset.taskId = t.id;
      card.innerHTML = `
        <strong>${esc(t.title)}</strong>
        ${t.description ? `<p>${esc(t.description)}</p>` : ''}
        <div class="card-meta">
          <span class="pill">${t.assigneeName ? '👤 ' + esc(t.assigneeName) : 'Unassigned'}</span>
          ${t.dueDate ? `<span class="pill${overdue ? ' overdue' : ''}">📅 ${esc(t.dueDate)}${overdue ? ' · overdue' : ''}</span>` : ''}
          <span class="pill">💬 ${t.commentCount}</span>
        </div>
        <div class="card-actions">
          <button type="button" data-move="-1" ${idx === 0 ? 'disabled' : ''}>← Move</button>
          <button type="button" data-move="1" ${idx === STATUSES.length - 1 ? 'disabled' : ''}>Move →</button>
        </div>`;
      card.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-move]');
        if (btn) { e.stopPropagation(); moveTask(t.id, STATUSES[idx + Number(btn.dataset.move)]); }
        else openTask(t.id);
      });
      card.addEventListener('dragstart', (e) => {
        card.classList.add('dragging');
        e.dataTransfer.setData('text/plain', String(t.id));
      });
      card.addEventListener('dragend', () => card.classList.remove('dragging'));
      col.appendChild(card);
    }
  }
}
// Drag & drop targets (bound once).
document.querySelectorAll('.column').forEach((colEl) => {
  colEl.addEventListener('dragover', (e) => { e.preventDefault(); colEl.classList.add('drag-over'); });
  colEl.addEventListener('dragleave', () => colEl.classList.remove('drag-over'));
  colEl.addEventListener('drop', (e) => {
    e.preventDefault();
    colEl.classList.remove('drag-over');
    const id = Number(e.dataTransfer.getData('text/plain'));
    if (id) moveTask(id, colEl.dataset.status);
  });
});
async function moveTask(id, status) {
  try {
    await api(`/api/tasks/${id}`, { method: 'PATCH', body: { status } });
    await refreshBoard();
  } catch (err) { showError('boardError', err.message); }
}

/* ---------- members ---------- */
$('memberForm').onsubmit = async (e) => {
  e.preventDefault();
  showError('boardError', '');
  try {
    const data = await api(`/api/projects/${currentProject.id}/members`, {
      method: 'POST', body: { email: $('memberEmail').value.trim() },
    });
    members = data.members;
    $('memberEmail').value = '';
    await refreshBoard();
  } catch (err) { showError('boardError', err.message); }
};

/* ---------- create task ---------- */
$('newTaskBtn').onclick = () => { $('taskForm').classList.remove('hidden'); $('taskTitle').focus(); };
$('cancelTaskBtn').onclick = () => $('taskForm').classList.add('hidden');
$('taskForm').onsubmit = async (e) => {
  e.preventDefault();
  showError('boardError', '');
  try {
    await api(`/api/projects/${currentProject.id}/tasks`, {
      method: 'POST',
      body: {
        title: $('taskTitle').value.trim(),
        description: $('taskDesc').value.trim(),
        status: $('taskStatus').value,
        assigneeId: $('taskAssignee').value ? Number($('taskAssignee').value) : null,
        dueDate: $('taskDue').value || null,
      },
    });
    $('taskTitle').value = ''; $('taskDesc').value = ''; $('taskDue').value = '';
    $('taskForm').classList.add('hidden');
    await refreshBoard();
  } catch (err) { showError('boardError', err.message); }
};

/* ---------- task detail modal + comments ---------- */
async function openTask(id) {
  try {
    const data = await api(`/api/tasks/${id}`);
    openTaskId = id;
    const t = data.task;
    $('modalTitle').textContent = t.title;
    $('modalMeta').textContent = `${STATUS_LABELS[t.status]} · created ${String(t.createdAt).slice(0, 10)}`;
    $('editTitle').value = t.title;
    $('editDesc').value = t.description || '';
    $('editStatus').value = t.status;
    $('editAssignee').innerHTML = assigneeOptions(t.assigneeId);
    $('editDue').value = t.dueDate || '';
    renderComments(data.comments);
    showError('modalError', '');
    $('modalBackdrop').classList.remove('hidden');
  } catch (err) { showError('boardError', err.message); }
}
function renderComments(comments) {
  $('commentList').innerHTML = comments.length
    ? comments.map((c) => `<li class="comment"><strong>${esc(c.authorName)}</strong><span>${esc(String(c.createdAt).slice(0, 16))}</span><p>${esc(c.body)}</p></li>`).join('')
    : '<li class="muted small">No comments yet. Start the conversation below.</li>';
}
function closeModal() { $('modalBackdrop').classList.add('hidden'); openTaskId = null; }
$('modalClose').onclick = closeModal;
$('modalBackdrop').addEventListener('click', (e) => { if (e.target === $('modalBackdrop')) closeModal(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

$('editForm').onsubmit = async (e) => {
  e.preventDefault();
  try {
    await api(`/api/tasks/${openTaskId}`, {
      method: 'PATCH',
      body: {
        title: $('editTitle').value.trim(),
        description: $('editDesc').value.trim(),
        status: $('editStatus').value,
        assigneeId: $('editAssignee').value ? Number($('editAssignee').value) : null,
        dueDate: $('editDue').value || null,
      },
    });
    closeModal();
    await refreshBoard();
  } catch (err) { showError('modalError', err.message); }
};
$('deleteTaskBtn').onclick = async () => {
  if (!confirm('Delete this task and its comments?')) return;
  try {
    await api(`/api/tasks/${openTaskId}`, { method: 'DELETE' });
    closeModal();
    await refreshBoard();
  } catch (err) { showError('modalError', err.message); }
};
$('commentForm').onsubmit = async (e) => {
  e.preventDefault();
  try {
    await api(`/api/tasks/${openTaskId}/comments`, { method: 'POST', body: { body: $('commentBody').value.trim() } });
    $('commentBody').value = '';
    const data = await api(`/api/tasks/${openTaskId}/comments`);
    renderComments(data.comments);
    await refreshBoard(); // update comment counts on cards
  } catch (err) { showError('modalError', err.message); }
};

/* ---------- boot: restore session ---------- */
(async () => {
  if (!token) return;
  try {
    const data = await api('/api/auth/me');
    currentUser = data.user;
    await enterApp();
  } catch {
    token = null;
    localStorage.removeItem('pmt_token');
  }
})();
