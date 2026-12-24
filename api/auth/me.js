import { buildClearSessionCookie } from '../_session.js';
import { getSupabase, isOwnerConfigured, resolveServerSessionActor } from '../_supabase.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  res.setHeader('Cache-Control', 'no-store');
  const authConfigured = Boolean(
    process.env.GOOGLE_CLIENT_ID &&
      process.env.SESSION_SECRET &&
      process.env.SESSION_SECRET.length >= 16
  );
  const ownerConfigured = isOwnerConfigured();

  const sb = getSupabase();
  const actor = await resolveServerSessionActor(req, sb);

  if (!actor || actor.revoked) {
    if (actor?.revoked) {
      res.setHeader('Set-Cookie', buildClearSessionCookie());
    }
    return res.status(200).json({ user: null, authConfigured, ownerConfigured });
  }

  return res.status(200).json({
    authConfigured,
    ownerConfigured,
    user: {
      name: actor.name,
      givenName: actor.givenName,
      email: actor.email,
      picture: actor.picture,
      isOwner: actor.isOwner,
      isStaff: actor.isStaff,
      role: actor.role,
      authAt: actor.iat || 0,
    },
  });
}
