// Game bootstrap: renderer, camera (first / third person), shooting, effects, menus and the main loop.
(function () {
  const S = window.S, A = S.Audio, HUD = S.HUD, In = S.Input;
  const $ = id => document.getElementById(id);
  const set = S.settings;

  let renderer, scene, camera, canvas;
  let me, opp, bot = null, match = null;
  const game = { state: 'menu', paused: false, freezeT: 0, camYaw: 0, camPitch: 0, netT: 0, aliveT: 0,
    pendingLoadout: null, killer: null, shotBuf: 0, menuT: 0, fps: 0, fpsN: 0, fpsT: 0, kick: 0, shake: 0 };
  let vm, vmGuns = {}, vmFlash, flashLight, tracers = [], sparks = [], worldFlash;
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), tmp3 = new THREE.Vector3();
  const camFwd = new THREE.Vector3(), camPos = new THREE.Vector3();

  // ====================== setup ======================
  function init() {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    canvas = renderer.domElement;
    document.body.prepend(canvas);
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(75, 1, 0.03, 300);
    camera.rotation.order = 'YXZ';
    scene.add(camera);
    S.Arena.build(scene);

    me = new S.Fighter(scene, { id: 'me', name: 'You', color: 0x2a8bff, loadout: set.loadout });
    opp = new S.Fighter(scene, { id: 'opp', name: 'Bot', color: 0xff3b5c });
    me.respawn(0, 19, 0); opp.respawn(0, -19, Math.PI);

    buildViewmodel(); buildEffects();
    HUD.init(); buildMenus();
    addEventListener('resize', resize); resize();
    document.addEventListener('pointerlockchange', onLockChange);
    canvas.addEventListener('click', () => { if (game.state === 'play') lock(); });
    addEventListener('keydown', e => { if (e.code === 'Escape' && game.state === 'play' && !In.locked) { /* overlay handles */ } });
    addEventListener('beforeunload', e => { if (game.state === 'play') { e.preventDefault(); e.returnValue = ''; } });
    requestAnimationFrame(loop);
  }

  function resize() {
    renderer.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  }

  function buildViewmodel() {
    vm = new THREE.Group(); camera.add(vm);
    for (const id of S.WEAPON_ORDER) {
      const g = S.makeGun(id, 0x27e1ff); g.visible = false; g.scale.setScalar(0.75); vm.add(g); vmGuns[id] = g;
      const hand = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 0.16), new THREE.MeshStandardMaterial({ color: 0x2a3146, roughness: 0.6 }));
      hand.position.set(0.01, -0.12, 0.08); g.add(hand);
    }
    vmFlash = makeFlashSprite(0.28); vm.add(vmFlash);
  }
  function makeFlashSprite(size) {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(160,240,255,0.9)'); gr.addColorStop(1, 'rgba(40,120,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    s.scale.set(size, size, size); s.visible = false; s.userData.t = 0;
    return s;
  }
  function buildEffects() {
    flashLight = new THREE.PointLight(0x9fe8ff, 0, 9); scene.add(flashLight);
    worldFlash = makeFlashSprite(0.55); scene.add(worldFlash);
    const tg = new THREE.BoxGeometry(1, 1, 1); tg.translate(0, 0, 0.5);
    for (let i = 0; i < 40; i++) {
      const m = new THREE.Mesh(tg, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      m.visible = false; m.userData.t = 0; scene.add(m); tracers.push(m);
    }
    const sg = new THREE.BoxGeometry(0.05, 0.05, 0.05);
    for (let i = 0; i < 140; i++) {
      const m = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ color: 0xffffff }));
      m.visible = false; m.userData = { t: 0, v: new THREE.Vector3() }; scene.add(m); sparks.push(m);
    }
  }

  // ====================== effects ======================
  let tracerIdx = 0, sparkIdx = 0;
  function tracer(a, b, color) {
    const m = tracers[tracerIdx++ % tracers.length];
    const len = a.distanceTo(b); if (len < 0.1) return;
    m.position.copy(a); m.lookAt(b); m.scale.set(0.018, 0.018, len);
    m.material.color.setHex(color); m.material.opacity = 0.9; m.visible = true; m.userData.t = 0.09;
  }
  function burst(p, n, color, normal) {
    for (let i = 0; i < n; i++) {
      const s = sparks[sparkIdx++ % sparks.length];
      s.position.copy(p); s.material.color.setHex(color); s.visible = true; s.userData.t = S.rand(0.15, 0.35);
      s.userData.v.set(S.rand(-1, 1), S.rand(-0.2, 1.4), S.rand(-1, 1)).multiplyScalar(S.rand(2, 6));
      if (normal) s.userData.v.addScaledVector(normal, 4);
    }
  }
  function muzzleFlash(pos, isViewmodel) {
    if (isViewmodel) { vmFlash.visible = true; vmFlash.userData.t = 0.04; vmFlash.material.rotation = Math.random() * 6; }
    else { worldFlash.position.copy(pos); worldFlash.visible = true; worldFlash.userData.t = 0.05; }
    flashLight.position.copy(pos); flashLight.intensity = 2.2;
  }
  function updateEffects(dt) {
    for (const m of tracers) if (m.visible) { m.userData.t -= dt; m.material.opacity = Math.max(0, m.userData.t / 0.09); if (m.userData.t <= 0) m.visible = false; }
    for (const s of sparks) if (s.visible) {
      s.userData.t -= dt; s.userData.v.y -= 14 * dt; s.position.addScaledVector(s.userData.v, dt);
      if (s.userData.t <= 0) s.visible = false;
    }
    for (const f of [vmFlash, worldFlash]) if (f.visible) { f.userData.t -= dt; if (f.userData.t <= 0) f.visible = false; }
    flashLight.intensity = Math.max(0, flashLight.intensity - dt * 40);
  }

  // stereo pan / distance for a world position relative to the camera
  function earInfo(p) {
    tmp3.subVectors(p, camera.position);
    const dist = tmp3.length();
    const ang = Math.atan2(-tmp3.x, -tmp3.z);
    const rel = S.angleDiff(game.camYaw, ang);
    return { dist, pan: -Math.sin(rel) * 0.8, rel };
  }

  // ====================== shooting ======================
  // shooter: Fighter; returns nothing. Handles hit detection, damage, effects and sound.
  function fireShot(shooter, w) {
    const isMe = shooter === me, victim = isMe ? opp : me;
    const origin = tmp.set(0, 0, 0), dir = new THREE.Vector3();
    let tmin = 0;
    if (isMe) {
      origin.copy(camPos); dir.copy(camFwd);
      if (set.camera === 'tps') tmin = Math.max(0, tmp2.set(me.pos.x, me.pos.y + me.eyeH, me.pos.z).sub(camPos).dot(camFwd));
    } else {
      origin.set(shooter.pos.x, shooter.pos.y + shooter.eyeH, shooter.pos.z);
      S.dirFromYawPitch(shooter.yaw, shooter.pitch, dir);
    }
    const muzzle = new THREE.Vector3();
    const fpsView = isMe && set.camera === 'fps';
    if (fpsView) { camera.updateMatrixWorld(true); vmGuns[w.id].userData.muzzle.getWorldPosition(muzzle); }
    else shooter.muzzleWorld(muzzle);
    const color = isMe ? 0x7fe9ff : 0xff6a85;
    const spread = shooter.spread();
    let dmg = 0, head = false;
    const ends = [], d = new THREE.Vector3(), o = new THREE.Vector3();
    for (let i = 0; i < w.pellets; i++) {
      S.spreadDir(dir, spread, d);
      o.copy(origin).addScaledVector(d, tmin);
      const wh = S.Arena.raycast(o, d, 250);
      const wt = wh ? wh.t : 250;
      const vh = victim.rayHit(o, d, wt);
      const end = o.clone().addScaledVector(d, vh ? vh.t : wt);
      if (vh) {
        dmg += S.damageAt(w, vh.t + tmin, vh.head); head = head || vh.head;
        burst(end, vh.head ? 5 : 3, vh.head ? 0xffd23a : 0xff3b5c);
      } else if (wh) burst(end, w.pellets > 1 ? 1 : 3, color, wh.normal);
      ends.push(end);
      tracer(muzzle, end, color);
    }
    muzzleFlash(muzzle, fpsView);
    if (isMe) {
      A.shot(w.id, 0, 0);
      game.camPitch += w.recoil * (1 - 0.45 * me.ads) * S.rand(0.8, 1.1);
      game.camYaw += w.recoil * S.rand(-0.35, 0.35);
      game.kick = 1; game.shake = Math.min(1, game.shake + w.recoil * 6);
      if (match.mode === 'online') {
        const r = v => [Math.round(v.x * 100) / 100, Math.round(v.y * 100) / 100, Math.round(v.z * 100) / 100];
        match.sendShot(w.id, r(muzzle), ends.map(r));
      }
      if (dmg > 0) {
        HUD.hitmarker(head, false); A.hit(head);
        match.damage('opp', dmg, head, 'me');
      }
    } else {
      const e = earInfo(muzzle); A.shot(w.id, Math.max(4, e.dist), e.pan);
      if (dmg > 0) match.damage('me', dmg, head, 'opp');
    }
  }

  function remoteShot(m) {
    if (opp.dead) return;
    const from = new THREE.Vector3();
    opp.muzzleWorld(from);
    for (const e of m.e || []) {
      const end = tmp2.set(e[0], e[1], e[2]);
      tracer(from, end, 0xff6a85);
      burst(end, 1, 0xff6a85);
    }
    muzzleFlash(from, false);
    const inf = earInfo(from); A.shot(m.w, Math.max(4, inf.dist), inf.pan);
  }

  // ====================== match wiring ======================
  function wireMatch(m) {
    m.on.respawn = (id, x, z, yaw) => {
      const f = id === 'me' ? me : opp;
      if (id === 'me' && game.pendingLoadout) { me.setLoadout(game.pendingLoadout); game.pendingLoadout = null; }
      f.respawn(x, z, yaw);
      if (id === 'me') { game.camYaw = yaw; game.camPitch = 0; game.aliveT = 0; HUD.resetGhost(); HUD.center('', 0); game.killer = null; }
      else if (bot) bot.reset();
    };
    m.on.hp = (id, hp, from, head) => {
      if (id === 'me') {
        A.hurt();
        const e = earInfo(opp.pos);
        HUD.damageFrom(-e.rel);
        game.shake = Math.min(1, game.shake + 0.35);
      } else if (bot) bot.onDamaged(me);
    };
    m.on.kill = (killer, victim, head, score) => {
      const v = victim === 'me' ? me : opp;
      v.die();
      HUD.scores(score.me, score.opp, m.win, opp.name);
      const kn = killer === 'me' ? '<b style="color:var(--blue)">YOU</b>' : `<b style="color:var(--red)">${esc(opp.name)}</b>`;
      const vn = victim === 'me' ? '<b style="color:var(--blue)">YOU</b>' : `<b style="color:var(--red)">${esc(opp.name)}</b>`;
      HUD.feed(`${kn} ⟶ ${vn}${head ? ' <span style="color:var(--y)">◎ HEADSHOT</span>' : ''}`);
      if (killer === 'me') {
        HUD.hitmarker(head, true); A.kill();
        HUD.center(`ELIMINATED<small>${head ? 'HEADSHOT' : esc(opp.name.toUpperCase())}</small>`, 1.4);
      } else {
        A.death(); game.killer = opp;
      }
    };
    m.on.start = () => {
      HUD.scores(0, 0, m.win, opp.name);
      game.freezeT = 3; game.lastBeep = 4;
      game.state = 'play';
      HUD.show(true);
      if (m.mode === 'online') {
        if (!In.locked) showPanel('pause', 'MATCH FOUND — VS ' + esc(opp.name.toUpperCase()), true);
      }
    };
    m.on.end = (winner, score) => {
      game.state = 'result';
      document.exitPointerLock && document.exitPointerLock();
      $('resTitle').textContent = winner === 'me' ? 'VICTORY' : 'DEFEAT';
      $('resTitle').className = 'big ' + (winner === 'me' ? 'win' : 'lose');
      $('resScore').textContent = `${score.me} — ${score.opp}  ·  VS ${opp.name.toUpperCase()}`;
      $('resStatus').textContent = '';
      $('btnRematch').textContent = 'REMATCH';
      showPanel('result');
    };
    m.on.status = (text, err) => {
      $('status').textContent = text; $('status').className = err ? 'err' : '';
      $('resStatus').textContent = text;
    };
    m.on.remoteShot = remoteShot;
    m.on.oppLeft = () => {
      if (game.state === 'menu') return;
      game.state = 'result';
      document.exitPointerLock && document.exitPointerLock();
      $('resTitle').textContent = 'OPPONENT LEFT'; $('resTitle').className = 'big';
      $('resScore').textContent = `${match.score.me} — ${match.score.opp}`;
      $('resStatus').textContent = '';
      $('btnRematch').textContent = 'FIND NEW MATCH';
      showPanel('result');
    };
    m.on.disconnect = () => {
      if (game.state === 'play' || game.state === 'result') { endMatch(); showPanel('online'); }
    };
    // ignore late events (timers, sockets) from a match that has already been left
    for (const k in m.on) { const fn = m.on[k]; m.on[k] = (...a) => { if (match === m) fn(...a); }; }
  }
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  function startBot() {
    endMatch();
    opp.name = 'Bot'; opp.color = 0xff3b5c;
    const pool = S.WEAPON_ORDER.slice().sort(() => Math.random() - 0.5);
    opp.setLoadout([pool[0], pool[1]]);
    me.setLoadout(set.loadout);
    bot = new S.Bot(opp, me, fireShot);
    match = new S.LocalMatch({ me, opp });
    wireMatch(match);
    hideOverlay(); lock(); goFullscreen();
    match.start();
  }
  function startOnline() {
    endMatch();
    set.name = ($('inName').value || 'Player').slice(0, 16);
    set.server = $('inServer').value.trim();
    S.saveSettings();
    me.setLoadout(set.loadout);
    opp.name = 'Opponent';
    match = new S.NetMatch({ me, opp }, set.server || defaultServer(), set.name);
    wireMatch(match);
    match.start();
  }
  function defaultServer() {
    // GitHub Pages only hosts static files, so point it at the hosted Render server.
    if (location.hostname.endsWith('github.io')) return 'wss://snapline-1.onrender.com';
    if (location.protocol === 'http:' || location.protocol === 'https:') return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host;
    return 'ws://localhost:3000';
  }
  function endMatch() {
    if (match) match.leave();
    match = null; bot = null;
    game.state = 'menu'; game.paused = false;
    HUD.show(false);
  }

  // ====================== pointer lock / fullscreen ======================
  let opening = null;
  function lock() {
    A.init();
    try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (e) {}
  }
  function goFullscreen() {
    if (!set.fullscreen || document.fullscreenElement) return;
    const el = document.documentElement;
    if (!el.requestFullscreen) return;
    el.requestFullscreen().then(() => {
      // capture game keys so Ctrl+W etc. can't close the tab mid-slide (Chromium only)
      if (navigator.keyboard && navigator.keyboard.lock)
        navigator.keyboard.lock(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyR', 'KeyM', 'KeyC', 'KeyT', 'KeyN', 'Space', 'ControlLeft', 'ControlRight', 'Tab']).catch(() => {});
    }).catch(() => {});
  }
  function onLockChange() {
    In.locked = document.pointerLockElement === canvas;
    if (In.locked) { In.clear(); hideOverlay(); game.paused = false; return; }
    In.clear();
    if (game.state !== 'play') return;
    if (opening) { showPanel(opening); opening = null; }
    else showPanel('pause');
    if (match && match.mode === 'bot') game.paused = true;
  }

  // ====================== menus ======================
  let current = 'main', backTo = 'main';
  function showPanel(name, title, matchFound) {
    $('overlay').style.display = 'flex';
    document.querySelectorAll('.panel').forEach(p => p.classList.toggle('show', p.id === 'p-' + name));
    if (name === 'settings' || name === 'loadout') backTo = current === 'settings' || current === 'loadout' ? backTo : current;
    current = name;
    if (name === 'pause') {
      $('pauseTitle').innerHTML = title || (match && match.mode === 'online' ? 'MENU · MATCH LIVE' : 'PAUSED');
      $('btnResume').textContent = matchFound ? '▶ DEPLOY' : '▶ RESUME';
    }
    if (name === 'settings') syncSettings();
    if (name === 'loadout') renderLoadout();
    if (name === 'online') {
      $('inName').value = set.name; $('inServer').value = set.server || defaultServer();
    }
  }
  function hideOverlay() { $('overlay').style.display = 'none'; }

  function buildMenus() {
    document.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => {
      A.init(); A.ui();
      const g = b.dataset.go;
      if (g === 'bot') startBot();
      else showPanel(g);
    }));
    document.querySelectorAll('[data-back]').forEach(b => b.addEventListener('click', () => { A.ui(); showPanel(game.state === 'menu' ? (current === 'online' ? 'main' : backTo) : 'pause'); }));
    $('btnConnect').addEventListener('click', () => { A.init(); startOnline(); });
    $('btnResume').addEventListener('click', () => { A.ui(); lock(); goFullscreen(); });
    $('btnLeave').addEventListener('click', () => { endMatch(); showPanel('main'); });
    $('btnMenu').addEventListener('click', () => { endMatch(); showPanel('main'); });
    $('btnRematch').addEventListener('click', () => {
      if (!match) return;
      if (match.mode === 'bot') { hideOverlay(); lock(); match.rematch(); }
      else if (!match.inMatch) { match.send({ t: 'join', name: set.name, lo: set.loadout }); $('resStatus').textContent = 'Looking for an opponent…'; }
      else match.rematch();
    });
    $('btnLoadoutOk').addEventListener('click', () => {
      A.ui();
      if (game.state === 'play') {
        if (game.aliveT < 4 && !me.dead) me.setLoadout(set.loadout);
        else game.pendingLoadout = set.loadout.slice();
        lock();
      } else showPanel(backTo);
    });
    // settings controls
    const sel = document.querySelector('select[data-set=region]');
    sel.innerHTML = '<option value="auto">Auto (' + S.guessRegion() + ')</option>' + S.REGIONS.map(r => `<option>${r}</option>`).join('');
    document.querySelectorAll('#p-settings [data-set]').forEach(c => {
      const key = c.dataset.set;
      if (c.classList.contains('seg')) {
        c.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
          let v = b.dataset.v; if (v === 'true') v = true; else if (v === 'false') v = false;
          set[key] = v; applySettings(); syncSettings(); A.ui();
        }));
      } else c.addEventListener('input', () => {
        set[key] = c.type === 'range' ? parseFloat(c.value) : c.value; applySettings(); syncSettings();
      });
    });
  }
  function syncSettings() {
    document.querySelectorAll('#p-settings [data-set]').forEach(c => {
      const v = set[c.dataset.set];
      if (c.classList.contains('seg')) c.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === String(v)));
      else {
        c.value = v;
        const o = c.nextElementSibling;
        if (o && o.tagName === 'OUTPUT') o.textContent = c.dataset.set === 'volume' ? Math.round(v * 100) + '%' : c.dataset.set === 'fov' ? v + '°' : (+v).toFixed(2);
      }
    });
  }
  function applySettings() {
    S.saveSettings();
    A.setVolume(set.volume);
    if (bot) bot.setDifficulty(set.difficulty);
    if (match && match.mode === 'bot') {
      const nm = new S.LocalMatch({ me, opp }); match.region = nm.region; match.basePing = nm.basePing;
    }
  }

  function renderLoadout() {
    const W = S.WEAPONS;
    const maxDps = Math.max(...S.WEAPON_ORDER.map(id => W[id].dmg * W[id].pellets / W[id].interval));
    for (let slot = 0; slot < 2; slot++) {
      const host = $('lo' + slot); host.innerHTML = '';
      for (const id of S.WEAPON_ORDER) {
        const w = W[id];
        const stats = [
          ['DAMAGE', w.dmg * w.pellets / 120], ['FIRE RATE', 0.06 / w.interval], ['DPS', w.dmg * w.pellets / w.interval / maxDps],
          ['RANGE', w.falloff[1] / 55], ['MOBILITY', (w.moveMul - 0.9) / 0.2]
        ];
        const c = document.createElement('div');
        c.className = 'card' + (set.loadout[slot] === id ? ' on' : '');
        c.innerHTML = `<div class="nm">${w.name}</div><div class="ds">${w.desc}</div>` +
          stats.map(([n, v]) => `<div class="stat">${n}<div><i style="width:${Math.round(S.clamp(v, 0.05, 1) * 100)}%"></i></div></div>`).join('');
        c.addEventListener('click', () => {
          A.ui();
          const other = 1 - slot;
          if (set.loadout[other] === id) set.loadout[other] = set.loadout[slot];
          set.loadout[slot] = id; S.saveSettings(); renderLoadout();
        });
        host.appendChild(c);
      }
    }
    $('loNote').textContent = game.state === 'play'
      ? (game.aliveT < 4 && !me.dead ? 'You just spawned — the new loadout applies immediately.' : 'Your new loadout applies on your next respawn.')
      : 'Pick two different weapons. Press E in game to quick swap between them.';
  }

  // ====================== camera ======================
  function hFovToV(h, aspect) { return 2 * Math.atan(Math.tan(h * Math.PI / 360) / aspect) * 180 / Math.PI; }
  function updateCamera(dt) {
    const w = me.weapon();
    const zoom = S.lerp(1, w.zoom, me.ads);
    const speed = Math.hypot(me.vel.x, me.vel.z);
    const kickFov = me.dashing ? 8 : speed > 9 ? (speed - 9) * 1.2 : 0;
    game.fovKick = S.damp(game.fovKick || 0, kickFov, 10, dt);
    const h = 2 * Math.atan(Math.tan(set.fov * Math.PI / 360) / zoom) * 180 / Math.PI + game.fovKick;
    camera.fov = hFovToV(h, camera.aspect); camera.updateProjectionMatrix();

    game.shake = Math.max(0, game.shake - dt * 4);
    const sh = game.shake * 0.012;
    const yaw = game.camYaw + S.rand(-sh, sh), pitch = game.camPitch + S.rand(-sh, sh);
    camera.rotation.set(pitch, yaw, 0);
    S.dirFromYawPitch(game.camYaw, game.camPitch, camFwd);

    const tps = set.camera === 'tps';
    const eye = me.pos.y + me.eyeH + me.stepSmooth;
    if (!tps) {
      camera.position.set(me.pos.x, eye, me.pos.z);
    } else {
      const pivot = tmp.set(me.pos.x, eye + 0.25, me.pos.z);
      const right = tmp2.set(Math.cos(yaw), 0, -Math.sin(yaw));
      const dist = S.lerp(3.8, 1.9, me.ads), side = S.lerp(0.85, 0.65, me.ads);
      const want = tmp3.copy(pivot).addScaledVector(right, side).addScaledVector(camFwd, -dist);
      const dir = want.clone().sub(pivot), len = dir.length(); dir.divideScalar(len);
      const hit = S.Arena.raycast(pivot, dir, len + 0.3);
      const L = hit ? Math.max(0.2, hit.t - 0.3) : len;
      camera.position.copy(pivot).addScaledVector(dir, L);
    }
    camPos.copy(camera.position);
    // death cam: drift to look at the killer
    if (me.dead && game.killer) {
      const k = game.killer.pos;
      const want = Math.atan2(-(k.x - me.pos.x), -(k.z - me.pos.z));
      game.camYaw += S.angleDiff(game.camYaw, want) * Math.min(1, dt * 3);
      game.camPitch = S.damp(game.camPitch, -0.15, 3, dt);
      camera.position.y = S.damp(camera.position.y, me.pos.y + 0.5, 4, dt);
    }

    // viewmodel
    vm.visible = !tps && !me.dead;
    for (const id in vmGuns) vmGuns[id].visible = id === me.slots[me.active];
    const bobAmt = me.grounded && !me.sliding ? Math.min(1, speed / 7.6) : 0;
    game.bob = (game.bob || 0) + dt * speed * 1.25;
    game.kick = Math.max(0, game.kick - dt * 9);
    const ads = me.ads, na = 1 - ads;
    const swapDip = me.swapT > 0 ? Math.sin((me.swapT / 0.28) * Math.PI) * 0.25 : 0;
    const rl = me.reloadT > 0 ? Math.sin(Math.min(1, (1 - me.reloadT / w.reload)) * Math.PI) : 0;
    const bx = Math.sin(game.bob) * 0.012 * bobAmt * (1 - ads * 0.8), by = Math.abs(Math.cos(game.bob)) * 0.014 * bobAmt * (1 - ads * 0.8);
    game.swayX = S.damp(game.swayX || 0, S.clamp(-In.dx * 0.0006, -0.04, 0.04), 10, dt);
    game.swayY = S.damp(game.swayY || 0, S.clamp(In.dy * 0.0006, -0.04, 0.04), 10, dt);
    vm.position.set(
      S.lerp(0.17, 0, ads) + bx + game.swayX,
      S.lerp(-0.17, -0.125, ads) - by - swapDip - rl * 0.08 + game.swayY + (me.sliding ? -0.03 : 0),
      S.lerp(-0.4, -0.52, ads) + game.kick * 0.05
    );
    vm.rotation.set(game.kick * 0.08 + rl * 0.3, 0, rl * 0.5 * na + (me.sliding ? 0.25 * na : 0));
    const mz = vmGuns[me.slots[me.active]].userData.muzzle;
    vmFlash.position.set(0, mz.position.y * 0.75, mz.position.z * 0.75 - 0.05);
  }

  // ====================== simulation ======================
  function simulate(dt, now) {
    const live = In.locked && !me.dead;
    if (In.locked) {
      const k = set.sens * 0.022 * Math.PI / 180 * S.lerp(1, set.adsSens, me.ads);
      game.camYaw -= In.dx * k; game.camPitch -= In.dy * k;
      game.camPitch = S.clamp(game.camPitch, -1.5, 1.5);
    }
    game.aliveT += dt;
    // countdown
    if (game.freezeT > 0) {
      game.freezeT -= dt;
      const n = Math.ceil(game.freezeT);
      if (n !== game.lastBeep) {
        game.lastBeep = n;
        if (n > 0) { HUD.center(`${n}<small>FIRST TO ${match.win}</small>`, 1.1); A.beep(false); }
        else { HUD.center('FIGHT', 0.7); A.beep(true); }
      }
    }
    const canAct = live && game.freezeT <= 0;
    const P = In.pressed, D = In.down;
    const intent = {
      f: canAct ? (D.w ? 1 : 0) - (D.s ? 1 : 0) : 0, r: canAct ? (D.d ? 1 : 0) - (D.a ? 1 : 0) : 0,
      yaw: game.camYaw, pitch: game.camPitch,
      jump: canAct && !!P.jump, slide: canAct && !!P.slide, dash: canAct && !!P.dash, ads: live && In.mouse.r
    };
    if (live && P.swap && me.swap()) A.swap();
    if (live && P.reload && me.reload()) A.reload();
    if (In.locked && P.loadout) { opening = 'loadout'; document.exitPointerLock(); }

    const ev = me.simulate(dt, intent);
    if (ev.jumped) A.jump(); if (ev.landed) A.land(); if (ev.dashed) { A.dash(); game.shake += 0.15; }
    if (ev.slid) A.slide(); if (ev.step) A.step(1);
    if (me.updateWeapon(dt) === 'reloaded') A.swap();

    updateCamera(dt);

    // firing
    const w = me.weapon();
    if (In.mouse.lp) game.shotBuf = 0.18; else game.shotBuf = Math.max(0, game.shotBuf - dt);
    const wantFire = canAct && (w.auto ? In.mouse.l : game.shotBuf > 0);
    if (wantFire) {
      if (me.ammo[me.active] === 0 && me.reloadT <= 0 && In.mouse.lp) A.empty();
      if (me.tryFire()) { fireShot(me, w); game.shotBuf = 0; }
    }

    // opponent
    if (match.mode === 'bot') {
      let bi;
      if (game.freezeT > 0) bi = { f: 0, r: 0, yaw: opp.yaw, pitch: 0 };
      else bi = bot.update(dt);
      const oe = opp.simulate(dt, bi);
      opp.updateWeapon(dt);
      if (oe.step || oe.dashed || oe.landed) {
        const e = earInfo(opp.pos);
        if (e.dist < 22) oe.dashed ? A.dash() : A.step(1.6 * (1 - e.dist / 22));
      }
    } else {
      opp.interpolate(now - 100);
      if (opp.dead) opp.deadT += dt;
      game.netT -= dt;
      if (game.netT <= 0) { game.netT = 1 / 30; match.sendState(me.netState()); }
    }
    match.update(dt);

    // respawn countdown while dead
    if (me.dead) {
      const t = match.respawnIn('me');
      if (t > 0) HUD.center(`ELIMINATED<small>RESPAWN IN ${t.toFixed(1)}</small>`, 0.1);
    }
  }

  // ====================== main loop ======================
  let last = performance.now();
  function loop(now) {
    requestAnimationFrame(loop);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    game.fpsN++; game.fpsT += dt;
    if (game.fpsT >= 0.5) { game.fps = Math.round(game.fpsN / game.fpsT); game.fpsN = 0; game.fpsT = 0; }

    const active = (game.state === 'play' || game.state === 'result') && match;
    if (active && !(game.paused && match.mode === 'bot')) simulate(dt, now);
    else if (!active) menuCamera(dt);

    me.updateModel(dt, set.camera === 'fps' && !me.dead ? true : false);
    opp.updateModel(dt, false);
    updateEffects(dt);

    if (active) {
      HUD.inputs(dt);
      HUD.player(me, dt);
      HUD.net(match.ping, match.region, game.fps);
      const vf = camera.fov * Math.PI / 360;
      HUD.crosshair(Math.tan(me.spread()) / Math.tan(vf) * innerHeight / 2, me.ads, !me.dead);
      HUD.tick(dt);
    }
    renderer.render(scene, camera);
    In.endFrame();
  }
  function menuCamera(dt) {
    game.menuT += dt * 0.06;
    camera.fov = 60; camera.updateProjectionMatrix();
    camera.position.set(Math.sin(game.menuT) * 34, 13, Math.cos(game.menuT) * 26);
    camera.lookAt(0, 0, 0);
    vm.visible = false;
  }

  init();
})();
