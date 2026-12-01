import { supabase } from '../../../lib/supabaseAdmin';

export default async function handler(req, res) {
  if (req.method === 'GET') {
    const { filter = 'all', search = '' } = req.query;

    // dispute filter — query call_sessions where room_name starts with dispute_
    if (filter === 'dispute') {
      let query = supabase
        .from('call_sessions')
        .select('*', { count: 'exact' })
        .like('room_name', 'dispute_%')
        .order('started_at', { ascending: false })
        .limit(100);

      if (search) query = query.or(`initiator_id.ilike.%${search}%,room_name.ilike.%${search}%`);

      const { data, count, error } = await query;
      if (error && (error.code === '42P01' || error.message?.includes('does not exist'))) {
        return res.json({ success: true, calls: [], total: 0, tableExists: false });
      }
      if (error) return res.status(500).json({ error: error.message });

      // Normalise to the shape call-management.js expects
      const calls = (data || []).map(r => ({
        id:               r.id,
        room_name:        r.room_name,
        caller_id:        r.initiator_id,
        callee_id:        null,
        call_type:        r.call_type || 'voice',
        status:           r.status === 'ended' ? 'completed' : r.status === 'answered' ? 'ongoing' : r.status,
        duration_seconds: r.duration_secs || null,
        created_at:       r.started_at,
      }));

      return res.json({ success: true, calls, total: count || 0, tableExists: true });
    }

    // all other filters — query call_logs as before
    let query = supabase
      .from('call_logs')
      .select('*', { count: 'exact' })
      .order('created_at', { ascending: false })
      .limit(100);

    if (filter !== 'all') query = query.eq('status', filter);
    if (search) query = query.or(`caller_id.ilike.%${search}%,callee_id.ilike.%${search}%`);

    const { data, count, error } = await query;

    // Table doesn't exist yet — return honest empty state
    if (error && (error.code === '42P01' || error.message?.includes('does not exist'))) {
      return res.json({ success: true, calls: [], total: 0, tableExists: false });
    }
    if (error) return res.status(500).json({ error: error.message });

    return res.json({ success: true, calls: data || [], total: count || 0, tableExists: true });
  }

  return res.status(405).json({ error: 'Method not allowed' });
}
