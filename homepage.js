// homepage.js - creates room, copies link, share support
const RENDER_WS = 'wss://conamkat.onrender.com';
let wsHome = new WebSocket(RENDER_WS);
const newClassBtn = document.getElementById('newClassBtn');
const openJoinBtn = document.getElementById('openJoinBtn');
const classInfo = document.getElementById('classInfo');
const generatedRoomID = document.getElementById('generatedRoomID');
const copyID = document.getElementById('copyID');
const shareClass = document.getElementById('shareClass');
const enterClass = document.getElementById('enterClass');
const quickJoinBtn = document.getElementById('quick-join-btn');
const quickRoomInput = document.getElementById('quick-room-input');
const quickNameInput = document.getElementById('quick-name-input');
const connectionStatusHome = document.getElementById('connection-status-home');

wsHome.onopen = () => { connectionStatusHome.textContent = 'Connected'; };
wsHome.onclose = () => { connectionStatusHome.textContent = 'Disconnected'; };
wsHome.onmessage = (evt) => {
  const data = JSON.parse(evt.data);
  if (data.type === 'room_created') {
    generatedRoomID.textContent = data.roomID;
    classInfo.classList.remove('hidden');
    // store
    window.__glass_room = data.roomID;
  }
};

newClassBtn.addEventListener('click', () => {
  if (wsHome.readyState !== WebSocket.OPEN) return alert('Not connected to server.');
  wsHome.send(JSON.stringify({ type: 'create_room' }));
  newClassBtn.textContent = 'Creating...';
  newClassBtn.disabled = true;
  setTimeout(()=>{ newClassBtn.textContent='＋ New Class'; newClassBtn.disabled=false; }, 1000);
});

copyID?.addEventListener('click', async () => {
  const id = window.__glass_room;
  if (!id) return alert('No class created yet');
  await navigator.clipboard.writeText(id);
  alert('Room ID copied');
});

shareClass?.addEventListener('click', async () => {
  const id = window.__glass_room;
  if (!id) return alert('No class created yet');
  const url = `${location.origin}/host.html?room=${encodeURIComponent(id)}`;
  if (navigator.share) {
    try { await navigator.share({ title: 'Join my class', url }); }
    catch(e){ alert('Share canceled'); }
  } else {
    try { await navigator.clipboard.writeText(url); alert('Link copied'); }
    catch(e){ alert(url); }
  }
});

enterClass?.addEventListener('click', () => {
  const id = window.__glass_room;
  if (!id) return alert('No class created yet');
  location.href = `host.html?room=${encodeURIComponent(id)}`;
});

quickJoinBtn?.addEventListener('click', () => {
  const id = quickRoomInput.value.trim();
  const name = quickNameInput.value.trim() || 'Guest';
  if (!id) return alert('Enter room id');
  location.href = `join.html?room=${encodeURIComponent(id)}&name=${encodeURIComponent(name)}`;
});

openJoinBtn?.addEventListener('click', () => location.href = 'join.html');
