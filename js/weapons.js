// Weapon stats and low-poly gun models.
(function () {
  const S = window.S;

  // spread values are radians; falloff = [startMeters, endMeters, minMultiplier]
  S.WEAPONS = {
    ar: {
      id: 'ar', name: 'VECTOR AR', short: 'AR', auto: true, interval: 0.1, mag: 30, reload: 1.7,
      dmg: 22, head: 1.6, pellets: 1, hip: 0.032, ads: 0.004, bloom: 0.008, maxBloom: 0.03,
      recoil: 0.011, zoom: 1.45, moveMul: 1.0, falloff: [28, 55, 0.7],
      desc: 'Automatic rifle. Accurate at mid range, strong when aimed.'
    },
    smg: {
      id: 'smg', name: 'HORNET SMG', short: 'SMG', auto: true, interval: 0.062, mag: 36, reload: 1.4,
      dmg: 15, head: 1.45, pellets: 1, hip: 0.04, ads: 0.014, bloom: 0.006, maxBloom: 0.035,
      recoil: 0.008, zoom: 1.2, moveMul: 1.08, falloff: [12, 30, 0.55],
      desc: 'Very high fire rate and faster movement. Falls off at range.'
    },
    shotgun: {
      id: 'shotgun', name: 'BREAKER 12', short: 'SG', auto: false, interval: 0.78, mag: 6, reload: 2.1,
      dmg: 12, head: 1.5, pellets: 10, hip: 0.085, ads: 0.06, bloom: 0, maxBloom: 0,
      recoil: 0.05, zoom: 1.12, moveMul: 1.02, falloff: [6, 20, 0.25],
      desc: 'Ten pellets per shot. Fatal up close, useless at range.'
    }
  };
  S.WEAPON_ORDER = ['ar', 'smg', 'shotgun'];
  S.MAX_HP = 150;

  S.damageAt = (w, dist, head) => {
    const [a, b, m] = w.falloff;
    const f = dist <= a ? 1 : dist >= b ? m : S.lerp(1, m, (dist - a) / (b - a));
    return w.dmg * f * (head ? w.head : 1);
  };

  // gun model; returns group with .muzzle (Object3D at barrel tip). Gun points down -Z.
  S.makeGun = function (id, accent) {
    const g = new THREE.Group();
    const dark = new THREE.MeshStandardMaterial({ color: 0x1b2030, roughness: 0.5, metalness: 0.6 });
    const mid = new THREE.MeshStandardMaterial({ color: 0x2c3448, roughness: 0.6, metalness: 0.4 });
    const glow = new THREE.MeshBasicMaterial({ color: accent });
    const box = (w, h, d, x, y, z, m) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); g.add(b); return b; };
    let len;
    if (id === 'ar') {
      box(0.07, 0.09, 0.5, 0, 0, -0.05, dark);
      box(0.04, 0.04, 0.32, 0, 0.01, -0.45, mid);
      box(0.05, 0.12, 0.06, 0, -0.1, 0.02, mid);          // grip
      box(0.05, 0.14, 0.08, 0, -0.1, -0.16, dark);        // mag
      box(0.06, 0.08, 0.16, 0, -0.01, 0.27, mid);         // stock
      box(0.03, 0.035, 0.12, 0, 0.07, -0.08, mid);        // sight
      box(0.072, 0.012, 0.36, 0, 0.03, -0.05, glow);
      len = -0.62;
    } else if (id === 'smg') {
      box(0.075, 0.1, 0.34, 0, 0, -0.02, dark);
      box(0.045, 0.045, 0.14, 0, 0.01, -0.25, mid);
      box(0.05, 0.12, 0.06, 0, -0.1, 0.06, mid);
      box(0.045, 0.2, 0.06, 0, -0.14, -0.08, dark);
      box(0.077, 0.012, 0.22, 0, 0.035, -0.02, glow);
      len = -0.33;
    } else {
      box(0.09, 0.1, 0.45, 0, 0, 0, dark);
      box(0.06, 0.06, 0.4, 0, 0.02, -0.38, mid);
      box(0.07, 0.05, 0.22, 0, -0.06, -0.3, dark);        // pump
      box(0.055, 0.13, 0.06, 0, -0.11, 0.1, mid);
      box(0.07, 0.09, 0.18, 0, -0.02, 0.3, mid);
      box(0.092, 0.014, 0.3, 0, 0.045, 0, glow);
      len = -0.6;
    }
    const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.015, len); g.add(muzzle);
    g.userData.muzzle = muzzle;
    return g;
  };
})();
