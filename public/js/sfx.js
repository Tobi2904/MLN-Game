/* Âm thanh tổng hợp bằng Web Audio (không cần file mp3): hiệu ứng + nhạc nền cho máy chiếu */
(function (global) {
  'use strict';
  let ctx = null;
  let master = null;
  let noiseBuf = null;
  const store = {
    get(k) {
      try { return localStorage.getItem(k); } catch (e) { return null; }
    },
    set(k, v) {
      try { localStorage.setItem(k, v); } catch (e) { /* bỏ qua */ }
    },
  };

  const Sfx = {
    key: 'pa_sound',
    muted: false,
    volume: 0.8,
  };

  Sfx.init = function (key, volume) {
    Sfx.key = key || Sfx.key;
    if (volume) Sfx.volume = volume;
    Sfx.muted = store.get(Sfx.key) === '0';
    return Sfx;
  };

  // Phải gọi trong một thao tác chạm/bấm của người dùng (chính sách autoplay của trình duyệt)
  Sfx.unlock = function () {
    try {
      if (!ctx) {
        const AC = global.AudioContext || global.webkitAudioContext;
        if (!AC) return;
        ctx = new AC();
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -14;
        comp.ratio.value = 6;
        master = ctx.createGain();
        master.gain.value = Sfx.muted ? 0 : Sfx.volume;
        master.connect(comp);
        comp.connect(ctx.destination);
        noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
        const d = noiseBuf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      if (ctx.state === 'suspended') ctx.resume();
    } catch (e) { /* không có âm thanh cũng không sao */ }
  };

  Sfx.setMuted = function (m) {
    Sfx.muted = !!m;
    store.set(Sfx.key, m ? '0' : '1');
    if (master) master.gain.setTargetAtTime(m ? 0 : Sfx.volume, ctx.currentTime, 0.02);
  };
  Sfx.toggle = function () {
    Sfx.unlock();
    Sfx.setMuted(!Sfx.muted);
    return !Sfx.muted;
  };

  const ready = () => ctx && ctx.state === 'running' && !Sfx.muted;

  function tone(o) {
    const t = (o.at || 0) + ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(o.f, t);
    if (o.f1) osc.frequency.exponentialRampToValueAtTime(o.f1, t + (o.slide || o.dur));
    const vol = o.vol || 0.2;
    const atk = o.atk || 0.005;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    let node = osc;
    if (o.lp) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = o.lp;
      osc.connect(f);
      node = f;
    }
    node.connect(g);
    g.connect(o.out || master);
    osc.start(t);
    osc.stop(t + o.dur + 0.05);
  }

  function noise(o) {
    const t = (o.at || 0) + ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = o.filter || 'bandpass';
    f.frequency.setValueAtTime(o.f || 1000, t);
    if (o.f1) f.frequency.exponentialRampToValueAtTime(o.f1, t + o.dur);
    f.Q.value = o.q || 1;
    const g = ctx.createGain();
    const vol = o.vol || 0.2;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + (o.atk || 0.004));
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    src.connect(f);
    f.connect(g);
    g.connect(o.out || master);
    src.start(t, Math.random() * 0.5);
    src.stop(t + o.dur + 0.05);
  }

  const kick = (at, vol = 0.55, out) => tone({ type: 'sine', f: 150, f1: 42, slide: 0.16, dur: 0.28, vol, at, out });
  const snare = (at, vol = 0.22, out) => {
    noise({ filter: 'highpass', f: 1800, dur: 0.16, vol, at, out });
    tone({ type: 'triangle', f: 220, f1: 160, dur: 0.1, vol: vol * 0.6, at, out });
  };
  const hat = (at, vol = 0.06, out) => noise({ filter: 'highpass', f: 7000, dur: 0.045, vol, at, out });

  const SOUNDS = {
    tap() {
      tone({ type: 'triangle', f: 660, f1: 880, dur: 0.07, vol: 0.12 });
    },
    join() {
      tone({ type: 'triangle', f: 523, dur: 0.12, vol: 0.18 });
      tone({ type: 'triangle', f: 784, dur: 0.18, vol: 0.18, at: 0.08 });
    },
    swing() {
      noise({ filter: 'bandpass', f: 500, f1: 2600, q: 1.4, dur: 0.17, vol: 0.32 });
    },
    pickup() {
      tone({ type: 'sine', f: 988, dur: 0.12, vol: 0.2 });
      tone({ type: 'sine', f: 1480, dur: 0.2, vol: 0.18, at: 0.06 });
    },
    correct() {
      [784, 988, 1175, 1568].forEach((f, i) => tone({ type: 'triangle', f, dur: 0.2, vol: 0.17, at: i * 0.065 }));
      tone({ type: 'sine', f: 3136, dur: 0.3, vol: 0.05, at: 0.26 });
    },
    wrong() {
      tone({ type: 'square', f: 233, dur: 0.16, vol: 0.07, lp: 1200 });
      tone({ type: 'square', f: 175, f1: 150, dur: 0.32, vol: 0.08, lp: 1000, at: 0.15 });
    },
    tick() {
      tone({ type: 'square', f: 1400, dur: 0.035, vol: 0.05, lp: 3000 });
    },
    kill() {
      kick(0, 0.6);
      noise({ filter: 'lowpass', f: 900, dur: 0.12, vol: 0.35 });
      tone({ type: 'square', f: 1319, dur: 0.08, vol: 0.06, at: 0.08, lp: 4000 });
      tone({ type: 'square', f: 1976, dur: 0.22, vol: 0.06, at: 0.15, lp: 4000 });
    },
    hit() {
      noise({ filter: 'lowpass', f: 1200, dur: 0.1, vol: 0.18 });
      tone({ type: 'sine', f: 220, f1: 90, dur: 0.14, vol: 0.2 });
    },
    die() {
      tone({ type: 'sawtooth', f: 392, f1: 70, slide: 0.6, dur: 0.7, vol: 0.13, lp: 1400 });
      kick(0, 0.5);
      noise({ filter: 'lowpass', f: 600, dur: 0.35, vol: 0.2 });
    },
    respawn() {
      tone({ type: 'sine', f: 400, f1: 1200, dur: 0.32, vol: 0.16 });
      tone({ type: 'triangle', f: 1568, dur: 0.25, vol: 0.08, at: 0.22 });
    },
    levelup() {
      [523, 659, 784, 1047, 1319].forEach((f, i) => tone({ type: 'triangle', f, dur: 0.22, vol: 0.15, at: i * 0.06 }));
      [1047, 1319, 1568].forEach((f) => tone({ type: 'sine', f, dur: 0.6, vol: 0.06, at: 0.32 }));
    },
    zone() {
      for (let i = 0; i < 2; i++) {
        tone({ type: 'square', f: 698, dur: 0.14, vol: 0.06, lp: 2500, at: i * 0.32 });
        tone({ type: 'square', f: 523, dur: 0.14, vol: 0.06, lp: 2500, at: i * 0.32 + 0.16 });
      }
    },
    start() {
      [0, 0.45, 0.9].forEach((at) => tone({ type: 'square', f: 659, dur: 0.12, vol: 0.07, lp: 3000, at }));
      tone({ type: 'square', f: 1319, dur: 0.45, vol: 0.08, lp: 3500, at: 1.35 });
      kick(1.35, 0.5);
    },
    podium() {
      kick(0, 0.6);
      snare(0.02, 0.18);
    },
    victory() {
      // Trống dồn -> chũm choẹ -> kèn chiến thắng
      for (let i = 0; i < 14; i++) snare(i * (0.075 - i * 0.002), 0.06 + i * 0.012);
      const t = 0.92;
      kick(t, 0.7);
      noise({ filter: 'highpass', f: 4000, dur: 1.6, vol: 0.22, at: t });
      const brass = (f, at, dur, vol = 0.09) => {
        tone({ type: 'sawtooth', f, dur, vol, lp: 2200, atk: 0.02, at });
        tone({ type: 'square', f: f / 2, dur, vol: vol * 0.5, lp: 900, atk: 0.02, at });
      };
      brass(523, t, 0.16);
      brass(659, t + 0.16, 0.16);
      brass(784, t + 0.32, 0.16);
      brass(1047, t + 0.5, 0.3);
      brass(784, t + 0.82, 0.14);
      [523, 659, 784, 1047].forEach((f) => brass(f, t + 0.98, 1.5, 0.07));
      kick(t + 0.98, 0.6);
    },
  };

  Sfx.play = function (name) {
    if (!ready() || !SOUNDS[name]) return;
    try { SOUNDS[name](); } catch (e) { /* bỏ qua */ }
  };

  // ===== Nhạc nền (chỉ dùng trên máy chiếu) =====
  const BASS = [65.4, 0, 0, 65.4, 0, 0, 77.8, 0, 87.3, 0, 0, 77.8, 0, 0, 65.4, 0,
    58.3, 0, 0, 58.3, 0, 0, 65.4, 0, 77.8, 0, 0, 87.3, 0, 98, 0, 0];
  const Music = { on: false, playing: false, step: 0, next: 0, timer: null, bpm: 108, intensity: 0, bus: null, key: 'pa_music' };
  Music.init = function (key) {
    Music.key = key || Music.key;
    Music.on = store.get(Music.key) !== '0';
    return Music;
  };
  function schedule() {
    if (!ctx) return;
    const bus = Music.bus;
    while (Music.next < ctx.currentTime + 0.2) {
      const i = Music.step;
      const at = Music.next - ctx.currentTime;
      if (at >= 0) {
        if (i % 8 === 0 || i === 22) kick(at, 0.5, bus);
        if (i % 8 === 4) snare(at, 0.13, bus);
        if (i % 2 === 0) hat(at, 0.045, bus);
        else if (Music.intensity > 0) hat(at, 0.03, bus);
        const b = BASS[i];
        if (b) tone({ type: 'triangle', f: b * (Music.intensity > 1 ? 2 : 1), dur: 0.2, vol: 0.22, lp: 600, at, out: bus });
        if (Music.intensity > 0 && i % 4 === 2) tone({ type: 'square', f: b ? b * 4 : 392, dur: 0.06, vol: 0.025, lp: 2400, at, out: bus });
      }
      Music.next += 60 / Music.bpm / 4;
      Music.step = (Music.step + 1) % 32;
    }
  }
  Music.start = function () {
    if (!ctx || Music.playing || !Music.on) return;
    Music.bus = ctx.createGain();
    Music.bus.gain.value = 0.5;
    Music.bus.connect(master);
    Music.playing = true;
    Music.step = 0;
    Music.next = ctx.currentTime + 0.1;
    Music.timer = setInterval(schedule, 50);
  };
  Music.stop = function () {
    if (!Music.playing) return;
    Music.playing = false;
    clearInterval(Music.timer);
    const bus = Music.bus;
    if (bus) {
      bus.gain.setTargetAtTime(0, ctx.currentTime, 0.15);
      setTimeout(() => bus.disconnect(), 800);
    }
  };
  // 0: bình thường, 1: bo đang thu hẹp, 2: vòng bo cuối
  Music.setIntensity = function (n) {
    Music.intensity = n;
    Music.bpm = [108, 120, 132][n] || 108;
  };
  Music.toggle = function () {
    Sfx.unlock();
    Music.on = !Music.on;
    store.set(Music.key, Music.on ? '1' : '0');
    if (!Music.on) Music.stop();
    return Music.on;
  };

  Sfx.music = Music;
  global.Sfx = Sfx;
})(window);
