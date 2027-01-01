'use strict';
const $ = (s) => document.querySelector(s);
let token = localStorage.getItem('token') || '';
let me = null;
let authMode = 'login';
let viewingProfileId = null; // null = main feed

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const initials = (name) => String(name || '?').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
const fmtDate = (d) => { try { return new Date(String(d).replace(' ', 'T') + 'Z').toLocaleString(); } catch { return d; } };
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden'); setTimeout(() => t.classList.add('hidden'), 2600); }

async function api(path, opts = {}) {
  const res = await fetch(path, {
    method: opts.method || 'GET',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

// ---------- auth ----------
function setAuthMode(mode) {
  authMode = mode;
  $('#tabLogin').classList.toggle('active', mode === 'login');
  $('#tabRegister').classList.toggle('active', mode === 'register');
  $('#nameField').classList.toggle('hidden', mode === 'login');
  $('#authSubmit').textContent = mode === 'login' ? 'Login' : 'Create account';
  $('#authError').textContent = '';
}
$('#tabLogin').onclick = () => setAuthMode('login');
$('#tabRegister').onclick = () => setAuthMode('register');
$('#authForm').onsubmit = async (e) => {
  e.preventDefault();
  $('#authError').textContent = '';
  try {
    const body = { email: $('#authEmail').value.trim(), password: $('#authPassword').value };
    if (authMode === 'register') body.name = $('#authName').value.trim();
    const data = await api(`/api/auth/${authMode}`, { method: 'POST', body });
    token = data.token; me = data.user;
    localStorage.setItem('token', token);
    await enterApp();
  } catch (err) { $('#authError').textContent = err.message; }
};
function logout() { token = ''; me = null; localStorage.removeItem('token'); showAuth(); }
function showAuth() {
  $('#authView').classList.remove('hidden');
  $('#appView').classList.add('hidden');
  $('#topActions').innerHTML = '';
}

// ---------- app ----------
async function enterApp() {
  $('#authView').classList.add('hidden');
  $('#appView').classList.remove('hidden');
  $('#topActions').innerHTML = `<span style="margin-right:10px">Hi, ${esc(me.name)}</span><button class="ghost" id="logoutBtn">Logout</button>`;
  $('#logoutBtn').onclick = logout;
  $('#composerAvatar').textContent = initials(me.name);
  viewingProfileId = null;
  renderMyCard();
  await Promise.all([loadFeed(), loadPeople()]);
}
$('#brand').onclick = () => { if (me) { viewingProfileId = null; $('#profilePanel').classList.add('hidden'); loadFeed(); } };

function renderMyCard() {
  $('#myCard').innerHTML = `
    <div class="row"><span class="avatar lg">${esc(initials(me.name))}</span>
      <div><div class="author" data-profile="${me.id}">${esc(me.name)}</div>
      <div class="muted small">${esc(me.email)}</div></div></div>
    <p>${esc(me.bio || 'No bio yet.')}</p>
    <div class="stats">
      <span><b>${me.posts ?? 0}</b><span class="muted small">Posts</span></span>
      <span><b>${me.followers ?? 0}</b><span class="muted small">Followers</span></span>
      <span><b>${me.following ?? 0}</b><span class="muted small">Following</span></span>
    </div>
    <button id="editProfileBtn">Edit profile</button>
    <form id="editProfileForm" class="hidden">
      <label>Name<input id="editName" value="${esc(me.name)}"></label>
      <label>Bio<textarea id="editBio" rows="3" maxlength="280">${esc(me.bio || '')}</textarea></label>
      <button class="primary" type="submit">Save profile</button>
    </form>`;
  $('#editProfileBtn').onclick = () => $('#editProfileForm').classList.toggle('hidden');
  $('#editProfileForm').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const data = await api('/api/profile', { method: 'PATCH', body: { name: $('#editName').value, bio: $('#editBio').value } });
      me = data.user; renderMyCard(); toast('Profile updated'); loadPeople();
      if (viewingProfileId === me.id) openProfile(me.id);
    } catch (err) { toast(err.message); }
  };
  bindProfileLinks($('#myCard'));
}
async function refreshMe() { const d = await api('/api/auth/me'); me = d.user; renderMyCard(); }

// ---------- feed / posts ----------
function postCard(p) {
  return `<article class="card" data-post="${p.id}">
    <div class="post-head"><span class="avatar">${esc(initials(p.author_name))}</span>
      <div class="who"><span class="author" data-profile="${p.author_id}">${esc(p.author_name)}</span>
      <div class="muted small">${esc(fmtDate(p.created_at))}</div></div>
      ${p.author_id === me.id ? `<button class="danger" data-delete="${p.id}">Delete</button>` : ''}
    </div>
    <p class="post-body">${esc(p.content)}</p>
    <div class="post-actions">
      <button class="like-btn ${p.liked_by_me ? 'liked' : ''}" data-like="${p.id}">${p.liked_by_me ? '❤️' : '🤍'} <span>${p.like_count}</span></button>
      <button data-comments="${p.id}">💬 <span>${p.comment_count}</span> Comments</button>
    </div>
    <div class="comments hidden" id="comments-${p.id}"></div>
  </article>`;
}
function renderPosts(posts) {
  $('#feed').innerHTML = posts.length ? posts.map(postCard).join('') : '<div class="card empty">No posts yet. Be the first to share something!</div>';
  bindProfileLinks($('#feed'));
  document.querySelectorAll('[data-like]').forEach((b) => b.onclick = () => toggleLike(Number(b.dataset.like), b));
  document.querySelectorAll('[data-delete]').forEach((b) => b.onclick = () => deletePost(Number(b.dataset.delete)));
  document.querySelectorAll('[data-comments]').forEach((b) => b.onclick = () => toggleComments(Number(b.dataset.comments)));
}
async function loadFeed() {
  $('#feedTitle').textContent = 'Feed';
  const { posts } = await api('/api/posts');
  renderPosts(posts);
}
async function toggleLike(id, btn) {
  try {
    const d = await api(`/api/posts/${id}/like`, { method: 'POST' });
    btn.classList.toggle('liked', d.liked);
    btn.innerHTML = `${d.liked ? '❤️' : '🤍'} <span>${d.like_count}</span>`;
  } catch (e) { toast(e.message); }
}
async function deletePost(id) {
  if (!confirm('Delete this post?')) return;
  try {
    await api(`/api/posts/${id}`, { method: 'DELETE' });
    toast('Post deleted'); await refreshMe();
    viewingProfileId ? openProfile(viewingProfileId) : loadFeed();
  } catch (e) { toast(e.message); }
}
async function toggleComments(postId) {
  const box = $(`#comments-${postId}`);
  if (!box.classList.contains('hidden')) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  box.innerHTML = '<p class="muted small">Loading comments…</p>';
  try {
    const { comments } = await api(`/api/posts/${postId}/comments`);
    box.innerHTML = `
      <div>${comments.length ? comments.map((c) => `
        <div class="comment"><span class="avatar sm">${esc(initials(c.author_name))}</span>
        <div><strong class="author" data-profile="${c.author_id}">${esc(c.author_name)}</strong>
        <span class="muted small">${esc(fmtDate(c.created_at))}</span><p>${esc(c.content)}</p></div></div>`).join('')
        : '<p class="muted small">No comments yet.</p>'}</div>
      <form class="comment-form"><input placeholder="Write a comment…" maxlength="500" required>
      <button class="primary" type="submit">Comment</button></form>`;
    bindProfileLinks(box);
    box.querySelector('form').onsubmit = async (e) => {
      e.preventDefault();
      const input = e.target.querySelector('input');
      try {
        await api(`/api/posts/${postId}/comments`, { method: 'POST', body: { content: input.value } });
        box.classList.add('hidden'); await toggleComments(postId); // reload list
        const countBtn = document.querySelector(`[data-comments="${postId}"] span`);
        if (countBtn) countBtn.textContent = Number(countBtn.textContent) + 1;
      } catch (err) { toast(err.message); }
    };
  } catch (e) { box.innerHTML = `<p class="error">${esc(e.message)}</p>`; }
}

// composer
$('#composerText').oninput = (e) => { $('#charCount').textContent = `${e.target.value.length} / 1000`; };
$('#postBtn').onclick = async () => {
  $('#composerError').textContent = '';
  try {
    await api('/api/posts', { method: 'POST', body: { content: $('#composerText').value } });
    $('#composerText').value = ''; $('#charCount').textContent = '0 / 1000';
    toast('Posted!'); await refreshMe();
    viewingProfileId ? openProfile(viewingProfileId) : loadFeed();
  } catch (e) { $('#composerError').textContent = e.message; }
};

// ---------- people / follow / profile ----------
async function loadPeople(q = '') {
  const { users } = await api(`/api/users${q ? `?q=${encodeURIComponent(q)}` : ''}`);
  $('#people').innerHTML = users.length ? users.map((u) => `
    <div class="person"><span class="avatar sm">${esc(initials(u.name))}</span>
      <div class="who"><div class="author" data-profile="${u.id}">${esc(u.name)}${u.is_me ? ' (you)' : ''}</div>
      <div class="muted small bio">${esc(u.bio || u.email)}</div>
      <div class="muted small">${u.followers} followers · ${u.following} following</div></div>
      ${u.is_me ? '' : `<button data-follow="${u.id}" class="${u.is_following ? 'following' : 'primary'}">${u.is_following ? 'Following' : 'Follow'}</button>`}
    </div>`).join('') : '<p class="muted small">No people found.</p>';
  bindProfileLinks($('#people'));
  document.querySelectorAll('[data-follow]').forEach((b) => b.onclick = () => toggleFollow(Number(b.dataset.follow)));
}
let searchTimer;
$('#peopleSearch').oninput = (e) => { clearTimeout(searchTimer); searchTimer = setTimeout(() => loadPeople(e.target.value.trim()), 250); };

async function toggleFollow(id) {
  try {
    const d = await api(`/api/users/${id}/follow`, { method: 'POST' });
    toast(d.following ? 'Following' : 'Unfollowed');
    await Promise.all([loadPeople($('#peopleSearch').value.trim()), refreshMe()]);
    if (viewingProfileId === id) openProfile(id);
  } catch (e) { toast(e.message); }
}

async function openProfile(id) {
  try {
    const { user, posts } = await api(`/api/users/${id}`);
    viewingProfileId = id;
    const panel = $('#profilePanel');
    panel.classList.remove('hidden');
    panel.innerHTML = `
      <button id="backBtn">← Back to feed</button>
      <div class="row" style="margin-top:16px"><span class="avatar lg">${esc(initials(user.name))}</span>
        <div><h2 style="margin:0">${esc(user.name)}${user.is_me ? ' (you)' : ''}</h2>
        <div class="muted">${esc(user.email)}</div><p>${esc(user.bio || 'No bio yet.')}</p></div></div>
      <div class="stats">
        <span><b>${user.posts}</b><span class="muted small">Posts</span></span>
        <span><b>${user.followers}</b><span class="muted small">Followers</span></span>
        <span><b>${user.following}</b><span class="muted small">Following</span></span>
      </div>
      ${user.is_me ? '' : `<button data-follow-profile="${user.id}" class="${user.is_following ? 'following' : 'primary'}">${user.is_following ? 'Following' : 'Follow'}</button>`}`;
    $('#backBtn').onclick = () => { viewingProfileId = null; panel.classList.add('hidden'); loadFeed(); };
    const fb = panel.querySelector('[data-follow-profile]');
    if (fb) fb.onclick = () => toggleFollow(user.id);
    $('#feedTitle').textContent = `${user.name}'s posts`;
    renderPosts(posts);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } catch (e) { toast(e.message); }
}
function bindProfileLinks(root) {
  root.querySelectorAll('[data-profile]').forEach((el) => el.onclick = () => openProfile(Number(el.dataset.profile)));
}

// ---------- boot ----------
(async () => {
  if (!token) return showAuth();
  try { const d = await api('/api/auth/me'); me = d.user; await enterApp(); }
  catch { logout(); }
})();
