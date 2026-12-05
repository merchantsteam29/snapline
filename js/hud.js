// HUD: inputs (top-left), net (top-right), health (bottom-left), weapons (bottom-right), crosshair & feedback.
(function () {
  const S = window.S;
  const $ = id => document.getElementById(id);
  let keyEls, el = {}, mvx = 0, mvy = 0, ghostHp = 150, hitT = 0, centerT = 0, flashT = 0;
  const arcs = [];

  const HUD = S.HUD = {
    init() {
      keyEls = Array.from(document.querySelectorAll('#tl .k'));
      ['hud', 'mL', 'mR', 'mDot', 'mVal', 'ping', 'bars', 'region', 'fps', 'sMe', 'sOpp', 'oppName', 'firstTo', 'feed', 'hp', 'hpFill', 'hpGhost',
        'bl', 'd0', 'd1', 'slp', 'w0', 'w1', 'cross', 'hitm', 'dmgdir', 'center', 'vign', 'flash'].forEach(id => el[id] = $(id));
      el.cr = { t: el.cross.querySelector('.t'), b: el.cross.querySelector('.b'), l: el.cross.querySelector('.l'), r: el.cross.querySelector('.r') };
    },
    show(v) { el.hud.style.display = v ? 'block' : 'none'; },

    inputs(dt) {
      const I = S.Input;
      for (const k of keyEls) k.classList.toggle('on', !!I.down[k.dataset.a]);
      el.mL.classList.toggle('on', I.mouse.l); el.mR.classList.toggle('on', I.mouse.r);
      // smoothed mouse velocity (counts per frame-ish)
      mvx = S.damp(mvx, I.dx, 18, dt); mvy = S.damp(mvy, I.dy, 18, dt);
      const s = 1.2, mag = Math.hypot(mvx, mvy) * s, lim = 26, k = mag > lim ? lim / mag : 1;
      el.mDot.style.transform = `translate(${mvx * s * k}px, ${mvy * s * k}px)`;
      el.mVal.textContent = `${Math.round(mvx)}, ${Math.round(mvy)}`;
    },

    net(ping, region, fps) {
      el.ping.textContent = ping;
      const n = ping < 45 ? 4 : ping < 90 ? 3 : ping < 150 ? 2 : 1;
      const col = n >= 4 ? '#2ff5a0' : n === 3 ? '#c6f53a' : n === 2 ? '#ffb23a' : '#ff3b5c';
      el.bars.querySelectorAll('i').forEach((b, i) => b.style.background = i < n ? col : 'rgba(255,255,255,0.15)');
      el.ping.style.color = col;
      el.region.textContent = region;
      el.fps.textContent = fps + ' FPS';
    },

    scores(me, opp, win, oppName) {
      el.sMe.textContent = me; el.sOpp.textContent = opp;
      el.firstTo.textContent = 'FIRST TO ' + win;
      el.oppName.textContent = (oppName || 'BOT').toUpperCase();
    },

    player(f, dt) {
      const hp = Math.ceil(f.hp);
      el.hp.textContent = hp;
      const pct = S.clamp(f.hp / S.MAX_HP, 0, 1) * 100;
      el.hpFill.style.width = pct + '%';
      if (f.hp >= ghostHp) ghostHp = f.hp; else ghostHp = S.damp(ghostHp, f.hp, 3, dt);
      el.hpGhost.style.width = S.clamp(ghostHp / S.MAX_HP, 0, 1) * 100 + '%';
      el.bl.classList.toggle('low', f.hp < S.MAX_HP * 0.35);
      el.vign.style.opacity = f.dead ? 0.8 : S.clamp((1 - f.hp / S.MAX_HP) * 1.3 - 0.25, 0, 0.9);
      // abilities
      const P = S.PHYS;
      for (let i = 0; i < 2; i++) {
        const v = f.dashCharges > i ? 1 : f.dashCharges === i ? f.dashRegen / P.DASH_REGEN : 0;
        el['d' + i].style.width = v * 100 + '%';
      }
      el.slp.style.width = (f.sliding ? 0 : (1 - f.slideCD / 0.3)) * 100 + '%';
      // weapons
      for (let i = 0; i < 2; i++) {
        const w = S.WEAPONS[f.slots[i]], box = el['w' + i];
        box.classList.toggle('act', f.active === i);
        box.classList.toggle('empty', f.ammo[i] === 0);
        box.querySelector('.wn').textContent = w.name;
        box.querySelector('.am b').textContent = f.ammo[i];
        box.querySelector('.am small').textContent = ' / ' + w.mag;
        const rl = f.active === i && f.reloadT > 0 ? 1 - f.reloadT / w.reload : 0;
        box.querySelector('.rl i').style.width = rl * 100 + '%';
      }
    },

    crosshair(gapPx, ads, visible) {
      el.cross.style.display = visible ? 'block' : 'none';
      const g = Math.max(3, gapPx), len = ads > 0.5 ? 5 : 8;
      const { t, b, l, r } = el.cr;
      t.style.top = (-g - len) + 'px'; t.style.height = len + 'px';
      b.style.top = g + 'px'; b.style.height = len + 'px';
      l.style.left = (-g - len) + 'px'; l.style.width = len + 'px';
      r.style.left = g + 'px'; r.style.width = len + 'px';
    },

    hitmarker(head, kill) {
      el.hitm.className = kill ? 'kill' : head ? 'head' : '';
      hitT = kill ? 0.45 : 0.18;
    },
    damageFrom(angle) { // angle: radians, 0 = in front, clockwise positive
      const d = document.createElement('div');
      d.style.transform = `rotate(${angle}rad)`;
      el.dmgdir.appendChild(d); arcs.push({ d, t: 1 });
      flashT = 0.15;
    },
    feed(html) {
      const d = document.createElement('div'); d.innerHTML = html; el.feed.prepend(d);
      setTimeout(() => d.remove(), 4000);
      while (el.feed.children.length > 4) el.feed.lastChild.remove();
    },
    center(html, dur) { el.center.innerHTML = html; centerT = dur == null ? 9999 : dur; },

    tick(dt) {
      hitT -= dt; el.hitm.style.opacity = hitT > 0 ? 1 : 0;
      el.hitm.style.transform = `scale(${hitT > 0 ? 1 + hitT : 1})`;
      centerT -= dt; if (centerT <= 0 && el.center.innerHTML) el.center.innerHTML = '';
      flashT -= dt; el.flash.style.opacity = flashT > 0 ? flashT / 0.15 : 0;
      for (let i = arcs.length - 1; i >= 0; i--) {
        const a = arcs[i]; a.t -= dt / 1.2;
        if (a.t <= 0) { a.d.remove(); arcs.splice(i, 1); } else a.d.style.opacity = a.t;
      }
    },
    resetGhost() { ghostHp = S.MAX_HP; }
  };
})();
