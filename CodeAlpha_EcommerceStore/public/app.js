'use strict';
const $ = id => document.getElementById(id);
const inr = n => '₹' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let token = localStorage.getItem('shopkart_token') || '';
let user = JSON.parse(localStorage.getItem('shopkart_user') || 'null');
let cart = JSON.parse(localStorage.getItem('shopkart_cart') || '[]'); // [{id,name,price,emoji,quantity,stock}]
let products = [], activeCategory = 'All', searchTimer;

async function api(path, opts = {}) {
  const res = await fetch(path, {
    method: opts.method || 'GET',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed (' + res.status + ')');
  return data;
}
let toastTimer;
function toast(msg, isError) {
  const t = $('toast'); t.textContent = msg; t.className = 'toast' + (isError ? ' error' : '');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hidden'), 3200);
}

// ---------- Auth UI ----------
function renderAuth() {
  $('auth-area').innerHTML = user
    ? `<span class="user-chip">👋 ${esc(user.name)}${user.is_admin ? ' (Admin)' : ''}</span><button class="nav-btn" id="logout-btn">Logout</button>`
    : `<button class="nav-btn" id="login-open">Login</button>`;
  $('nav-orders').classList.toggle('hidden', !user);
  $('nav-admin').classList.toggle('hidden', !(user && user.is_admin));
  const lo = $('logout-btn'); if (lo) lo.onclick = () => { token = ''; user = null; localStorage.removeItem('shopkart_token'); localStorage.removeItem('shopkart_user'); renderAuth(); showShop(); toast('Logged out. See you soon!'); };
  const li = $('login-open'); if (li) li.onclick = () => openAuth('login');
}
function openAuth(tab) {
  $('auth-overlay').classList.remove('hidden');
  $('tab-login').classList.toggle('active', tab === 'login');
  $('tab-register').classList.toggle('active', tab === 'register');
  $('login-form').classList.toggle('hidden', tab !== 'login');
  $('register-form').classList.toggle('hidden', tab !== 'register');
}
$('tab-login').onclick = () => openAuth('login');
$('tab-register').onclick = () => openAuth('register');
function saveSession(data) {
  token = data.token; user = data.user;
  localStorage.setItem('shopkart_token', token);
  localStorage.setItem('shopkart_user', JSON.stringify(user));
  $('auth-overlay').classList.add('hidden'); renderAuth();
}
$('login-form').onsubmit = async e => {
  e.preventDefault();
  try { saveSession(await api('/api/auth/login', { method: 'POST', body: { email: $('login-email').value, password: $('login-password').value } })); toast('Welcome back, ' + user.name + '! 🎉'); }
  catch (err) { toast(err.message, true); }
};
$('register-form').onsubmit = async e => {
  e.preventDefault();
  try { saveSession(await api('/api/auth/register', { method: 'POST', body: { name: $('reg-name').value, email: $('reg-email').value, password: $('reg-password').value } })); toast('Account created. Welcome, ' + user.name + '! 🎉'); }
  catch (err) { toast(err.message, true); }
};

// ---------- Products ----------
async function loadProducts() {
  const q = $('search').value.trim();
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (activeCategory !== 'All') params.set('category', activeCategory);
  try {
    const data = await api('/api/products?' + params);
    products = data.products;
    renderFilters(data.categories);
    renderProducts();
  } catch (err) { toast(err.message, true); }
}
function renderFilters(categories) {
  const all = ['All', ...categories];
  $('filters').innerHTML = all.map(c => `<button class="chip ${c === activeCategory ? 'active' : ''}" data-cat="${esc(c)}">${esc(c)}</button>`).join('');
  $('category-list').innerHTML = categories.map(c => `<option value="${esc(c)}">`).join('');
  document.querySelectorAll('.chip').forEach(ch => ch.onclick = () => { activeCategory = ch.dataset.cat; loadProducts(); });
}
function stockLabel(p) {
  if (p.stock <= 0) return '<span class="stock out">Out of stock</span>';
  if (p.stock <= 5) return `<span class="stock low">Only ${p.stock} left!</span>`;
  return `<span class="stock">In stock (${p.stock})</span>`;
}
function renderProducts() {
  $('result-count').textContent = products.length + ' product' + (products.length === 1 ? '' : 's');
  $('no-products').classList.toggle('hidden', products.length > 0);
  $('product-grid').innerHTML = products.map(p => `
    <article class="card" data-id="${p.id}">
      <div class="visual">${esc(p.emoji)}</div>
      <span class="tag">${esc(p.category)}</span>
      <h3>${esc(p.name)}</h3>
      <p class="desc">${esc(p.description)}</p>
      <div class="price">${inr(p.price)}</div>
      ${stockLabel(p)}
      <button class="btn accent add-btn" data-id="${p.id}" ${p.stock <= 0 ? 'disabled' : ''}>${p.stock <= 0 ? 'Out of Stock' : '🛍️ Add to Cart'}</button>
    </article>`).join('');
  document.querySelectorAll('.card').forEach(card => card.onclick = e => {
    if (e.target.classList.contains('add-btn')) return;
    openDetail(Number(card.dataset.id));
  });
  document.querySelectorAll('.add-btn').forEach(b => b.onclick = () => {
    const p = products.find(x => x.id === Number(b.dataset.id));
    if (p) addToCart(p, 1);
  });
}
$('search').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(loadProducts, 250); });

function openDetail(id) {
  const p = products.find(x => x.id === id); if (!p) return;
  let qty = 1;
  $('detail-modal').innerHTML = `
    <button class="icon-btn modal-x" data-close="detail-overlay">✕</button>
    <div class="detail-visual">${esc(p.emoji)}</div>
    <span class="tag">${esc(p.category)}</span>
    <h2 style="margin:.5rem 0">${esc(p.name)}</h2>
    <p class="muted">${esc(p.description)}</p>
    <div class="price" style="margin-top:.8rem">${inr(p.price)}</div>
    ${stockLabel(p)}
    <div class="qty-row"><strong>Quantity</strong>
      <div class="qty-ctrl"><button id="d-minus">−</button><span id="d-qty">1</span><button id="d-plus">+</button></div>
    </div>
    <button class="btn primary big" id="d-add" ${p.stock <= 0 ? 'disabled' : ''}>🛍️ Add to Cart — <span id="d-total">${inr(p.price)}</span></button>`;
  $('detail-overlay').classList.remove('hidden');
  bindClosers();
  const upd = () => { $('d-qty').textContent = qty; $('d-total').textContent = inr(p.price * qty); };
  $('d-minus').onclick = () => { qty = Math.max(1, qty - 1); upd(); };
  $('d-plus').onclick = () => { qty = Math.min(p.stock || 1, qty + 1); upd(); };
  $('d-add').onclick = () => { addToCart(p, qty); $('detail-overlay').classList.add('hidden'); };
}

// ---------- Cart (localStorage) ----------
function saveCart() { localStorage.setItem('shopkart_cart', JSON.stringify(cart)); renderCart(); }
function addToCart(p, qty) {
  const line = cart.find(c => c.id === p.id);
  const next = (line ? line.quantity : 0) + qty;
  if (next > p.stock) return toast(`Only ${p.stock} in stock for "${p.name}".`, true);
  if (line) line.quantity = next;
  else cart.push({ id: p.id, name: p.name, price: p.price, emoji: p.emoji, stock: p.stock, quantity: qty });
  saveCart(); toast(`Added ${p.emoji} ${p.name} to cart`);
}
function renderCart() {
  const count = cart.reduce((s, c) => s + c.quantity, 0);
  const total = cart.reduce((s, c) => s + c.price * c.quantity, 0);
  $('cart-count').textContent = count;
  $('cart-empty').classList.toggle('hidden', cart.length > 0);
  $('cart-summary').classList.toggle('hidden', cart.length === 0);
  $('cart-items').innerHTML = cart.map(c => `
    <div class="cart-item">
      <div class="visual">${esc(c.emoji)}</div>
      <div class="info"><strong>${esc(c.name)}</strong><span class="muted">${inr(c.price)} × ${c.quantity} = <b>${inr(c.price * c.quantity)}</b></span><br>
      <button class="remove-btn" data-remove="${c.id}">Remove</button></div>
      <div class="qty-ctrl"><button data-dec="${c.id}">−</button><span>${c.quantity}</span><button data-inc="${c.id}">+</button></div>
    </div>`).join('');
  $('cart-subtotal').textContent = inr(total);
  $('cart-total').textContent = inr(total);
  document.querySelectorAll('[data-inc]').forEach(b => b.onclick = () => changeQty(Number(b.dataset.inc), 1));
  document.querySelectorAll('[data-dec]').forEach(b => b.onclick = () => changeQty(Number(b.dataset.dec), -1));
  document.querySelectorAll('[data-remove]').forEach(b => b.onclick = () => { cart = cart.filter(c => c.id !== Number(b.dataset.remove)); saveCart(); });
}
function changeQty(id, delta) {
  const line = cart.find(c => c.id === id); if (!line) return;
  const next = line.quantity + delta;
  if (next < 1) cart = cart.filter(c => c.id !== id);
  else if (next > line.stock) return toast(`Only ${line.stock} in stock for "${line.name}".`, true);
  else line.quantity = next;
  saveCart();
}
$('nav-cart').onclick = () => { renderCart(); $('cart-overlay').classList.remove('hidden'); };
$('cart-close').onclick = () => $('cart-overlay').classList.add('hidden');
$('cart-overlay').addEventListener('click', e => { if (e.target === $('cart-overlay')) $('cart-overlay').classList.add('hidden'); });

$('checkout-btn').onclick = async () => {
  if (!user) { $('cart-overlay').classList.add('hidden'); openAuth('login'); toast('Please login to place your order.'); return; }
  if (!cart.length) return;
  $('checkout-btn').disabled = true; $('checkout-btn').textContent = 'Placing order…';
  try {
    const data = await api('/api/orders', { method: 'POST', body: { items: cart.map(c => ({ product_id: c.id, quantity: c.quantity })) } });
    cart = []; saveCart();
    $('cart-overlay').classList.add('hidden');
    toast(`🎉 Order #${data.order.id} placed! Total ${inr(data.order.total)}`);
    await loadProducts(); showOrders();
  } catch (err) { toast(err.message, true); }
  finally { $('checkout-btn').disabled = false; $('checkout-btn').textContent = 'Place Order →'; }
};

// ---------- Orders ----------
async function showOrders() {
  $('view-shop').classList.add('hidden'); $('view-orders').classList.remove('hidden');
  try {
    const { orders } = await api('/api/orders');
    $('no-orders').classList.toggle('hidden', orders.length > 0);
    $('orders-list').innerHTML = orders.map(o => `
      <div class="order">
        <div class="order-head"><strong>Order #${o.id}</strong><span class="muted">${esc(o.created_at)} UTC</span><span class="status">${esc(o.status)}</span></div>
        <table><tr><th>Item</th><th>Qty</th><th>Amount</th></tr>
        ${o.items.map(i => `<tr><td>${esc(i.name)} <span class="muted">(${inr(i.price)} each)</span></td><td>${i.quantity}</td><td>${inr(i.price * i.quantity)}</td></tr>`).join('')}
        <tr><td colspan="2"><strong>Total</strong></td><td><strong>${inr(o.total)}</strong></td></tr></table>
      </div>`).join('');
  } catch (err) { toast(err.message, true); }
}
function showShop() { $('view-orders').classList.add('hidden'); $('view-shop').classList.remove('hidden'); }
$('nav-orders').onclick = showOrders;
$('nav-shop').onclick = showShop;
$('logo').onclick = e => { e.preventDefault(); showShop(); };

// ---------- Admin ----------
$('nav-admin').onclick = () => $('admin-overlay').classList.remove('hidden');
$('add-product-form').onsubmit = async e => {
  e.preventDefault();
  try {
    const data = await api('/api/products', { method: 'POST', body: {
      name: $('ap-name').value, description: $('ap-desc').value, price: Number($('ap-price').value),
      stock: Number($('ap-stock').value), category: $('ap-category').value || 'General', emoji: $('ap-emoji').value || '🛍️',
    }});
    $('admin-overlay').classList.add('hidden'); e.target.reset(); $('ap-stock').value = 10;
    activeCategory = 'All'; $('search').value = ''; showShop(); await loadProducts();
    toast(`✅ Added ${data.product.emoji} ${data.product.name}`);
  } catch (err) { toast(err.message, true); }
};

// ---------- Modal closers ----------
function bindClosers() {
  document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => $(b.dataset.close).classList.add('hidden'));
}
['detail-overlay', 'auth-overlay', 'admin-overlay'].forEach(id => {
  $(id).addEventListener('click', e => { if (e.target === $(id)) $(id).classList.add('hidden'); });
});
bindClosers();

// ---------- Init ----------
(async () => {
  if (token) { try { user = (await api('/api/auth/me')).user; localStorage.setItem('shopkart_user', JSON.stringify(user)); } catch { token = ''; user = null; } }
  renderAuth(); renderCart(); loadProducts();
})();
