// מסך הניהול של Elizabeth — הזמנות היום, סיכום הכנות, תפריט והגדרות.
const STATUS_LABELS = {
  new: 'התקבלה',
  preparing: 'בהכנה',
  ready: 'מוכנה לאיסוף',
  picked_up: 'נאספה',
  cancelled: 'בוטלה',
};
const NEXT_STATUS = {
  new: ['preparing', 'התחלת הכנה'],
  preparing: ['ready', 'מוכנה לאיסוף ✓'],
  ready: ['picked_up', 'נאספה ✓'],
};

const $ = (id) => document.getElementById(id);
const shekel = (n) => `${n} ₪`;
let currentMenu = [];

async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'שגיאה');
  return data;
}

async function checkLogin() {
  const me = await api('/api/admin/me');
  if (me.admin) {
    showPanel();
  } else {
    $('login').classList.remove('hidden');
    $('panel').classList.add('hidden');
    if (!me.configured) {
      const err = $('login-error');
      err.textContent = 'סיסמת הניהול לא הוגדרה בשרת. צריך להגדיר ADMIN_PASSWORD במשתני הסביבה.';
      err.classList.remove('hidden');
    }
  }
}

async function login() {
  const err = $('login-error');
  err.classList.add('hidden');
  try {
    await api('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ password: $('password').value }),
    });
    showPanel();
  } catch (e) {
    err.textContent = e.message;
    err.classList.remove('hidden');
  }
}

function showPanel() {
  $('login').classList.add('hidden');
  $('panel').classList.remove('hidden');
  loadOrders();
  loadMenuAndSettings();
}

async function loadOrders() {
  try {
    const { orders, date } = await api('/api/admin/orders');
    $('orders-title').textContent = `הזמנות היום (${date}) — ${orders.length}`;
    $('updated-at').textContent = 'עודכן ' + new Date().toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' });
    renderPrepSummary(orders);
    renderOrders(orders);
  } catch (e) {
    if (e.message.includes('להתחבר')) checkLogin();
  }
}

function renderPrepSummary(orders) {
  const counts = new Map();
  for (const order of orders) {
    if (!['new', 'preparing'].includes(order.status)) continue;
    for (const item of order.items) {
      const label = item.name + (item.options.length ? ` (${item.options.map((o) => o.label).join(', ')})` : '');
      counts.set(label, (counts.get(label) || 0) + item.qty);
    }
  }
  const wrap = $('prep-summary');
  if (!counts.size) {
    wrap.innerHTML = '<p class="small">אין כרגע הזמנות פעילות להכנה.</p>';
    return;
  }
  const rows = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([label, qty]) => `<tr><td></td><td>${qty}</td></tr>`)
    .join('');
  wrap.innerHTML = `<table class="prep"><tr><th>פריט</th><th>כמות</th></tr>${rows}</table>`;
  // ממלאים את שמות הפריטים כטקסט בטוח.
  const labels = [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a));
  wrap.querySelectorAll('tr td:first-child').forEach((td, i) => { td.textContent = labels[i]; });
}

function renderOrders(orders) {
  const wrap = $('orders');
  wrap.innerHTML = '';
  if (!orders.length) {
    wrap.innerHTML = '<p class="small">עדיין אין הזמנות היום.</p>';
    return;
  }
  for (const order of orders) {
    const card = document.createElement('div');
    card.className = 'order-card';
    const itemsText = order.items
      .map((i) => `${i.name}${i.options.length ? ' (' + i.options.map((o) => o.label).join(', ') + ')' : ''} × ${i.qty}`)
      .join(' · ');
    card.innerHTML = `
      <div class="order-head">
        <span class="who">#${order.id} · <span class="who-name"></span></span>
        <span class="badge ${order.status}">${STATUS_LABELS[order.status]}</span>
      </div>
      <div class="small meta"></div>
      <div class="order-items"></div>
      <div class="small notes"></div>`;
    card.querySelector('.who-name').textContent = order.name;
    card.querySelector('.meta').textContent =
      `כיתה ${order.className}${order.phone ? ' · ' + order.phone : ''} · איסוף ${order.pickupTime} · ${shekel(order.total)}`;
    card.querySelector('.order-items').textContent = itemsText;
    card.querySelector('.notes').textContent = order.notes ? 'הערה: ' + order.notes : '';

    const actions = document.createElement('div');
    actions.className = 'order-actions';
    const next = NEXT_STATUS[order.status];
    if (next) {
      const btn = document.createElement('button');
      btn.className = 'primary';
      btn.textContent = next[1];
      btn.addEventListener('click', () => setStatus(order.id, next[0]));
      actions.appendChild(btn);
    }
    if (!['cancelled', 'picked_up'].includes(order.status)) {
      const cancel = document.createElement('button');
      cancel.className = 'danger';
      cancel.textContent = 'ביטול';
      cancel.addEventListener('click', () => {
        if (confirm(`לבטל את הזמנה #${order.id}?`)) setStatus(order.id, 'cancelled');
      });
      actions.appendChild(cancel);
    }
    if (actions.children.length) card.appendChild(actions);
    wrap.appendChild(card);
  }
}

async function setStatus(id, status) {
  await api(`/api/admin/orders/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
  loadOrders();
}

async function loadMenuAndSettings() {
  const { menu, settings } = await api('/api/admin/menu');
  currentMenu = menu;
  $('set-open').checked = settings.open;
  $('set-closed-msg').value = settings.closedMessage;
  renderMenuEdit();
}

function renderMenuEdit() {
  const wrap = $('menu-edit');
  wrap.innerHTML = '';
  currentMenu.forEach((item, idx) => {
    const row = document.createElement('div');
    row.className = 'menu-edit-row';
    const name = document.createElement('span');
    name.className = 'grow';
    name.innerHTML = `<b></b> <span class="small"></span>`;
    name.querySelector('b').textContent = item.name;
    name.querySelector('.small').textContent = item.category + (item.description ? ' · ' + item.description : '');
    row.appendChild(name);

    if (item.price !== null) {
      const price = document.createElement('input');
      price.type = 'number';
      price.min = '0';
      price.value = item.price;
      price.setAttribute('aria-label', 'מחיר');
      price.addEventListener('change', () => { currentMenu[idx].price = Number(price.value); });
      row.append(price, document.createTextNode('₪'));
    }
    // מחירי בחירות (למשל בגט/לחמנייה בכריך).
    (item.options || []).forEach((group) => {
      group.choices.forEach((choice) => {
        if (typeof choice.price !== 'number') return;
        const label = document.createElement('label');
        label.textContent = choice.label;
        const price = document.createElement('input');
        price.type = 'number';
        price.min = '0';
        price.value = choice.price;
        price.addEventListener('change', () => { choice.price = Number(price.value); });
        label.appendChild(price);
        row.appendChild(label);
      });
    });

    const availLabel = document.createElement('label');
    const avail = document.createElement('input');
    avail.type = 'checkbox';
    avail.checked = item.available;
    avail.addEventListener('change', () => { currentMenu[idx].available = avail.checked; });
    availLabel.append(avail, document.createTextNode('זמין'));
    row.appendChild(availLabel);
    wrap.appendChild(row);
  });
}

$('login-btn').addEventListener('click', login);
$('password').addEventListener('keydown', (e) => { if (e.key === 'Enter') login(); });
$('logout').addEventListener('click', async () => {
  await api('/api/admin/logout', { method: 'POST' });
  location.reload();
});
$('refresh').addEventListener('click', loadOrders);
setInterval(() => {
  if (!$('panel').classList.contains('hidden') && !$('view-orders').classList.contains('hidden')) loadOrders();
}, 30000);

$('tab-orders').addEventListener('click', () => switchTab('orders'));
$('tab-menu').addEventListener('click', () => switchTab('menu'));
function switchTab(tab) {
  $('tab-orders').classList.toggle('active', tab === 'orders');
  $('tab-menu').classList.toggle('active', tab === 'menu');
  $('view-orders').classList.toggle('hidden', tab !== 'orders');
  $('view-menu').classList.toggle('hidden', tab !== 'menu');
}

$('save-settings').addEventListener('click', async () => {
  await api('/api/admin/settings', {
    method: 'PUT',
    body: JSON.stringify({ open: $('set-open').checked, closedMessage: $('set-closed-msg').value }),
  });
  alert('ההגדרות נשמרו');
});

$('save-menu').addEventListener('click', async () => {
  try {
    await api('/api/admin/menu', { method: 'PUT', body: JSON.stringify({ menu: currentMenu }) });
    $('menu-saved').textContent = 'נשמר ✓ ' + new Date().toLocaleTimeString('he-IL');
  } catch (e) {
    alert(e.message);
  }
});

checkLogin();
