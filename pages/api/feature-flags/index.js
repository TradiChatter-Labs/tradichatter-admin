import { getFeatureFlags, updateFeatureFlag, logAdminAction } from '../../../lib/supabaseAdmin';
import { requireRole } from '../../../lib/apiAuth';

async function handler(req, res) {
  if (req.method === 'GET') {
    const { data, error } = await getFeatureFlags();
    if (error) return res.status(500).json({ error: error.message });
    return res.json({ success: true, flags: data });
  }

  if (req.method === 'PATCH') {
    const { id, enabled } = req.body;
    if (!id || typeof enabled !== 'boolean') {
      return res.status(400).json({ error: 'id and enabled (boolean) required' });
    }

    const adminId = req.admin?.adminId || req.headers['x-admin-id'] || 'unknown';
    const { data, error } = await updateFeatureFlag(id, enabled, adminId);
    if (error) return res.status(500).json({ error: error.message });

    await logAdminAction({
      adminId,
      action: enabled ? 'FEATURE_FLAG_ENABLED' : 'FEATURE_FLAG_DISABLED',
      entityType: 'feature_flag',
      entityId: id,
      details: { enabled },
      ip: req.headers['x-forwarded-for'] || req.socket?.remoteAddress,
    });

    return res.json({ success: true, flag: data });
  }

  return res.status(405).json({ error: 'Method not allowed' });
}

// GET is read-only — open to any authenticated admin
// PATCH mutates feature flags — requires admin role
export default async function routeHandler(req, res) {
  if (req.method === 'PATCH') {
    return requireRole('admin')(handler)(req, res);
  }
  return handler(req, res);
}
