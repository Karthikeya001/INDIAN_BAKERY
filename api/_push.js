import * as webpushNs from 'web-push';

const webpush = webpushNs.default || webpushNs;

let customTestSender = null;

export function getPublicVapidKey() {
  return (process.env.VAPID_PUBLIC_KEY || process.env.VITE_VAPID_PUBLIC_KEY || '').trim();
}

export function isPushConfigured() {
  const pub = getPublicVapidKey();
  const priv = (process.env.VAPID_PRIVATE_KEY || '').trim();
  return Boolean(pub && priv);
}

export function setPushSenderForTests(fn) {
  customTestSender = typeof fn === 'function' ? fn : null;
}

function getConfiguredWebPush() {
  const pub = getPublicVapidKey();
  const priv = (process.env.VAPID_PRIVATE_KEY || '').trim();
  const subject = (process.env.VAPID_SUBJECT || 'mailto:indianbakery@mahbubnagar.local').trim();
  if (!pub || !priv) return null;
  try {
    webpush.setVapidDetails(subject, pub, priv);
    return webpush;
  } catch {
    return null;
  }
}

/**
 * Sends a Web Push notification to active Owner and/or Counter PWA devices.
 * Deactivates expired (404 / 410) push endpoints automatically.
 */
export async function sendPushNotificationToApps(
  sb,
  {
    appKinds = ['counter', 'owner'],
    actorEmails = null,
    title,
    body,
    url = '/counter',
    tag = 'ib-order',
    data = {},
  }
) {
  if (!sb) return { sent: 0, skipped: 'no_db' };
  const sender = customTestSender;
  const wp = sender ? null : getConfiguredWebPush();
  if (!sender && !wp) {
    return { sent: 0, skipped: 'vapid_not_configured' };
  }

  const emailFilter = Array.isArray(actorEmails)
    ? new Set(actorEmails.map((e) => String(e || '').trim().toLowerCase()).filter(Boolean))
    : null;

  let rows = [];
  try {
    const { data: subs, error } = await sb
      .from('push_subscriptions')
      .select('endpoint, p256dh, auth, app_kind, actor_email, active')
      .eq('active', true);
    if (error || !Array.isArray(subs)) return { sent: 0, skipped: 'query_failed' };
    rows = subs.filter(
      (s) =>
        appKinds.includes(s.app_kind) &&
        (!emailFilter || emailFilter.has(String(s.actor_email || '').trim().toLowerCase()))
    );
  } catch {
    return { sent: 0, skipped: 'query_error' };
  }

  if (rows.length === 0) return { sent: 0, skipped: 'no_subscribers' };

  const payload = JSON.stringify({
    title: String(title || 'Indian Bakery').slice(0, 120),
    body: String(body || '').slice(0, 240),
    url: String(url || '/counter'),
    tag: String(tag || 'ib-order'),
    data,
    sentAt: new Date().toISOString(),
  });

  let sent = 0;
  for (const row of rows) {
    const subscription = {
      endpoint: row.endpoint,
      keys: { p256dh: row.p256dh, auth: row.auth },
    };
    try {
      if (sender) {
        await sender(subscription, payload);
      } else {
        await wp.sendNotification(subscription, payload, { TTL: 300, urgency: 'high' });
      }
      sent += 1;
    } catch (err) {
      const code = Number(err?.statusCode || 0);
      if (code === 404 || code === 410) {
        try {
          await sb
            .from('push_subscriptions')
            .update({ active: false, updated_at: new Date().toISOString() })
            .eq('endpoint', row.endpoint);
        } catch {
          // ignore cleanup failure
        }
      }
    }
  }

  return { sent, total: rows.length };
}
