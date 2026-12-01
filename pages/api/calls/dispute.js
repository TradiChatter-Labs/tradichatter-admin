// POST /api/calls/dispute
// Proxies to Rust POST /api/calls/dispute/initiate
// Only called from the admin portal — passes DISPUTE_ADMIN_KEY from env

const RUST_API = process.env.RUST_API_URL || 'https://api.tradichatter.store';
const DISPUTE_ADMIN_KEY = process.env.DISPUTE_ADMIN_KEY || '';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const { order_id, escrow_id, seller_id, seller_name, customer_id, customer_name, admin_id, admin_name } = req.body;

  if (!order_id || !seller_id || !customer_id || !admin_id) {
    return res.status(400).json({ error: 'Missing required fields' });
  }

  try {
    const response = await fetch(`${RUST_API}/api/calls/dispute/initiate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-key': DISPUTE_ADMIN_KEY,
      },
      body: JSON.stringify({
        order_id,
        escrow_id: escrow_id || null,
        seller_id,
        seller_name: seller_name || 'Seller',
        customer_id,
        customer_name: customer_name || 'Customer',
        admin_id,
        admin_name: admin_name || 'TradiChatter Support',
      }),
    });

    const data = await response.json();
    return res.status(response.ok ? 200 : 500).json(data);
  } catch (err) {
    console.error('[dispute-call] proxy error:', err.message);
    return res.status(500).json({ error: 'Failed to initiate dispute call' });
  }
}
