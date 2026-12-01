// v3 — reads from businesses table (source of truth)
import { getSubscriptions, updateSubscription, logAdminAction } from '../../../lib/supabaseAdmin';
import { requireRole } from '../../../lib/apiAuth';

async function handler(req, res) {
  if (req.method === 'GET') {
    const { status, page = 1, limit = 50 } = req.query;
    const { data, total, error } = await getSubscriptions({
      status: status || 'all',
      page: Number(page),
      limit: Number(limit),
    });
    if (error) return res.status(500).json({ error: error.message });
    return res.json({ success: true, subscriptions: data, total });
  }

  if (req.method === 'PATCH') {
    const { id, status, reason } = req.body;
    if (!id || !status) return res.status(400).json({ error: 'id and status required' });

    const updates = { status, updated_at: new Date().toISOString() };
    if (reason) updates.admin_notes = reason;

    const { data, error } = await updateSubscription(id, updates);
    if (error) return res.status(500).json({ error: error.message });

    const adminId = req.admin?.adminId || req.headers['x-admin-id'] || 'unknown';
    await logAdminAction({
      adminId,
      action: `SUBSCRIPTION_${status.toUpperCase()}`,
      entityType: 'business',
      entityId: id,
      details: { status, reason },
      ip: req.headers['x-forwarded-for'] || req.socket?.remoteAddress,
    });

    return res.json({ success: true, subscription: data });
  }

  return res.status(405).json({ error: 'Method not allowed' });
}

// GET is read-only — open to any authenticated admin
// PATCH mutates subscription status — requires admin role
export default async function routeHandler(req, res) {
  if (req.method === 'PATCH') {
    return requireRole('admin')(handler)(req, res);
  }
  return handler(req, res);
}
