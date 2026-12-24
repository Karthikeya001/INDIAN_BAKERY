import { createClient } from '@supabase/supabase-js';
import { parseCookies, SESSION_COOKIE_NAME, verifySession } from './_session.js';

let cachedClient = null;
let cachedKey = '';

export function isSupabaseConfigured() {
  return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

export function getSupabase() {
  const url = (process.env.SUPABASE_URL || '').trim();
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !key) return null;

  const sig = `${url}|${key.slice(0, 12)}`;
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

  // Re-evaluate owner status against live OWNER_EMAIL on every API call
  return { ...session, isOwner: isOwnerEmail(session.email) };
}

export async function requireAuthenticatedCustomer(req, res) {
  const user = getSessionFromRequest(req);
  if (!user) {
    res.status(401).json({ error: 'Please sign in with Google first.' });
    return null;
  }

  const sb = getSupabase();
  if (sb) {
    const { data: existing } = await sb
      .from('customers')
      .select('sub, is_blocked, block_reason')
      .eq('sub', user.sub)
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
  return user;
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
    'Freshly baked celebration cakes, ₹20 pastries, and hot café bites made daily in Padmavathi Colony. Pick up at the counter or order straight to your door until midnight.',
  shop_address:
    'Q23C+9VV, Hyderabad Rd, beside Himalayan Restaurant, Padmavathi Colony, Mahbubnagar, Telangana 509001',
  short_address: 'Padmavathi Colony, Hyderabad Rd, Mahbubnagar',
  hours_counter: '10:00 AM – 12:00 AM (Mon – Sun)',
  hours_delivery: '8:00 AM – 9:00 PM (5 km web delivery)',
  whatsapp_number: '919666669169',
  phone_display: '096666 69169',
  shop_lat: 16.753488,
  shop_lng: 78.022172,
  cod_radius_km: 5,
  prepay_radius_km: 15,
  upi_id: '',
  upi_name: 'INDIAN BAKERY',
  fssai_number: '',
  manual_open_override: 'auto',
  delivery_enabled: true,
  custom_cake_advance_pct: 50,
};

export async function getStoreSettings(sb) {
  if (!sb) return { ...DEFAULT_SETTINGS };
  const { data } = await sb.from('bakery_settings').select('*').eq('id', 1).maybeSingle();
  return data ? { ...DEFAULT_SETTINGS, ...data } : { ...DEFAULT_SETTINGS };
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
 * Computes exact customer ordering rules server-side:
 * - Table QR dine-in: COD/Counter pay + UPI allowed (except custom cakes always require UPI prepay)
 * - <= cod_radius_km (5 km): COD + Pickup + Delivery allowed (except Custom Cake always requires prepay)
 * - 5..15 km or GPS denied: COD blocked -> UPI + UTR Prepay required
 * - > 15 km: Delivery blocked -> Counter Pickup / Custom Cake only with UPI + UTR Prepay
 */
export function evaluateZoneRules({
  orderMode,
  viaTableQr,
  tableVerified = false,
  gpsLat,
  gpsLng,
  settings,
}) {
  const codRadius = Number(settings?.cod_radius_km ?? 5);
  const prepayRadius = Number(settings?.prepay_radius_km ?? 15);
  const isCustomCake = orderMode === 'Custom Cake';
  const deliveryEnabled = Boolean(settings?.delivery_enabled ?? true);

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

  // Table QR COD requires either a server-signed QR token or GPS inside the local COD radius
  const inShopByGps = distanceKm !== null && distanceKm <= codRadius;
  if (viaTableQr && orderMode === 'Dine-In' && (tableVerified || inShopByGps)) {
    return {
      zone: 'table_qr',
      distanceKm: distanceKm ?? 0,
      codAllowed: true,
      deliveryAllowed: true,
      prepayRequired: false,
      label: 'In-Shop Table QR · Instant Counter Order',
    };
  }

  if (distanceKm === null) {
    return {
      zone: 'gps_denied',
      distanceKm: null,
      codAllowed: false,
      deliveryAllowed: false,
      prepayRequired: true,
      label: 'Location not shared · Share GPS for delivery, or UPI Prepay for Counter Pickup / Custom Cake',
    };
  }

  if (distanceKm <= codRadius) {
    return {
      zone: 'local_cod',
      distanceKm,
      codAllowed: !isCustomCake,
      deliveryAllowed: deliveryEnabled && !isCustomCake,
      prepayRequired: isCustomCake,
      label: isCustomCake
        ? `Within ${codRadius} km (${distanceKm} km) · Custom Cake advance via UPI required`
        : `Within ${codRadius} km (${distanceKm} km) · COD & Pickup Unlocked`,
    };
  }

  if (distanceKm <= prepayRadius) {
    return {
      zone: 'prepay_15km',
      distanceKm,
      codAllowed: false,
      deliveryAllowed: deliveryEnabled && !isCustomCake,
      prepayRequired: true,
      label: `${distanceKm} km away (${codRadius}–${prepayRadius} km zone) · UPI Prepay required`,
    };
  }

  return {
    zone: 'out_of_area',
    distanceKm,
    codAllowed: false,
    deliveryAllowed: false,
    prepayRequired: true,
    label: `${distanceKm} km away (> ${prepayRadius} km) · Delivery unavailable; Prepay for Local Pickup/Gift only`,
  };
}

export function getIstStoreStatus(settings, now = new Date()) {
  const manual = settings?.manual_open_override || 'auto';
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
    const scheduledDelivery = totalMins >= 480 && totalMins <= 1260; // 8:00 AM - 9:00 PM

    const isOpen = manual === 'open' ? true : manual === 'closed' ? false : scheduledOpen;
    const isDeliveryOpen =
      isOpen && Boolean(settings?.delivery_enabled ?? true) && (manual === 'open' || scheduledDelivery);

    let shortStatus = isOpen ? 'Open till 12 AM' : 'Opens 10 AM';
    let statusText = isOpen ? 'Open Now · Till 12:00 AM' : 'Closed Now · Opens 10:00 AM';
    if (manual === 'closed') {
      shortStatus = 'Closed by Counter';
      statusText = 'Temporarily Closed by Counter';
    } else if (manual === 'open' && !scheduledOpen) {
      shortStatus = 'Open Now (Special)';
      statusText = 'Open Now · Extended Counter Hours';
    }

    return { isOpen, isDeliveryOpen, manualOverride: manual, shortStatus, statusText };
  } catch {
    const closed = manual === 'closed';
    return {
      isOpen: !closed,
      isDeliveryOpen: !closed && Boolean(settings?.delivery_enabled ?? true),
      manualOverride: manual,
      shortStatus: closed ? 'Closed by Counter' : 'Open till 12 AM',
      statusText: closed ? 'Temporarily Closed by Counter' : 'Open Daily · 10:00 AM – 12:00 AM',
    };
  }
}
