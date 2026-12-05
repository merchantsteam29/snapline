// Synthesized sound effects (WebAudio, no asset files).
(function () {
  const S = window.S;
  let ctx = null, master = null, noiseBuf = null;

  function init() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = S.settings.volume;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp); comp.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }

  // routes a node chain into master with volume + stereo pan
  function out(vol, pan) {
    const g = ctx.createGain(); g.gain.value = vol;
    if (ctx.createStereoPanner && pan) {
      const p = ctx.createStereoPanner(); p.pan.value = S.clamp(pan, -1, 1);
      g.connect(p); p.connect(master);
    } else g.connect(master);
    return g;
  }
  function noise(t, dur, dest, f0, f1, type, q, a0) {
    const src = ctx.createBufferSource(); src.buffer = noiseBuf;
    src.playbackRate.value = 0.7 + Math.random() * 0.6;
    const f = ctx.createBiquadFilter(); f.type = type || 'lowpass'; f.Q.value = q || 0.7;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(a0 == null ? 1 : a0, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g); g.connect(dest);
    src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.02);
  }
  function tone(t, dur, dest, f0, f1, type, a0) {
    const o = ctx.createOscillator(); o.type = type || 'sine';
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(a0 == null ? 1 : a0, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.02);
  }

  const SHOT = {
    ar: { n0: 5200, n1: 300, nd: 0.16, t0: 160, t1: 50, td: 0.12, v: 0.55 },
    smg: { n0: 6500, n1: 500, nd: 0.10, t0: 220, t1: 70, td: 0.07, v: 0.42 },
    shotgun: { n0: 3200, n1: 120, nd: 0.38, t0: 110, t1: 35, td: 0.25, v: 0.85 }
  };

  S.Audio = {
    init,
    setVolume(v) { if (master) master.gain.value = v; },
    // dist: 0 for own shots; pan -1..1
    shot(w, dist, pan) {
      if (!ctx) return;
      const p = SHOT[w] || SHOT.ar, t = ctx.currentTime;
      const far = S.clamp((dist || 0) / 45, 0, 1);
      const dest = out(p.v * (1 - far * 0.65), pan);
      noise(t, p.nd * (1 + far * 0.6), dest, p.n0 * (1 - far * 0.8), p.n1, 'lowpass', 0.9);
      tone(t, p.td, dest, p.t0, p.t1, 'triangle', 0.9);
      if (w === 'shotgun' && !dist) setTimeout(() => this.pump(), 330);
    },
    pump() {
      if (!ctx) return; const t = ctx.currentTime, d = out(0.25);
      noise(t, 0.05, d, 2500, 1200, 'bandpass', 3); noise(t + 0.12, 0.06, d, 1800, 900, 'bandpass', 3);
    },
    hit(head) {
      if (!ctx) return; const t = ctx.currentTime, d = out(head ? 0.35 : 0.22);
      tone(t, 0.06, d, head ? 2400 : 1500, head ? 2200 : 1300, 'square', 0.5);
      if (head) tone(t + 0.03, 0.18, d, 3300, 3100, 'sine', 0.6);
    },
    kill() {
      if (!ctx) return; const t = ctx.currentTime, d = out(0.35);
      tone(t, 0.12, d, 880, 870, 'square', 0.4); tone(t + 0.09, 0.3, d, 1320, 1300, 'square', 0.4);
    },
    death() {
      if (!ctx) return; const t = ctx.currentTime, d = out(0.5);
      tone(t, 0.7, d, 300, 40, 'sawtooth', 0.6); noise(t, 0.5, d, 800, 60);
    },
    hurt() {
      if (!ctx) return; const t = ctx.currentTime, d = out(0.4);
      tone(t, 0.12, d, 160, 70, 'sine', 1); noise(t, 0.08, d, 1200, 200);
    },
    dash() {
      if (!ctx) return; const t = ctx.currentTime, d = out(0.35);
      noise(t, 0.22, d, 600, 4200, 'bandpass', 1.5); tone(t, 0.18, d, 220, 660, 'sine', 0.25);
    },
    slide() {
      if (!ctx) return; const t = ctx.currentTime, d = out(0.22);
      noise(t, 0.55, d, 1800, 400, 'bandpass', 0.8, 0.8);
    },
    jump() { if (!ctx) return; const t = ctx.currentTime; noise(t, 0.08, out(0.12), 900, 300); },
    land() { if (!ctx) return; const t = ctx.currentTime; noise(t, 0.1, out(0.18), 500, 80); },
    step(v) { if (!ctx) return; const t = ctx.currentTime; noise(t, 0.05, out(0.05 * (v || 1)), 700, 200); },
    swap() {
      if (!ctx) return; const t = ctx.currentTime, d = out(0.2);
      noise(t, 0.04, d, 3000, 1500, 'bandpass', 4); noise(t + 0.08, 0.05, d, 2200, 1200, 'bandpass', 4);
    },
    reload() {
      if (!ctx) return; const t = ctx.currentTime, d = out(0.22);
      noise(t, 0.05, d, 2600, 1300, 'bandpass', 5); noise(t + 0.25, 0.06, d, 1900, 900, 'bandpass', 5);
    },
    empty() { if (!ctx) return; const t = ctx.currentTime; tone(t, 0.03, out(0.15), 1800, 1700, 'square'); },
    beep(hi) {
      if (!ctx) return; const t = ctx.currentTime;
      tone(t, hi ? 0.35 : 0.15, out(0.25), hi ? 1320 : 660, hi ? 1320 : 660, 'square', 0.5);
    },
    ui() { if (!ctx) return; const t = ctx.currentTime; tone(t, 0.05, out(0.12), 1200, 1500, 'sine'); }
  };
})();
