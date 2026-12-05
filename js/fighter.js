// A combatant: movement physics (slide / dash / jump), weapon state, hitboxes and body model.
(function () {
  const S = window.S;
  const A = () => S.Arena;
  const R = 0.35, STAND = 1.8, LOW = 1.0, STEP = 0.65;
  const GRAV = 22, JUMP = 8.2, RUN = 7.6, CROUCH = 3.6;
  const DASH_SPEED = 21, DASH_TIME = 0.16, DASH_EXIT = 10.5, DASH_REGEN = 2.2, DASH_MAX = 2;
  const SLIDE_TIME = 0.85, SLIDE_MIN = 11, SLIDE_MAX = 13.5, SLIDE_FRICTION = 4.5;
  S.PHYS = { R, STAND, LOW, DASH_MAX, DASH_REGEN };

  function moveTowards2(v, tx, tz, maxDelta) {
    const dx = tx - v.x, dz = tz - v.z, d = Math.hypot(dx, dz);
    if (d <= maxDelta || d < 1e-6) { v.x = tx; v.z = tz; return; }
    v.x += dx / d * maxDelta; v.z += dz / d * maxDelta;
  }

  class Fighter {
    constructor(scene, opts) {
      this.id = opts.id; this.name = opts.name || opts.id;
      this.color = opts.color;
      this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3();
      this.yaw = 0; this.pitch = 0; this.h = STAND; this.eyeH = 1.62;
      this.grounded = false; this.sliding = false; this.slideT = 0; this.slideCD = 0; this.crouchLock = false;
      this.dashing = false; this.dashT = 0; this.dashCD = 0; this.dashDir = new THREE.Vector3();
      this.dashCharges = DASH_MAX; this.dashRegen = 0;
      this.jumpBuf = 0; this.slideBuf = 0; this.coyote = 0; this.stepSmooth = 0; this.stride = 0;
      this.hp = S.MAX_HP; this.dead = false; this.deadT = 0;
      this.ads = 0; this.bloom = 0; this.fireCD = 0; this.swapT = 0; this.reloadT = 0;
      this.setLoadout(opts.loadout || ['ar', 'shotgun']);
      this.ev = {};
      this.snaps = []; // remote interpolation buffer
      this.buildModel(scene);
    }

    // ---------- loadout / weapons ----------
    setLoadout(slots) {
      this.slots = slots.slice(0, 2);
      this.ammo = this.slots.map(id => S.WEAPONS[id].mag);
      this.active = 0; this.swapT = 0; this.reloadT = 0; this.fireCD = 0; this.bloom = 0;
    }
    weapon() { return S.WEAPONS[this.slots[this.active]]; }
    updateWeapon(dt) {
      this.fireCD = Math.max(0, this.fireCD - dt);
      this.swapT = Math.max(0, this.swapT - dt);
      this.bloom = Math.max(0, this.bloom - dt * 0.09);
      if (this.reloadT > 0) {
        this.reloadT -= dt;
        if (this.reloadT <= 0) { this.reloadT = 0; this.ammo[this.active] = this.weapon().mag; return 'reloaded'; }
      }
      return null;
    }
    swap() {
      if (this.dead || this.swapT > 0.12) return false;
      this.active = 1 - this.active; this.swapT = 0.28; this.reloadT = 0; this.fireCD = Math.max(this.fireCD, 0.05);
      return true;
    }
    reload() {
      const w = this.weapon();
      if (this.dead || this.reloadT > 0 || this.swapT > 0 || this.ammo[this.active] >= w.mag) return false;
      this.reloadT = w.reload; return true;
    }
    tryFire() {
      if (this.dead || this.fireCD > 0 || this.swapT > 0 || this.reloadT > 0) return false;
      if (this.ammo[this.active] <= 0) { this.reload(); return false; }
      const w = this.weapon();
      this.ammo[this.active]--; this.fireCD = w.interval;
      this.bloom = Math.min(w.maxBloom, this.bloom + w.bloom);
      return true;
    }
    spread() {
      const w = this.weapon(), na = 1 - this.ads;
      let s = S.lerp(w.hip, w.ads, this.ads);
      const hs = Math.hypot(this.vel.x, this.vel.z);
      if (!this.sliding) s += na * Math.min(hs / 8, 1) * 0.014;
      if (!this.grounded) s += na * 0.018;
      return s + this.bloom * (1 - 0.5 * this.ads);
    }

    respawn(x, z, yaw) {
      this.pos.set(x, 0, z); this.vel.set(0, 0, 0); this.yaw = yaw; this.pitch = 0;
      this.hp = S.MAX_HP; this.dead = false; this.deadT = 0;
      this.sliding = false; this.dashing = false; this.crouchLock = false; this.h = STAND; this.eyeH = 1.62;
      this.dashCharges = DASH_MAX; this.dashRegen = 0; this.ads = 0;
      this.ammo = this.slots.map(id => S.WEAPONS[id].mag); this.reloadT = 0; this.swapT = 0; this.bloom = 0;
      this.snaps.length = 0;
      this.model.visible = true;
    }
    die() { this.dead = true; this.deadT = 0; this.hp = 0; this.sliding = false; this.dashing = false; }

    // ---------- movement ----------
    // I: { f, r (-1..1), yaw, pitch, jump, slide, dash (edge-triggered), ads (held) }
    simulate(dt, I) {
      const ev = this.ev; ev.jumped = ev.landed = ev.slid = ev.dashed = ev.step = false;
      this.dashCD = Math.max(0, this.dashCD - dt);
      this.slideCD = Math.max(0, this.slideCD - dt);
      if (this.dashCharges < DASH_MAX) {
        this.dashRegen += dt;
        if (this.dashRegen >= DASH_REGEN) { this.dashCharges++; this.dashRegen = 0; }
      } else this.dashRegen = 0;

      if (this.dead) {
        this.deadT += dt;
        this.vel.x *= Math.exp(-4 * dt); this.vel.z *= Math.exp(-4 * dt); this.vel.y -= GRAV * dt;
        this.collideMove(dt); return ev;
      }
      this.yaw = I.yaw; this.pitch = I.pitch;
      this.jumpBuf = I.jump ? 0.12 : Math.max(0, this.jumpBuf - dt);
      this.slideBuf = I.slide ? 0.25 : Math.max(0, this.slideBuf - dt);
      this.coyote = this.grounded ? 0.1 : Math.max(0, this.coyote - dt);

      const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
      let wx = -sy * I.f + cy * I.r, wz = -cy * I.f - sy * I.r;
      const wl = Math.hypot(wx, wz);
      if (wl > 1) { wx /= wl; wz /= wl; }
      const w = this.weapon();
      let maxSp = RUN * w.moveMul * (1 - 0.35 * this.ads);
      if (this.crouchLock) maxSp = CROUCH;
      const v = this.vel;
      const hs = Math.hypot(v.x, v.z);

      if (I.dash && this.dashCharges >= 1 && this.dashCD <= 0 && !this.dashing) {
        let dx = wx, dz = wz;
        if (wl < 0.1) { dx = -sy; dz = -cy; }
        const l = Math.hypot(dx, dz); this.dashDir.set(dx / l, 0, dz / l);
        this.dashing = true; this.dashT = DASH_TIME; this.dashCharges--; this.dashCD = 0.3;
        this.sliding = false; ev.dashed = true;
      }

      if (this.dashing) {
        this.dashT -= dt;
        v.x = this.dashDir.x * DASH_SPEED; v.z = this.dashDir.z * DASH_SPEED; v.y = 0;
        if (this.dashT <= 0) { this.dashing = false; v.x = this.dashDir.x * DASH_EXIT; v.z = this.dashDir.z * DASH_EXIT; }
      } else if (this.sliding) {
        this.slideT -= dt;
        let dx = hs > 0.01 ? v.x / hs : wx, dz = hs > 0.01 ? v.z / hs : wz;
        if (wl > 0.1) { // light steering
          dx += (wx / Math.max(wl, 1e-3)) * 1.6 * dt; dz += (wz / Math.max(wl, 1e-3)) * 1.6 * dt;
          const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
        }
        const sp = Math.max(0, hs - SLIDE_FRICTION * dt);
        v.x = dx * sp; v.z = dz * sp;
        if (this.jumpBuf > 0 && this.grounded) {
          v.y = JUMP; this.jumpBuf = 0; this.grounded = false; this.sliding = false; this.slideCD = 0.3;
          v.x *= 1.04; v.z *= 1.04; ev.jumped = true;
        } else if (this.slideT <= 0 || sp < 3.2 || !this.grounded) {
          this.sliding = false; this.slideCD = 0.3;
        }
      } else {
        if (this.slideBuf > 0 && this.grounded && this.slideCD <= 0 && (hs > 3 || wl > 0.1)) {
          let dx, dz;
          if (hs > 1) { dx = v.x / hs; dz = v.z / hs; } else { dx = wx / wl; dz = wz / wl; }
          const sp = S.clamp(hs + 3.5, SLIDE_MIN, SLIDE_MAX);
          v.x = dx * sp; v.z = dz * sp;
          this.sliding = true; this.slideT = SLIDE_TIME; this.slideBuf = 0; ev.slid = true;
        } else {
          const tx = wx * maxSp, tz = wz * maxSp;
          if (this.grounded) {
            moveTowards2(v, tx, tz, (hs > maxSp + 0.5 ? 16 : 75) * dt);
          } else if (wl > 0.1) {
            const ox = v.x, oz = v.z;
            moveTowards2(v, tx, tz, 16 * dt);
            const nl = Math.hypot(v.x, v.z);
            if (hs > maxSp && nl < hs && nl > 0.01) { const k = Math.max(nl, hs - 1.5 * dt) / nl; v.x *= k; v.z *= k; }
            if (!isFinite(v.x)) { v.x = ox; v.z = oz; }
          }
          if (this.jumpBuf > 0 && (this.grounded || this.coyote > 0)) {
            v.y = JUMP; this.jumpBuf = 0; this.coyote = 0; this.grounded = false; ev.jumped = true;
          }
        }
      }
      if (!this.dashing) v.y -= GRAV * dt;

      // stance height (stay low under ceilings after a slide)
      if (this.sliding) this.h = LOW;
      else if (this.h < STAND) {
        if (!A().overlapsAny(this.pos.x, this.pos.y, this.pos.z, R, STAND)) { this.h = STAND; this.crouchLock = false; }
        else this.crouchLock = true;
      }

      const wasG = this.grounded, vy = v.y;
      this.collideMove(dt);
      if (!wasG && this.grounded && vy < -7) ev.landed = true;

      // footsteps
      if (this.grounded && !this.sliding) {
        this.stride += Math.hypot(v.x, v.z) * dt;
        if (this.stride > 2.3) { this.stride = 0; ev.step = true; }
      }
      // ADS ramps in ~0.15s
      this.ads = S.clamp(this.ads + (I.ads && !this.dead ? 1 : -1) * dt / 0.15, 0, 1);
      // eye height + step smoothing
      const targetEye = this.h < STAND ? 0.85 : 1.62;
      this.eyeH = S.damp(this.eyeH, targetEye, 16, dt);
      this.stepSmooth = S.damp(this.stepSmooth, 0, 14, dt);
      return ev;
    }

    collideMove(dt) {
      const p = this.pos, v = this.vel, ov = A().overlapsAny;
      const speed = Math.hypot(v.x, v.y, v.z);
      const n = Math.max(1, Math.ceil(speed * dt / 0.2)), sdt = dt / n;
      const wasG = this.grounded;
      this.grounded = false;
      for (let i = 0; i < n; i++) {
        for (const ax of ['x', 'z']) {
          const dv = v[ax] * sdt; if (!dv) continue;
          p[ax] += dv;
          for (let k = 0; k < 3; k++) {
            const b = ov(p.x, p.y, p.z, R, this.h);
            if (!b) break;
            const rise = b.max.y - p.y;
            if ((wasG || this.grounded) && rise > 0 && rise <= STEP && v.y <= 0.1 &&
                !ov(p.x, b.max.y + 0.001, p.z, R, this.h)) {
              p.y = b.max.y + 0.001; this.stepSmooth -= rise; this.grounded = true; break;
            }
            if (dv > 0) p[ax] = (ax === 'x' ? b.min.x : b.min.z) - R - 0.001;
            else p[ax] = (ax === 'x' ? b.max.x : b.max.z) + R + 0.001;
            v[ax] = 0;
          }
        }
        p.y += v.y * sdt;
        for (let k = 0; k < 3; k++) {
          const b = ov(p.x, p.y, p.z, R, this.h);
          if (!b) break;
          if (v.y <= 0) { p.y = b.max.y; this.grounded = true; }
          else p.y = b.min.y - this.h - 0.001;
          v.y = 0;
        }
      }
      if (p.y < 0) { p.y = 0; v.y = 0; this.grounded = true; }
      // keep a grounded flag while standing still on a surface
      if (!this.grounded && v.y <= 0 && ov(p.x, p.y - 0.03, p.z, R, 0.03)) this.grounded = true;
    }

    // ---------- hit testing ----------
    headCenter(out) { return out.set(this.pos.x, this.pos.y + this.h - 0.18, this.pos.z); }
    rayHit(o, d, maxT) {
      if (this.dead) return null;
      let best = null;
      // head sphere
      const c = this.headCenter(_v1), r = 0.21;
      const ox = o.x - c.x, oy = o.y - c.y, oz = o.z - c.z;
      const b = ox * d.x + oy * d.y + oz * d.z, cc = ox * ox + oy * oy + oz * oz - r * r, disc = b * b - cc;
      if (disc >= 0) { const t = -b - Math.sqrt(disc); if (t > 0 && t < maxT) best = { t, head: true }; }
      // body box
      const mn = _v2.set(this.pos.x - 0.3, this.pos.y, this.pos.z - 0.3);
      const mx = _v3.set(this.pos.x + 0.3, this.pos.y + this.h - 0.36, this.pos.z + 0.3);
      let t0 = 0, t1 = best ? best.t : maxT, ok = true;
      for (const ax of ['x', 'y', 'z']) {
        if (Math.abs(d[ax]) < 1e-9) { if (o[ax] < mn[ax] || o[ax] > mx[ax]) { ok = false; break; } continue; }
        let a = (mn[ax] - o[ax]) / d[ax], bb = (mx[ax] - o[ax]) / d[ax];
        if (a > bb) { const t = a; a = bb; bb = t; }
        t0 = Math.max(t0, a); t1 = Math.min(t1, bb);
        if (t0 > t1) { ok = false; break; }
      }
      if (ok && t0 > 0 && (!best || t0 < best.t)) best = { t: t0, head: false };
      return best;
    }

    // ---------- network snapshots (remote players) ----------
    netState() {
      const r = x => Math.round(x * 100) / 100;
      return {
        p: [r(this.pos.x), r(this.pos.y), r(this.pos.z)], v: [r(this.vel.x), r(this.vel.y), r(this.vel.z)],
        y: r(this.yaw), pi: r(this.pitch), h: this.h, sl: this.sliding ? 1 : 0, da: this.dashing ? 1 : 0,
        g: this.grounded ? 1 : 0, w: this.active, lo: this.slots, a: r(this.ads), rl: this.reloadT > 0 ? 1 : 0
      };
    }
    pushSnap(s, t) {
      s.t = t; this.snaps.push(s);
      if (this.snaps.length > 30) this.snaps.shift();
      if (s.lo && (s.lo[0] !== this.slots[0] || s.lo[1] !== this.slots[1])) this.setLoadout(s.lo);
    }
    interpolate(renderT) {
      const sn = this.snaps; if (!sn.length) return;
      let a = sn[0], b = null;
      for (let i = 0; i < sn.length; i++) { if (sn[i].t <= renderT) a = sn[i]; else { b = sn[i]; break; } }
      let k = 0;
      if (b && b !== a) k = S.clamp((renderT - a.t) / (b.t - a.t), 0, 1);
      const B = b || a;
      if (!b) { // extrapolate briefly
        const ex = Math.min(0.1, Math.max(0, (renderT - a.t) / 1000));
        this.pos.set(a.p[0] + a.v[0] * ex, a.p[1], a.p[2] + a.v[2] * ex);
      } else this.pos.set(S.lerp(a.p[0], B.p[0], k), S.lerp(a.p[1], B.p[1], k), S.lerp(a.p[2], B.p[2], k));
      this.vel.set(B.v[0], B.v[1], B.v[2]);
      this.yaw = a.y + S.angleDiff(a.y, B.y) * k; this.pitch = S.lerp(a.pi, B.pi, k);
      this.h = B.h; this.sliding = !!B.sl; this.dashing = !!B.da; this.grounded = !!B.g;
      this.active = B.w; this.ads = B.a; this.reloadT = B.rl ? 1 : 0;
    }

    // ---------- body model ----------
    buildModel(scene) {
      const accent = new THREE.MeshBasicMaterial({ color: this.color });
      const body = new THREE.MeshStandardMaterial({ color: 0x2a3146, roughness: 0.6, metalness: 0.3, emissive: this.color, emissiveIntensity: 0.06 });
      const dark = new THREE.MeshStandardMaterial({ color: 0x161a26, roughness: 0.7, metalness: 0.2 });
      const mk = (w, h, d, m, parent, x, y, z) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); parent.add(b); return b; };
      const root = new THREE.Group(); this.model = root;
      const hips = new THREE.Group(); hips.position.y = 0.95; root.add(hips);
      const legL = new THREE.Group(); legL.position.x = -0.13; hips.add(legL);
      const legR = new THREE.Group(); legR.position.x = 0.13; hips.add(legR);
      mk(0.2, 0.92, 0.22, dark, legL, 0, -0.46, 0); mk(0.2, 0.92, 0.22, dark, legR, 0, -0.46, 0);
      mk(0.21, 0.05, 0.23, accent, legL, 0, -0.55, 0); mk(0.21, 0.05, 0.23, accent, legR, 0, -0.55, 0);
      const upper = new THREE.Group(); hips.add(upper);
      mk(0.56, 0.5, 0.32, body, upper, 0, 0.28, 0);
      mk(0.58, 0.05, 0.34, accent, upper, 0, 0.06, 0);
      mk(0.4, 0.2, 0.08, dark, upper, 0, 0.32, 0.19); // back pack
      const chest = new THREE.Group(); chest.position.y = 0.45; upper.add(chest);
      mk(0.3, 0.3, 0.3, body, chest, 0, 0.24, 0);
      mk(0.26, 0.07, 0.03, accent, chest, 0, 0.26, -0.155);
      const armR = mk(0.11, 0.11, 0.42, body, chest, 0.24, -0.08, -0.16); armR.rotation.y = 0.25;
      const armL = mk(0.11, 0.11, 0.46, body, chest, -0.15, -0.1, -0.26); armL.rotation.y = -0.45;
      this.guns = {};
      for (const id of S.WEAPON_ORDER) {
        const g = S.makeGun(id, this.color); g.position.set(0.1, -0.1, -0.38); g.visible = false; chest.add(g);
        this.guns[id] = g;
      }
      Object.assign(this, { hips, legL, legR, upper, chest });
      this.animPhase = 0;
      scene.add(root);
    }
    muzzleWorld(out) {
      const g = this.guns[this.slots[this.active]];
      this.model.updateMatrixWorld(true);
      return g.userData.muzzle.getWorldPosition(out);
    }
    updateModel(dt, hidden) {
      const m = this.model;
      m.visible = !hidden;
      if (hidden) return;
      m.position.copy(this.pos); m.position.y += this.stepSmooth;
      m.rotation.y = this.yaw;
      for (const id in this.guns) this.guns[id].visible = id === this.slots[this.active];
      const hs = Math.hypot(this.vel.x, this.vel.z);
      // local velocity for leg direction
      const fwdSpeed = -Math.sin(this.yaw) * this.vel.x + -Math.cos(this.yaw) * this.vel.z;
      this.animPhase += hs * dt * 1.6 * (fwdSpeed < -0.5 ? -1 : 1);
      let hipY = 0.95, legA = 0, legB = 0, lean = 0;
      if (this.dead) {
        const k = S.clamp(this.deadT / 0.35, 0, 1);
        m.rotation.x = k * 1.45; m.position.y += 0.1 * k;
      } else m.rotation.x = 0;
      if (this.sliding || this.h < STAND) {
        if (this.sliding) { hipY = 0.35; legA = legB = 1.3; lean = 0.55; }
        else { hipY = 0.6; legA = 0.9 + Math.sin(this.animPhase) * 0.3; legB = 0.9 - Math.sin(this.animPhase) * 0.3; lean = -0.2; }
      } else if (!this.grounded) {
        legA = 0.5; legB = -0.2;
      } else if (hs > 0.5) {
        const s = Math.sin(this.animPhase) * Math.min(1, hs / 6) * 0.75;
        legA = s; legB = -s; lean = -0.08;
      }
      if (this.dashing) lean = -0.3;
      this.hips.position.y = S.damp(this.hips.position.y, hipY, 20, dt);
      this.legL.rotation.x = S.damp(this.legL.rotation.x, legA, 20, dt);
      this.legR.rotation.x = S.damp(this.legR.rotation.x, legB, 20, dt);
      this.upper.rotation.x = S.damp(this.upper.rotation.x, lean, 14, dt);
      this.chest.rotation.x = this.pitch - this.upper.rotation.x;
      const reloadTilt = this.reloadT > 0 ? 0.6 : 0;
      const g = this.guns[this.slots[this.active]];
      g.rotation.z = S.damp(g.rotation.z, reloadTilt, 12, dt);
    }
  }
  const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();
  S.Fighter = Fighter;
})();
