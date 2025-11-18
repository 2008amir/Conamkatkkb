/* main.js - shared host/join logic (simplified mesh) */
const RENDER_WS = 'wss://conamkat.onrender.com';
let ws = new WebSocket(RENDER_WS);

let isHost = location.pathname.includes('host.html');
let localStream = null;
let pcMap = {}; // host: joinerId => RTCPeerConnection, joiner: host => pc
let currentRoomID = null;
let userName = 'Guest';
let mediaRecorder = null;
let recordedChunks = [];

// UI helpers
const $ = s => document.querySelector(s);
const show = el => el && el.classList.remove('hidden');
const hide = el => el && el.classList.add('hidden');

ws.onopen = () => {
  if (isHost) $('#connection-status').textContent = 'Connected';
  else $('#connection-status-join') && ($('#connection-status-join').textContent = 'Connected');
  // If URL has ?room param and host, show it
  const params = new URLSearchParams(location.search);
  const r = params.get('room'); const n = params.get('name');
  if (r) { currentRoomID = r; if (isHost) $('#host-class-id') && ($('#host-class-id').textContent = r); if (!isHost && $('#room-id-input')) $('#room-id-input').value = r; }
  if (n && $('#user-name-input')) { userName = n; $('#user-name-input').value = n; }
};

ws.onmessage = async (evt) => {
  const data = JSON.parse(evt.data);
  switch(data.type) {
    case 'room_created':
      currentRoomID = data.roomID;
      if ($('#host-class-id')) $('#host-class-id').textContent = data.roomID;
      // also show on index if present
      break;
    case 'user_joined':
      if (isHost) {
        // create offer to joiner
        createOfferForJoiner(data.userID);
      }
      break;
    case 'webrtc_signal':
      await handleSignal(data);
      break;
    case 'question_request':
      if (isHost) addQuestionRequest(data.userID, data.userName);
      break;
    case 'new_chat_message':
      displayChatMessage(data.message);
      break;
    case 'class_ended':
      alert('Class ended by host');
      cleanupAll();
      break;
    case 'user_left':
      if (isHost) { removeJoinerCard(data.userID); cleanupPeer(data.userID); }
      else { alert('User left'); }
      break;
    case 'chat_history':
      if (data.messages && data.messages.length) data.messages.forEach(m => displayChatMessage(m));
      break;
    case 'unmute_allowed':
      // joiner: enable audio
      if (!isHost && localStream) { localStream.getAudioTracks().forEach(t => t.enabled = true); alert('You are allowed to unmute'); }
      break;
    case 'mute_enforced':
      if (!isHost && localStream) { localStream.getAudioTracks().forEach(t => t.enabled = false); }
      break;
    default:
      console.log('ws msg', data.type, data);
  }
};

async function startLocal(hostView=false) {
  try {
    localStream = await navigator.mediaDevices.getUserMedia({ video:{ width:240, height:180, frameRate:15 }, audio:true });
    if (hostView && $('#host-local-video')) { $('#host-local-video').srcObject = localStream; $('#host-local-video').muted = true; }
    if (!hostView && $('#joiner-local-video')) { $('#joiner-local-video').srcObject = localStream; $('#joiner-local-video').muted = true; localStream.getAudioTracks().forEach(t=> t.enabled=false); }
  } catch (e) { console.error('media error', e); alert('Please allow camera and mic'); }
}

// ---------- signaling helpers ----------
async function handleSignal(data) {
  const payload = data.payload || {};
  const from = data.from;
  if (!payload) return;
  if (!isHost && payload.type === 'offer') {
    await joinerHandleOffer(payload.sdp, from);
    return;
  }
  if (isHost && payload.type === 'answer') {
    const pc = pcMap[from]; if (pc) await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
    return;
  }
  if (payload.type === 'ice') {
    const cand = payload.candidate;
    if (isHost && from) { const pc = pcMap[from]; if (pc) pc.addIceCandidate(new RTCIceCandidate(cand)).catch(()=>{}); }
    else if (!isHost && from) { const pc = pcMap['host']; if (pc) pc.addIceCandidate(new RTCIceCandidate(cand)).catch(()=>{}); }
  }
}

async function createOfferForJoiner(joinerId) {
  if (!isHost) return;
  if (!localStream) await startLocal(true);
  cleanupPeer(joinerId);
  const pc = new RTCPeerConnection({ iceServers:[{urls:'stun:stun.l.google.com:19302'}] });
  pcMap[joinerId] = pc;
  localStream.getTracks().forEach(t=> pc.addTrack(t, localStream));
  const remoteStream = new MediaStream();
  pc.ontrack = e => { e.streams[0].getTracks().forEach(t=> remoteStream.addTrack(t)); addJoinerCard(joinerId, remoteStream); };
  pc.onicecandidate = e => { if (e.candidate) ws.send(JSON.stringify({ type:'webrtc_signal', roomID: currentRoomID, to: joinerId, payload:{ type:'ice', candidate: e.candidate } })); };
  const offer = await pc.createOffer(); await pc.setLocalDescription(offer);
  ws.send(JSON.stringify({ type:'webrtc_signal', roomID: currentRoomID, to: joinerId, payload:{ type:'offer', sdp: pc.localDescription } }));
}

async function joinerHandleOffer(sdp, fromID) {
  cleanupPeer('host');
  const pc = new RTCPeerConnection({ iceServers:[{urls:'stun:stun.l.google.com:19302'}] });
  pcMap['host'] = pc;
  if (localStream) localStream.getTracks().forEach(t=> pc.addTrack(t, localStream));
  pc.ontrack = e => { if ($('#host-remote-video')) $('#host-remote-video').srcObject = e.streams[0]; };
  pc.onicecandidate = e => { if (e.candidate) ws.send(JSON.stringify({ type:'webrtc_signal', roomID: currentRoomID, to:'host', payload:{ type:'ice', candidate: e.candidate } })); };
  await pc.setRemoteDescription(new RTCSessionDescription(sdp));
  const ans = await pc.createAnswer(); await pc.setLocalDescription(ans);
  ws.send(JSON.stringify({ type:'webrtc_signal', roomID: currentRoomID, to:'host', payload:{ type:'answer', sdp: pc.localDescription } }));
}

// UI helpers: joiner cards
function addJoinerCard(id, stream) {
  const container = $('#joiners-container'); if (!container) return;
  let el = container.querySelector(`[data-id="${id}"]`);
  if (!el) { el = document.createElement('div'); el.className='joiner-card'; el.dataset.id = id; el.innerHTML = `<video autoplay playsinline muted class="mini"></video><div class="meta">${id}</div>`; container.appendChild(el); }
  const v = el.querySelector('video'); if (v) v.srcObject = stream;
}
function removeJoinerCard(id) { const el = $('#joiners-container')?.querySelector(`[data-id="${id}"]`); if (el) el.remove(); }

function cleanupPeer(key) { const pc = pcMap[key]; if (pc) { try{ pc.close(); } catch(e){} delete pcMap[key]; } }
function cleanupAll() { Object.keys(pcMap).forEach(k=> cleanupPeer(k)); if (localStream) { localStream.getTracks().forEach(t=> t.stop()); localStream=null; } }

// Chat display
function displayChatMessage(m){ const el = document.createElement('div'); el.innerHTML = `<strong>${m.senderName||m.senderID}</strong>: ${m.text}`; $('#chat-messages')?.appendChild(el); $('#joiner-chat-messages')?.appendChild(el.cloneNode(true)); }

// Questions
function addQuestionRequest(id,name){ const list = $('#active-questions-list'); if (!list) return; const p = list.querySelector('.no-requests'); if (p) p.remove(); const entry = document.createElement('div'); entry.className='question-entry'; entry.dataset.userId = id; entry.innerHTML = `<span>${name||id} wants to ask</span><button class="btn small unmute-user" data-action="unmute">Unmute</button>`; list.appendChild(entry); }

// Wiring basic UI for host and joiner
document.addEventListener('DOMContentLoaded', ()=>{
  // host page wiring
  $('#create-room-action')?.addEventListener('click', ()=> ws.send(JSON.stringify({ type:'create_room' })));
  $('#start-stream-btn')?.addEventListener('click', async ()=> { await startLocal(true); $('#start-stream-btn').textContent='Streaming'; });
  $('#join-room-btn')?.addEventListener('click', async ()=> {
    const id = $('#room-id-input').value.trim(); const name = $('#user-name-input').value.trim(); if (!id || !name) return alert('Enter both'); currentRoomID = id; userName = name; ws.send(JSON.stringify({ type:'join_room', roomID: id, userName: name })); $('#classroom-view')?.classList.remove('hidden'); await startLocal(false); startTimer(false);
  });
  $('#send-chat-btn')?.addEventListener('click', ()=> { const t = $('#chat-input').value.trim(); if (!t) return; ws.send(JSON.stringify({ type:'chat_message', roomID: currentRoomID, userName: isHost? 'Host': userName, text: t })); $('#chat-input').value=''; });
  $('#joiner-send-chat-btn')?.addEventListener('click', ()=> { const t = $('#joiner-chat-input').value.trim(); if (!t) return; ws.send(JSON.stringify({ type:'chat_message', roomID: currentRoomID, userName, text: t })); $('#joiner-chat-input').value=''; });
  document.body.addEventListener('click', (e)=>{
    if (e.target.classList.contains('unmute-user')) {
      const entry = e.target.closest('.question-entry'); const id = entry.dataset.userId;
      if (e.target.dataset.action === 'unmute') { ws.send(JSON.stringify({ type:'unmute_command', roomID: currentRoomID, targetUserID: id })); e.target.textContent='Mute & Done'; e.target.dataset.action='mute'; } else { ws.send(JSON.stringify({ type:'mute_command', roomID: currentRoomID, targetUserID: id })); entry.remove(); }
    }
  });
});

// Timer helper
function startTimer(hostView){ let s=0; const el = hostView? $('#host-time-spent') : $('#joiner-time-spent'); setInterval(()=>{ s++; if (el) el.textContent = `Time: ${String(Math.floor(s/3600)).padStart(2,'0')}:${String(Math.floor((s%3600)/60)).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`; },1000); }
