import crypto from 'node:crypto';

export const SESSION_COOKIE_NAME = 'ib_session';
const SESSION_MAX_AGE_SEC = 60 * 60 * 24 * 7; // 7 days

function getSecret() {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error('SESSION_SECRET is missing or too short on the server.');
  }
  return secret;
}

function base64UrlEncode(input) {
  return Buffer.from(input).toString('base64url');
}

function base64UrlDecode(input) {
  return Buffer.from(input, 'base64url').toString('utf8');
}

export function signSession(payload, opts = {}) {
  const secret = getSecret();
  const nowSec = Math.floor(Date.now() / 1000);
  const iat = Number.isFinite(Number(opts.iat)) ? Math.floor(Number(opts.iat)) : nowSec;
  const fullPayload = {
    tokenVersion: 1,
    ...payload,
    iat,
    exp: iat + SESSION_MAX_AGE_SEC,
  };
  const body = base64UrlEncode(JSON.stringify(fullPayload));
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifySession(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;

  const [body, sig] = parts;
  if (!body || !sig) return null;

  let secret;
  try {
    secret = getSecret();
  } catch {
    return null;
  }

  const expectedSig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);

  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(base64UrlDecode(body));
    const nowSec = Math.floor(Date.now() / 1000);
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < nowSec) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function normalizeTableCode(raw) {
  const clean = String(raw || '')
    .replace(/^table\s*/i, '')
    .trim();
  return /^[a-zA-Z0-9-]{1,10}$/.test(clean) ? clean.toUpperCase() : '';
}

export function signTableToken(tableCode, epoch = 1) {
  const clean = normalizeTableCode(tableCode);
  if (!clean) return '';
  const ep = Math.max(1, Math.round(Number(epoch || 1)));
  const msg = ep > 1 ? `ib_table:${clean}:v${ep}` : `ib_table:${clean}`;
  return crypto
    .createHmac('sha256', getSecret())
    .update(msg)
    .digest('base64url')
    .slice(0, 16);
}

export function verifyTableToken(tableLabelOrCode, sig, epoch = 1) {
  const clean = normalizeTableCode(tableLabelOrCode);
  if (!clean || !sig || typeof sig !== 'string') return false;
  let expected;
  try {
    expected = signTableToken(clean, epoch);
  } catch {
    return false;
  }
  const a = Buffer.from(sig.trim());
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function parseCookies(cookieHeader = '') {
  const cookies = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return cookies;
  cookieHeader.split(';').forEach((pair) => {
    const idx = pair.indexOf('=');
    if (idx === -1) return;
    const key = pair.slice(0, idx).trim();
    const val = pair.slice(idx + 1).trim();
    if (key) cookies[key] = decodeURIComponent(val);
  });
  return cookies;
}

export function buildSessionCookie(token) {
  const isProd = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'Path=/',
    'SameSite=Lax',
    `Max-Age=${SESSION_MAX_AGE_SEC}`,
  ];
  if (isProd) parts.push('Secure');
  return parts.join('; ');
}

export function buildClearSessionCookie() {
  const isProd = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'HttpOnly',
    'Path=/',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (isProd) parts.push('Secure');
  return parts.join('; ');
}
