const WebSocket = require('ws');
const http = require('http');
const express = require('express');
const app = express();
app.use(express.static('.'));
const PORT = process.env.PORT || 3000;
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });
const rooms = {};
function wsSend(ws, data){ if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data)); }
function broadcastJoiners(roomID, data){ const room = rooms[roomID]; if (!room) return; room.joiners.forEach(j=> wsSend(j, data)); }
function broadcastAll(roomID, data){ const room = rooms[roomID]; if (!room) return; wsSend(room.host, data); room.joiners.forEach(j=> wsSend(j, data)); }
wss.on('connection', ws=> {
  ws.id = Math.random().toString(36).substring(2,10);
  ws.roomID = null; ws.isHost = false; ws.isAlive = true;
  ws.on('pong', ()=> ws.isAlive = true);
  ws.on('message', msg => {
    let data; try { data = JSON.parse(msg); } catch(e){ return; }
    switch(data.type){
      case 'create_room': {
        const roomID = Math.random().toString(36).substring(2,8);
        rooms[roomID] = { host: ws, joiners: new Set(), chat: [] };
        ws.roomID = roomID; ws.isHost = true;
        wsSend(ws, { type:'room_created', roomID });
        break;
      }
      case 'join_room': {
        const room = rooms[data.roomID];
        if (!room){ wsSend(ws, { type:'error', message:'Room not found' }); break; }
        ws.roomID = data.roomID; room.joiners.add(ws);
        wsSend(room.host, { type:'user_joined', userID: ws.id, userName: data.userName });
        wsSend(ws, { type:'chat_history', messages: room.chat });
        break;
      }
      case 'webrtc_signal': {
        const room = rooms[data.roomID]; if (!room) break;
        if (data.to === 'host') wsSend(room.host, { ...data, from: ws.id });
        else if (data.to === 'all_joiners') broadcastJoiners(data.roomID, { ...data, from: ws.id });
        else room.joiners.forEach(j=> { if (j.id === data.to) wsSend(j, { ...data, from: ws.id }); });
        break;
      }
      case 'raise_hand': { const room = rooms[ws.roomID]; if (room && room.host) wsSend(room.host, { type:'question_request', userID: ws.id, userName: data.userName }); break; }
      case 'unmute_command': { const room = rooms[data.roomID]; if (room) room.joiners.forEach(j=> { if (j.id === data.targetUserID) wsSend(j, { type:'unmute_allowed' }); }); break; }
      case 'mute_command': { const room = rooms[data.roomID]; if (room) room.joiners.forEach(j=> { if (j.id === data.targetUserID) wsSend(j, { type:'mute_enforced' }); }); break; }
      case 'mute_all': { broadcastJoiners(ws.roomID, { type:'mute_enforced' }); break; }
      case 'unmute_all': { broadcastJoiners(ws.roomID, { type:'unmute_allowed' }); break; }
      case 'camera_off': { broadcastAll(ws.roomID, { type:'camera_off', userID: ws.id }); break; }
      case 'camera_on': { broadcastAll(ws.roomID, { type:'camera_on', userID: ws.id }); break; }
      case 'screen_share_started': { broadcastAll(ws.roomID, { type:'screen_share_started', userID: ws.id }); break; }
      case 'screen_share_stopped': { broadcastAll(ws.roomID, { type:'screen_share_stopped', userID: ws.id }); break; }
      case 'chat_message': {
        const room = rooms[ws.roomID];
        if (!room) break;
        const messageObject = { senderID: ws.id, senderName: data.userName, text: data.text, timestamp: Date.now() };
        room.chat.push(messageObject); broadcastAll(ws.roomID, { type:'new_chat_message', message: messageObject }); break;
      }
      case 'end_class': { if (ws.isHost && rooms[data.roomID]) { broadcastJoiners(data.roomID, { type:'class_ended' }); delete rooms[data.roomID]; } break; }
    }
  });
  ws.on('close', ()=> {
    if (!ws.roomID || !rooms[ws.roomID]) return;
    if (ws.isHost) { broadcastJoiners(ws.roomID, { type:'class_ended'} ); delete rooms[ws.roomID]; }
    else { rooms[ws.roomID].joiners.delete(ws); wsSend(rooms[ws.roomID].host, { type:'user_left', userID: ws.id }); }
  });
});
setInterval(()=> { wss.clients.forEach(ws=> { if (!ws.isAlive) return ws.terminate(); ws.isAlive = false; ws.ping(); }); }, 30000);
server.listen(PORT, ()=> console.log('GlassCall server running on port', PORT));
