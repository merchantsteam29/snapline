// Arena geometry, AABB collision world and ray casting.
(function () {
  const S = window.S;
  const HX = 30, HZ = 22;

  // [cx, cz, w(x), d(z), top, bottom, kind]  — each is mirrored through the centre (fair spawns)
  const HALF = [
    [0, 4, 3, 2, 0.6, 0, 'step'],
    [-14, 0, 2, 10, 2.6, 0, 'wall'],
    [-7, -10, 2, 2, 4, 0, 'wall'],
    [8, -8, 2.5, 2.5, 1.1, 0, 'low'],
    [-10, 15, 6, 1, 1.4, 0, 'low'],
    [6, 16, 1, 4, 2.2, 0, 'wall'],
    [-22, -14, 4, 4, 3, 0, 'wall'],
    [22, -6, 3, 6, 1.3, 0, 'low'],
    [-3, -13, 4, 1, 1.0, 0, 'low'],
    [-3, 7.5, 2, 2, 1.6, 0, 'low'],
    // slide gate: two posts and a floating slab you can only slide under
    [-23.2, 0, 0.6, 3, 1.1, 0, 'gate'],
    [-16.8, 0, 0.6, 3, 1.1, 0, 'gate'],
    [-20, 0, 7, 3, 2.4, 1.1, 'gate']
  ];
  const SINGLE = [
    [0, 0, 10, 6, 1.2, 0, 'plat']
  ];
  // spawn points: side 0 (+z, blue) and side 1 (-z, red)
  const SPAWNS = [
    [[0, 19], [-18, 18], [18, 17.5]],
    [[0, -19], [18, -18], [-18, -17.5]]
  ];

  const boxes = [];
  function addBox(minx, miny, minz, maxx, maxy, maxz, kind, visible) {
    const b = { min: new THREE.Vector3(minx, miny, minz), max: new THREE.Vector3(maxx, maxy, maxz), kind, visible: visible !== false };
    boxes.push(b); return b;
  }
  function fromDef(d, mirror) {
    let [cx, cz, w, dz, top, bot, kind] = d;
    if (mirror) { cx = -cx; cz = -cz; }
    addBox(cx - w / 2, bot, cz - dz / 2, cx + w / 2, top, cz + dz / 2, kind);
  }
  SINGLE.forEach(d => fromDef(d, false));
  HALF.forEach(d => { fromDef(d, false); fromDef(d, true); });
  // floor + outer walls
  addBox(-HX - 1, -1, -HZ - 1, HX + 1, 0, HZ + 1, 'floor', false);
  addBox(-HX - 1, 0, -HZ - 1, -HX, 7, HZ + 1, 'outer');
  addBox(HX, 0, -HZ - 1, HX + 1, 7, HZ + 1, 'outer');
  addBox(-HX, 0, -HZ - 1, HX, 7, -HZ, 'outer');
  addBox(-HX, 0, HZ, HX, 7, HZ + 1, 'outer');

  const EDGE = { wall: 0x27e1ff, low: 0x27e1ff, step: 0xff2bd6, plat: 0xff2bd6, gate: 0xffd23a, outer: 0x3a4cff };

  function gridTexture() {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = '#0a0d17'; g.fillRect(0, 0, 256, 256);
    g.strokeStyle = 'rgba(60,110,255,0.22)'; g.lineWidth = 2;
    for (let i = 0; i <= 256; i += 64) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 256); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(256, i); g.stroke(); }
    g.strokeStyle = 'rgba(60,110,255,0.08)'; g.lineWidth = 1;
    for (let i = 32; i < 256; i += 64) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 256); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(256, i); g.stroke(); }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(HX * 2 / 4, HZ * 2 / 4);
    t.anisotropy = 8;
    return t;
  }

  function build(scene) {
    scene.background = new THREE.Color(0x05060d);
    scene.fog = new THREE.Fog(0x05060d, 35, 110);
    scene.add(new THREE.HemisphereLight(0x8a9cff, 0x10101c, 0.75));
    const sun = new THREE.DirectionalLight(0xc8d4ff, 0.55); sun.position.set(12, 30, 8); scene.add(sun);
    const pb = new THREE.PointLight(0x2a8bff, 1.4, 30); pb.position.set(0, 5, 18); scene.add(pb);
    const pr = new THREE.PointLight(0xff2a4a, 1.4, 30); pr.position.set(0, 5, -18); scene.add(pr);

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(HX * 2, HZ * 2),
      new THREE.MeshStandardMaterial({ map: gridTexture(), roughness: 0.55, metalness: 0.2 }));
    floor.rotation.x = -Math.PI / 2; scene.add(floor);

    // spawn pads
    [[0x2a8bff, 1], [0xff2a4a, -1]].forEach(([col, s]) => {
      const pad = new THREE.Mesh(new THREE.PlaneGeometry(HX * 2 - 2, 5),
        new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.07, depthWrite: false }));
      pad.rotation.x = -Math.PI / 2; pad.position.set(0, 0.01, s * (HZ - 3)); scene.add(pad);
      const line = new THREE.Mesh(new THREE.PlaneGeometry(HX * 2 - 2, 0.12), new THREE.MeshBasicMaterial({ color: col }));
      line.rotation.x = -Math.PI / 2; line.position.set(0, 0.02, s * (HZ - 5.5)); scene.add(line);
    });

    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x141a2b, roughness: 0.7, metalness: 0.3 });
    const outerMat = new THREE.MeshStandardMaterial({ color: 0x0c0f1c, roughness: 0.9 });
    const unit = new THREE.BoxGeometry(1, 1, 1);
    const unitEdges = new THREE.EdgesGeometry(unit);
    const edgeMats = {};
    for (const b of boxes) {
      if (!b.visible) continue;
      const sx = b.max.x - b.min.x, sy = b.max.y - b.min.y, sz = b.max.z - b.min.z;
      const m = new THREE.Mesh(unit, b.kind === 'outer' ? outerMat : bodyMat);
      m.scale.set(sx, sy, sz);
      m.position.set((b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2);
      scene.add(m);
      const col = EDGE[b.kind] || 0x27e1ff;
      const em = edgeMats[col] || (edgeMats[col] = new THREE.LineBasicMaterial({ color: col }));
      const e = new THREE.LineSegments(unitEdges, em);
      e.scale.copy(m.scale); e.position.copy(m.position); scene.add(e);
      // glowing top strip on cover pieces
      if (b.kind !== 'outer') {
        const strip = new THREE.Mesh(new THREE.PlaneGeometry(sx * 0.98, sz * 0.98),
          new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.06, depthWrite: false }));
        strip.rotation.x = -Math.PI / 2; strip.position.set(m.position.x, b.max.y + 0.005, m.position.z); scene.add(strip);
      }
    }
    // neon trim along the bottom of the outer wall
    const trimMat = new THREE.MeshBasicMaterial({ color: 0x3a4cff });
    [[0, -HZ + 0.02, HX * 2, 0], [0, HZ - 0.02, HX * 2, 0], [-HX + 0.02, 0, HZ * 2, 1], [HX - 0.02, 0, HZ * 2, 1]].forEach(([x, z, len, rot]) => {
      for (const y of [0.25, 5.5]) {
        const t = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.08), trimMat);
        t.position.set(x, y, z);
        if (rot) t.rotation.y = x < 0 ? Math.PI / 2 : -Math.PI / 2; else t.rotation.y = z < 0 ? 0 : Math.PI;
        scene.add(t);
      }
    });
  }

  // ---------- queries ----------
  const EPS = 1e-4;
  function overlapsAny(x, y, z, r, h, ignoreFloor) {
    for (const b of boxes) {
      if (ignoreFloor && b.kind === 'floor') continue;
      if (x + r > b.min.x + EPS && x - r < b.max.x - EPS &&
          z + r > b.min.z + EPS && z - r < b.max.z - EPS &&
          y + h > b.min.y + EPS && y < b.max.y - EPS) return b;
    }
    return null;
  }

  // slab ray cast: returns { t, normal } for the nearest box hit, or null
  const _n = new THREE.Vector3();
  function raycast(o, d, maxT) {
    let best = maxT, bestN = null;
    for (const b of boxes) {
      let tmin = 0, tmax = best, axisN = -1, sgn = 0;
      let ok = true;
      for (let a = 0; a < 3; a++) {
        const oa = a === 0 ? o.x : a === 1 ? o.y : o.z;
        const da = a === 0 ? d.x : a === 1 ? d.y : d.z;
        const mn = a === 0 ? b.min.x : a === 1 ? b.min.y : b.min.z;
        const mx = a === 0 ? b.max.x : a === 1 ? b.max.y : b.max.z;
        if (Math.abs(da) < 1e-9) { if (oa < mn || oa > mx) { ok = false; break; } continue; }
        let t1 = (mn - oa) / da, t2 = (mx - oa) / da, s = -1;
        if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; s = 1; }
        if (t1 > tmin) { tmin = t1; axisN = a; sgn = s; }
        if (t2 < tmax) tmax = t2;
        if (tmin > tmax) { ok = false; break; }
      }
      if (ok && axisN >= 0 && tmin < best) {
        best = tmin;
        bestN = [axisN, sgn];
      }
    }
    if (!bestN) return null;
    _n.set(0, 0, 0); _n.setComponent(bestN[0], bestN[1]);
    return { t: best, normal: _n.clone() };
  }
  const _d = new THREE.Vector3();
  function lineOfSight(a, b) {
    _d.subVectors(b, a); const len = _d.length(); _d.divideScalar(len);
    return !raycast(a, _d, len - 0.05);
  }

  S.Arena = { HX, HZ, boxes, SPAWNS, build, overlapsAny, raycast, lineOfSight };
})();
