// SNAPLINE 1v1 server: serves the game files and pairs players into duels over WebSockets.
// Usage:  npm install  &&  npm start        (env: PORT=3000, REGION="NA-East")
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = +process.env.PORT || 3000;
const REGION = process.env.REGION || 'LOCAL';
const ROOT = path.resolve(__dirname, '..');
const WIN = 7, RESPAWN = 2.0, MAX_HP = 150, REGEN_DELAY = 3.5, REGEN_RATE = 40;
const SPAWNS = [[[0, 19], [-18, 18], [18, 17.5]], [[0, -19], [18, -18], [-18, -17.5]]];
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };

// ---------- static files ----------
const server = http.createServer((req, res) => {
  let p = decodeURIComponent((req.url || '/').split('?')[0]);
  if (p === '/') p = '/index.html';
  const file = path.resolve(ROOT, '.' + p);
  if (!file.startsWith(ROOT + path.sep) || file.includes(path.sep + 'server' + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
});

// ---------- matchmaking ----------
const wss = new WebSocketServer({ server });
let queue = [];
let nextId = 1;

const send = (p, m) => { if (p.ws.readyState === 1) p.ws.send(JSON.stringify(m)); };
const other = p => p.room && p.room.players.find(q => q !== p);

function spawnFor(side, enemyPos) {
  let c;
  if (enemyPos) {
    const all = SPAWNS[0].concat(SPAWNS[1]);
    c = all.slice().sort((a, b) => Math.hypot(b[0] - enemyPos[0], b[1] - enemyPos[2]) - Math.hypot(a[0] - enemyPos[0], a[1] - enemyPos[2])).slice(0, 2);
  } else c = SPAWNS[side];
  const s = c[Math.floor(Math.random() * c.length)];
  return { x: s[0], z: s[1], yaw: Math.atan2(s[0], s[1]) };
}

function tryMatch() {
  queue = queue.filter(p => p.ws.readyState === 1 && !p.room);
  while (queue.length >= 2) {
    const a = queue.shift(), b = queue.shift();
    startRoom({ players: [a, b] });
  }
  queue.forEach(p => send(p, { t: 'queue', n: queue.length }));
}

function startRoom(room) {
  room.score = new Map(); room.over = false; room.rematch = new Set();
  const spawns = [spawnFor(0), spawnFor(1)];
  room.players.forEach((p, i) => {
    p.room = room; p.hp = MAX_HP; p.dead = false; p.lastHit = 0; p.pos = [spawns[i].x, 0, spawns[i].z];
    room.score.set(p, 0);
  });
  room.players.forEach((p, i) => {
    const o = room.players[1 - i];
    send(p, { t: 'start', win: WIN, spawn: spawns[i], oppSpawn: spawns[1 - i], opp: o.name, oppLo: o.lo });
  });
  console.log(`match: ${room.players[0].name} vs ${room.players[1].name}`);
}

function scoreFor(p) { const o = other(p); return { me: p.room.score.get(p), opp: p.room.score.get(o) }; }

function broadcastHp(target, dmg, head) {
  for (const q of target.room.players) send(q, { t: 'hp', who: q === target ? 'me' : 'opp', hp: Math.round(target.hp), dmg, head });
}

function onHit(p, m) {
  const room = p.room, o = other(p);
  if (!room || room.over || !o || p.dead || o.dead) return;
  const dmg = Math.max(0, Math.min(160, +m.dmg || 0));
  if (!dmg) return;
  o.hp = Math.max(0, o.hp - dmg); o.lastHit = Date.now();
  broadcastHp(o, dmg, !!m.head);
  if (o.hp > 0) return;
  o.dead = true;
  room.score.set(p, room.score.get(p) + 1);
  const final = room.score.get(p) >= WIN;
  for (const q of room.players) {
    send(q, { t: 'kill', killer: q === p ? 'me' : 'opp', victim: q === o ? 'me' : 'opp', head: !!m.head, score: scoreFor(q), final, respawn: RESPAWN });
  }
  if (final) {
    room.over = true;
    setTimeout(() => room.players.forEach(q => send(q, { t: 'end', winner: q === p ? 'me' : 'opp', score: scoreFor(q) })), 1200);
    return;
  }
  setTimeout(() => {
    if (room.over || !o.room) return;
    const s = spawnFor(0, p.pos);
    o.hp = MAX_HP; o.dead = false; o.pos = [s.x, 0, s.z];
    for (const q of room.players) send(q, { t: 'respawn', who: q === o ? 'me' : 'opp', x: s.x, z: s.z, yaw: s.yaw });
  }, RESPAWN * 1000);
}

function leaveRoom(p) {
  const o = other(p);
  if (p.room) p.room.over = true;
  p.room = null;
  if (o) { o.room = null; send(o, { t: 'oppLeft' }); }
}

// health regen
setInterval(() => {
  const now = Date.now(), seen = new Set();
  wss.clients.forEach(ws => {
    const p = ws.player; if (!p || !p.room || p.room.over || seen.has(p.room)) return;
    seen.add(p.room);
    for (const q of p.room.players) {
      if (!q.dead && q.hp < MAX_HP && now - q.lastHit > REGEN_DELAY * 1000) {
        q.hp = Math.min(MAX_HP, q.hp + REGEN_RATE * 0.1);
        broadcastHp(q, 0, false);
      }
    }
  });
}, 100);

wss.on('connection', ws => {
  const p = { id: nextId++, ws, name: 'Player', room: null, hp: MAX_HP, dead: false, pos: [0, 0, 0], lo: ['ar', 'shotgun'] };
  ws.player = p;
  send(p, { t: 'welcome', region: REGION });
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    switch (m.t) {
      case 'join':
        p.name = String(m.name || 'Player').slice(0, 16);
        if (Array.isArray(m.lo)) p.lo = m.lo.slice(0, 2).map(String);
        if (!p.room && !queue.includes(p)) queue.push(p);
        tryMatch();
        break;
      case 'ping': send(p, { t: 'pong', c: m.c }); break;
      case 'state':
        if (m.s && Array.isArray(m.s.p)) p.pos = m.s.p;
        if (m.s && Array.isArray(m.s.lo)) p.lo = m.s.lo;
        if (other(p)) send(other(p), { t: 'state', s: m.s });
        break;
      case 'shot': if (other(p) && !p.dead) send(other(p), { t: 'shot', w: m.w, o: m.o, e: m.e }); break;
      case 'hit': onHit(p, m); break;
      case 'rematch': {
        const o = other(p);
        if (!p.room || !p.room.over || !o) break;
        p.room.rematch.add(p);
        if (p.room.rematch.size === 2) startRoom(p.room);
        else send(o, { t: 'rematchAsk' });
        break;
      }
    }
  });
  ws.on('close', () => { queue = queue.filter(q => q !== p); leaveRoom(p); tryMatch(); });
});

server.listen(PORT, () => {
  console.log(`SNAPLINE server on http://localhost:${PORT}  (region: ${REGION})`);
  console.log('Open that URL in two browsers (or share your LAN IP) and choose PLAY ONLINE.');
});
