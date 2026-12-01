// GET /api/dispute-calls — fetch history from dispute_calls table
import { supabase } from '../../lib/supabaseAdmin';

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

  const { status, outcome, limit = 50, page = 1 } = req.query;
  const offset = (Number(page) - 1) * Number(limit);

  let query = supabase
    .from('dispute_calls')
    .select('*', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range(offset, offset + Number(limit) - 1);

  if (status) query = query.eq('status', status);
  if (outcome) query = query.eq('outcome', outcome);

  const { data, count, error } = await query;
  if (error) return res.status(500).json({ error: error.message });

  return res.json({ success: true, calls: data || [], total: count || 0 });
}
