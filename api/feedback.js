import { getSupabase, requireAuthenticatedCustomer } from './_supabase.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const user = await requireAuthenticatedCustomer(req, res);
  if (!user) return;

  const sb = getSupabase();
  if (!sb) {
    return res.status(503).json({
      error: 'Feedback box is offline until Supabase environment variables are configured.',
    });
  }

  // Rate-limit: max 5 feedback notes per hour per verified Google account
  const sinceIso = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count: recentCount } = await sb
    .from('feedback')
    .select('id', { count: 'exact', head: true })
    .eq('customer_sub', user.sub)
    .gte('created_at', sinceIso);

  if ((recentCount || 0) >= 5) {
    return res.status(429).json({
      error: 'Too many feedback submissions in a short time. Please try again later.',
    });
  }

  let body = {};
  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
  } catch {
    return res.status(400).json({ error: 'Invalid request body' });
  }

  const rating = Number(body.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return res.status(400).json({ error: 'Please select a rating between 1 and 5.' });
  }

  const message = String(body.message || '').trim().slice(0, 500);
  if (message.length < 5) {
    return res.status(400).json({ error: 'Please share a brief note (at least 5 characters).' });
  }

  const category = String(body.category || 'General').trim().slice(0, 40);
  const customerName = String(body.name || user.name || 'Local Customer').trim().slice(0, 60);
  const orderId = String(body.orderId || '').trim().slice(0, 40);

  const { error } = await sb.from('feedback').insert({
    customer_sub: user.sub,
    customer_name: customerName,
    customer_email: user.email,
    rating,
    category,
    message,
    order_id: orderId,
  });

  if (error) {
    return res.status(500).json({ error: 'Could not send private note right now.' });
  }

  return res.status(201).json({ ok: true });
}
