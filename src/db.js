// שכבת נתונים אחת, שני מנועים:
// - כשיש DATABASE_URL (ב־Render): PostgreSQL.
// - כשאין (בדיקה מקומית): קובץ JSON בתיקיית data/.
// הנתונים נשמרים כמסמכי JSON כדי שהמבנה יהיה זהה בשני המצבים.
const fs = require('fs');
const path = require('path');
const { DEFAULT_MENU, DEFAULT_SETTINGS } = require('./menu');

const usePostgres = Boolean(process.env.DATABASE_URL);
let pool = null;

const LOCAL_FILE = path.join(__dirname, '..', 'data', 'db.json');
let local = null;

function freshLocal() {
  return {
    menu: structuredClone(DEFAULT_MENU),
    settings: structuredClone(DEFAULT_SETTINGS),
    orders: [],
    nextOrderId: 1,
    pushSubscriptions: [],
    vapidKeys: null,
  };
}

function sortMenu(menu) {
  const order = new Map(DEFAULT_MENU.map((item, i) => [item.id, i]));
  return menu.sort((a, b) => (order.get(a.id) ?? 999) - (order.get(b.id) ?? 999));
}

// מוסיף פריטים חדשים מ־DEFAULT_MENU בלי לדרוס מחירים וזמינות שכבר נערכו.
function mergeMissingDefaultItems(menu) {
  const ids = new Set(menu.map((item) => item.id));
  let changed = false;
  for (const item of DEFAULT_MENU) {
    if (!ids.has(item.id)) {
      menu.push(structuredClone(item));
      changed = true;
    }
  }
  if (changed) sortMenu(menu);
  return changed;
}

function loadLocal() {
  if (local) return local;
  try {
    local = JSON.parse(fs.readFileSync(LOCAL_FILE, 'utf8'));
    if (!Array.isArray(local.menu) || !Array.isArray(local.orders)) throw new Error('bad shape');
    // קבצים ישנים, לפני ההתראות: משלימים שדות חסרים.
    if (!Array.isArray(local.pushSubscriptions)) local.pushSubscriptions = [];
    if (!('vapidKeys' in local)) local.vapidKeys = null;
  } catch {
    local = freshLocal();
    saveLocal();
  }
  if (mergeMissingDefaultItems(local.menu)) saveLocal();
  return local;
}

function saveLocal() {
  fs.mkdirSync(path.dirname(LOCAL_FILE), { recursive: true });
  const tmp = LOCAL_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(local, null, 2));
  fs.renameSync(tmp, LOCAL_FILE);
}

async function init() {
  if (!usePostgres) {
    loadLocal();
    return { engine: 'local-json' };
  }
  const { Pool } = require('pg');
  pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    // Render דורש SSL לחיבורים חיצוניים; בחיבור פנימי זה לא מזיק.
    ssl: process.env.DATABASE_URL.includes('localhost') ? false : { rejectUnauthorized: false },
  });
  await pool.query(`
    CREATE TABLE IF NOT EXISTS menu_items (id TEXT PRIMARY KEY, data JSONB NOT NULL);
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, data JSONB NOT NULL);
    CREATE TABLE IF NOT EXISTS orders (
      id SERIAL PRIMARY KEY,
      data JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS push_subscriptions (
      endpoint TEXT PRIMARY KEY,
      data JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
  // פריטים חדשים בקוד נכנסים גם למסד קיים; פריטים שכבר נערכו לא נדרסים.
  for (const item of DEFAULT_MENU) {
    await pool.query(
      'INSERT INTO menu_items (id, data) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING',
      [item.id, item]
    );
  }
  await pool.query(
    'INSERT INTO settings (key, data) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING',
    ['main', DEFAULT_SETTINGS]
  );
  return { engine: 'postgres' };
}

async function getMenu() {
  if (!usePostgres) return structuredClone(sortMenu(loadLocal().menu));
  const { rows } = await pool.query('SELECT data FROM menu_items');
  return sortMenu(rows.map((r) => r.data));
}

async function saveMenu(menu) {
  if (!usePostgres) {
    loadLocal().menu = structuredClone(menu);
    saveLocal();
    return;
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM menu_items');
    for (const item of menu) {
      await client.query('INSERT INTO menu_items (id, data) VALUES ($1, $2)', [item.id, item]);
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function getSettings() {
  if (!usePostgres) return structuredClone(loadLocal().settings);
  const { rows } = await pool.query('SELECT data FROM settings WHERE key = $1', ['main']);
  return rows[0] ? rows[0].data : structuredClone(DEFAULT_SETTINGS);
}

async function saveSettings(settings) {
  if (!usePostgres) {
    loadLocal().settings = structuredClone(settings);
    saveLocal();
    return;
  }
  await pool.query(
    'INSERT INTO settings (key, data) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data',
    ['main', settings]
  );
}

async function createOrder(order) {
  if (!usePostgres) {
    const db = loadLocal();
    order.id = db.nextOrderId++;
    db.orders.push(structuredClone(order));
    saveLocal();
    return structuredClone(order);
  }
  const { rows } = await pool.query('INSERT INTO orders (data) VALUES ($1) RETURNING id', [order]);
  order.id = rows[0].id;
  // שומרים את המזהה גם בתוך המסמך, כדי שקריאה תחזיר אובייקט שלם.
  await pool.query('UPDATE orders SET data = $1 WHERE id = $2', [order, order.id]);
  return structuredClone(order);
}

async function getOrder(id) {
  if (!usePostgres) {
    const found = loadLocal().orders.find((o) => o.id === Number(id));
    return found ? structuredClone(found) : null;
  }
  const { rows } = await pool.query('SELECT data FROM orders WHERE id = $1', [id]);
  return rows[0] ? rows[0].data : null;
}

async function updateOrder(order) {
  if (!usePostgres) {
    const db = loadLocal();
    const idx = db.orders.findIndex((o) => o.id === order.id);
    if (idx === -1) return null;
    db.orders[idx] = structuredClone(order);
    saveLocal();
    return structuredClone(order);
  }
  const { rowCount } = await pool.query('UPDATE orders SET data = $1 WHERE id = $2', [order, order.id]);
  return rowCount ? structuredClone(order) : null;
}

async function listOrders() {
  if (!usePostgres) return structuredClone(loadLocal().orders);
  const { rows } = await pool.query('SELECT data FROM orders ORDER BY id ASC');
  return rows.map((r) => r.data);
}

// ---------- התראות Push ----------
// מנוי = { endpoint, keys: { p256dh, auth }, createdAt }
async function listPushSubscriptions() {
  if (!usePostgres) return structuredClone(loadLocal().pushSubscriptions);
  const { rows } = await pool.query('SELECT data FROM push_subscriptions ORDER BY created_at ASC');
  return rows.map((r) => r.data);
}

async function savePushSubscription(subscription) {
  if (!usePostgres) {
    const db = loadLocal();
    const idx = db.pushSubscriptions.findIndex((s) => s.endpoint === subscription.endpoint);
    if (idx === -1) db.pushSubscriptions.push(structuredClone(subscription));
    else db.pushSubscriptions[idx] = structuredClone(subscription);
    saveLocal();
    return;
  }
  await pool.query(
    'INSERT INTO push_subscriptions (endpoint, data) VALUES ($1, $2) ON CONFLICT (endpoint) DO UPDATE SET data = EXCLUDED.data',
    [subscription.endpoint, subscription]
  );
}

async function deletePushSubscription(endpoint) {
  if (!usePostgres) {
    const db = loadLocal();
    db.pushSubscriptions = db.pushSubscriptions.filter((s) => s.endpoint !== endpoint);
    saveLocal();
    return;
  }
  await pool.query('DELETE FROM push_subscriptions WHERE endpoint = $1', [endpoint]);
}

// מפתחות VAPID נשמרים במסד (מפתח 'vapid' בטבלת settings) כדי שיישארו
// יציבים בין פריסות — החלפת מפתח מבטלת את כל המנויים הקיימים.
async function getVapidKeys() {
  if (!usePostgres) return structuredClone(loadLocal().vapidKeys);
  const { rows } = await pool.query('SELECT data FROM settings WHERE key = $1', ['vapid']);
  return rows[0] ? rows[0].data : null;
}

async function saveVapidKeys(keys) {
  if (!usePostgres) {
    loadLocal().vapidKeys = structuredClone(keys);
    saveLocal();
    return;
  }
  await pool.query(
    'INSERT INTO settings (key, data) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data',
    ['vapid', keys]
  );
}

module.exports = {
  init,
  getMenu,
  saveMenu,
  getSettings,
  saveSettings,
  createOrder,
  getOrder,
  updateOrder,
  listOrders,
  listPushSubscriptions,
  savePushSubscription,
  deletePushSubscription,
  getVapidKeys,
  saveVapidKeys,
  usePostgres,
};
