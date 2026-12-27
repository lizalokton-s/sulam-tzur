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

// ---- התראות על הזמנות חדשות ----
const BASE_TITLE = document.title;
let knownOrderIds = null; // null עד הטעינה הראשונה, כדי לא להתריע על הזמנות קיימות
let unseenCount = 0;
let alertsArmed = false; // הופעל בכפתור (אינטראקציית משתמשת, נדרש לצליל)
let audioCtx = null;
let soundOn = localStorage.getItem('sulam-admin-sound') !== 'off';

function updateAlertsUi() {
  $('toggle-sound').textContent = soundOn ? '🔊 צליל פעיל' : '🔇 צליל מושתק';
  const status = $('alerts-status');
  if (!('Notification' in window)) {
    status.textContent = alertsArmed ? 'הצליל פעיל. הדפדפן הזה לא תומך בהתראות.' : '';
  } else if (Notification.permission === 'granted') {
    status.textContent = alertsArmed ? 'ההתראות פעילות ✓' : 'אישרת התראות, לחצי «הפעלת התראות» כדי להפעיל גם את הצליל.';
  } else if (Notification.permission === 'denied') {
    status.textContent = 'ההתראות חסומות בדפדפן. הצליל והבאנר עדיין יעבדו אחרי הפעלה.';
  } else {
    status.textContent = alertsArmed ? 'הצליל פעיל ✓' : '';
  }
  $('enable-alerts').textContent = alertsArmed ? '🔔 ההתראות פעילות' : '🔔 הפעלת התראות';
}

function ensureAudio() {
  if (!audioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (Ctx) audioCtx = new Ctx();
  }
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
  return audioCtx;
}

function playAlertSound() {
  if (!soundOn) return;
  const ctx = ensureAudio();
  if (!ctx) return;
  // שני צפצופים ברורים, בלי קובץ חיצוני.
  [0, 0.35].forEach((offset) => {
    [[880, 0], [1174.66, 0.16]].forEach(([freq, delay]) => {
      const start = ctx.currentTime + offset + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.5, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.3);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.32);
    });
  });
}

function showToast(order) {
  const toast = document.createElement('div');
  toast.className = 'toast';
  const head = document.createElement('div');
  head.textContent = `🔔 הזמנה חדשה #${order.id} — ${order.name}`;
  const sub = document.createElement('div');
  sub.className = 'toast-sub';
  sub.textContent = `איסוף ${order.pickupTime} · ${shekel(order.total)} · כיתה ${order.className}`;
  toast.append(head, sub);
  toast.addEventListener('click', () => { toast.remove(); clearUnseen(); });
  $('toasts').appendChild(toast);
  setTimeout(() => toast.remove(), 20000);
}

function clearUnseen() {
  unseenCount = 0;
  document.title = BASE_TITLE;
}

function notifyNewOrders(newOrders) {
  unseenCount += newOrders.length;
  document.title = `(${unseenCount}) 🔔 הזמנה חדשה — סולם צור`;
  playAlertSound();
  for (const order of newOrders.slice(0, 3)) {
    showToast(order);
    if ('Notification' in window && Notification.permission === 'granted') {
      const n = new Notification(`הזמנה חדשה #${order.id} — ${order.name}`, {
        body: `איסוף ${order.pickupTime} · ${shekel(order.total)} · כיתה ${order.className}`,
        icon: '/icons/icon-192.png',
        tag: `order-${order.id}`,
      });
      n.onclick = () => { window.focus(); clearUnseen(); n.close(); };
    }
  }
  if (newOrders.length > 3) {
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.textContent = `🔔 ועוד ${newOrders.length - 3} הזמנות חדשות`;
    toast.addEventListener('click', () => { toast.remove(); clearUnseen(); });
    $('toasts').appendChild(toast);
    setTimeout(() => toast.remove(), 20000);
  }
}

function detectNewOrders(orders) {
  if (knownOrderIds === null) {
    knownOrderIds = new Set(orders.map((o) => o.id));
    return;
  }
  const fresh = orders.filter((o) => !knownOrderIds.has(o.id) && o.status === 'new');
  for (const o of orders) knownOrderIds.add(o.id);
  if (fresh.length) notifyNewOrders(fresh);
}

$('enable-alerts').addEventListener('click', async () => {
  alertsArmed = true;
  ensureAudio();
  if ('Notification' in window && Notification.permission === 'default') {
    try { await Notification.requestPermission(); } catch { /* ממשיכים עם צליל ובאנר */ }
  }
  playAlertSound(); // צליל בדיקה, כדי שתדעי שזה עובד
  updateAlertsUi();
});
$('toggle-sound').addEventListener('click', () => {
  soundOn = !soundOn;
  localStorage.setItem('sulam-admin-sound', soundOn ? 'on' : 'off');
  if (soundOn && alertsArmed) playAlertSound();
  updateAlertsUi();
});
window.addEventListener('focus', clearUnseen);
document.addEventListener('visibilitychange', () => { if (!document.hidden) clearUnseen(); });
updateAlertsUi();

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

let loadingOrders = false;
async function loadOrders() {
  if (loadingOrders) return;
  loadingOrders = true;
  try {
    const { orders, date } = await api('/api/admin/orders');
    detectNewOrders(orders);
    $('orders-title').textContent = `הזמנות היום (${date}) — ${orders.length}`;
    $('updated-at').textContent = 'עודכן ' + new Date().toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' });
    renderPrepSummary(orders);
    renderOrders(orders);
  } catch (e) {
    if (e.message.includes('להתחבר')) checkLogin();
  } finally {
    loadingOrders = false;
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
// בדיקת הזמנות חדשות כל 10 שניות, גם כשנמצאים בלשונית התפריט.
setInterval(() => {
  if (!$('panel').classList.contains('hidden')) loadOrders();
}, 10000);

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

// ---- התראות Push לטלפון (גם כשהאתר סגור) ----
function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

function pushSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

function isIosNotInstalled() {
  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const standalone =
    window.navigator.standalone === true ||
    window.matchMedia('(display-mode: standalone)').matches;
  return isIos && !standalone;
}

function setPushStatus(text) {
  $('push-status').textContent = text;
}

async function refreshPushStatus() {
  if (!pushSupported()) {
    setPushStatus(
      isIosNotInstalled()
        ? 'באייפון צריך קודם להוסיף למסך הבית ולפתוח מהאייקון.'
        : 'הדפדפן הזה לא תומך בהתראות לטלפון.'
    );
    return;
  }
  if (Notification.permission === 'denied') {
    setPushStatus('ההתראות חסומות בהגדרות הדפדפן/הטלפון. צריך לאפשר אותן שם.');
    return;
  }
  try {
    const registration = await navigator.serviceWorker.getRegistration('/sw.js');
    const subscription = registration ? await registration.pushManager.getSubscription() : null;
    if (subscription && Notification.permission === 'granted') {
      setPushStatus('התראות לטלפון פעילות במכשיר הזה ✓');
      $('enable-push').textContent = '📱 התראות לטלפון פעילות';
    } else {
      setPushStatus('עדיין לא הופעלו התראות לטלפון במכשיר הזה.');
    }
  } catch {
    setPushStatus('');
  }
}

$('enable-push').addEventListener('click', async () => {
  if (!pushSupported()) {
    setPushStatus(
      isIosNotInstalled()
        ? 'באייפון: שיתוף ← «הוסף למסך הבית», לפתוח מהאייקון, ואז ללחוץ כאן שוב.'
        : 'הדפדפן הזה לא תומך בהתראות לטלפון.'
    );
    return;
  }
  try {
    setPushStatus('מפעילים…');
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      setPushStatus('לא אושרו התראות. אפשר לאשר בהגדרות הדפדפן/הטלפון ולנסות שוב.');
      return;
    }
    const registration = await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
    const { publicKey } = await api('/api/admin/push/public-key');
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });
    }
    const saved = await api('/api/admin/push/subscribe', {
      method: 'POST',
      body: JSON.stringify({ subscription: subscription.toJSON() }),
    });
    alertsArmed = true;
    ensureAudio();
    updateAlertsUi();
    setPushStatus(`התראות לטלפון פעילות ✓ (מכשירים רשומים: ${saved.subscriptions})`);
    $('enable-push').textContent = '📱 התראות לטלפון פעילות';
  } catch (err) {
    setPushStatus('ההפעלה נכשלה: ' + err.message);
  }
});

$('test-push').addEventListener('click', async () => {
  try {
    setPushStatus('שולחים התראת בדיקה…');
    const result = await api('/api/admin/push/test', { method: 'POST', body: '{}' });
    if (result.total === 0) {
      setPushStatus('אין עדיין מכשירים רשומים. לחצי קודם «הפעלת התראות לטלפון».');
    } else if (result.sent > 0) {
      setPushStatus(`נשלחה התראת בדיקה ל־${result.sent} מכשירים ✓`);
    } else {
      setPushStatus('השליחה נכשלה. נסי להפעיל את ההתראות מחדש במכשיר.');
    }
  } catch (err) {
    setPushStatus('השליחה נכשלה: ' + err.message);
  }
});

refreshPushStatus();

checkLogin();
