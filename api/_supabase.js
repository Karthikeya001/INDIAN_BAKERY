import { createClient } from '@supabase/supabase-js';
import {
  buildClearSessionCookie,
  parseCookies,
  SESSION_COOKIE_NAME,
  verifySession,
} from './_session.js';

let cachedClient = null;
let cachedKey = '';

export function isSupabaseConfigured() {
  return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

export function getSupabase() {
  const url = (process.env.SUPABASE_URL || '').trim();
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !key) return null;

  const sig = `${url}|${key.slice(-12)}`;
  if (!cachedClient || cachedKey !== sig) {
    cachedClient = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    cachedKey = sig;
  }
  return cachedClient;
}

export function getOwnerEmails() {
  const raw = (process.env.OWNER_EMAIL || '').trim();
  if (!raw) return [];
  return raw
    .split(/[,;\s]+/)
    .map((e) => e.replace(/^['"]|['"]$/g, '').trim().toLowerCase())
    .filter(Boolean);
}

export function isOwnerConfigured() {
  return getOwnerEmails().length > 0;
}

export function isOwnerEmail(email) {
  if (!email || typeof email !== 'string') return false;
  const normalized = email.trim().toLowerCase();
  const owners = getOwnerEmails();
  return owners.includes(normalized);
}

export function getSessionFromRequest(req) {
  const cookies = parseCookies(req.headers?.cookie || '');
  const token = cookies[SESSION_COOKIE_NAME];
  const session = verifySession(token);
  if (!session) return null;

  return {
    ...session,
    email: String(session.email || '').trim().toLowerCase(),
    tokenVersion: Number(session.tokenVersion || 1),
    isOwner: isOwnerEmail(session.email),
  };
}

export async function getSessionControl(sb, email) {
  if (!sb || !email) return { tokenVersion: 1, revokedBeforeMs: 0 };
  try {
    const { data, error } = await sb
      .from('auth_session_controls')
      .select('token_version, revoked_before')
      .eq('email', String(email).trim().toLowerCase())
      .maybeSingle();
    if (error || !data) return { tokenVersion: 1, revokedBeforeMs: 0 };
    return {
      tokenVersion: Number(data.token_version || 1),
      revokedBeforeMs: data.revoked_before ? new Date(data.revoked_before).getTime() : 0,
    };
  } catch {
    return { tokenVersion: 1, revokedBeforeMs: 0 };
  }
}

export async function bumpSessionControl(sb, email) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!sb || !cleanEmail) return null;
  const current = await getSessionControl(sb, cleanEmail);
  const nextVersion = current.tokenVersion + 1;
  const nowIso = new Date().toISOString();
  const { error } = await sb.from('auth_session_controls').upsert(
    {
      email: cleanEmail,
      token_version: nextVersion,
      revoked_before: nowIso,
      updated_at: nowIso,
    },
    { onConflict: 'email' }
  );
  return { email: cleanEmail, tokenVersion: nextVersion, revokedBefore: nowIso, error };
}

export async function resolveServerSessionActor(req, sb = getSupabase()) {
  const session = getSessionFromRequest(req);
  if (!session) return null;

  if (sb) {
    const ctrl = await getSessionControl(sb, session.email);
    const issuedMs = (session.iat || 0) * 1000;
    if (
      session.tokenVersion !== ctrl.tokenVersion ||
      (ctrl.revokedBeforeMs > 0 && issuedMs <= ctrl.revokedBeforeMs)
    ) {
      return { ...session, revoked: true, role: 'customer', isOwner: false, isStaff: false };
    }
  }

  if (isOwnerEmail(session.email)) {
    return { ...session, revoked: false, role: 'owner', isOwner: true, isStaff: false };
  }

  if (sb) {
    try {
      const { data: staffRow } = await sb
        .from('staff_members')
        .select('email, role, active')
        .eq('email', session.email)
        .maybeSingle();

      if (staffRow?.active) {
        return { ...session, revoked: false, role: 'staff', isOwner: false, isStaff: true };
      }
    } catch {
      // Ignore if staff_members table hasn't been created yet
    }
  }

  return { ...session, revoked: false, role: 'customer', isOwner: false, isStaff: false };
}

export async function requireAuthenticatedCustomer(req, res) {
  const sb = getSupabase();
  const actor = await resolveServerSessionActor(req, sb);
  if (!actor || actor.revoked) {
    if (actor?.revoked) {
      res.setHeader('Set-Cookie', buildClearSessionCookie());
    }
    res.status(401).json({
      error: actor?.revoked
        ? 'Your session was signed out or revoked. Please sign in with Google again.'
        : 'Please sign in with Google first.',
    });
    return null;
  }

  if (sb && actor.role !== 'owner') {
    const { data: existing } = await sb
      .from('customers')
      .select('sub, is_blocked, block_reason')
      .eq('sub', actor.sub)
      .maybeSingle();

    if (existing?.is_blocked) {
      res.status(403).json({
        error:
          existing.block_reason ||
          'Your account has been restricted by the bakery counter. Please call +91 96666 69169.',
      });
      return null;
    }
  }
  return actor;
}

export async function requireAdminActor(req, res, { ownerOnly = false, freshWithinSec = 0 } = {}) {
  const sb = getSupabase();
  const actor = await resolveServerSessionActor(req, sb);
  if (!actor || actor.revoked) {
    if (actor?.revoked) {
      res.setHeader('Set-Cookie', buildClearSessionCookie());
    }
    res.status(401).json({
      error: actor?.revoked
        ? 'Your session was signed out or revoked. Please sign in again.'
        : 'Owner or counter staff sign-in required.',
    });
    return null;
  }

  if (actor.role !== 'owner' && actor.role !== 'staff') {
    res.status(403).json({
      error: 'Forbidden: Only the verified Owner or authorized Staff can access Admin.',
    });
    return null;
  }

  if (ownerOnly && actor.role !== 'owner') {
    res.status(403).json({
      error: 'Forbidden: Only the bakery Owner can perform this action.',
    });
    return null;
  }

  if (freshWithinSec > 0) {
    const ageSec = Math.floor(Date.now() / 1000) - Number(actor.iat || 0);
    if (ageSec > freshWithinSec || ageSec < -60) {
      res.status(401).json({
        error: 'Fresh Google sign-in required (within 5 minutes) for this security-sensitive action.',
        requiresFreshAuth: true,
      });
      return null;
    }
  }

  return actor;
}

export function requireOwner(req, res) {
  const user = getSessionFromRequest(req);
  if (!user) {
    res.status(401).json({ error: 'Owner sign-in required.' });
    return null;
  }
  if (!user.isOwner) {
    res.status(403).json({ error: 'Forbidden: Only the verified owner account can access admin.' });
    return null;
  }
  return user;
}

export const DEFAULT_SETTINGS = {
  shop_name: 'INDIAN BAKERY',
  shop_tagline: 'Fresh bakes by day. Midnight bites till 12.',
  hero_headline:
    'Freshly baked celebration cakes, ₹20 pastries, and hot café bites made daily in Padmavathi Colony. Browse the full menu anytime and order right from your table or counter.',
  shop_address:
    'Q23C+9VV, Hyderabad Rd, beside Himalayan Restaurant, Padmavathi Colony, Mahbubnagar, Telangana 509001',
  short_address: 'Padmavathi Colony, Hyderabad Rd, Mahbubnagar',
  hours_counter: '10:00 AM – 12:00 AM (Mon – Sun)',
  hours_delivery: 'Dine-In & Counter Service Only (10:00 AM – 12:00 AM)',
  whatsapp_number: '919666669169',
  phone_display: '096666 69169',
  shop_lat: 16.753488,
  shop_lng: 78.022172,
  cod_radius_km: 0.5,
  prepay_radius_km: 15,
  upi_id: '',
  upi_name: 'INDIAN BAKERY',
  fssai_number: '',
  manual_open_override: 'auto',
  delivery_enabled: false,
  custom_cake_advance_pct: 50,
  loyalty_enabled: false,
  loyalty_target_visits: 5,
  loyalty_reward_text: 'Free Pastry of your choice at the Counter',
  google_review_url: '',
  google_review_headline: 'Loved our bakes at Indian Bakery? Scan to share an honest Google Review!',
  last_counter_heartbeat_at: null,
  last_backup_exported_at: null,
};

function detectAnonKeyMistake() {
  const raw = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const parts = raw.split('.');
  if (parts.length !== 3) return false;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    return payload?.role === 'anon';
  } catch {
    return false;
  }
}

export async function getStoreSettingsStrict(sb) {
  if (!sb) {
    return { settings: null, error: new Error('Database not configured.') };
  }
  if (detectAnonKeyMistake()) {
    return {
      settings: null,
      error: new Error(
        'Vercel SUPABASE_SERVICE_ROLE_KEY has the public anon key instead of the service_role secret key.'
      ),
    };
  }
  const { data, error } = await sb.from('bakery_settings').select('*').eq('id', 1).maybeSingle();
  if (error || !data) {
    return { settings: null, error: error || new Error('Missing store settings row (id = 1).') };
  }
  return { settings: { ...DEFAULT_SETTINGS, ...data }, error: null };
}

export async function getStoreSettings(sb) {
  const { settings } = await getStoreSettingsStrict(sb);
  return settings || { ...DEFAULT_SETTINGS };
}

export function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

/**
 * In-Shop Policy (Dine-In & At-Counter Only):
 * - Delivery has been removed. Everyone can view the menu, but only customers physically
 *   at the shop (verified Table/Counter QR OR GPS within inShopRadiusKm) can place an order.
 * - Dine-In & Counter Pickup: paid at the counter. Custom Cake: advance UPI payment required.
 */
export function evaluateZoneRules({
  orderMode,
  viaTableQr,
  tableVerified = false,
  gpsLat,
  gpsLng,
  settings,
}) {
  const inShopRadius = Math.max(0.2, Number(settings?.cod_radius_km ?? 0.5));
  const isDelivery = orderMode === '5km Delivery';
  const isCustomCake = orderMode === 'Custom Cake';

  const hasValidGps =
    typeof gpsLat === 'number' &&
    typeof gpsLng === 'number' &&
    Number.isFinite(gpsLat) &&
    Number.isFinite(gpsLng) &&
    gpsLat >= -90 &&
    gpsLat <= 90 &&
    gpsLng >= -180 &&
    gpsLng <= 180;

  const distanceKm = hasValidGps
    ? haversineKm(Number(settings.shop_lat), Number(settings.shop_lng), gpsLat, gpsLng)
    : null;

  if (isDelivery) {
    return {
      zone: 'out_of_area',
      distanceKm,
      codAllowed: false,
      deliveryAllowed: false,
      inShopAllowed: false,
      prepayRequired: true,
      claimedTableQr: false,
      tableSignatureValid: false,
      label: 'Delivery unavailable — ordering is strictly for Dine-In & At-Counter guests.',
    };
  }

  if (viaTableQr && tableVerified) {
    return {
      zone: 'table_qr',
      distanceKm: distanceKm ?? 0,
      codAllowed: !isCustomCake,
      deliveryAllowed: false,
      inShopAllowed: true,
      prepayRequired: isCustomCake,
      claimedTableQr: true,
      tableSignatureValid: true,
      label: isCustomCake
        ? 'Verified Shop QR · Custom Cake advance via UPI required'
        : 'Verified Table / Counter QR · Pay at Counter after staff confirm',
    };
  }

  if (distanceKm !== null && distanceKm <= inShopRadius) {
    return {
      zone: 'local_cod',
      distanceKm,
      codAllowed: !isCustomCake,
      deliveryAllowed: false,
      inShopAllowed: true,
      prepayRequired: isCustomCake,
      claimedTableQr: false,
      tableSignatureValid: false,
      label: isCustomCake
        ? `At Shop (${distanceKm} km) · Custom Cake advance via UPI required`
        : `At Shop (${distanceKm} km) · Pay at Counter after staff confirm`,
    };
  }

  if (distanceKm !== null) {
    return {
      zone: 'out_of_area',
      distanceKm,
      codAllowed: false,
      deliveryAllowed: false,
      inShopAllowed: false,
      prepayRequired: isCustomCake,
      claimedTableQr: false,
      tableSignatureValid: false,
      label: `You are ${distanceKm} km away (shop radius ${inShopRadius} km). Ordering works only at Dine-In or the Counter.`,
    };
  }

  return {
    zone: 'gps_denied',
    distanceKm: null,
    codAllowed: false,
    deliveryAllowed: false,
    inShopAllowed: false,
    prepayRequired: isCustomCake,
    claimedTableQr: false,
    tableSignatureValid: false,
    label: 'Please scan a Table/Counter QR inside the bakery or share GPS at the counter to order.',
  };
}

export function getIstStoreStatus(settings, now = new Date()) {
  if (!settings) {
    return {
      isOpen: false,
      isDeliveryOpen: false,
      orderingPaused: true,
      counterOffline: false,
      manualOverride: 'closed',
      shortStatus: 'Ordering Paused',
      statusText: 'Ordering Paused · Call 096666 69169',
    };
  }
  const manual = settings?.manual_open_override || 'auto';
  const phoneDisplay = settings?.phone_display || '096666 69169';
  try {
    const parts = new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: 'numeric',
      minute: 'numeric',
      hour12: false,
    }).formatToParts(now);

    const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? 12);
    const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
    const totalMins = hour * 60 + minute;

    const scheduledOpen = totalMins >= 600 && totalMins <= 1439; // 10:00 AM - 12:00 AM

    const wantOpen = manual === 'open' ? true : manual === 'closed' ? false : scheduledOpen;
    const hbMs = settings?.last_counter_heartbeat_at
      ? new Date(settings.last_counter_heartbeat_at).getTime()
      : 0;
    const counterFresh = Number.isFinite(hbMs) && hbMs > 0 && now.getTime() - hbMs <= 120 * 1000;
    const counterOffline = wantOpen && !counterFresh;

    const isOpen = wantOpen && !counterOffline;
    const isDeliveryOpen = false;

    let shortStatus = isOpen ? 'Open till 12 AM' : 'Opens 10 AM';
    let statusText = isOpen ? 'Open Now · Till 12:00 AM' : 'Closed Now · Opens 10:00 AM';
    if (manual === 'closed') {
      shortStatus = 'Closed by Counter';
      statusText = 'Temporarily Closed by Counter';
    } else if (counterOffline) {
      shortStatus = `Call ${phoneDisplay}`;
      statusText = `Online Ordering Paused (Counter Device Offline) · Call ${phoneDisplay}`;
    } else if (manual === 'open' && !scheduledOpen) {
      shortStatus = 'Open Now (Special)';
      statusText = 'Open Now · Extended Counter Hours';
    }

    return {
      isOpen,
      isDeliveryOpen,
      orderingPaused: counterOffline,
      counterOffline,
      manualOverride: manual,
      shortStatus,
      statusText,
    };
  } catch {
    return {
      isOpen: false,
      isDeliveryOpen: false,
      orderingPaused: true,
      counterOffline: false,
      manualOverride: 'closed',
      shortStatus: 'Ordering Paused',
      statusText: `Ordering Paused · Call ${phoneDisplay}`,
    };
  }
}
