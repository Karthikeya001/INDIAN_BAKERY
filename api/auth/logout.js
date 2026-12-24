import { buildClearSessionCookie } from '../_session.js';
import { bumpSessionControl, getSupabase, resolveServerSessionActor } from '../_supabase.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const sb = getSupabase();
    const actor = await resolveServerSessionActor(req, sb);
    if (sb && actor?.email) {
      await bumpSessionControl(sb, actor.email);
    }
  } catch {
    // Still clear cookie even if session control write fails
  }

  res.setHeader('Set-Cookie', buildClearSessionCookie());
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({ ok: true });
}
