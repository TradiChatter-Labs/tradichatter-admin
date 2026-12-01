import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { Shield, DollarSign, AlertTriangle, CheckCircle, Clock, RefreshCw, Search, Phone, PhoneOff, Mic, MicOff } from 'lucide-react';

export default function EscrowManagement() {
  const [escrows, setEscrows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all');
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState('');

  useEffect(() => { fetchEscrows(); }, [filter]);

  const fetchEscrows = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search) params.set('search', search);
      if (filter !== 'all') params.set('status', filter);
      const res = await fetch(`/api/escrow?${params}`);
      const json = await res.json();
      if (json.success) {
        setEscrows(json.escrows);
        setTotal(json.total);
      }
    } catch (err) {
      console.error('Fetch escrows error:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleAction = async (id, status, notes = '') => {
    if (!confirm(`Are you sure you want to ${status} this escrow?`)) return;
    try {
      const res = await fetch('/api/escrow', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, status, admin_notes: notes }),
      });
      const json = await res.json();
      if (json.success) fetchEscrows();
    } catch (err) {
      alert('Action failed: ' + err.message);
    }
  };

  const getStatusColor = (status) => {
    const colors = {
      active: 'bg-blue-100 text-blue-800',
      funded: 'bg-blue-100 text-blue-800',
      released: 'bg-green-100 text-green-800',
      completed: 'bg-green-100 text-green-800',
      disputed: 'bg-red-100 text-red-800',
      refunded: 'bg-purple-100 text-purple-800',
      expired: 'bg-gray-100 text-gray-800',
    };
    return colors[status] || 'bg-gray-100 text-gray-800';
  };

  const activeCount = escrows.filter(e => ['active', 'funded'].includes(e.status)).length;
  const disputedCount = escrows.filter(e => e.status === 'disputed').length;
  const totalValue = escrows.reduce((sum, e) => sum + (e.amount || 0), 0);

  // ── Dispute Call State ────────────────────────────────────────────────────
  const [disputeModal, setDisputeModal] = useState(null); // escrow row
  const [callState, setCallState] = useState('idle'); // idle | starting | waiting | active | ended
  const [callError, setCallError] = useState('');
  const [disputeCallId, setDisputeCallId] = useState(null);
  const [isMuted, setIsMuted] = useState(false);
  const [resolutionNotes, setResolutionNotes] = useState('');
  const [participants, setParticipants] = useState([]);
  const roomRef = useRef(null);
  const audioRef = useRef(null);

  const startDisputeCall = async (escrow) => {
    setCallState('starting');
    setCallError('');
    setParticipants([]);
    try {
      const res = await fetch('/api/calls/dispute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          order_id:      escrow.id,
          escrow_id:     escrow.id,
          seller_id:     escrow.seller_id,
          seller_name:   escrow.business_name || escrow.seller_id?.slice(0, 8) || 'Seller',
          customer_id:   escrow.buyer_id,
          customer_name: escrow.buyer_id?.slice(0, 8) || 'Customer',
          admin_id:      'admin',
          admin_name:    'TradiChatter Support',
        }),
      });
      const data = await res.json();
      if (!data.success) { setCallError(data.error || 'Failed to start call'); setCallState('idle'); return; }

      setDisputeCallId(data.dispute_call_id);
      setCallState('waiting');

      // Join LiveKit room in-browser
      const LIVEKIT_URL = 'wss://tradichatter-59mg4tfm.livekit.cloud';
      const { Room, RoomEvent, createLocalTracks, Track } = await import('livekit-client');
      const room = new Room({ adaptiveStream: true, dynacast: true });
      roomRef.current = room;

      room.on(RoomEvent.Connected, () => setCallState('active'));
      room.on(RoomEvent.ParticipantConnected, (p) => {
        setParticipants(prev => [...prev.filter(x => x !== p.identity), p.identity]);
      });
      room.on(RoomEvent.ParticipantDisconnected, (p) => {
        setParticipants(prev => prev.filter(x => x !== p.identity));
      });
      room.on(RoomEvent.TrackSubscribed, (track) => {
        if (track.kind === 'audio') {
          const mediaTrack = track.mediaStreamTrack || track;
          if (!audioRef.current) {
            const el = document.createElement('audio');
            el.autoplay = true;
            el.playsInline = true;
            document.body.appendChild(el);
            audioRef.current = el;
          }
          audioRef.current.srcObject = new MediaStream([mediaTrack]);
          audioRef.current.play().catch(() => {});
        }
      });
      room.on(RoomEvent.Disconnected, () => {
        setCallState('ended');
        if (audioRef.current) { audioRef.current.srcObject = null; audioRef.current.remove(); audioRef.current = null; }
      });

      await room.connect(LIVEKIT_URL, data.admin_token);
      try {
        const tracks = await createLocalTracks({ audio: true, video: false });
        for (const track of tracks) await room.localParticipant.publishTrack(track);
      } catch (_) {}
    } catch (err) {
      setCallError(err.message);
      setCallState('idle');
    }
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

  const resolveDispute = async (outcome) => {
    if (!disputeModal) return;
    await handleAction(disputeModal.id, outcome === 'released' ? 'released' : 'refunded',
      resolutionNotes || `Resolved via dispute call — ${outcome}`);
    setDisputeModal(null);
    setCallState('idle');
    setResolutionNotes('');
    setDisputeCallId(null);
    setParticipants([]);
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h1 className="text-2xl font-bold text-gray-900">Escrow Management</h1>
        <button onClick={fetchEscrows} className="flex items-center px-3 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 text-sm">
          <RefreshCw className="h-4 w-4 mr-2" /> Refresh
        </button>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-lg shadow">
          <div className="flex items-center">
            <Shield className="h-5 w-5 text-blue-500 mr-3" />
            <div>
              <p className="text-sm text-gray-500">Total</p>
              <p className="text-2xl font-bold">{total}</p>
            </div>
          </div>
        </div>
        <div className="bg-white p-5 rounded-lg shadow">
          <div className="flex items-center">
            <Clock className="h-5 w-5 text-blue-500 mr-3" />
            <div>
              <p className="text-sm text-gray-500">Active</p>
              <p className="text-2xl font-bold text-blue-600">{activeCount}</p>
            </div>
          </div>
        </div>
        <div className="bg-white p-5 rounded-lg shadow">
          <div className="flex items-center">
            <AlertTriangle className="h-5 w-5 text-red-500 mr-3" />
            <div>
              <p className="text-sm text-gray-500">Disputed</p>
              <p className="text-2xl font-bold text-red-600">{disputedCount}</p>
            </div>
          </div>
        </div>
        <div className="bg-white p-5 rounded-lg shadow">
          <div className="flex items-center">
            <DollarSign className="h-5 w-5 text-green-500 mr-3" />
            <div>
              <p className="text-sm text-gray-500">Total Value</p>
              <p className="text-2xl font-bold text-green-600">₦{totalValue.toLocaleString()}</p>
            </div>
          </div>
        </div>
      </div>

      {/* Search + Filters */}
      <div className="flex gap-3 mb-2">
        <div className="flex-1 relative">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
          <input type="text" placeholder="Search by order ID or buyer..." value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && fetchEscrows()} className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-md text-sm" />
        </div>
        <button onClick={fetchEscrows} className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm flex items-center"><RefreshCw className="h-4 w-4 mr-2" />Search</button>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-lg shadow p-4">
        <div className="flex flex-wrap gap-2">
          {['all', 'active', 'funded', 'disputed', 'released', 'completed', 'refunded'].map(s => (
            <button
              key={s}
              onClick={() => setFilter(s)}
              className={`px-4 py-2 rounded-lg text-sm font-medium ${
                filter === s ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              {s.charAt(0).toUpperCase() + s.slice(1)}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="bg-white shadow rounded-lg overflow-hidden">
        {loading ? (
          <div className="flex justify-center py-12">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
          </div>
        ) : escrows.length === 0 ? (
          <div className="text-center py-12 text-gray-500">No escrows found</div>
        ) : (
          <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">ID</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Buyer</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Seller</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Amount</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Status</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Created</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {escrows.map((escrow) => (
                <tr key={escrow.id} className="hover:bg-gray-50">
                  <td className="px-6 py-4 text-sm font-mono text-gray-900">{escrow.id?.slice(0, 8)}</td>
                  <td className="px-6 py-4 text-sm text-gray-700">{escrow.buyer_id?.slice(0, 8) || '—'}</td>
                  <td className="px-6 py-4 text-sm text-gray-700">{escrow.seller_id?.slice(0, 8) || '—'}</td>
                  <td className="px-6 py-4 text-sm font-medium text-gray-900">₦{(escrow.amount || 0).toLocaleString()}</td>
                  <td className="px-6 py-4">
                    <span className={`inline-flex px-2 py-1 text-xs font-semibold rounded-full ${getStatusColor(escrow.status)}`}>
                      {escrow.status}
                    </span>
                  </td>
                  <td className="px-6 py-4 text-sm text-gray-500">
                    {escrow.created_at ? new Date(escrow.created_at).toLocaleDateString() : '—'}
                  </td>
                  <td className="px-6 py-4 text-sm space-x-2">
                    {escrow.status === 'disputed' && (
                      <button
                        onClick={() => { setDisputeModal(escrow); setCallState('idle'); setCallError(''); setResolutionNotes(''); setParticipants([]); }}
                        className="inline-flex items-center px-2 py-1 bg-blue-600 text-white rounded text-xs font-medium hover:bg-blue-700 mr-1"
                      >
                        <Phone className="h-3 w-3 mr-1" />Mediation Call
                      </button>
                    )}
                    {escrow.status === 'disputed' && (
                      <button onClick={() => handleAction(escrow.id, 'released', 'Admin resolved dispute')} className="text-green-600 hover:text-green-800 font-medium">
                        Release
                      </button>
                    )}
                    {['active', 'funded'].includes(escrow.status) && (
                      <button onClick={() => handleAction(escrow.id, 'released')} className="text-green-600 hover:text-green-800 font-medium">
                        Release
                      </button>
                    )}
                    {['active', 'funded', 'disputed'].includes(escrow.status) && (
                      <button onClick={() => handleAction(escrow.id, 'refunded', 'Admin refund')} className="text-red-600 hover:text-red-800 font-medium">
                        Refund
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="mt-4">
        <Link href="/business-section" className="text-blue-600 hover:text-blue-500 font-medium">
          ← Back to Business Section
        </Link>
      </div>

      {/* ── Dispute Mediation Call Modal ─────────────────────────────────── */}
      {disputeModal && (
        <div className="fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-lg">
            {/* Header */}
            <div className="bg-blue-700 rounded-t-xl px-6 py-4 flex items-center justify-between">
              <div>
                <h2 className="text-white font-bold text-lg">📞 Dispute Mediation Call</h2>
                <p className="text-blue-200 text-sm mt-0.5">Order #{(disputeModal.order_id || disputeModal.id)?.slice(0, 8).toUpperCase()} · ₦{(disputeModal.amount || 0).toLocaleString()}</p>
              </div>
              {callState === 'idle' && (
                <button onClick={() => setDisputeModal(null)} className="text-blue-200 hover:text-white text-xl font-bold">✕</button>
              )}
            </div>

            <div className="p-6 space-y-4">
              {/* Parties */}
              <div className="grid grid-cols-2 gap-3">
                <div className="bg-gray-50 rounded-lg p-3">
                  <p className="text-xs text-gray-500 font-medium uppercase">Seller</p>
                  <p className="text-sm font-semibold text-gray-800 mt-1">{disputeModal.business_name || disputeModal.seller_id?.slice(0, 8) || '—'}</p>
                  <p className="text-xs text-gray-400">{disputeModal.seller_id?.slice(0, 12)}</p>
                </div>
                <div className="bg-gray-50 rounded-lg p-3">
                  <p className="text-xs text-gray-500 font-medium uppercase">Customer</p>
                  <p className="text-sm font-semibold text-gray-800 mt-1">{disputeModal.buyer_id?.slice(0, 8) || '—'}</p>
                  <p className="text-xs text-gray-400">{disputeModal.buyer_id?.slice(0, 12)}</p>
                </div>
              </div>

              {/* Error */}
              {callError && (
                <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700">{callError}</div>
              )}

              {/* IDLE — start button */}
              {callState === 'idle' && (
                <button
                  onClick={() => startDisputeCall(disputeModal)}
                  className="w-full flex items-center justify-center gap-2 bg-blue-600 text-white py-3 rounded-lg font-semibold hover:bg-blue-700"
                >
                  <Phone className="h-5 w-5" /> Start Mediation Call
                </button>
              )}

              {/* STARTING */}
              {callState === 'starting' && (
                <div className="flex items-center justify-center gap-3 py-4">
                  <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-blue-600" />
                  <span className="text-gray-600 font-medium">Connecting to LiveKit...</span>
                </div>
              )}

              {/* WAITING / ACTIVE */}
              {(callState === 'waiting' || callState === 'active') && (
                <>
                  {/* Status */}
                  <div className={`rounded-lg p-3 text-center font-semibold text-sm ${
                    callState === 'active' ? 'bg-green-50 text-green-700' : 'bg-yellow-50 text-yellow-700'
                  }`}>
                    {callState === 'active' ? '🟢 Call Active' : '⏳ Waiting for parties to join...'}
                  </div>

                  {/* Participants */}
                  <div className="bg-gray-50 rounded-lg p-3">
                    <p className="text-xs font-medium text-gray-500 uppercase mb-2">Connected Participants</p>
                    <div className="flex flex-wrap gap-2">
                      <span className="px-2 py-1 bg-blue-100 text-blue-800 rounded-full text-xs font-medium">✅ You (Admin)</span>
                      {participants.map(p => (
                        <span key={p} className="px-2 py-1 bg-green-100 text-green-800 rounded-full text-xs font-medium">✅ {p}</span>
                      ))}
                      {participants.length === 0 && (
                        <span className="text-xs text-gray-400 italic">Notifications sent — waiting for seller &amp; customer...</span>
                      )}
                    </div>
                  </div>

                  {/* Call controls */}
                  <div className="flex gap-3">
                    <button
                      onClick={toggleMute}
                      className={`flex-1 flex items-center justify-center gap-2 py-2 rounded-lg border font-medium text-sm ${
                        isMuted ? 'bg-red-50 border-red-300 text-red-700' : 'bg-gray-50 border-gray-300 text-gray-700'
                      } hover:bg-gray-100`}
                    >
                      {isMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                      {isMuted ? 'Unmute' : 'Mute'}
                    </button>
                    <button
                      onClick={endDisputeCall}
                      className="flex-1 flex items-center justify-center gap-2 py-2 rounded-lg bg-red-600 text-white font-medium text-sm hover:bg-red-700"
                    >
                      <PhoneOff className="h-4 w-4" /> End Call
                    </button>
                  </div>
                </>
              )}

              {/* ENDED — resolution form */}
              {callState === 'ended' && (
                <>
                  <div className="bg-gray-50 rounded-lg p-3 text-center text-sm text-gray-600 font-medium">📵 Call ended</div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Resolution Notes</label>
                    <textarea
                      value={resolutionNotes}
                      onChange={e => setResolutionNotes(e.target.value)}
                      placeholder="Summarise what was discussed and the agreed outcome..."
                      rows={3}
                      className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      onClick={() => resolveDispute('released')}
                      className="flex items-center justify-center gap-2 py-2 bg-green-600 text-white rounded-lg font-semibold text-sm hover:bg-green-700"
                    >
                      <CheckCircle className="h-4 w-4" /> Release to Seller
                    </button>
                    <button
                      onClick={() => resolveDispute('refunded')}
                      className="flex items-center justify-center gap-2 py-2 bg-red-600 text-white rounded-lg font-semibold text-sm hover:bg-red-700"
                    >
                      <AlertTriangle className="h-4 w-4" /> Refund to Customer
                    </button>
                  </div>
                  <button
                    onClick={() => { setDisputeModal(null); setCallState('idle'); setResolutionNotes(''); setDisputeCallId(null); setParticipants([]); }}
                    className="w-full py-2 border border-gray-300 rounded-lg text-sm text-gray-600 hover:bg-gray-50"
                  >
                    Close without resolving
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
