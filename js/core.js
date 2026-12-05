// Shared namespace, math helpers, settings and raw input.
window.S = window.S || {};
(function () {
  const S = window.S;

  // ---------- math ----------
  S.clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  S.lerp = (a, b, t) => a + (b - a) * t;
  S.rand = (a, b) => a + Math.random() * (b - a);
  S.damp = (a, b, k, dt) => S.lerp(a, b, 1 - Math.exp(-k * dt));
  S.angleDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };
  // direction the camera looks for a yaw/pitch (three.js: yaw 0 looks down -Z)
  S.dirFromYawPitch = (yaw, pitch, out) => {
    out = out || new THREE.Vector3();
    const c = Math.cos(pitch);
    return out.set(-Math.sin(yaw) * c, Math.sin(pitch), -Math.cos(yaw) * c);
  };
  // cone spread around a direction
  const _t1 = new THREE.Vector3(), _t2 = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
  S.spreadDir = (dir, spread, out) => {
    out = out || new THREE.Vector3();
    if (spread <= 0) return out.copy(dir);
    _t1.crossVectors(dir, Math.abs(dir.y) > 0.95 ? _t2.set(1, 0, 0) : _up).normalize();
    _t2.crossVectors(dir, _t1).normalize();
    const r = Math.sqrt(Math.random()) * spread, a = Math.random() * Math.PI * 2;
    return out.copy(dir).addScaledVector(_t1, Math.cos(a) * r).addScaledVector(_t2, Math.sin(a) * r).normalize();
  };

  // ---------- settings ----------
  const DEFAULTS = {
    camera: 'fps', // 'fps' | 'tps'
    sens: 2.0, adsSens: 0.8, fov: 100, volume: 0.7,
    difficulty: 'normal', region: 'auto', fullscreen: true,
    name: 'Player', server: '',
    loadout: ['ar', 'shotgun']
  };
  S.settings = Object.assign({}, DEFAULTS);
  try { Object.assign(S.settings, JSON.parse(localStorage.getItem('snapline.settings') || '{}')); } catch (e) {}
  S.saveSettings = () => { try { localStorage.setItem('snapline.settings', JSON.stringify(S.settings)); } catch (e) {} };

  // ---------- regions (practice mode ping is simulated) ----------
  S.REGIONS = ['NA-East', 'NA-Central', 'NA-West', 'EU-West', 'EU-Central', 'Asia-East', 'Oceania', 'South America'];
  S.guessRegion = () => {
    const tz = (Intl.DateTimeFormat().resolvedOptions().timeZone || '');
    if (/Los_Angeles|Vancouver|Phoenix|Denver|Boise|Tijuana/.test(tz)) return 'NA-West';
    if (/Chicago|Winnipeg|Mexico_City|Regina|Monterrey/.test(tz)) return 'NA-Central';
    if (/^America\/(Sao_Paulo|Argentina|Santiago|Lima|Bogota|Caracas|Montevideo)/.test(tz)) return 'South America';
    if (/^America\//.test(tz)) return 'NA-East';
    if (/London|Dublin|Lisbon|Madrid|Paris/.test(tz)) return 'EU-West';
    if (/^Europe\//.test(tz) || /^Africa\//.test(tz)) return 'EU-Central';
    if (/^Australia\/|Auckland/.test(tz)) return 'Oceania';
    if (/^Asia\//.test(tz)) return 'Asia-East';
    return 'NA-East';
  };

  // ---------- input ----------
  const Input = S.Input = {
    down: {}, pressed: {}, mouse: { l: false, r: false, lp: false, rp: false },
    dx: 0, dy: 0, locked: false
  };
  const ACTION = {
    KeyW: 'w', KeyA: 'a', KeyS: 's', KeyD: 'd', Space: 'jump',
    ControlLeft: 'slide', ControlRight: 'slide', KeyC: 'slide',
    KeyQ: 'dash', KeyE: 'swap', KeyR: 'reload', KeyM: 'loadout'
  };
  Input.action = code => ACTION[code];
  addEventListener('keydown', e => {
    const a = ACTION[e.code];
    if (Input.locked) {
      // swallow browser shortcuts (Ctrl+D, Ctrl+S, ...) while playing
      if (!/^F\d+$/.test(e.code)) e.preventDefault();
    }
    if (!a) return;
    if (!Input.down[a] && !e.repeat) Input.pressed[a] = true;
    Input.down[a] = true;
  }, { capture: true });
  addEventListener('keyup', e => { const a = ACTION[e.code]; if (a) Input.down[a] = false; });
  addEventListener('blur', () => { Input.down = {}; Input.mouse.l = Input.mouse.r = false; });
  addEventListener('mousedown', e => {
    if (!Input.locked) return;
    if (e.button === 0) { Input.mouse.l = true; Input.mouse.lp = true; }
    if (e.button === 2) { Input.mouse.r = true; Input.mouse.rp = true; }
  });
  addEventListener('mouseup', e => {
    if (e.button === 0) Input.mouse.l = false;
    if (e.button === 2) Input.mouse.r = false;
  });
  addEventListener('contextmenu', e => e.preventDefault());
  addEventListener('mousemove', e => {
    if (!Input.locked) return;
    Input.dx += e.movementX || 0; Input.dy += e.movementY || 0;
  });
  Input.endFrame = () => { Input.pressed = {}; Input.mouse.lp = Input.mouse.rp = false; Input.dx = Input.dy = 0; };
  Input.clear = () => { Input.down = {}; Input.mouse.l = Input.mouse.r = false; Input.endFrame(); };
})();
