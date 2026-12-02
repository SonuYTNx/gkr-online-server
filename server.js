import { createServer } from 'node:http';
import { WebSocketServer } from 'ws';

const port = Number(process.env.PORT || 8080);
const rooms = new Map();
const http = createServer((_req, res) => {
  res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
  res.end('Ganesh Kings Royale multiplayer server is running.');
});
const wss = new WebSocketServer({ server: http, maxPayload: 8192 });

function safeName(value) {
  return String(value || 'Ranger').replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 18) || 'Ranger';
}
function peers(room) {
  return [...room.values()].filter(p => p.ws.readyState === 1);
}
function send(ws, data) {
  if (ws.readyState === 1) ws.send(JSON.stringify(data));
}
function publish(room, data, except) {
  for (const p of peers(room)) if (p.ws !== except) send(p.ws, data);
}

wss.on('connection', ws => {
  let player = null;
  let lastUpdate = 0;
  ws.on('message', raw => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }
    if (!player && msg.type === 'join') {
      const roomId = String(msg.room || 'valley').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'valley';
      if (!rooms.has(roomId)) rooms.set(roomId, new Map());
      const room = rooms.get(roomId);
      if (room.size >= 32) return send(ws, { type: 'error', message: 'Room is full (32 players).' });
      player = {
        id: crypto.randomUUID(), ws, room: roomId, name: safeName(msg.name), x: 1000, y: 1000,
        angle: 0, hp: 100, alive: true, lastShot: 0,
        outfit: ['Jungle Scout', 'Ember Guard', 'Frost Runner'].includes(msg.outfit) ? msg.outfit : 'Jungle Scout',
        weapon: ['Sunflare', 'Mossbite'].includes(msg.weapon) ? msg.weapon : 'Sunflare',
        pet: ['Fox', 'Panda', 'Tiger cub'].includes(msg.pet) ? msg.pet : 'Fox'
      };
      room.set(player.id, player);
      send(ws, { type: 'welcome', id: player.id, room: roomId, players: peers(room).map(publicPlayer) });
      publish(room, { type: 'joined', player: publicPlayer(player) }, ws);
      return;
    }
    if (!player) return;
    const now = Date.now();
    if (msg.type === 'move' && now - lastUpdate >= 60) {
      lastUpdate = now;
      player.x = Math.max(24, Math.min(1976, Number(msg.x) || 0));
      player.y = Math.max(24, Math.min(1976, Number(msg.y) || 0));
      player.angle = Number.isFinite(msg.angle) ? msg.angle : player.angle;
      player.hp = Math.max(0, Math.min(player.hp, Number.isFinite(Number(msg.hp)) ? Number(msg.hp) : player.hp));
      player.alive = player.hp > 0;
      publish(rooms.get(player.room), { type: 'move', player: publicPlayer(player) }, ws);
    }
    if (msg.type === 'fire' && now - player.lastShot >= 170 && player.alive) {
      player.lastShot = now;
      const angle = Number.isFinite(msg.angle) ? msg.angle : player.angle;
      const room = rooms.get(player.room);
      let target = null;
      for (const other of peers(room)) {
        if (other === player || !other.alive) continue;
        const dx = other.x - player.x, dy = other.y - player.y;
        const distance = Math.hypot(dx, dy);
        let diff = Math.atan2(dy, dx) - angle;
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        if (distance < 500 && Math.abs(diff) < 0.14 && (!target || distance < target.distance)) target = { player: other, distance };
      }
      publish(room, { type: 'shot', id: player.id, x: player.x, y: player.y, angle }, ws);
      if (target) {
        target.player.hp = Math.max(0, target.player.hp - 34);
        target.player.alive = target.player.hp > 0;
        send(target.player.ws, { type: 'damaged', hp: target.player.hp, by: player.name });
        publish(room, { type: 'move', player: publicPlayer(target.player) });
      }
    }
    if (msg.type === 'leave') ws.close();
  });
  ws.on('close', () => {
    if (!player) return;
    const room = rooms.get(player.room);
    room?.delete(player.id);
    if (room) publish(room, { type: 'left', id: player.id });
    if (room?.size === 0) rooms.delete(player.room);
  });
});

function publicPlayer(p) {
  return { id: p.id, name: p.name, x: p.x, y: p.y, angle: p.angle, hp: p.hp, alive: p.alive, outfit: p.outfit, weapon: p.weapon, pet: p.pet };
}

http.listen(port, '0.0.0.0', () => console.log(`Royale server listening on ${port}`));
