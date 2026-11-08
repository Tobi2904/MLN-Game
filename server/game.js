'use strict';
const C = require('./config');

const TAU = Math.PI * 2;
const P = C.PLAYER;
// Màu khăn quàng của từng người chơi
const COLORS = [
  '#ff5a5f', '#3156f5', '#ffc93c', '#2ed3a0', '#9b5de5', '#f15bb5', '#00bbf9', '#fb8500',
  '#80b918', '#ff006e', '#0f9d8f', '#a0522d', '#b5179e', '#d62828',
];
const SKIN_COUNT = 8; // số linh vật (public/js/sprites.js)
const pickSkin = (v) => (Number.isInteger(v) && v >= 0 && v < SKIN_COUNT ? v : (Math.random() * SKIN_COUNT) | 0);

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const r1 = (v) => Math.round(v * 10) / 10;
const nowSec = () => performance.now() / 1000;
const normAngle = (a) => {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
};

// XP cần để đạt mỗi cấp
const THRESHOLDS = [0, 0];
for (let L = 2; L <= P.maxLevel + 1; L++) THRESHOLDS[L] = THRESHOLDS[L - 1] + P.xpBase + P.xpStep * (L - 2);

const levelFromXp = (xp) => {
  let L = 1;
  while (L < P.maxLevel && xp >= THRESHOLDS[L + 1]) L++;
  return L;
};
const radiusOf = (L) => P.baseRadius + (L - 1) * P.radiusPerLevel;
const swordOf = (L) => P.baseSword + (L - 1) * P.swordPerLevel;
const speedOf = (L) => Math.max(P.minSpeed, P.baseSpeed - (L - 1) * P.speedPerLevel);
const zoneR = (r) => (r * C.MAP_SIZE) / C.ZONE.baseMap; // bán kính bo theo cỡ bản đồ hiện tại

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0;
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function sanitizeName(s) {
  s = String(s == null ? '' : s)
    .replace(/[\u0000-\u001f\u007f-\u009f<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  s = Array.from(s).slice(0, 16).join('');
  return s || 'Triết gia ' + ((Math.random() * 900 + 100) | 0);
}

// Hình quạt (nhát chém) có chạm hình tròn (người chơi) không
function sectorHit(px, py, reach, a0, a1, tx, ty, tr) {
  const dx = tx - px;
  const dy = ty - py;
  const d = Math.hypot(dx, dy);
  if (d - tr > reach) return false;
  if (d <= tr) return true;
  const ang = Math.atan2(dy, dx);
  const delta = Math.asin(Math.min(1, tr / d));
  const mid = (a0 + a1) / 2;
  const half = Math.abs(a1 - a0) / 2;
  return Math.abs(normAngle(ang - mid)) <= half + delta;
}

class Game {
  constructor(io) {
    this.io = io;
    this.players = new Map(); // id -> player
    this.byToken = new Map(); // token -> player (để kết nối lại)
    this.hosts = new Set();
    this.orbs = new Map();
    this.orbAdds = [];
    this.orbDels = [];
    this.questions = [];
    this.nextId = 1;
    this.nextOrbId = 1;
    this.state = 'lobby'; // lobby | playing | finale | ended
    this.victory = null;
    this.finaleUntil = 0;
    this.duration = C.DEFAULT_MINUTES * 60;
    this.respawnWindow = this.duration * C.RESPAWN_WINDOW_FRAC;
    this.startAt = 0;
    this.now = nowSec();
    this.elapsed = 0;
    this.kfs = [];
    this.zone = {};
    this.resetZone();
    this.results = null;
    this.rosterDirty = false;
    this.lastRosterAt = 0;
    this.tickCount = 0;
    this.perf = { sum: 0, max: 0, n: 0, avg: 0, peak: 0 };
  }

  setQuestions(list) {
    this.questions = list;
  }

  // ================= Người chơi =================
  createPlayer(token, name, socket, skin) {
    const id = this.nextId++;
    const p = {
      id,
      token,
      name,
      skin,
      color: COLORS[(id - 1) % COLORS.length],
      socket,
      connected: true,
      input: { x: 0, y: 0 },
      asked: new Set(),
      swingHits: new Set(),
    };
    this.resetPlayerStats(p);
    this.players.set(id, p);
    this.byToken.set(token, p);
    return p;
  }

  removePlayer(p) {
    this.players.delete(p.id);
    if (this.byToken.get(p.token) === p) this.byToken.delete(p.token);
    this.rosterDirty = true;
  }

  resetPlayerStats(p) {
    Object.assign(p, {
      inGame: false,
      alive: false,
      eliminated: false,
      x: 0,
      y: 0,
      facing: Math.random() * TAU - Math.PI,
      xp: 0,
      level: 1,
      kills: 0,
      correct: 0,
      wrong: 0,
      streak: 0,
      hp: P.maxHp,
      outside: false,
      swingStart: -1,
      swingProg: 0,
      lastSwing: -99,
      shieldUntil: 0,
      lockUntil: 0,
      answering: null,
      respawnAt: 0,
      deadAt: 0,
      deadInfo: null,
      place: 0,
      rank: 0,
    });
    p.input = { x: 0, y: 0 };
    p.asked.clear();
    p.swingHits.clear();
  }

  playerOf(socket) {
    const p = this.players.get(socket.data.playerId);
    return p && p.socket === socket ? p : null;
  }

  join(socket, data) {
    data = data || {};
    const token = typeof data.token === 'string' ? data.token.slice(0, 64) : '';
    let p = token ? this.byToken.get(token) : null;
    if (p) {
      // Kết nối lại (mất mạng, khoá màn hình, tải lại trang…)
      const old = p.socket;
      p.socket = socket;
      p.connected = true;
      if (old && old !== socket) {
        old.emit('replaced');
        old.disconnect(true);
      }
      if (this.state === 'lobby' && data.name) p.name = sanitizeName(data.name);
      if (this.state === 'lobby' && data.skin !== undefined) p.skin = pickSkin(data.skin);
    } else {
      if (this.players.size >= C.MAX_PLAYERS) return { ok: false, error: `Phòng đã đầy (${C.MAX_PLAYERS} người)` };
      const t = token || 't' + Math.random().toString(36).slice(2);
      p = this.createPlayer(t, sanitizeName(data.name), socket, pickSkin(data.skin));
      // Vào muộn nhưng vẫn trong thời gian được hồi sinh -> cho vào trận luôn
      if (this.state === 'playing' && this.elapsed < this.respawnWindow) this.spawn(p);
    }
    socket.data.playerId = p.id;
    socket.join('all');
    this.rosterDirty = true;
    this.sendInit(socket, p);
    return { ok: true, id: p.id };
  }

  leave(socket) {
    const p = this.players.get(socket.data.playerId);
    if (!p || p.socket !== socket) return;
    p.socket = null;
    p.connected = false;
    p.input = { x: 0, y: 0 };
    if (this.state === 'lobby' || !p.inGame) this.removePlayer(p);
    this.rosterDirty = true;
  }

  addHost(socket) {
    this.hosts.add(socket);
    socket.join('all');
    this.sendInit(socket, null);
  }

  removeHost(socket) {
    this.hosts.delete(socket);
  }

  emitTo(p, ev, data) {
    if (p.socket) p.socket.emit(ev, data);
  }

  // ================= Điều khiển =================
  input(p, d) {
    if (!Array.isArray(d)) return;
    const x = +d[0];
    const y = +d[1];
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    p.input.x = clamp(x, -1, 1);
    p.input.y = clamp(y, -1, 1);
  }

  attack(p) {
    if (this.state !== 'playing' || !p.alive || p.answering) return;
    const t = nowSec();
    if (t - p.lastSwing < C.SWING.cooldown * 0.85) return; // nới 15% để bù độ trễ mạng
    p.lastSwing = t;
    p.swingStart = this.now;
    p.swingProg = 0;
    p.swingHits.clear();
    if (p.shieldUntil > this.now) p.shieldUntil = this.now; // tấn công thì mất khiên
  }

  answer(p, choice) {
    if (!Number.isInteger(choice) || choice < 0 || choice > 3) return;
    this.resolveAnswer(p, choice);
  }

  // ================= Điều khiển của host =================
  start(minutes) {
    if (this.state !== 'lobby') return { ok: false, error: 'Trận đang diễn ra hoặc chưa reset' };
    const connected = [...this.players.values()].filter((p) => p.connected);
    if (!connected.length) return { ok: false, error: 'Chưa có người chơi nào' };
    const m = clamp(Number(minutes) || C.DEFAULT_MINUTES, 1, 30);
    this.duration = m * 60;
    this.respawnWindow = this.duration * C.RESPAWN_WINDOW_FRAC;
    this.state = 'playing';
    this.startAt = nowSec();
    this.now = this.startAt;
    this.elapsed = 0;
    this.results = null;
    this.victory = null;
    this.buildZone();
    this.updateZone();
    this.orbs.clear();
    this.orbAdds = [];
    this.orbDels = [];
    for (const p of this.players.values()) {
      this.resetPlayerStats(p);
      if (p.connected) this.spawn(p);
    }
    this.maintainOrbs(true);
    this.orbAdds = []; // đã gửi đầy đủ trong init
    this.broadcastInit();
    console.log(`[game] Bắt đầu trận ${m} phút với ${connected.length} người chơi`);
    return { ok: true };
  }

  reset() {
    this.state = 'lobby';
    this.results = null;
    this.victory = null;
    this.orbs.clear();
    this.orbAdds = [];
    this.orbDels = [];
    for (const p of [...this.players.values()]) {
      if (!p.connected) this.removePlayer(p);
      else this.resetPlayerStats(p);
    }
    this.resetZone();
    this.broadcastInit();
    console.log('[game] Về phòng chờ');
  }

  // Trận kết thúc: chốt bảng xếp hạng, ăn mừng người thắng vài giây rồi mới hiện kết quả
  finish(reason) {
    if (this.state === 'finale') return this.endGame(); // host bấm lần nữa: bỏ qua màn ăn mừng
    if (this.state !== 'playing') return;
    this.results = this.computeResults(reason);
    const w = this.results.ranking[0];
    if (!w || C.FINALE_SEC <= 0) return this.endGame();
    this.state = 'finale';
    this.finaleUntil = nowSec() + C.FINALE_SEC;
    for (const p of this.players.values()) {
      p.answering = null;
      p.swingStart = -1;
    }
    this.victory = { id: w.id, name: w.name, color: w.color, skin: w.skin, xp: w.xp, kills: w.kills, reason, ms: C.FINALE_SEC * 1000 };
    this.io.to('all').emit('victory', this.victory);
    console.log(`[game] Kết thúc (${reason}). Vô địch: ${w.name}`);
  }

  endGame() {
    if (this.state !== 'playing' && this.state !== 'finale') return;
    if (!this.results) this.results = this.computeResults('host');
    this.state = 'ended';
    this.victory = null;
    this.io.to('all').emit('ended', this.results);
  }

  computeResults(reason) {
    const inGame = [...this.players.values()].filter((p) => p.inGame);
    inGame.sort((a, b) => {
      const aa = !a.eliminated;
      const bb = !b.eliminated;
      if (aa !== bb) return aa ? -1 : 1;
      if (aa) return b.xp - a.xp || b.kills - a.kills;
      return b.deadAt - a.deadAt || b.xp - a.xp;
    });
    const ranking = inGame.map((p, i) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      skin: p.skin,
      place: i + 1,
      xp: p.xp,
      level: p.level,
      kills: p.kills,
      correct: p.correct,
      wrong: p.wrong,
    }));
    const best = (score, filter = () => true) => {
      let top = null;
      let topScore = -Infinity;
      for (const r of ranking) {
        if (!filter(r)) continue;
        const s = score(r);
        if (s > topScore) {
          topScore = s;
          top = r;
        }
      }
      return top;
    };
    const acc = (r) => r.correct / Math.max(1, r.correct + r.wrong);
    const awards = {
      warrior: best((r) => r.kills * 1000 + r.xp, (r) => r.kills > 0),
      scholar: best((r) => r.correct * 1000 + acc(r) * 100, (r) => r.correct > 0),
      sharp: best((r) => acc(r) * 1000 + r.correct, (r) => r.correct + r.wrong >= 5),
    };
    return { reason, ranking, awards, playedSec: Math.round(this.elapsed) };
  }

  // ================= Vòng bo =================
  resetZone() {
    const M = C.MAP_SIZE;
    const r0 = zoneR(C.ZONE.keyframes[0].r);
    Object.assign(this.zone, { x: M / 2, y: M / 2, r: r0, nx: M / 2, ny: M / 2, nr: r0, shrinking: false, until: -1 });
  }

  // Quản trò đổi cài đặt ở phòng chờ: cập nhật bo theo bản đồ mới và gửi cấu hình mới cho mọi máy
  settingsChanged() {
    if (this.state !== 'lobby') return;
    this.resetZone();
    this.broadcastInit();
  }

  buildZone() {
    const M = C.MAP_SIZE;
    const kfs = C.ZONE.keyframes.map((k) => ({ at: k.at * this.duration, r: zoneR(k.r), x: M / 2, y: M / 2 }));
    for (let i = 1; i < kfs.length; i++) {
      const prev = kfs[i - 1];
      const k = kfs[i];
      k.x = prev.x;
      k.y = prev.y;
      if (k.r >= prev.r) continue;
      const maxOff = (prev.r - k.r) * 0.85;
      const m = Math.min(k.r + 40, M / 2);
      for (let t = 0; t < 40; t++) {
        const a = Math.random() * TAU;
        const d = Math.sqrt(Math.random()) * maxOff;
        const x = prev.x + Math.cos(a) * d;
        const y = prev.y + Math.sin(a) * d;
        if (x >= m && x <= M - m && y >= m && y <= M - m) {
          k.x = x;
          k.y = y;
          break;
        }
      }
    }
    this.kfs = kfs;
  }

  updateZone() {
    const t = this.elapsed;
    const k = this.kfs;
    let i = 0;
    while (i < k.length - 2 && t >= k[i + 1].at) i++;
    const a = k[i];
    const b = k[i + 1];
    const s = clamp((t - a.at) / Math.max(0.001, b.at - a.at), 0, 1);
    const z = this.zone;
    z.x = lerp(a.x, b.x, s);
    z.y = lerp(a.y, b.y, s);
    z.r = lerp(a.r, b.r, s);
    z.shrinking = b.r < a.r && s < 1;
    if (z.shrinking) {
      z.nx = b.x;
      z.ny = b.y;
      z.nr = b.r;
      z.until = b.at - t;
    } else {
      let j = i + 1;
      while (j < k.length - 1 && k[j + 1].r >= k[j].r) j++;
      if (j < k.length - 1) {
        const nb = k[j + 1];
        z.nx = nb.x;
        z.ny = nb.y;
        z.nr = nb.r;
        z.until = k[j].at - t;
      } else {
        z.nx = z.x;
        z.ny = z.y;
        z.nr = z.r;
        z.until = -1;
      }
    }
  }

  // ================= Sinh ra / hồi sinh =================
  spawn(p) {
    const z = this.zone;
    const M = C.MAP_SIZE;
    let best = { x: z.x, y: z.y };
    let bestD = -1;
    for (let t = 0; t < 14; t++) {
      const a = Math.random() * TAU;
      const d = Math.sqrt(Math.random()) * Math.max(0, Math.min(z.r, M) - 90);
      const x = clamp(z.x + Math.cos(a) * d, 60, M - 60);
      const y = clamp(z.y + Math.sin(a) * d, 60, M - 60);
      let minD = Infinity;
      for (const o of this.players.values()) {
        if (o === p || !o.alive) continue;
        const dd = (o.x - x) ** 2 + (o.y - y) ** 2;
        if (dd < minD) minD = dd;
      }
      if (minD > bestD) {
        bestD = minD;
        best = { x, y };
      }
    }
    Object.assign(p, {
      inGame: true,
      alive: true,
      x: best.x,
      y: best.y,
      hp: P.maxHp,
      outside: false,
      swingStart: -1,
      swingProg: 0,
      lastSwing: -99,
      answering: null,
      shieldUntil: this.now + C.SPAWN_SHIELD,
      lockUntil: 0,
      respawnAt: 0,
      deadInfo: null,
    });
    p.level = levelFromXp(p.xp);
    this.rosterDirty = true;
  }

  respawn(p) {
    p.xp = Math.floor(p.xp * C.RESPAWN_KEEP_XP);
    p.streak = 0;
    this.spawn(p);
    this.emitTo(p, 'respawn', { shield: C.SPAWN_SHIELD });
    this.sendMe(p);
  }

  addXp(p, n) {
    p.xp += n;
    const L = levelFromXp(p.xp);
    if (L > p.level) this.emitTo(p, 'lv', { level: L });
    p.level = L;
  }

  contenderCount() {
    let n = 0;
    for (const p of this.players.values()) {
      if (p.inGame && (p.alive || (!p.eliminated && p.respawnAt))) n++;
    }
    return n;
  }

  kill(v, k, cause) {
    if (!v.alive) return;
    v.alive = false;
    v.answering = null;
    v.swingStart = -1;
    v.deadAt = this.elapsed;
    let gain = 0;
    if (k) {
      gain = Math.max(C.KILL.minXp, Math.round(v.xp * C.KILL.stealFrac));
      k.kills++;
      this.addXp(k, gain);
      this.sendMe(k);
    }
    v.deadInfo = { by: k ? k.name : null, byId: k ? k.id : null, cause };
    if (this.elapsed < this.respawnWindow) {
      v.respawnAt = this.now + C.RESPAWN_DELAY;
    } else {
      v.eliminated = true;
      v.respawnAt = 0;
      v.place = this.contenderCount() + 1;
    }
    this.io.to('all').emit('kill', {
      k: k ? k.name : null,
      kid: k ? k.id : null,
      kc: k ? k.color : null,
      v: v.name,
      vid: v.id,
      vc: v.color,
      cause,
      gain,
    });
    this.emitTo(v, 'dead', this.deadData(v));
    this.sendMe(v);
  }

  // ================= Câu hỏi =================
  askQuestion(p) {
    const qs = this.questions;
    if (!qs.length) {
      this.addXp(p, C.QUESTION.noQuestionXp);
      this.sendMe(p);
      return;
    }
    let pool = qs.filter((q) => !p.asked.has(q.id));
    if (!pool.length) {
      p.asked.clear();
      pool = qs;
    }
    const q = pool[(Math.random() * pool.length) | 0];
    p.asked.add(q.id);
    const order = q.options.map((_, i) => i);
    if (q.shuffle) shuffle(order);
    p.answering = { q, order, deadline: this.now + C.QUESTION.timeLimit, releaseAt: 0 };
    p.input = { x: 0, y: 0 };
    this.sendQuestion(p);
  }

  sendQuestion(p) {
    const a = p.answering;
    if (!a || a.releaseAt) return;
    this.emitTo(p, 'q', {
      text: a.q.q,
      options: a.order.map((i) => a.q.options[i]),
      time: r1(Math.max(0, a.deadline - this.now)),
      total: C.QUESTION.timeLimit,
      streak: p.streak,
    });
  }

  resolveAnswer(p, choice) {
    const a = p.answering;
    if (!a || a.releaseAt) return;
    const ci = a.order.indexOf(a.q.answer);
    const correct = choice === ci;
    let gain = 0;
    let hold;
    if (correct) {
      gain = C.QUESTION.xpCorrect + Math.min(C.QUESTION.maxStreakBonus, p.streak * C.QUESTION.streakBonus);
      p.streak++;
      p.correct++;
      this.addXp(p, gain);
      hold = C.QUESTION.holdCorrect + (a.q.explain ? 0.6 : 0);
    } else {
      p.streak = 0;
      p.wrong++;
      hold = C.QUESTION.holdWrong + Math.min(2, a.q.explain.length / 70);
      p.lockUntil = this.now + hold + C.QUESTION.wrongLockout;
    }
    a.releaseAt = this.now + hold;
    this.emitTo(p, 'qr', { correct, ci, choice, gain, explain: a.q.explain, hold: r1(hold), timeout: choice < 0, shield: C.QUESTION.releaseShield });
    this.sendMe(p);
  }

  // ================= Quả cầu câu hỏi =================
  targetOrbs() {
    let alive = 0;
    for (const p of this.players.values()) if (p.alive) alive++;
    const d = C.ORB_DENSITY;
    const byPlayers = Math.round((alive * C.ORBS.perPlayer + C.ORBS.base) * d);
    const byArea = Math.floor((Math.PI * this.zone.r ** 2 * d) / C.ORBS.areaPer);
    return clamp(Math.min(byPlayers, byArea), C.ORBS.min, Math.round(C.ORBS.max * d));
  }

  addOrb() {
    const z = this.zone;
    const M = C.MAP_SIZE;
    const R = C.QUESTION.orbRadius;
    let x = z.x;
    let y = z.y;
    for (let t = 0; t < 8; t++) {
      const useNext = z.nr < z.r - 1 && Math.random() < 0.5;
      const cx = useNext ? z.nx : z.x;
      const cy = useNext ? z.ny : z.y;
      const cr = useNext ? z.nr : z.r;
      const a = Math.random() * TAU;
      const d = Math.sqrt(Math.random()) * Math.max(0, cr - 40);
      x = clamp(cx + Math.cos(a) * d, 40, M - 40);
      y = clamp(cy + Math.sin(a) * d, 40, M - 40);
      let ok = true;
      for (const p of this.players.values()) {
        if (p.alive && (p.x - x) ** 2 + (p.y - y) ** 2 < (radiusOf(p.level) + R + 30) ** 2) {
          ok = false;
          break;
        }
      }
      if (ok) break;
    }
    const o = { id: this.nextOrbId++, x: Math.round(x), y: Math.round(y) };
    this.orbs.set(o.id, o);
    this.orbAdds.push([o.id, o.x, o.y]);
  }

  removeOrb(id) {
    if (this.orbs.delete(id)) this.orbDels.push(id);
  }

  maintainOrbs(initial) {
    const z = this.zone;
    for (const o of this.orbs.values()) {
      if ((o.x - z.x) ** 2 + (o.y - z.y) ** 2 > (z.r - 5) ** 2) this.removeOrb(o.id);
    }
    const target = this.targetOrbs();
    let n = initial ? 999 : 4;
    while (this.orbs.size < target && n-- > 0) this.addOrb();
  }

  // ================= Vòng lặp game =================
  tick() {
    const t0 = performance.now();
    this.tickCount++;
    if (this.state === 'playing') this.step();
    else if (this.state === 'finale') this.stepFinale();
    this.flushRoster();
    const ms = performance.now() - t0;
    const pf = this.perf;
    pf.sum += ms;
    pf.n++;
    if (ms > pf.max) pf.max = ms;
    if (this.tickCount % (C.TICK_RATE * 2) === 0) {
      pf.avg = pf.sum / pf.n;
      pf.peak = pf.max;
      pf.sum = 0;
      pf.n = 0;
      pf.max = 0;
      this.sendStats();
    }
  }

  step() {
    const now = nowSec();
    const dt = Math.min(0.1, now - this.now);
    this.now = now;
    this.elapsed = now - this.startAt;
    this.updateZone();
    const z = this.zone;
    const M = C.MAP_SIZE;
    const dps = lerp(C.ZONE.dpsMin, C.ZONE.dpsMax, clamp(this.elapsed / this.duration, 0, 1));

    const alive = [];
    for (const p of this.players.values()) {
      if (!p.inGame) continue;
      if (!p.alive) {
        if (!p.eliminated && p.respawnAt && now >= p.respawnAt) this.respawn(p);
        continue;
      }
      alive.push(p);
    }

    // Di chuyển, câu hỏi, vòng bo
    for (const p of alive) {
      if (p.answering) {
        const a = p.answering;
        if (a.releaseAt) {
          if (now >= a.releaseAt) {
            p.answering = null;
            p.shieldUntil = now + C.QUESTION.releaseShield;
          }
        } else if (now >= a.deadline) {
          this.resolveAnswer(p, -1);
        }
      } else {
        let ix = p.input.x;
        let iy = p.input.y;
        const mag = Math.hypot(ix, iy);
        if (mag > 1) {
          ix /= mag;
          iy /= mag;
        }
        if (mag > 0.08) p.facing = Math.atan2(iy, ix);
        let sp = speedOf(p.level);
        if (p.swingStart >= 0) sp *= C.SWING.moveFactor;
        p.x = clamp(p.x + ix * sp * dt, 0, M);
        p.y = clamp(p.y + iy * sp * dt, 0, M);
      }
      const dz = Math.hypot(p.x - z.x, p.y - z.y);
      if (dz > z.r) {
        p.outside = true;
        p.hp -= dps * dt;
      } else {
        p.outside = false;
        p.hp = Math.min(P.maxHp, p.hp + P.regen * dt);
      }
    }
    for (const p of alive) if (p.alive && p.hp <= 0) this.kill(p, null, 'zone');

    // Chém
    const S = C.SWING;
    for (const p of alive) {
      if (!p.alive || p.swingStart < 0) continue;
      const cur = clamp((now - p.swingStart) / S.duration, 0, 1);
      const a0 = p.facing - S.arc + 2 * S.arc * p.swingProg;
      const a1 = p.facing - S.arc + 2 * S.arc * cur;
      const reach = radiusOf(p.level) + swordOf(p.level);
      for (const q of alive) {
        if (q === p || !q.alive || p.swingHits.has(q.id)) continue;
        if (q.answering || now < q.shieldUntil) continue;
        if (sectorHit(p.x, p.y, reach, a0, a1, q.x, q.y, radiusOf(q.level))) {
          p.swingHits.add(q.id);
          this.kill(q, p, 'sword');
        }
      }
      p.swingProg = cur;
      if (cur >= 1) p.swingStart = -1;
    }

    // Nhặt quả cầu câu hỏi
    for (const p of alive) {
      if (!p.alive || p.answering || now < p.lockUntil) continue;
      const pr = radiusOf(p.level) + C.QUESTION.orbRadius;
      for (const o of this.orbs.values()) {
        if ((o.x - p.x) ** 2 + (o.y - p.y) ** 2 <= pr * pr) {
          this.removeOrb(o.id);
          this.askQuestion(p);
          break;
        }
      }
    }

    if (this.tickCount % 10 === 0) this.maintainOrbs(false);

    this.checkEnd();
    if (this.state !== 'playing') return;
    this.broadcastState();
    if (this.tickCount % C.TICK_RATE === 0) this.broadcastLeaderboard();
  }

  // Màn ăn mừng: mọi người vẫn đi lại được nhưng không ai mất máu, không chém, không hỏi
  stepFinale() {
    const now = nowSec();
    const dt = Math.min(0.1, now - this.now);
    this.now = now;
    const M = C.MAP_SIZE;
    for (const p of this.players.values()) {
      if (!p.inGame || !p.alive) continue;
      let ix = p.input.x;
      let iy = p.input.y;
      const mag = Math.hypot(ix, iy);
      if (mag > 1) {
        ix /= mag;
        iy /= mag;
      }
      if (mag > 0.08) p.facing = Math.atan2(iy, ix);
      p.x = clamp(p.x + ix * speedOf(p.level) * dt, 0, M);
      p.y = clamp(p.y + iy * speedOf(p.level) * dt, 0, M);
    }
    if (now >= this.finaleUntil) return this.endGame();
    this.broadcastState();
  }

  checkEnd() {
    if (this.elapsed >= this.duration) return this.finish('time');
    if (this.elapsed < this.respawnWindow) return;
    let inGame = 0;
    let cont = 0;
    for (const p of this.players.values()) {
      if (!p.inGame) continue;
      inGame++;
      if (p.alive || (!p.eliminated && p.respawnAt)) cont++;
    }
    if (inGame >= 2 && cont <= 1) this.finish('last');
  }

  // ================= Gửi dữ liệu =================
  zoneData() {
    const z = this.zone;
    return [
      Math.round(z.x), Math.round(z.y), Math.round(z.r),
      Math.round(z.nx), Math.round(z.ny), Math.round(z.nr),
      z.shrinking ? 1 : 0, r1(z.until),
    ];
  }

  broadcastState() {
    const list = [];
    for (const p of this.players.values()) {
      if (!p.inGame || !p.alive) continue;
      let fl = 0;
      if (p.answering) fl |= 1;
      if (this.now < p.shieldUntil) fl |= 2;
      if (!p.connected) fl |= 4;
      if (p.outside) fl |= 8;
      const sw = p.swingStart >= 0 ? Math.max(1, Math.round(p.swingProg * 100)) : 0;
      list.push([p.id, Math.round(p.x), Math.round(p.y), Math.round(p.facing * 100) / 100, p.level, fl, sw, Math.round(p.hp)]);
    }
    const msg = { t: Math.round(this.now * 1000), e: r1(this.elapsed), z: this.zoneData(), p: list };
    if (this.orbAdds.length) msg.oa = this.orbAdds;
    if (this.orbDels.length) msg.od = this.orbDels;
    this.orbAdds = [];
    this.orbDels = [];
    this.io.to('all').emit('s', msg);
  }

  broadcastLeaderboard() {
    const list = [...this.players.values()].filter((p) => p.inGame);
    list.sort((a, b) => b.xp - a.xp || b.kills - a.kills);
    list.forEach((p, i) => (p.rank = i + 1));
    let alive = 0;
    for (const p of list) if (p.alive) alive++;
    this.io.to('all').emit('lb', {
      top: list.slice(0, 10).map((p) => [p.id, p.xp, p.kills, p.level, p.alive ? 1 : 0]),
      alive,
      total: list.length,
    });
    for (const p of list) if (p.socket) this.sendMe(p);
  }

  rosterData() {
    return [...this.players.values()].map((p) => [p.id, p.name, p.color, p.connected ? 1 : 0, p.skin]);
  }

  flushRoster() {
    if (!this.rosterDirty) return;
    const t = nowSec();
    if (t - this.lastRosterAt < 0.25) return;
    this.lastRosterAt = t;
    this.rosterDirty = false;
    this.io.to('all').emit('roster', this.rosterData());
  }

  deadData(p) {
    const d = p.deadInfo || {};
    return {
      by: d.by || null,
      byId: d.byId || null,
      cause: d.cause || 'zone',
      respawnIn: p.eliminated ? null : r1(Math.max(0, p.respawnAt - this.now)),
      place: p.eliminated ? p.place : null,
    };
  }

  meData(p) {
    const L = p.level;
    return {
      xp: p.xp,
      level: L,
      cur: THRESHOLDS[L],
      next: L < P.maxLevel ? THRESHOLDS[L + 1] : null,
      kills: p.kills,
      correct: p.correct,
      wrong: p.wrong,
      streak: p.streak,
      rank: p.rank,
      alive: p.alive,
      inGame: p.inGame,
      dead: p.inGame && !p.alive ? this.deadData(p) : null,
    };
  }

  sendMe(p) {
    this.emitTo(p, 'me', this.meData(p));
  }

  publicConfig() {
    return {
      mapSize: C.MAP_SIZE,
      tickRate: C.TICK_RATE,
      player: P,
      swing: C.SWING,
      orbRadius: C.QUESTION.orbRadius,
      thresholds: THRESHOLDS,
    };
  }

  sendInit(socket, p) {
    socket.emit('init', {
      cfg: this.publicConfig(),
      you: p ? p.id : null,
      state: this.state,
      duration: this.duration,
      elapsed: r1(this.elapsed),
      respawnWindow: this.respawnWindow,
      roster: this.rosterData(),
      orbs: [...this.orbs.values()].map((o) => [o.id, o.x, o.y]),
      zone: this.zoneData(),
      results: this.state === 'ended' ? this.results : null,
      victory: this.state === 'finale' ? this.victory : null,
      me: p ? this.meData(p) : null,
    });
    if (p && p.answering && !p.answering.releaseAt) this.sendQuestion(p);
  }

  broadcastInit() {
    for (const p of this.players.values()) if (p.socket) this.sendInit(p.socket, p);
    for (const h of this.hosts) this.sendInit(h, null);
  }

  sendStats() {
    if (!this.hosts.size) return;
    let connected = 0;
    for (const p of this.players.values()) if (p.connected) connected++;
    const stats = {
      players: this.players.size,
      connected,
      tickAvg: Math.round(this.perf.avg * 100) / 100,
      tickMax: Math.round(this.perf.peak * 100) / 100,
      mem: Math.round(process.memoryUsage().rss / 1048576),
    };
    for (const h of this.hosts) h.emit('stats', stats);
  }
}

module.exports = { Game, sanitizeName, sectorHit, levelFromXp, THRESHOLDS };
