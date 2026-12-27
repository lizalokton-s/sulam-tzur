// ממשק התלמידים — תפריט, סל, הזמנה ומעקב סטטוס.
const STATUS_LABELS = {
  new: 'התקבלה',
  preparing: 'בהכנה',
  ready: 'מוכנה לאיסוף 🎉',
  picked_up: 'נאספה',
  cancelled: 'בוטלה',
};

let menu = [];
let isOpen = true;
// סל: מפתח = מזהה פריט + בחירות, כדי שכריך בבגט וכריך בלחמנייה יהיו שורות נפרדות.
const cart = new Map();

const $ = (id) => document.getElementById(id);
const shekel = (n) => `${n} ₪`;

function cartKey(itemId, options) {
  return itemId + '|' + Object.entries(options).sort().map(([k, v]) => `${k}=${v}`).join(',');
}

function unitPrice(item, options) {
  let price = item.price;
  for (const group of item.options || []) {
    const choice = group.choices.find((c) => c.id === options[group.id]) || group.choices[0];
    if (typeof choice.price === 'number') price = choice.price;
    if (typeof choice.priceDelta === 'number') price = (price ?? 0) + choice.priceDelta;
  }
  return price;
}

function defaultOptions(item) {
  const options = {};
  for (const group of item.options || []) options[group.id] = group.choices[0].id;
  return options;
}

function qtyInCart(itemId) {
  let sum = 0;
  for (const line of cart.values()) if (line.id === itemId) sum += line.qty;
  return sum;
}

function cartTotal() {
  let total = 0;
  for (const line of cart.values()) total += line.unitPrice * line.qty;
  return total;
}

function renderMenu() {
  const wrap = $('menu');
  wrap.innerHTML = '';
  const categories = [...new Set(menu.map((i) => i.category))];
  for (const category of categories) {
    const h = document.createElement('h2');
    h.className = 'category';
    h.textContent = category;
    wrap.appendChild(h);
    for (const item of menu.filter((i) => i.category === category)) {
      wrap.appendChild(menuCard(item));
    }
  }
  renderCart();
}

function menuCard(item) {
  const card = document.createElement('div');
  card.className = 'card' + (item.available ? '' : ' unavailable');
  const options = defaultOptions(item);

  const grow = document.createElement('div');
  grow.className = 'grow';
  grow.innerHTML = `<div class="name"></div><div class="desc"></div>`;
  grow.querySelector('.name').textContent = item.name;
  grow.querySelector('.desc').textContent = item.available ? item.description : 'לא זמין כרגע';
  card.appendChild(grow);

  const priceEl = document.createElement('div');
  priceEl.className = 'price';
  card.appendChild(priceEl);

  // בחירות (לחם/מילוי) — משנות את המחיר המוצג ואת שורת הסל.
  const selects = [];
  for (const group of item.options || []) {
    const select = document.createElement('select');
    select.setAttribute('aria-label', group.label);
    select.style.width = 'auto';
    select.style.marginTop = '0';
    for (const choice of group.choices) {
      const opt = document.createElement('option');
      opt.value = choice.id;
      opt.textContent = typeof choice.price === 'number' ? `${choice.label} · ${shekel(choice.price)}` : choice.label;
      select.appendChild(opt);
    }
    select.addEventListener('change', () => {
      options[group.id] = select.value;
      refresh();
    });
    selects.push(select);
    card.appendChild(select);
  }

  const qtyWrap = document.createElement('div');
  qtyWrap.className = 'qty';
  const minus = document.createElement('button');
  minus.textContent = '−';
  minus.setAttribute('aria-label', 'הפחתה');
  const n = document.createElement('span');
  n.className = 'n';
  const plus = document.createElement('button');
  plus.textContent = '+';
  plus.setAttribute('aria-label', 'הוספה');
  qtyWrap.append(minus, n, plus);
  card.appendChild(qtyWrap);

  function refresh() {
    priceEl.textContent = shekel(unitPrice(item, options));
    const line = cart.get(cartKey(item.id, options));
    n.textContent = line ? line.qty : 0;
    minus.disabled = !line;
    plus.disabled = !item.available || !isOpen;
    for (const s of selects) s.disabled = !item.available || !isOpen;
  }

  plus.addEventListener('click', () => {
    const key = cartKey(item.id, options);
    const line = cart.get(key) || {
      id: item.id,
      name: item.name,
      options: { ...options },
      optionLabels: (item.options || []).map((g) => g.choices.find((c) => c.id === options[g.id]).label),
      unitPrice: unitPrice(item, options),
      qty: 0,
    };
    line.qty = Math.min(20, line.qty + 1);
    cart.set(key, line);
    refresh();
    renderCart();
  });
  minus.addEventListener('click', () => {
    const key = cartKey(item.id, options);
    const line = cart.get(key);
    if (!line) return;
    line.qty -= 1;
    if (line.qty <= 0) cart.delete(key);
    refresh();
    renderCart();
  });

  refresh();
  return card;
}

function renderCart() {
  const total = cartTotal();
  const has = cart.size > 0;
  $('cart-bar').classList.toggle('hidden', !has);
  $('checkout').classList.toggle('hidden', !has);
  $('cart-bar-total').textContent = shekel(total);
  $('cart-total').textContent = shekel(total);

  const lines = $('cart-lines');
  lines.innerHTML = '';
  for (const line of cart.values()) {
    const div = document.createElement('div');
    div.className = 'line';
    const left = document.createElement('span');
    left.textContent = `${line.name} × ${line.qty}`;
    if (line.optionLabels.length) {
      const opts = document.createElement('div');
      opts.className = 'opts';
      opts.textContent = line.optionLabels.join(' · ');
      left.appendChild(opts);
    }
    const right = document.createElement('span');
    right.textContent = shekel(line.unitPrice * line.qty);
    div.append(left, right);
    lines.appendChild(div);
  }
}

function fillPickupTimes() {
  const select = $('f-time');
  select.innerHTML = '';
  // שעות איסוף סבירות ליום לימודים, כל חצי שעה.
  for (let minutes = 7 * 60 + 30; minutes <= 15 * 60; minutes += 30) {
    const hh = String(Math.floor(minutes / 60)).padStart(2, '0');
    const mm = String(minutes % 60).padStart(2, '0');
    const opt = document.createElement('option');
    opt.value = `${hh}:${mm}`;
    opt.textContent = `${hh}:${mm}`;
    select.appendChild(opt);
  }
  // ברירת מחדל: חצי השעה הקרובה מעכשיו, אם היא בטווח.
  const now = new Date();
  const next = Math.ceil((now.getHours() * 60 + now.getMinutes() + 15) / 30) * 30;
  const candidate = `${String(Math.floor(next / 60)).padStart(2, '0')}:${String(next % 60).padStart(2, '0')}`;
  if ([...select.options].some((o) => o.value === candidate)) select.value = candidate;
}

function savedOrders() {
  try { return JSON.parse(localStorage.getItem('sulam-orders') || '[]'); } catch { return []; }
}

function rememberOrder(order) {
  const list = savedOrders().filter((o) => o.id !== order.id);
  list.unshift({ id: order.id, code: order.code });
  localStorage.setItem('sulam-orders', JSON.stringify(list.slice(0, 10)));
}

async function submitOrder() {
  const errorBox = $('form-error');
  errorBox.classList.add('hidden');
  const payload = {
    name: $('f-name').value.trim(),
    className: $('f-class').value.trim(),
    phone: $('f-phone').value.trim(),
    pickupTime: $('f-time').value,
    notes: $('f-notes').value.trim(),
    items: [...cart.values()].map((l) => ({ id: l.id, qty: l.qty, options: l.options })),
  };
  if (!payload.name || !payload.className) {
    errorBox.textContent = 'צריך למלא שם וכיתה כדי שנדע למי ההזמנה.';
    errorBox.classList.remove('hidden');
    return;
  }
  const btn = $('submit-order');
  btn.disabled = true;
  btn.textContent = 'שולח…';
  try {
    const res = await fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'שליחת ההזמנה נכשלה');
    rememberOrder(data);
    cart.clear();
    renderMenu();
    showConfirmation(data);
    renderMyOrders();
  } catch (err) {
    errorBox.textContent = err.message;
    errorBox.classList.remove('hidden');
  } finally {
    btn.disabled = false;
    btn.textContent = 'שליחת הזמנה';
  }
}

function showConfirmation(order) {
  const box = $('confirmation');
  box.classList.remove('hidden');
  box.innerHTML = `
    <div class="success">
      <div>ההזמנה התקבלה! מספר הזמנה</div>
      <div class="num">#${order.id}</div>
      <div>איסוף בשעה <b>${order.pickupTime}</b> · לתשלום באיסוף <b>${shekel(order.total)}</b></div>
      <div class="small">שמרו את הקישור הזה למעקב אחרי ההזמנה:</div>
      <div class="small" style="direction:ltr;word-break:break-all">${location.origin}/?order=${order.id}&code=${order.code}</div>
    </div>`;
  box.scrollIntoView({ behavior: 'smooth' });
}

async function fetchOrder(id, code) {
  const res = await fetch(`/api/orders/${id}?code=${encodeURIComponent(code)}`);
  if (!res.ok) return null;
  return res.json();
}

async function renderMyOrders() {
  const wrap = $('my-orders');
  const saved = savedOrders();
  // גם הזמנה מהקישור (למשל כשפותחים קישור מעקב מהוואטסאפ).
  const params = new URLSearchParams(location.search);
  if (params.get('order') && params.get('code')) {
    const fromLink = { id: Number(params.get('order')), code: params.get('code') };
    if (!saved.some((o) => o.id === fromLink.id)) {
      saved.unshift(fromLink);
      localStorage.setItem('sulam-orders', JSON.stringify(saved.slice(0, 10)));
    }
  }
  if (!saved.length) { wrap.innerHTML = ''; return; }

  wrap.innerHTML = '<h2 class="category">ההזמנות שלי</h2>';
  for (const savedOrder of saved) {
    const order = await fetchOrder(savedOrder.id, savedOrder.code);
    if (!order) continue;
    const card = document.createElement('div');
    card.className = 'order-card';
    const itemsText = order.items
      .map((i) => `${i.name}${i.options.length ? ' (' + i.options.map((o) => o.label).join(', ') + ')' : ''} × ${i.qty}`)
      .join(' · ');
    card.innerHTML = `
      <div class="order-head">
        <span class="who">הזמנה #${order.id}</span>
        <span class="badge ${order.status}">${STATUS_LABELS[order.status] || order.status}</span>
      </div>
      <div class="order-items"></div>
      <div class="small">איסוף ${order.pickupTime} · ${shekel(order.total)} לתשלום באיסוף</div>`;
    card.querySelector('.order-items').textContent = itemsText;
    if (order.status === 'new') {
      const actions = document.createElement('div');
      actions.className = 'order-actions';
      const cancel = document.createElement('button');
      cancel.className = 'danger';
      cancel.textContent = 'ביטול הזמנה';
      cancel.addEventListener('click', async () => {
        if (!confirm('לבטל את ההזמנה?')) return;
        const res = await fetch(`/api/orders/${order.id}/cancel`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: savedOrder.code }),
        });
        const data = await res.json();
        if (!res.ok) alert(data.error || 'הביטול נכשל');
        renderMyOrders();
      });
      actions.appendChild(cancel);
      card.appendChild(actions);
    }
    wrap.appendChild(card);
  }
}

async function init() {
  fillPickupTimes();
  const res = await fetch('/api/menu');
  const data = await res.json();
  menu = data.menu;
  isOpen = data.open;
  $('open-status').textContent = isOpen ? 'פתוח להזמנות' : 'סגור להזמנות';
  if (!isOpen) {
    const notice = $('closed-notice');
    notice.textContent = data.closedMessage;
    notice.classList.remove('hidden');
  }
  renderMenu();
  renderMyOrders();
  // רענון סטטוס ההזמנות שלי כל חצי דקה.
  setInterval(renderMyOrders, 30000);
}

$('go-checkout').addEventListener('click', () => {
  $('checkout').scrollIntoView({ behavior: 'smooth' });
});
$('submit-order').addEventListener('click', submitOrder);

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

init().catch(() => {
  $('open-status').textContent = 'שגיאה בטעינה';
});
