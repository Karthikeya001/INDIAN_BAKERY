import { parseCookies, SESSION_COOKIE_NAME, verifySession } from '../_session.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  res.setHeader('Cache-Control', 'no-store');
  const cookies = parseCookies(req.headers?.cookie || '');
  const token = cookies[SESSION_COOKIE_NAME];
  const session = verifySession(token);

  if (!session) {
    return res.status(200).json({ user: null });
  }

  return res.status(200).json({
    user: {
      name: session.name,
      givenName: session.givenName,
      email: session.email,
      picture: session.picture,
      isOwner: Boolean(session.isOwner),
    },
  });
}
