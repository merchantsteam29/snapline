// Match rules. LocalMatch runs the duel in the browser (vs bot); NetMatch talks to the Node server.
// Both expose: start(), update(dt), damage(victimId, dmg, head), sendState(), sendShot(), and fire
// callbacks on `this.on`: hp(id,hp,fromId), kill(killerId,victimId,head), respawn(id,x,z,yaw),
// start(), end(winnerId), status(text), ping/region updates via .ping and .region.
(function () {
  const S = window.S;
  const WIN = 7, RESPAWN = 2.0, REGEN_DELAY = 3.5, REGEN_RATE = 40;

  function pickSpawn(side, enemy) {
    const all = S.Arena.SPAWNS[0].concat(S.Arena.SPAWNS[1]);
    let cands = enemy ? all.slice().sort((a, b) => Math.hypot(b[0] - enemy.x, b[1] - enemy.z) - Math.hypot(a[0] - enemy.x, a[1] - enemy.z)).slice(0, 2)
      : S.Arena.SPAWNS[side];
    const s = cands[Math.floor(Math.random() * cands.length)];
    return { x: s[0], z: s[1], yaw: Math.atan2(s[0], s[1]) }; // face centre
  }
  S.pickSpawn = pickSpawn;

  // ---------------- practice vs bot ----------------
  class LocalMatch {
    constructor(fighters) {
      this.mode = 'bot'; this.F = fighters; // { me, opp }
      this.on = {}; this.win = WIN;
      const reg = S.settings.region === 'auto' ? S.guessRegion() : S.settings.region;
      this.region = reg + ' · PRACTICE';
      const home = S.guessRegion();
      const idx = r => S.REGIONS.indexOf(r);
      this.basePing = reg === home ? 16 : 30 + Math.abs(idx(reg) - idx(home)) * 28;
      this.ping = this.basePing; this.pingT = 0;
    }
    emit(n, ...a) { if (this.on[n]) this.on[n](...a); }
    start() {
      this.score = { me: 0, opp: 0 }; this.over = false;
      this.timers = { me: -1, opp: -1 }; this.lastHit = { me: -99, opp: -99 }; this.t = 0;
      const s0 = pickSpawn(0), s1 = pickSpawn(1);
      this.emit('respawn', 'me', s0.x, s0.z, s0.yaw);
      this.emit('respawn', 'opp', s1.x, s1.z, s1.yaw);
      this.emit('start');
    }
    damage(victim, dmg, head, attacker) {
      const v = this.F[victim];
      if (this.over || v.dead || this.F[attacker].dead) return;
      v.hp = Math.max(0, v.hp - dmg); this.lastHit[victim] = this.t;
      this.emit('hp', victim, v.hp, attacker, head);
      if (v.hp <= 0) {
        this.score[attacker]++;
        this.emit('kill', attacker, victim, head, this.score);
        if (this.score[attacker] >= this.win) { this.over = true; setTimeout(() => this.emit('end', attacker, this.score), 1200); }
        else this.timers[victim] = RESPAWN;
      }
    }
    update(dt) {
      this.t += dt;
      this.pingT -= dt;
      if (this.pingT <= 0) { this.pingT = 1; this.ping = Math.round(this.basePing + S.rand(-3, 4)); }
      for (const id of ['me', 'opp']) {
        const f = this.F[id];
        if (this.timers[id] > 0) {
          this.timers[id] -= dt;
          if (this.timers[id] <= 0) {
            this.timers[id] = -1;
            const other = this.F[id === 'me' ? 'opp' : 'me'];
            const s = pickSpawn(0, other.pos);
            this.emit('respawn', id, s.x, s.z, s.yaw);
          }
        } else if (!f.dead && f.hp < S.MAX_HP && this.t - this.lastHit[id] > REGEN_DELAY) {
          f.hp = Math.min(S.MAX_HP, f.hp + REGEN_RATE * dt);
        }
      }
    }
    respawnIn(id) { return this.timers[id]; }
    sendState() {} sendShot() {}
    rematch() { this.start(); }
    leave() {}
  }

  // ---------------- online 1v1 ----------------
  class NetMatch {
    constructor(fighters, url, name) {
      this.mode = 'online'; this.F = fighters; this.on = {}; this.win = WIN;
      this.region = '—'; this.ping = 0; this.url = url; this.name = name;
      this.score = { me: 0, opp: 0 }; this.timers = { me: -1, opp: -1 }; this.over = false;
      this.connected = false; this.inMatch = false; this.pingT = 0;
    }
    emit(n, ...a) { if (this.on[n]) this.on[n](...a); }
    connect() {
      this.emit('status', 'Connecting to ' + this.url + ' …');
      let ws;
      try { ws = new WebSocket(this.url); } catch (e) { this.emit('status', 'Bad server address.', true); return; }
      this.ws = ws;
      ws.onopen = () => {
        this.connected = true;
        this.send({ t: 'join', name: this.name, lo: S.settings.loadout });
        this.emit('status', 'Connected. Looking for an opponent…');
      };
      ws.onclose = () => {
        const was = this.connected; this.connected = false;
        this.emit('status', was ? 'Disconnected from server.' : 'Could not reach server at ' + this.url, true);
        this.emit('disconnect');
      };
      ws.onerror = () => {};
      ws.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch (_) { return; } this.handle(m); };
    }
    send(m) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); }
    handle(m) {
      const F = this.F;
      switch (m.t) {
        case 'welcome': this.region = m.region; break;
        case 'queue': this.emit('status', 'Connected. Looking for an opponent… (' + (m.n || 1) + ' in queue)'); break;
        case 'start':
          this.inMatch = true; this.over = false; this.win = m.win || WIN;
          this.score = { me: 0, opp: 0 }; this.timers = { me: -1, opp: -1 };
          F.opp.name = m.opp || 'Opponent';
          if (m.oppLo) F.opp.setLoadout(m.oppLo);
          this.emit('respawn', 'me', m.spawn.x, m.spawn.z, m.spawn.yaw);
          this.emit('respawn', 'opp', m.oppSpawn.x, m.oppSpawn.z, m.oppSpawn.yaw);
          this.emit('start');
          break;
        case 'state': F.opp.pushSnap(m.s, performance.now()); break;
        case 'shot': this.emit('remoteShot', m); break;
        case 'hp': {
          const f = F[m.who]; f.hp = m.hp;
          if (m.dmg) this.emit('hp', m.who, m.hp, m.who === 'me' ? 'opp' : 'me', m.head);
          break;
        }
        case 'kill':
          this.score = m.score;
          F[m.victim].hp = 0;
          this.emit('kill', m.killer, m.victim, m.head, m.score);
          if (!m.final) this.timers[m.victim] = m.respawn || RESPAWN;
          break;
        case 'respawn': this.timers[m.who] = -1; this.emit('respawn', m.who, m.x, m.z, m.yaw); break;
        case 'end': this.over = true; this.score = m.score; this.emit('end', m.winner, m.score); break;
        case 'oppLeft': this.inMatch = false; this.emit('oppLeft'); break;
        case 'rematchAsk': this.emit('status', 'Your opponent wants a rematch.'); break;
        case 'pong': {
          const rtt = performance.now() - m.c;
          this.ping = this.ping ? Math.round(this.ping * 0.7 + rtt * 0.3) : Math.round(rtt);
          break;
        }
      }
    }
    start() { this.connect(); }
    damage(victim, dmg, head) {
      if (victim !== 'opp' || !this.inMatch) return;
      this.send({ t: 'hit', dmg: Math.round(dmg * 10) / 10, head: !!head });
    }
    update(dt) {
      this.pingT -= dt;
      if (this.pingT <= 0 && this.connected) { this.pingT = 1; this.send({ t: 'ping', c: performance.now() }); }
      for (const id of ['me', 'opp']) if (this.timers[id] > 0) this.timers[id] -= dt;
    }
    respawnIn(id) { return this.timers[id]; }
    sendState(s) { this.send({ t: 'state', s }); }
    sendShot(w, from, ends) { this.send({ t: 'shot', w, o: from, e: ends }); }
    rematch() { this.send({ t: 'rematch' }); this.emit('status', 'Waiting for opponent to accept…'); }
    leave() { if (this.ws) { this.ws.onclose = null; this.ws.close(); } this.connected = false; }
  }

  S.LocalMatch = LocalMatch; S.NetMatch = NetMatch;
})();
