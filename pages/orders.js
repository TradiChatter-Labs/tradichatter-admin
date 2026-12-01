import { useState, useEffect, useRef, useCallback } from 'react';
import { ShoppingCart, Search, RefreshCw, DollarSign, Phone, PhoneOff, Mic, MicOff, CheckCircle, AlertTriangle } from 'lucide-react';

export default function OrdersPage() {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  useEffect(() => { fetchOrders(); }, [page, statusFilter]);

  const fetchOrders = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page, limit: 50 });
      if (search) params.set('search', search);
      if (statusFilter) params.set('status', statusFilter);
      const res = await fetch(`/api/orders?${params}`);
      const json = await res.json();
      if (json.success) { setOrders(json.orders); setTotal(json.total); }
    } catch (err) { console.error(err); }
    finally { setLoading(false); }
  };

  const getStatusColor = (status) => {
    const colors = { pending: 'bg-yellow-100 text-yellow-800', confirmed: 'bg-blue-100 text-blue-800', delivered: 'bg-green-100 text-green-800', completed: 'bg-green-100 text-green-800', cancelled: 'bg-red-100 text-red-800', refunded: 'bg-purple-100 text-purple-800' };
    return colors[status] || 'bg-gray-100 text-gray-800';
  };

  const totalRevenue = orders.filter(o => o.payment_status === 'paid').reduce((sum, o) => sum + (o.total_amount || 0), 0);

  // ── Dispute Call State ────────────────────────────────────────────────
  const [disputeModal, setDisputeModal] = useState(null);
  const [callState, setCallState] = useState('idle');
  const [callError, setCallError] = useState('');
  const [isMuted, setIsMuted] = useState(false);
  const [resolutionNotes, setResolutionNotes] = useState('');
  const [participants, setParticipants] = useState([]);
  const roomRef = useRef(null);
  const audioRef = useRef(null);

  const startDisputeCall = async (order) => {
    setCallState('starting');
    setCallError('');
    setParticipants([]);
    try {
      const res = await fetch('/api/calls/dispute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          order_id:      order.id,
          escrow_id:     null,
          seller_id:     order.business_id,
          seller_name:   order.business_name || order.business_id?.slice(0, 8) || 'Seller',
          customer_id:   order.customer_id,
          customer_name: order.customer_name || order.customer_phone || 'Customer',
          admin_id:      'admin',
          admin_name:    'TradiChatter Support',
        }),
      });
      const data = await res.json();
      if (!data.success) { setCallError(data.error || 'Failed to start call'); setCallState('idle'); return; }
      setCallState('waiting');

      const LIVEKIT_URL = 'wss://tradichatter-59mg4tfm.livekit.cloud';
      const { Room, RoomEvent, createLocalTracks } = await import('livekit-client');
      const room = new Room({ adaptiveStream: true, dynacast: true });
      roomRef.current = room;

      room.on(RoomEvent.Connected, () => setCallState('active'));
      room.on(RoomEvent.ParticipantConnected, (p) => setParticipants(prev => [...prev.filter(x => x !== p.identity), p.identity]));
      room.on(RoomEvent.ParticipantDisconnected, (p) => setParticipants(prev => prev.filter(x => x !== p.identity)));
      room.on(RoomEvent.TrackSubscribed, (track) => {
        if (track.kind === 'audio') {
          const el = audioRef.current || (() => { const e = document.createElement('audio'); e.autoplay = true; e.playsInline = true; document.body.appendChild(e); audioRef.current = e; return e; })();
          el.srcObject = new MediaStream([track.mediaStreamTrack || track]);
          el.play().catch(() => {});
        }
      });
      room.on(RoomEvent.Disconnected, () => {
        setCallState('ended');
        if (audioRef.current) { audioRef.current.srcObject = null; audioRef.current.remove(); audioRef.current = null; }
      });

      await room.connect(LIVEKIT_URL, data.admin_token);
      try { const tracks = await createLocalTracks({ audio: true, video: false }); for (const t of tracks) await room.localParticipant.publishTrack(t); } catch (_) {}
    } catch (err) { setCallError(err.message); setCallState('idle'); }
  };

  const endDisputeCall = async () => {
    if (roomRef.current) { try { await roomRef.current.disconnect(); } catch (_) {} roomRef.current = null; }
    setCallState('ended');
  };

  const toggleMute = () => {
    if (!roomRef.current) return;
    const muted = !isMuted;
    setIsMuted(muted);
    try { roomRef.current.localParticipant.setMicrophoneEnabled(!muted); } catch (_) {}
  };

  const closeDisputeModal = () => {
    setDisputeModal(null); setCallState('idle'); setCallError('');
    setResolutionNotes(''); setParticipants([]);
  };

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900">Orders</h1>
        <p className="text-sm text-gray-600">All orders across the retail platform.</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 mb-6">
        <div className="bg-white shadow rounded-lg p-4"><p className="text-sm text-gray-500">Total Orders</p><p className="text-2xl font-bold">{total}</p></div>
        <div className="bg-white shadow rounded-lg p-4"><p className="text-sm text-gray-500">Pending</p><p className="text-2xl font-bold text-yellow-600">{orders.filter(o => o.status === 'pending').length}</p></div>
        <div className="bg-white shadow rounded-lg p-4"><p className="text-sm text-gray-500">Completed</p><p className="text-2xl font-bold text-green-600">{orders.filter(o => o.status === 'completed' || o.status === 'delivered').length}</p></div>
        <div className="bg-white shadow rounded-lg p-4"><p className="text-sm text-gray-500">Revenue (this page)</p><p className="text-2xl font-bold text-blue-600">₦{totalRevenue.toLocaleString()}</p></div>
      </div>

      <div className="flex gap-4 mb-6">
        <div className="flex-1 relative">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
          <input type="text" placeholder="Search by business or customer..." value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && fetchOrders()} className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-md" />
        </div>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="px-4 py-2 border border-gray-300 rounded-md">
          <option value="">All Status</option>
          <option value="pending">Pending</option>
          <option value="confirmed">Confirmed</option>
          <option value="delivered">Delivered</option>
          <option value="completed">Completed</option>
          <option value="cancelled">Cancelled</option>
          <option value="disputed">Disputed</option>
        </select>
        <button onClick={fetchOrders} className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 flex items-center">
          <RefreshCw className="h-4 w-4 mr-2" /> Refresh
        </button>
      </div>

      <div className="bg-white shadow rounded-lg overflow-hidden">
        {loading ? (
          <div className="flex justify-center py-12"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div></div>
        ) : (
          <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Order ID</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Business</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Customer</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Amount</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Status</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Payment</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Date</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {orders.map((order) => (
                <tr key={order.id} className="hover:bg-gray-50">
                  <td className="px-6 py-4 text-sm font-mono text-gray-900">{order.id?.slice(0, 8)}</td>
                  <td className="px-6 py-4 text-sm text-gray-700">{order.business_name || '—'}</td>
                  <td className="px-6 py-4 text-sm text-gray-700">{order.customer_name || '—'}</td>
                  <td className="px-6 py-4 text-sm font-medium text-gray-900">₦{(order.total_amount || 0).toLocaleString()}</td>
                  <td className="px-6 py-4"><span className={`px-2 py-1 text-xs font-semibold rounded-full ${getStatusColor(order.status)}`}>{order.status}</span></td>
                  <td className="px-6 py-4"><span className={`text-xs ${order.payment_status === 'paid' ? 'text-green-600' : 'text-gray-500'}`}>{order.payment_status || 'unpaid'}</span></td>
                  <td className="px-6 py-4 text-sm text-gray-500">{order.created_at ? new Date(order.created_at).toLocaleDateString() : '—'}</td>
                  <td className="px-6 py-4">
                    {order.status === 'disputed' && (
                      <button
                        onClick={() => { setDisputeModal(order); setCallState('idle'); setCallError(''); setResolutionNotes(''); setParticipants([]); }}
                        className="inline-flex items-center px-2 py-1 bg-blue-600 text-white rounded text-xs font-medium hover:bg-blue-700"
                      >
                        <Phone className="h-3 w-3 mr-1" />Mediation Call
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* ── Dispute Mediation Call Modal ─────────────────────────────────── */}
      {disputeModal && (
        <div className="fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-lg">
            <div className="bg-blue-700 rounded-t-xl px-6 py-4 flex items-center justify-between">
              <div>
                <h2 className="text-white font-bold text-lg">📞 Dispute Mediation Call</h2>
                <p className="text-blue-200 text-sm mt-0.5">Order #{disputeModal.id?.slice(0, 8).toUpperCase()} · ₦{(disputeModal.total_amount || 0).toLocaleString()}</p>
              </div>
              {callState === 'idle' && <button onClick={closeDisputeModal} className="text-blue-200 hover:text-white text-xl font-bold">✕</button>}
            </div>
            <div className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="bg-gray-50 rounded-lg p-3">
                  <p className="text-xs text-gray-500 font-medium uppercase">Seller</p>
                  <p className="text-sm font-semibold text-gray-800 mt-1">{disputeModal.business_name || disputeModal.business_id?.slice(0, 8) || '—'}</p>
                  <p className="text-xs text-gray-400">{disputeModal.business_id?.slice(0, 12)}</p>
                </div>
                <div className="bg-gray-50 rounded-lg p-3">
                  <p className="text-xs text-gray-500 font-medium uppercase">Customer</p>
                  <p className="text-sm font-semibold text-gray-800 mt-1">{disputeModal.customer_name || '—'}</p>
                  <p className="text-xs text-gray-400">{disputeModal.customer_phone || disputeModal.customer_id?.slice(0, 12)}</p>
                </div>
              </div>
              {callError && <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700">{callError}</div>}
              {callState === 'idle' && (
                <button onClick={() => startDisputeCall(disputeModal)} className="w-full flex items-center justify-center gap-2 bg-blue-600 text-white py-3 rounded-lg font-semibold hover:bg-blue-700">
                  <Phone className="h-5 w-5" /> Start Mediation Call
                </button>
              )}
              {callState === 'starting' && (
                <div className="flex items-center justify-center gap-3 py-4">
                  <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-blue-600" />
                  <span className="text-gray-600 font-medium">Connecting to LiveKit...</span>
                </div>
              )}
              {(callState === 'waiting' || callState === 'active') && (
                <>
                  <div className={`rounded-lg p-3 text-center font-semibold text-sm ${callState === 'active' ? 'bg-green-50 text-green-700' : 'bg-yellow-50 text-yellow-700'}`}>
                    {callState === 'active' ? '🟢 Call Active' : '⏳ Waiting for parties to join...'}
                  </div>
                  <div className="bg-gray-50 rounded-lg p-3">
                    <p className="text-xs font-medium text-gray-500 uppercase mb-2">Connected Participants</p>
                    <div className="flex flex-wrap gap-2">
                      <span className="px-2 py-1 bg-blue-100 text-blue-800 rounded-full text-xs font-medium">✅ You (Admin)</span>
                      {participants.map(p => <span key={p} className="px-2 py-1 bg-green-100 text-green-800 rounded-full text-xs font-medium">✅ {p}</span>)}
                      {participants.length === 0 && <span className="text-xs text-gray-400 italic">Notifications sent — waiting for seller &amp; customer...</span>}
                    </div>
                  </div>
                  <div className="flex gap-3">
                    <button onClick={toggleMute} className={`flex-1 flex items-center justify-center gap-2 py-2 rounded-lg border font-medium text-sm ${isMuted ? 'bg-red-50 border-red-300 text-red-700' : 'bg-gray-50 border-gray-300 text-gray-700'} hover:bg-gray-100`}>
                      {isMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}{isMuted ? 'Unmute' : 'Mute'}
                    </button>
                    <button onClick={endDisputeCall} className="flex-1 flex items-center justify-center gap-2 py-2 rounded-lg bg-red-600 text-white font-medium text-sm hover:bg-red-700">
                      <PhoneOff className="h-4 w-4" /> End Call
                    </button>
                  </div>
                </>
              )}
              {callState === 'ended' && (
                <>
                  <div className="bg-gray-50 rounded-lg p-3 text-center text-sm text-gray-600 font-medium">📵 Call ended</div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Resolution Notes</label>
                    <textarea value={resolutionNotes} onChange={e => setResolutionNotes(e.target.value)} placeholder="Summarise what was discussed..." rows={3} className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <button onClick={closeDisputeModal} className="flex items-center justify-center gap-2 py-2 bg-green-600 text-white rounded-lg font-semibold text-sm hover:bg-green-700">
                      <CheckCircle className="h-4 w-4" /> Mark Resolved
                    </button>
                    <button onClick={closeDisputeModal} className="flex items-center justify-center gap-2 py-2 bg-gray-200 text-gray-700 rounded-lg font-semibold text-sm hover:bg-gray-300">
                      Close
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {total > 50 && (
        <div className="flex justify-between items-center mt-4">
          <button disabled={page <= 1} onClick={() => setPage(p => p - 1)} className="px-4 py-2 border rounded-md disabled:opacity-50">Previous</button>
          <span className="text-sm text-gray-600">Page {page} of {Math.ceil(total / 50)}</span>
          <button disabled={page >= Math.ceil(total / 50)} onClick={() => setPage(p => p + 1)} className="px-4 py-2 border rounded-md disabled:opacity-50">Next</button>
        </div>
      )}
    </div>
  );
}
