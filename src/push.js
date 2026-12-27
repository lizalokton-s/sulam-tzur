// התראות Web Push לניהול: מגיעות לטלפון גם כשהלשונית סגורה.
// מפתחות VAPID: ממשתני הסביבה אם הוגדרו, אחרת נוצרים פעם אחת ונשמרים
// במסד הנתונים כדי שיישארו יציבים בין פריסות (החלפת מפתח מבטלת מנויים).
const webpush = require('web-push');
const db = require('./db');

const VAPID_SUBJECT = process.env.VAPID_SUBJECT || 'mailto:lizalokton@gmail.com';

let vapidKeys = null;
let initPromise = null;

async function initPush() {
  if (vapidKeys) return vapidKeys;
  if (!initPromise) {
    initPromise = (async () => {
      const envPublic = process.env.VAPID_PUBLIC_KEY;
      const envPrivate = process.env.VAPID_PRIVATE_KEY;
      if (envPublic && envPrivate) {
        vapidKeys = { publicKey: envPublic, privateKey: envPrivate };
      } else {
        vapidKeys = await db.getVapidKeys();
        if (!vapidKeys || !vapidKeys.publicKey || !vapidKeys.privateKey) {
          vapidKeys = webpush.generateVAPIDKeys();
          await db.saveVapidKeys(vapidKeys);
          console.log('נוצרו מפתחות VAPID חדשים להתראות Push ונשמרו במסד הנתונים.');
        }
      }
      webpush.setVapidDetails(VAPID_SUBJECT, vapidKeys.publicKey, vapidKeys.privateKey);
      return vapidKeys;
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

async function getPublicKey() {
  const keys = await initPush();
  return keys.publicKey;
}

// שולח התראה לכל המנויים. מנויים שהדפדפן ביטל (404/410) נמחקים.
// לעולם לא זורק — כשל התראה לא יפיל הזמנה.
async function sendPushToAll(payload) {
  const result = { sent: 0, failed: 0, removed: 0, total: 0 };
  try {
    await initPush();
    const subscriptions = await db.listPushSubscriptions();
    result.total = subscriptions.length;
    const body = JSON.stringify(payload);
    await Promise.all(
      subscriptions.map(async (subscription) => {
        try {
          await webpush.sendNotification(
            { endpoint: subscription.endpoint, keys: subscription.keys },
            body,
            { TTL: 60 * 60, urgency: 'high', timeout: 10000 }
          );
          result.sent += 1;
        } catch (err) {
          if (err && (err.statusCode === 404 || err.statusCode === 410)) {
            await db.deletePushSubscription(subscription.endpoint).catch(() => {});
            result.removed += 1;
          } else {
            result.failed += 1;
            console.error('שליחת Push נכשלה:', err && err.statusCode, err && err.message);
          }
        }
      })
    );
  } catch (err) {
    console.error('שגיאה בשליחת התראות Push:', err);
  }
  return result;
}

function notifyNewOrder(order) {
  // בלי await בכוונה: ההזמנה לא מחכה להתראות.
  sendPushToAll({
    title: 'הזמנה חדשה — סולם צור',
    body: `${order.name} · כיתה ${order.className} · איסוף ${order.pickupTime} · ${order.total} ₪`,
    url: '/admin',
    tag: `order-${order.id}`,
  }).catch(() => {});
}

module.exports = { initPush, getPublicKey, sendPushToAll, notifyNewOrder };
