import { useState, useEffect, useRef } from 'react';
import { Phone, PhoneOff, Mic, MicOff, RefreshCw, Search, CheckCircle, AlertTriangle } from 'lucide-react';

const LIVEKIT_URL = 'wss://tradichatter-59mg4tfm.livekit.cloud';

export default function DisputeCallsPage() {
  // ── History state ────────────────────────────────────────────────────────
  const [calls, setCalls] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('');
  const [outcomeFilter, setOutcomeFilter] = useState('');

  // ── Manual initiator state ───────────────────────────────────────────────
  const [orderId, setOrderId] = useState('');
  const [sellerId, setSellerId] = useState('');
  const [sellerName, setSellerName] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [sellerSearch, setSellerSearch] = useState('');
  const [customerSearch, setCustomerSearch] = useState('');
  const [sellerResults, setSellerResults] = useState([]);
  const [customerResults, setCustomerResults] = useState([]);

  // ── Call modal state ─────────────────────────────────────────────────────
  const [callState, setCallState] = useState('idle');
  const [callError, setCallError] = useState('');
  const [isMuted, setIsMuted] = useState(false);
  const [participants, setParticipants] = useState([]);
  const [resolutionNotes, setResolutionNotes] = useState('');
  const [activeOrderId, setActiveOrderId] = useState('');
  const [rejoinToken, setRejoinToken] = useState(null);
  const roomRef = useRef(null);
  const audioRef = useRef(null);

  useEffect(() => { fetchCalls(); }, [statusFilter, outcomeFilter]);

  const fetchCalls = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set('status', statusFilter);
      if (outcomeFilter) params.set('outcome', outcomeFilter);
      const res = await fetch(`/api/dispute-calls?${params}`);
      const json = await res.json();
      if (json.success) { setCalls(json.calls); setTotal(json.total); }
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  };

  // ── User search ──────────────────────────────────────────────────────────
  const searchUsers = async (q, setResults) => {
    if (q.length < 2) { setResults([]); return; }
    try {
      const res = await fetch(`/api/search/global?q=${encodeURIComponent(q)}`);
      const json = await res.json();
      setResults(json.users || []);
    } catch (_) { setResults([]); }
  };

  // ── Join LiveKit room ────────────────────────────────────────────────────
  const joinRoom = async (token) => {
    const { Room, RoomEvent, createLocalTracks } = await import('livekit-client');
    const room = new Room({ adaptiveStream: true, dynacast: true });
    roomRef.current = room;

    room.on(RoomEvent.Connected, () => setCallState('active'));
    room.on(RoomEvent.ParticipantConnected, (p) =>
      setParticipants(prev => [...prev.filter(x => x !== p.identity), p.identity]));
    room.on(RoomEvent.ParticipantDisconnected, (p) =>
      setParticipants(prev => prev.filter(x => x !== p.identity)));
    room.on(RoomEvent.TrackSubscribed, (track) => {
      if (track.kind === 'audio') {
        if (!audioRef.current) {
          const el = document.createElement('audio');
          el.autoplay = true; el.playsInline = true;
          document.body.appendChild(el);
          audioRef.current = el;
        }
        audioRef.current.srcObject = new MediaStream([track.mediaStreamTrack || track]);
        audioRef.current.play().catch(() => {});
      }
    });
    room.on(RoomEvent.Disconnected, () => {
      setCallState('ended');
      if (audioRef.current) { audioRef.current.srcObject = null; audioRef.current.remove(); audioRef.current = null; }
    });

    await room.connect(LIVEKIT_URL, token);
    try {
      const tracks = await createLocalTracks({ audio: true, video: false });
      for (const t of tracks) await room.localParticipant.publishTrack(t);
    } catch (_) {}
  };

  // ── Start new call ───────────────────────────────────────────────────────
  const startCall = async () => {
    if (!orderId.trim() || !sellerId.trim() || !customerId.trim()) {
      setCallError('Order ID, Seller, and Customer are all required.'); return;
    }
    setCallState('starting'); setCallError(''); setParticipants([]);
    setActiveOrderId(orderId.trim());
    try {
      const res = await fetch('/api/calls/dispute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          order_id:      orderId.trim(),
          escrow_id:     null,
          seller_id:     sellerId.trim(),
          seller_name:   sellerName || sellerId.slice(0, 8),
          customer_id:   customerId.trim(),
          customer_name: customerName || customerId.slice(0, 8),
          admin_id:      'admin',
          admin_name:    'TradiChatter Support',
        }),
      });
      const data = await res.json();
      if (!data.success) { setCallError(data.error || 'Failed to start call'); setCallState('idle'); return; }
      setCallState('waiting');
      await joinRoom(data.admin_token);
    } catch (err) { setCallError(err.message); setCallState('idle'); }
  };

  // ── Rejoin existing active call ──────────────────────────────────────────
  const rejoinCall = async (call) => {
    setCallState('starting'); setCallError(''); setParticipants([]);
    setActiveOrderId(call.order_id);
    setRejoinToken(call.admin_token);
    try {
      setCallState('waiting');
      await joinRoom(call.admin_token);
    } catch (err) { setCallError(err.message); setCallState('idle'); }
  };

  const endCall = async () => {
    if (roomRef.current) { try { await roomRef.current.disconnect(); } catch (_) {} roomRef.current = null; }
    setCallState('ended');
  };

  const toggleMute = () => {
    const muted = !isMuted; setIsMuted(muted);
    try { roomRef.current?.localParticipant?.setMicrophoneEnabled(!muted); } catch (_) {}
  };

  const resetForm = () => {
    setCallState('idle'); setCallError(''); setResolutionNotes('');
    setParticipants([]); setRejoinToken(null);
    fetchCalls();
  };

  const statusBadge = (s) => ({
    pending: 'bg-yellow-100 text-yellow-800',
    active:  'bg-green-100 text-green-800',
    ended:   'bg-gray-100 text-gray-800',
  }[s] || 'bg-gray-100 text-gray-800');

  const outcomeBadge = (o) => ({
    released:   'bg-green-100 text-green-800',
    refunded:   'bg-purple-100 text-purple-800',
    unresolved: 'bg-red-100 text-red-800',
  }[o] || '');

  const isCallActive = ['starting', 'waiting', 'active'].includes(callState);

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Dispute Calls</h1>
          <p className="text-sm text-gray-500 mt-1">Initiate 3-way mediation calls between admin, seller, and customer.</p>
        </div>
        <button onClick={fetchCalls} className="flex items-center px-3 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 text-sm">
          <RefreshCw className="h-4 w-4 mr-2" /> Refresh
        </button>
      </div>

      {/* ── Manual Call Initiator ─────────────────────────────────────────── */}
      <div className="bg-white rounded-xl shadow p-6">
        <h2 className="text-base font-semibold text-gray-900 mb-4 flex items-center gap-2">
          <Phone className="h-5 w-5 text-blue-600" /> Start a Mediation Call
        </h2>

        {callState === 'idle' && (
          <div className="space-y-4">
            {callError && <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700">{callError}</div>}
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Order ID <span className="text-red-500">*</span></label>
              <input
                type="text" value={orderId} onChange={e => setOrderId(e.target.value)}
                placeholder="Paste order ID or reference..."
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            {/* Seller search */}
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Seller <span className="text-red-500">*</span></label>
              <div className="relative">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
                <input
                  type="text" value={sellerSearch}
                  onChange={e => { setSellerSearch(e.target.value); searchUsers(e.target.value, setSellerResults); }}
                  placeholder="Search seller by name or phone..."
                  className="w-full pl-9 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              {sellerResults.length > 0 && (
                <div className="border border-gray-200 rounded-lg mt-1 max-h-40 overflow-y-auto bg-white shadow-sm">
                  {sellerResults.map(u => (
                    <button key={u.id} onClick={() => {
                      setSellerId(u.id); setSellerName(u.display_name || u.phone || u.id);
                      setSellerSearch(u.display_name || u.phone || u.id); setSellerResults([]);
                    }} className="w-full text-left px-3 py-2 hover:bg-blue-50 text-sm">
                      <span className="font-medium">{u.display_name || 'Unknown'}</span>
                      <span className="text-gray-400 ml-2">{u.phone}</span>
                    </button>
                  ))}
                </div>
              )}
              {sellerId && (
                <p className="text-xs text-green-600 mt-1">✅ Seller ID: {sellerId.slice(0, 16)}...</p>
              )}
              {!sellerId && (
                <input type="text" value={sellerId} onChange={e => setSellerId(e.target.value)}
                  placeholder="Or paste seller ID directly"
                  className="w-full border border-gray-200 rounded-lg px-3 py-1.5 text-xs mt-1 focus:outline-none focus:ring-1 focus:ring-blue-400 text-gray-500"
                />
              )}
            </div>

            {/* Customer search */}
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Customer <span className="text-red-500">*</span></label>
              <div className="relative">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
                <input
                  type="text" value={customerSearch}
                  onChange={e => { setCustomerSearch(e.target.value); searchUsers(e.target.value, setCustomerResults); }}
                  placeholder="Search customer by name or phone..."
                  className="w-full pl-9 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              {customerResults.length > 0 && (
                <div className="border border-gray-200 rounded-lg mt-1 max-h-40 overflow-y-auto bg-white shadow-sm">
                  {customerResults.map(u => (
                    <button key={u.id} onClick={() => {
                      setCustomerId(u.id); setCustomerName(u.display_name || u.phone || u.id);
                      setCustomerSearch(u.display_name || u.phone || u.id); setCustomerResults([]);
                    }} className="w-full text-left px-3 py-2 hover:bg-blue-50 text-sm">
                      <span className="font-medium">{u.display_name || 'Unknown'}</span>
                      <span className="text-gray-400 ml-2">{u.phone}</span>
                    </button>
                  ))}
                </div>
              )}
              {customerId && (
                <p className="text-xs text-green-600 mt-1">✅ Customer ID: {customerId.slice(0, 16)}...</p>
              )}
              {!customerId && (
                <input type="text" value={customerId} onChange={e => setCustomerId(e.target.value)}
                  placeholder="Or paste customer ID directly"
                  className="w-full border border-gray-200 rounded-lg px-3 py-1.5 text-xs mt-1 focus:outline-none focus:ring-1 focus:ring-blue-400 text-gray-500"
                />
              )}
            </div>

            <button onClick={startCall} className="w-full flex items-center justify-center gap-2 bg-blue-600 text-white py-3 rounded-lg font-semibold hover:bg-blue-700">
              <Phone className="h-5 w-5" /> Start Mediation Call
            </button>
          </div>
        )}

        {callState === 'starting' && (
          <div className="flex items-center justify-center gap-3 py-8">
            <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-blue-600" />
            <span className="text-gray-600 font-medium">Connecting to LiveKit...</span>
          </div>
        )}

        {(callState === 'waiting' || callState === 'active') && (
          <div className="space-y-4">
            <div className="bg-blue-50 rounded-lg p-3 text-sm text-blue-700 font-medium">
              📞 Active call — Order #{activeOrderId?.slice(0, 8).toUpperCase()}
            </div>
            <div className={`rounded-lg p-3 text-center font-semibold text-sm ${callState === 'active' ? 'bg-green-50 text-green-700' : 'bg-yellow-50 text-yellow-700'}`}>
              {callState === 'active' ? '🟢 Call Active' : '⏳ Waiting for parties to join...'}
            </div>
            <div className="bg-gray-50 rounded-lg p-3">
              <p className="text-xs font-medium text-gray-500 uppercase mb-2">Connected Participants</p>
              <div className="flex flex-wrap gap-2">
                <span className="px-2 py-1 bg-blue-100 text-blue-800 rounded-full text-xs font-medium">✅ You (Admin)</span>
                {participants.map(p => <span key={p} className="px-2 py-1 bg-green-100 text-green-800 rounded-full text-xs font-medium">✅ {p}</span>)}
                {participants.length === 0 && <span className="text-xs text-gray-400 italic">Notifications sent — waiting for seller & customer...</span>}
              </div>
            </div>
            <div className="flex gap-3">
              <button onClick={toggleMute} className={`flex-1 flex items-center justify-center gap-2 py-2 rounded-lg border font-medium text-sm ${isMuted ? 'bg-red-50 border-red-300 text-red-700' : 'bg-gray-50 border-gray-300 text-gray-700'}`}>
                {isMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                {isMuted ? 'Unmute' : 'Mute'}
              </button>
              <button onClick={endCall} className="flex-1 flex items-center justify-center gap-2 py-2 rounded-lg bg-red-600 text-white font-medium text-sm hover:bg-red-700">
                <PhoneOff className="h-4 w-4" /> End Call
              </button>
            </div>
          </div>
        )}

        {callState === 'ended' && (
          <div className="space-y-4">
            <div className="bg-gray-50 rounded-lg p-3 text-center text-sm text-gray-600 font-medium">📵 Call ended</div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Resolution Notes</label>
              <textarea value={resolutionNotes} onChange={e => setResolutionNotes(e.target.value)}
                placeholder="Summarise what was discussed and the agreed outcome..."
                rows={3} className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <button onClick={resetForm} className="flex items-center justify-center gap-2 py-2 bg-green-600 text-white rounded-lg font-semibold text-sm hover:bg-green-700">
                <CheckCircle className="h-4 w-4" /> Done
              </button>
              <button onClick={resetForm} className="flex items-center justify-center gap-2 py-2 bg-gray-200 text-gray-700 rounded-lg font-semibold text-sm hover:bg-gray-300">
                Start New Call
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ── Past Dispute Calls History ────────────────────────────────────── */}
      <div className="bg-white rounded-xl shadow">
        <div className="px-6 py-4 border-b border-gray-200 flex items-center justify-between flex-wrap gap-3">
          <h2 className="text-base font-semibold text-gray-900">Dispute Call History</h2>
          <div className="flex gap-2">
            <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} className="border border-gray-300 rounded-md px-3 py-1.5 text-sm">
              <option value="">All Status</option>
              <option value="pending">Pending</option>
              <option value="active">Active</option>
              <option value="ended">Ended</option>
            </select>
            <select value={outcomeFilter} onChange={e => setOutcomeFilter(e.target.value)} className="border border-gray-300 rounded-md px-3 py-1.5 text-sm">
              <option value="">All Outcomes</option>
              <option value="released">Released</option>
              <option value="refunded">Refunded</option>
              <option value="unresolved">Unresolved</option>
            </select>
          </div>
        </div>

        {loading ? (
          <div className="flex justify-center py-12"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600" /></div>
        ) : calls.length === 0 ? (
          <div className="text-center py-12 text-gray-500">No dispute calls found</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Order</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Seller</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Customer</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Status</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Outcome</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Notes</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Started</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {calls.map(call => (
                  <tr key={call.id} className="hover:bg-gray-50">
                    <td className="px-4 py-3 text-sm font-mono text-gray-900">{call.order_id?.slice(0, 8).toUpperCase()}</td>
                    <td className="px-4 py-3 text-sm text-gray-700">{call.seller_name || call.seller_id?.slice(0, 8)}</td>
                    <td className="px-4 py-3 text-sm text-gray-700">{call.customer_name || call.customer_id?.slice(0, 8)}</td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-1 text-xs font-semibold rounded-full ${statusBadge(call.status)}`}>{call.status}</span>
                    </td>
                    <td className="px-4 py-3">
                      {call.outcome && <span className={`px-2 py-1 text-xs font-semibold rounded-full ${outcomeBadge(call.outcome)}`}>{call.outcome}</span>}
                      {!call.outcome && <span className="text-xs text-gray-400">—</span>}
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-500 max-w-xs truncate">{call.resolution_notes || '—'}</td>
                    <td className="px-4 py-3 text-xs text-gray-500">{call.created_at ? new Date(call.created_at).toLocaleString() : '—'}</td>
                    <td className="px-4 py-3">
                      {call.status === 'active' && !isCallActive && (
                        <button onClick={() => rejoinCall(call)} className="inline-flex items-center px-2 py-1 bg-green-600 text-white rounded text-xs font-medium hover:bg-green-700">
                          <Phone className="h-3 w-3 mr-1" /> Rejoin
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="px-6 py-3 border-t border-gray-100 text-xs text-gray-400">
          {total} total dispute call{total !== 1 ? 's' : ''}
        </div>
      </div>
    </div>
  );
}
