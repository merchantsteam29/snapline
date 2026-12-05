// Dueling bot: tracks, strafes, slides, dashes and aims with human-like error.
(function () {
  const S = window.S;
  const DIFF = {
    easy:   { react: 0.55, turn: 3.2, err: 1.05, head: 0.05, jump: 0.15, dash: 0.08, slide: 0.1, strafe: 0.55 },
    normal: { react: 0.34, turn: 5.5, err: 0.62, head: 0.15, jump: 0.35, dash: 0.2,  slide: 0.25, strafe: 0.8 },
    hard:   { react: 0.22, turn: 9.0, err: 0.36, head: 0.3,  jump: 0.55, dash: 0.35, slide: 0.4,  strafe: 1 },
    insane: { react: 0.13, turn: 15,  err: 0.2,  head: 0.45, jump: 0.7,  dash: 0.5,  slide: 0.5,  strafe: 1 }
  };
  const RANGE = { ar: 15, smg: 8, shotgun: 4 };
  const _eye = new THREE.Vector3(), _tgt = new THREE.Vector3(), _dir = new THREE.Vector3(), _o = new THREE.Vector3();
  const _sp = new THREE.Vector3();

  class Bot {
    constructor(fighter, target, fire) {
      this.f = fighter; this.target = target; this.fire = fire;
      this.setDifficulty(S.settings.difficulty);
      this.reset();
    }
    setDifficulty(d) { this.D = DIFF[d] || DIFF.normal; }
    reset() {
      this.seeT = 0; this.lostT = 99; this.lastSeen = new THREE.Vector3(); this.hasLast = false;
      this.aimYaw = this.f.yaw; this.aimPitch = 0;
      this.err = new THREE.Vector3(); this.errT = 0;
      this.strafe = 1; this.strafeT = 0; this.swapCD = 1; this.sideBias = Math.random() < 0.5 ? 1 : -1;
      this.stuckT = 0; this.lastPos = this.f.pos.clone(); this.unstickT = 0; this.unstickDir = 0;
      this.hurtT = 9;
    }
    onDamaged(from) {
      this.hurtT = 0;
      if (from && this.seeT <= 0) { this.lastSeen.copy(from.pos); this.hasLast = true; this.lostT = 0; }
    }

    // returns movement intent for Fighter.simulate
    update(dt) {
      const f = this.f, t = this.target, D = this.D;
      const I = { f: 0, r: 0, yaw: this.aimYaw, pitch: this.aimPitch, jump: false, slide: false, dash: false, ads: false };
      if (f.dead) return I;
      this.hurtT += dt; this.swapCD -= dt; this.errT -= dt; this.strafeT -= dt;

      _eye.set(f.pos.x, f.pos.y + f.eyeH, f.pos.z);
      const tChest = _tgt.set(t.pos.x, t.pos.y + t.h * 0.62, t.pos.z);
      const dist = _eye.distanceTo(tChest);
      const visible = !t.dead && dist < 80 && (S.Arena.lineOfSight(_eye, tChest) ||
        S.Arena.lineOfSight(_eye, t.headCenter(_o)));
      if (visible) { this.seeT += dt; this.lostT = 0; this.lastSeen.copy(t.pos); this.hasLast = true; }
      else { this.seeT = 0; this.lostT += dt; }

      // ----- weapon choice -----
      const w = f.weapon();
      if (this.swapCD <= 0 && !t.dead) {
        const other = S.WEAPONS[f.slots[1 - f.active]];
        let want = w.id;
        if (dist < 8 && other.id === 'shotgun') want = 'shotgun';
        else if (dist > 13 && w.id === 'shotgun') want = other.id;
        else if (f.ammo[f.active] === 0 && f.ammo[1 - f.active] > 0 && visible) want = other.id;
        if (want !== w.id) { f.swap(); this.swapCD = 1.6; }
      }
      if (!visible && this.lostT > 1 && f.ammo[f.active] < f.weapon().mag * 0.5) f.reload();

      // ----- aim -----
      if (this.errT <= 0) {
        this.errT = S.rand(0.25, 0.6);
        const tSpeed = Math.hypot(t.vel.x, t.vel.z);
        const track = this.seeT < 1 ? S.lerp(1.7, 1, this.seeT) : 1;
        const mag = D.err * (1 + tSpeed / 7) * track;
        this.err.set(S.rand(-1, 1), S.rand(-0.6, 0.6), S.rand(-1, 1)).multiplyScalar(mag);
        this.aimHead = Math.random() < D.head;
      }
      let aimPt = visible || !this.hasLast ? _o.copy(this.aimHead ? t.headCenter(_o) : tChest) : _o.copy(this.lastSeen).setY(this.lastSeen.y + 1.4);
      if (visible) aimPt.add(this.err);
      else if (!this.hasLast) aimPt.set(0, 1.4, 0);
      _dir.subVectors(aimPt, _eye);
      const wantYaw = Math.atan2(-_dir.x, -_dir.z);
      const wantPitch = Math.atan2(_dir.y, Math.hypot(_dir.x, _dir.z));
      const turn = D.turn * (visible ? 1 : 0.6);
      const dy = S.angleDiff(this.aimYaw, wantYaw), dp = wantPitch - this.aimPitch;
      const k = Math.min(1, 8 * dt);
      this.aimYaw += S.clamp(dy * k * 1.6, -turn * dt, turn * dt);
      this.aimPitch += S.clamp(dp * k * 1.6, -turn * dt, turn * dt);
      I.yaw = this.aimYaw; I.pitch = this.aimPitch;

      // ----- shoot -----
      const w2 = f.weapon();
      if (visible && this.seeT > D.react && !(w2.id === 'shotgun' && dist > 16)) {
        const cy = S.dirFromYawPitch(this.aimYaw, this.aimPitch, _sp);
        _dir.subVectors(tChest, _eye).normalize();
        const off = Math.acos(S.clamp(cy.dot(_dir), -1, 1));
        if (off < Math.atan2(0.9, dist) + 0.04 && f.tryFire()) this.fire(f, w2);
      }
      I.ads = visible && w2.id === 'ar' && dist > 14;

      // ----- movement -----
      let mx = 0, mz = 0;
      const toX = t.pos.x - f.pos.x, toZ = t.pos.z - f.pos.z, tl = Math.hypot(toX, toZ) || 1;
      if (visible) {
        const want = RANGE[w2.id] || 10;
        const fwd = S.clamp((dist - want) / 4, -1, 1);
        if (this.strafeT <= 0) { this.strafeT = S.rand(0.35, 1.2); if (Math.random() < 0.7) this.strafe = -this.strafe; }
        const st = this.strafe * D.strafe;
        mx = toX / tl * fwd + (-toZ / tl) * st; mz = toZ / tl * fwd + (toX / tl) * st;
        if (Math.random() < D.jump * dt) I.jump = true;
        if (this.hurtT < 0.25 && Math.random() < D.dash * dt * 12) { I.dash = true; this.hurtT = 9; }
        else if (Math.random() < D.dash * dt * 0.4) I.dash = true;
        if (fwd > 0.6 && Math.random() < D.slide * dt * 2) I.slide = true;
      } else if (!t.dead) {
        // head to last known position, then hunt the player
        const goal = this.hasLast && this.lostT < 2.5 ? this.lastSeen : t.pos;
        const gx = goal.x - f.pos.x, gz = goal.z - f.pos.z, gl = Math.hypot(gx, gz);
        if (gl > 1.2) { mx = gx / gl; mz = gz / gl; } else { mx = toX / tl; mz = toZ / tl; }
        if (Math.random() < D.slide * dt * 0.6) I.slide = true;
      } else {
        const gl = Math.hypot(f.pos.x, f.pos.z);
        if (gl > 6) { mx = -f.pos.x / gl * 0.5; mz = -f.pos.z / gl * 0.5; }
      }
      // obstacle probing (knee and head height)
      const ml = Math.hypot(mx, mz);
      if (ml > 0.05) {
        mx /= ml; mz /= ml;
        const low = this.probe(mx, mz, 0.4), high = this.probe(mx, mz, 1.6);
        if (low && !high) I.jump = true;
        else if (!low && high && f.grounded) I.slide = true;
        else if (low && high) {
          const base = Math.atan2(mx, mz);
          for (const a of [0.6, 1.1, 1.6, 2.2]) {
            const ang = base + a * this.sideBias;
            if (!this.probe(Math.sin(ang), Math.cos(ang), 0.4)) { mx = Math.sin(ang); mz = Math.cos(ang); break; }
            const ang2 = base - a * this.sideBias;
            if (!this.probe(Math.sin(ang2), Math.cos(ang2), 0.4)) { mx = Math.sin(ang2); mz = Math.cos(ang2); break; }
          }
        }
        // stuck detection
        this.stuckT += dt;
        if (this.stuckT > 0.8) {
          if (f.pos.distanceTo(this.lastPos) < 0.6) { this.unstickT = 0.7; this.unstickDir = Math.random() * Math.PI * 2; I.jump = true; this.sideBias = -this.sideBias; }
          this.lastPos.copy(f.pos); this.stuckT = 0;
        }
        if (this.unstickT > 0) { this.unstickT -= dt; mx = Math.sin(this.unstickDir); mz = Math.cos(this.unstickDir); }
        // world -> local (relative to aim yaw)
        const sy = Math.sin(this.aimYaw), cy = Math.cos(this.aimYaw);
        I.f = mx * -sy + mz * -cy;
        I.r = mx * cy + mz * -sy;
      }
      return I;
    }
    probe(dx, dz, y) {
      _o.set(this.f.pos.x, this.f.pos.y + y, this.f.pos.z);
      _sp.set(dx, 0, dz);
      return !!S.Arena.raycast(_o, _sp, 1.4);
    }
  }
  S.Bot = Bot;
})();
