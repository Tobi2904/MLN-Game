#!/usr/bin/env node
/*
 * Giả lập nhiều người chơi để test tải.
 *   node scripts/bots.js [URL] [SỐ_BOT] [--start=MÃ_HOST] [--minutes=5]
 * Ví dụ:
 *   node scripts/bots.js http://localhost:3000 40
 *   node scripts/bots.js http://1.2.3.4:3000 45 --start=triethoc --minutes=3
 */
'use strict';
const { io } = require('socket.io-client');

const opts = { url: 'http://localhost:3000', n: 30, start: null, minutes: 5 };
for (const a of process.argv.slice(2)) {
  if (/^https?:\/\//.test(a)) opts.url = a.replace(/\/+$/, '');
  else if (/^\d+$/.test(a)) opts.n = +a;
  else if (a.startsWith('--start=')) opts.start = a.slice(8);
  else if (a.startsWith('--minutes=')) opts.minutes = +a.slice(10);
}

const NAMES = [
  'Socrates', 'Plato', 'Aristotle', 'Heraclitus', 'Democritus', 'Kant', 'Hegel', 'Feuerbach',
  'Descartes', 'Spinoza', 'Locke', 'Hume', 'Bacon', 'Thales', 'Epicurus', 'Diderot', 'Rousseau',
  'Voltaire', 'Lão Tử', 'Khổng Tử', 'Mạnh Tử', 'Trang Tử', 'Pythagoras', 'Zeno', 'Hobbes',
  'Leibniz', 'Fichte', 'Berkeley', 'Parmenides', 'Anaxagoras',
];

const bots = [];
const stats = { snaps: 0, questions: 0, kills: 0, joined: 0, errors: 0, maxGap: 0 };

function createBot(i) {
  const token = `bot-${i}-${Math.random().toString(36).slice(2, 8)}`;
  const name = (NAMES[i % NAMES.length] + (i >= NAMES.length ? ' ' + Math.floor(i / NAMES.length) : '')).slice(0, 16);
  const s = io(opts.url, { transports: ['websocket'], forceNew: true });
  const b = { s, id: null, cfg: null, state: 'none', players: new Map(), orbs: new Map(), zone: null, wander: Math.random() * 6.28, answering: false, lastAtk: 0, lastSnap: 0 };

  s.on('connect', () => s.emit('join', { name, token }, (r) => {
    if (r && r.ok) stats.joined++;
    else stats.errors++;
  }));
  s.on('connect_error', () => stats.errors++);
  s.on('init', (d) => {
    b.cfg = d.cfg;
    b.id = d.you;
    b.state = d.state;
    b.zone = d.zone;
    b.orbs = new Map(d.orbs.map((o) => [o[0], o]));
  });
  s.on('s', (m) => {
    const now = Date.now();
    if (b.lastSnap) stats.maxGap = Math.max(stats.maxGap, now - b.lastSnap);
    b.lastSnap = now;
    stats.snaps++;
    b.zone = m.z;
    b.players = new Map(m.p.map((a) => [a[0], a]));
    if (m.oa) for (const o of m.oa) b.orbs.set(o[0], o);
    if (m.od) for (const id of m.od) b.orbs.delete(id);
  });
  s.on('q', (q) => {
    stats.questions++;
    b.answering = true;
    setTimeout(() => s.emit('ans', Math.floor(Math.random() * q.options.length)), 1500 + Math.random() * 4500);
  });
  s.on('qr', () => (b.answering = false));
  s.on('kill', (k) => {
    if (k.kid === b.id) stats.kills++;
  });
  s.on('ended', () => (b.state = 'ended'));

  setInterval(() => think(b), 100);
  bots.push(b);
}

function think(b) {
  if (b.state !== 'playing' || !b.cfg || !b.zone) return;
  const me = b.players.get(b.id);
  if (!me || b.answering) return;
  const [, x, y, , lv] = me;
  const P = b.cfg.player;
  const reach = P.baseRadius + (lv - 1) * P.radiusPerLevel + P.baseSword + (lv - 1) * P.swordPerLevel;
  const z = b.zone;
  let tx;
  let ty;

  let enemy = null;
  let ed = Infinity;
  for (const p of b.players.values()) {
    if (p[0] === b.id) continue;
    const d = Math.hypot(p[1] - x, p[2] - y);
    if (d < ed) {
      ed = d;
      enemy = p;
    }
  }

  if (Math.hypot(x - z[0], y - z[1]) > z[2] * 0.85) {
    tx = z[0];
    ty = z[1];
  } else if (enemy && ed < reach * 2.2) {
    tx = enemy[1];
    ty = enemy[2];
    if (ed < reach + 15 && Date.now() - b.lastAtk > 400) {
      b.lastAtk = Date.now();
      b.s.emit('a');
    }
  } else {
    let best = null;
    let bd = Infinity;
    for (const o of b.orbs.values()) {
      const d = Math.hypot(o[1] - x, o[2] - y);
      if (d < bd) {
        bd = d;
        best = o;
      }
    }
    if (best) {
      tx = best[1];
      ty = best[2];
    } else {
      b.wander += (Math.random() - 0.5) * 0.6;
      tx = x + Math.cos(b.wander) * 100;
      ty = y + Math.sin(b.wander) * 100;
    }
  }
  const dx = tx - x;
  const dy = ty - y;
  const d = Math.hypot(dx, dy) || 1;
  b.s.emit('i', [Math.round((dx / d) * 20) / 20, Math.round((dy / d) * 20) / 20]);
}

console.log(`Tạo ${opts.n} bot tới ${opts.url} …`);
for (let i = 0; i < opts.n; i++) setTimeout(() => createBot(i), i * 80);

if (opts.start) {
  setTimeout(() => {
    const h = io(opts.url, { auth: { role: 'host', key: opts.start }, transports: ['websocket'] });
    h.on('hostError', (m) => console.log('Host lỗi:', m));
    h.once('init', (d) => {
      if (d.state === 'lobby') {
        h.emit('host:start', { minutes: opts.minutes }, (r) => console.log('Bắt đầu trận:', r));
      } else console.log('Trận đã ở trạng thái', d.state);
    });
    h.on('stats', (st) => console.log(`[server] tick tb ${st.tickAvg}ms, max ${st.tickMax}ms, RAM ${st.mem}MB, kết nối ${st.connected}`));
    h.on('ended', (r) => {
      const w = r.ranking[0];
      console.log(`Trận kết thúc (${r.reason}). Vô địch: ${w ? w.name : '—'}`);
    });
  }, opts.n * 80 + 1500);
}

let last = Date.now();
setInterval(() => {
  const now = Date.now();
  const sec = (now - last) / 1000;
  last = now;
  const connected = bots.filter((b) => b.s.connected).length;
  const perBot = connected ? stats.snaps / connected / sec : 0;
  console.log(`[bots] kết nối ${connected}/${opts.n} | snapshot/bot/giây ${perBot.toFixed(1)} (mục tiêu 20) | khoảng trễ lớn nhất ${stats.maxGap}ms | câu hỏi ${stats.questions} | hạ gục ${stats.kills} | lỗi ${stats.errors}`);
  stats.snaps = 0;
  stats.maxGap = 0;
}, 5000);
