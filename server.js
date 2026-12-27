// שרת «סולם צור» — הזמנות מראש לאיסוף בקפיטריה.
// הרצה מקומית:  ADMIN_PASSWORD=סיסמה-שלך npm start
// ב־Render: DATABASE_URL ו־ADMIN_PASSWORD מגיעים ממשתני הסביבה.
const crypto = require('crypto');
const path = require('path');
const express = require('express');
const db = require('./src/db');
const push = require('./src/push');

const app = express();
const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const SESSION_SECRET =
  process.env.SESSION_SECRET ||
  (ADMIN_PASSWORD ? crypto.createHash('sha256').update('sulam-tzur:' + ADMIN_PASSWORD).digest('hex') : '');

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '64kb' }));
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

const STATUSES = ['new', 'preparing', 'ready', 'picked_up', 'cancelled'];

// ---------- עזרים ----------
function sign(value) {
  return crypto.createHmac('sha256', SESSION_SECRET).update(value).digest('hex');
}

function makeAdminCookie() {
  const payload = Buffer.from(JSON.stringify({ admin: true, exp: Date.now() + 1000 * 60 * 60 * 12 })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

function isAdmin(req) {
  if (!ADMIN_PASSWORD || !SESSION_SECRET) return false;
  const raw = (req.headers.cookie || '')
    .split(';')
    .map((c) => c.trim())
    .find((c) => c.startsWith('admin_session='));
  if (!raw) return false;
  const value = decodeURIComponent(raw.slice('admin_session='.length));
  const [payload, signature] = value.split('.');
  if (!payload || !signature) return false;
  const expected = sign(payload);
  if (signature.length !== expected.length) return false;
  if (!crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return data.admin === true && data.exp > Date.now();
  } catch {
    return false;
  }
}

function requireAdmin(req, res, next) {
  if (!isAdmin(req)) return res.status(401).json({ error: 'צריך להתחבר לניהול' });
  next();
}

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

// הגבלת קצב פשוטה בזיכרון: לפי IP וסוג פעולה.
const rateBuckets = new Map();
function rateLimit(key, max, windowMs) {
  const now = Date.now();
  const bucket = (rateBuckets.get(key) || []).filter((t) => now - t < windowMs);
  if (bucket.length >= max) {
    rateBuckets.set(key, bucket);
    return false;
  }
  bucket.push(now);
  rateBuckets.set(key, bucket);
  return true;
}

function cleanText(value, maxLen) {
  return String(value ?? '').trim().slice(0, maxLen);
}

// מחשב מחיר פריט מהתפריט שבשרת בלבד — לא סומכים על מחיר מהלקוח.
function priceItem(menuItem, chosenOptions) {
  let price = menuItem.price;
  const resolved = [];
  for (const group of menuItem.options || []) {
    const choiceId = chosenOptions ? chosenOptions[group.id] : null;
    const choice = group.choices.find((c) => c.id === choiceId) || group.choices[0];
    if (!choice) throw new Error(`חסרה בחירה ב${group.label}`);
    if (typeof choice.price === 'number') price = choice.price;
    if (typeof choice.priceDelta === 'number') price = (price ?? 0) + choice.priceDelta;
    resolved.push({ group: group.label, label: choice.label });
  }
  if (typeof price !== 'number' || price < 0) throw new Error('מחיר לא תקין לפריט');
  return { unitPrice: price, options: resolved };
}

function publicOrder(order) {
  return {
    id: order.id,
    name: order.name,
    className: order.className,
    pickupTime: order.pickupTime,
    items: order.items,
    total: order.total,
    status: order.status,
    notes: order.notes,
    createdAt: order.createdAt,
  };
}

// ---------- API ציבורי ----------
app.get('/api/menu', async (req, res) => {
  const [menu, settings] = await Promise.all([db.getMenu(), db.getSettings()]);
  res.json({ menu, open: settings.open, closedMessage: settings.closedMessage });
});

app.post('/api/orders', async (req, res) => {
  try {
    if (!rateLimit('order:' + req.ip, 15, 10 * 60 * 1000)) {
      return res.status(429).json({ error: 'יותר מדי הזמנות בזמן קצר. נסו שוב בעוד כמה דקות.' });
    }
    const settings = await db.getSettings();
    if (!settings.open) return res.status(409).json({ error: settings.closedMessage });

    const name = cleanText(req.body.name, 60);
    const className = cleanText(req.body.className, 30);
    const phone = cleanText(req.body.phone, 20);
    const pickupTime = cleanText(req.body.pickupTime, 5);
    const notes = cleanText(req.body.notes, 300);
    if (!name) return res.status(400).json({ error: 'צריך למלא שם' });
    if (!className) return res.status(400).json({ error: 'צריך למלא כיתה' });
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(pickupTime)) {
      return res.status(400).json({ error: 'צריך לבחור שעת איסוף' });
    }
    const requested = Array.isArray(req.body.items) ? req.body.items : [];
    if (requested.length === 0 || requested.length > 30) {
      return res.status(400).json({ error: 'הסל ריק' });
    }

    const menu = await db.getMenu();
    const byId = new Map(menu.map((item) => [item.id, item]));
    const items = [];
    let total = 0;
    for (const line of requested) {
      const menuItem = byId.get(line.id);
      if (!menuItem) return res.status(400).json({ error: 'פריט לא מוכר בתפריט' });
      if (!menuItem.available) return res.status(409).json({ error: `«${menuItem.name}» לא זמין כרגע` });
      const qty = Math.floor(Number(line.qty));
      if (!Number.isFinite(qty) || qty < 1 || qty > 20) {
        return res.status(400).json({ error: 'כמות לא תקינה' });
      }
      const { unitPrice, options } = priceItem(menuItem, line.options || {});
      items.push({ id: menuItem.id, name: menuItem.name, options, qty, unitPrice });
      total += unitPrice * qty;
    }

    const order = await db.createOrder({
      code: crypto.randomBytes(3).toString('hex').toUpperCase(),
      name,
      className,
      phone,
      pickupTime,
      notes,
      items,
      total,
      status: 'new',
      createdAt: new Date().toISOString(),
    });
    // התראת Push לטלפון של Elizabeth — לא מחכים לה ולא מפילים הזמנה בגללה.
    push.notifyNewOrder(order);
    res.status(201).json({ ...publicOrder(order), code: order.code });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'משהו השתבש בשליחת ההזמנה. נסו שוב.' });
  }
});

async function findOrderByCode(req, res) {
  const order = await db.getOrder(req.params.id);
  const code = cleanText(req.query.code || req.body?.code, 12).toUpperCase();
  if (!order || !code || !safeEqual(code, order.code)) {
    res.status(404).json({ error: 'ההזמנה לא נמצאה' });
    return null;
  }
  return order;
}

app.get('/api/orders/:id', async (req, res) => {
  const order = await findOrderByCode(req, res);
  if (order) res.json(publicOrder(order));
});

app.post('/api/orders/:id/cancel', async (req, res) => {
  const order = await findOrderByCode(req, res);
  if (!order) return;
  if (order.status !== 'new') {
    return res.status(409).json({ error: 'אי אפשר לבטל הזמנה שכבר בהכנה. דברו עם הקפיטריה.' });
  }
  order.status = 'cancelled';
  await db.updateOrder(order);
  res.json(publicOrder(order));
});

// ---------- API ניהול ----------
app.post('/api/admin/login', (req, res) => {
  if (!ADMIN_PASSWORD) {
    return res.status(503).json({ error: 'סיסמת הניהול לא הוגדרה בשרת (ADMIN_PASSWORD)' });
  }
  if (!rateLimit('login:' + req.ip, 10, 10 * 60 * 1000)) {
    return res.status(429).json({ error: 'יותר מדי ניסיונות. נסו שוב בעוד כמה דקות.' });
  }
  if (!safeEqual(req.body.password || '', ADMIN_PASSWORD)) {
    return res.status(401).json({ error: 'סיסמה שגויה' });
  }
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `admin_session=${encodeURIComponent(makeAdminCookie())}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${60 * 60 * 12}${secure}`
  );
  res.json({ ok: true });
});

app.post('/api/admin/logout', (req, res) => {
  res.setHeader('Set-Cookie', 'admin_session=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0');
  res.json({ ok: true });
});

app.get('/api/admin/me', (req, res) => {
  res.json({ admin: isAdmin(req), configured: Boolean(ADMIN_PASSWORD) });
});

app.get('/api/admin/orders', requireAdmin, async (req, res) => {
  const orders = await db.listOrders();
  // "היום" לפי שעון ישראל, כדי שהזמנות הבוקר לא ייעלמו בגלל UTC.
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
  const todays = orders.filter(
    (o) => new Date(o.createdAt).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' }) === today
  );
  todays.sort((a, b) => a.pickupTime.localeCompare(b.pickupTime) || a.id - b.id);
  res.json({ orders: todays, date: today });
});

app.patch('/api/admin/orders/:id/status', requireAdmin, async (req, res) => {
  const status = cleanText(req.body.status, 20);
  if (!STATUSES.includes(status)) return res.status(400).json({ error: 'סטטוס לא תקין' });
  const order = await db.getOrder(req.params.id);
  if (!order) return res.status(404).json({ error: 'ההזמנה לא נמצאה' });
  order.status = status;
  await db.updateOrder(order);
  res.json(publicOrder(order));
});

app.get('/api/admin/menu', requireAdmin, async (req, res) => {
  const [menu, settings] = await Promise.all([db.getMenu(), db.getSettings()]);
  res.json({ menu, settings });
});

app.put('/api/admin/menu', requireAdmin, async (req, res) => {
  const menu = Array.isArray(req.body.menu) ? req.body.menu : null;
  if (!menu || menu.length === 0 || menu.length > 100) {
    return res.status(400).json({ error: 'תפריט לא תקין' });
  }
  for (const item of menu) {
    item.name = cleanText(item.name, 80);
    item.description = cleanText(item.description, 160);
    item.category = cleanText(item.category, 40) || 'כללי';
    item.available = Boolean(item.available);
    if (item.price !== null) {
      item.price = Number(item.price);
      if (!Number.isFinite(item.price) || item.price < 0 || item.price > 1000) {
        return res.status(400).json({ error: `מחיר לא תקין ב«${item.name}»` });
      }
    }
    for (const group of item.options || []) {
      for (const choice of group.choices || []) {
        if (typeof choice.price === 'number' && (choice.price < 0 || choice.price > 1000)) {
          return res.status(400).json({ error: `מחיר לא תקין ב«${item.name}»` });
        }
      }
    }
  }
  await db.saveMenu(menu);
  res.json({ ok: true, menu });
});

app.put('/api/admin/settings', requireAdmin, async (req, res) => {
  const settings = {
    open: Boolean(req.body.open),
    closedMessage: cleanText(req.body.closedMessage, 200) || 'הקפיטריה סגורה כרגע להזמנות.',
  };
  await db.saveSettings(settings);
  res.json({ ok: true, settings });
});

// ---------- התראות Push לניהול ----------
app.get('/api/admin/push/public-key', requireAdmin, async (req, res) => {
  try {
    res.json({ publicKey: await push.getPublicKey() });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'לא הצלחנו להכין את ההתראות בשרת' });
  }
});

app.post('/api/admin/push/subscribe', requireAdmin, async (req, res) => {
  const sub = req.body && req.body.subscription ? req.body.subscription : req.body;
  const endpoint = cleanText(sub && sub.endpoint, 1000);
  const p256dh = cleanText(sub && sub.keys && sub.keys.p256dh, 300);
  const auth = cleanText(sub && sub.keys && sub.keys.auth, 100);
  let validEndpoint = false;
  try {
    validEndpoint = new URL(endpoint).protocol === 'https:';
  } catch {
    validEndpoint = false;
  }
  if (!validEndpoint || !p256dh || !auth) {
    return res.status(400).json({ error: 'מנוי התראות לא תקין' });
  }
  await db.savePushSubscription({
    endpoint,
    keys: { p256dh, auth },
    createdAt: new Date().toISOString(),
  });
  const all = await db.listPushSubscriptions();
  res.status(201).json({ ok: true, subscriptions: all.length });
});

app.delete('/api/admin/push/subscribe', requireAdmin, async (req, res) => {
  const endpoint = cleanText(req.body && req.body.endpoint, 1000);
  if (!endpoint) return res.status(400).json({ error: 'חסר מנוי לביטול' });
  await db.deletePushSubscription(endpoint);
  const all = await db.listPushSubscriptions();
  res.json({ ok: true, subscriptions: all.length });
});

app.post('/api/admin/push/test', requireAdmin, async (req, res) => {
  const result = await push.sendPushToAll({
    title: 'התראת בדיקה — סולם צור',
    body: 'אם ראית את זה, ההתראות לטלפון עובדות ✓',
    url: '/admin',
    tag: 'push-test',
  });
  res.json({ ok: true, ...result });
});

app.get('/healthz', (req, res) => res.json({ ok: true }));

db.init()
  .then(async ({ engine }) => {
    // מכינים מפתחות VAPID מראש; כשל כאן לא עוצר את האתר.
    await push.initPush().catch((err) => console.error('אתחול Push נכשל:', err));
    app.listen(PORT, () => {
      console.log(`סולם צור רץ על פורט ${PORT} (נתונים: ${engine})`);
      if (!ADMIN_PASSWORD) console.warn('אזהרה: ADMIN_PASSWORD לא הוגדר — מסך הניהול חסום עד שיוגדר.');
    });
  })
  .catch((err) => {
    console.error('שגיאה באתחול מסד הנתונים:', err);
    process.exit(1);
  });
