import { OAuth2Client } from 'google-auth-library';
import { buildSessionCookie, signSession } from '../_session.js';
import { getSessionControl, getSupabase, isOwnerEmail } from '../_supabase.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) {
    return res.status(500).json({ error: 'Google sign-in is not configured on the server.' });
  }

  let credential = null;
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    credential = body?.credential;
  } catch {
    return res.status(400).json({ error: 'Invalid request body' });
  }

  if (!credential || typeof credential !== 'string' || credential.length > 4096) {
    return res.status(400).json({ error: 'Missing or invalid Google credential' });
  }

  try {
    const client = new OAuth2Client(clientId);
    const ticket = await client.verifyIdToken({
      idToken: credential,
      audience: clientId,
    });
    const payload = ticket.getPayload();

    if (!payload || !payload.sub || !payload.email || payload.email_verified !== true) {
      return res.status(401).json({ error: 'Google account could not be verified' });
    }

    const isOwner = isOwnerEmail(payload.email);

    const safeUser = {
      sub: String(payload.sub),
      name: String(payload.name || payload.given_name || 'Guest').slice(0, 80),
      givenName: String(payload.given_name || payload.name || 'Guest').slice(0, 40),
      email: String(payload.email).toLowerCase().slice(0, 120),
      picture: typeof payload.picture === 'string' ? payload.picture.slice(0, 400) : '',
      isOwner,
    };

    const sb = getSupabase();
    let role = isOwner ? 'owner' : 'customer';
    let tokenVersion = 1;

    if (sb) {
      try {
        const ctrl = await getSessionControl(sb, safeUser.email);
        tokenVersion = ctrl.tokenVersion || 1;

        if (!isOwner) {
          const { data: staffRow } = await sb
            .from('staff_members')
            .select('active')
            .eq('email', safeUser.email)
            .maybeSingle();
          if (staffRow?.active) role = 'staff';
        }

        const { data: existingCust } = await sb
          .from('customers')
          .select('sub, is_blocked, block_reason')
          .eq('sub', safeUser.sub)
          .maybeSingle();

        if (existingCust?.is_blocked && !isOwner) {
          return res.status(403).json({
            error:
              existingCust.block_reason ||
              'Your account has been restricted by Indian Bakery counter.',
          });
        }

        await sb.from('customers').upsert(
          {
            sub: safeUser.sub,
            email: safeUser.email,
            name: safeUser.name,
            picture: safeUser.picture,
            last_seen_at: new Date().toISOString(),
          },
          { onConflict: 'sub' }
        );
      } catch {
        // Allow auth session creation even if optional tables are not seeded yet
      }
    }

    const sessionUser = { ...safeUser, role, isStaff: role === 'staff', tokenVersion };
    let token;
    try {
      token = signSession(sessionUser);
    } catch {
      return res.status(500).json({
        error: 'Server SESSION_SECRET is missing or too short in Vercel Environment Variables.',
      });
    }
    res.setHeader('Set-Cookie', buildSessionCookie(token));
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      user: {
        name: safeUser.name,
        givenName: safeUser.givenName,
        email: safeUser.email,
        picture: safeUser.picture,
        isOwner: safeUser.isOwner,
        isStaff: role === 'staff',
        role,
        authAt: Math.floor(Date.now() / 1000),
      },
    });
  } catch {
    return res.status(401).json({ error: 'Sign-in verification failed' });
  }
}
