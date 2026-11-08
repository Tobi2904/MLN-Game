'use strict';
// Cài đặt trận chỉnh được từ trang quản trò (/host).
// Giá trị mặc định lấy từ config.js / .env; giá trị quản trò lưu được ghi vào data/settings.json
// nên khởi động lại hay deploy lại vẫn giữ nguyên.
const fs = require('fs');
const path = require('path');
const C = require('./config');

const FILE = process.env.SETTINGS_FILE || path.join(__dirname, '..', 'data', 'settings.json');

const FIELDS = {
  mapSize: { min: 1200, max: 4000, step: 100, get: () => C.MAP_SIZE, set: (v) => { C.MAP_SIZE = v; } },
  orbDensity: { min: 0.3, max: 3, step: 0.1, get: () => C.ORB_DENSITY, set: (v) => { C.ORB_DENSITY = v; } },
  swordBase: { min: 10, max: 80, step: 1, get: () => C.PLAYER.baseSword, set: (v) => { C.PLAYER.baseSword = v; } },
  swordPerLevel: { min: 0, max: 30, step: 1, get: () => C.PLAYER.swordPerLevel, set: (v) => { C.PLAYER.swordPerLevel = v; } },
  killMinXp: { min: 0, max: 200, step: 5, get: () => C.KILL.minXp, set: (v) => { C.KILL.minXp = v; } },
  answerShield: { min: 0, max: 10, step: 0.5, get: () => C.QUESTION.releaseShield, set: (v) => { C.QUESTION.releaseShield = v; } },
  spawnShield: { min: 0, max: 10, step: 0.5, get: () => C.SPAWN_SHIELD, set: (v) => { C.SPAWN_SHIELD = v; } },
  respawnWindow: { min: 0, max: 1, step: 0.05, get: () => C.RESPAWN_WINDOW_FRAC, set: (v) => { C.RESPAWN_WINDOW_FRAC = v; } },
  respawnDelay: { min: 1, max: 15, step: 1, get: () => C.RESPAWN_DELAY, set: (v) => { C.RESPAWN_DELAY = v; } },
  respawnKeepXp: { min: 0, max: 1, step: 0.05, get: () => C.RESPAWN_KEEP_XP, set: (v) => { C.RESPAWN_KEEP_XP = v; } },
  finaleSec: { min: 0, max: 15, step: 1, get: () => C.FINALE_SEC, set: (v) => { C.FINALE_SEC = v; } },
};

const snap = () => Object.fromEntries(Object.entries(FIELDS).map(([k, f]) => [k, f.get()]));
const DEFAULTS = snap();

function clean(k, v) {
  const f = FIELDS[k];
  v = Number(v);
  if (!f || !Number.isFinite(v)) return null;
  v = Math.min(f.max, Math.max(f.min, v));
  v = Math.round(v / f.step) * f.step;
  return +v.toFixed(2);
}

function apply(obj) {
  if (!obj || typeof obj !== 'object') return;
  for (const k of Object.keys(FIELDS)) {
    if (!(k in obj)) continue;
    const v = clean(k, obj[k]);
    if (v !== null) FIELDS[k].set(v);
  }
}

function save() {
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(FILE, JSON.stringify(snap(), null, 2));
    return true;
  } catch (e) {
    console.error('[settings] Không ghi được file:', e.message);
    return false;
  }
}

function load() {
  try {
    if (!fs.existsSync(FILE)) return;
    apply(JSON.parse(fs.readFileSync(FILE, 'utf8')));
    console.log('[settings] Đã nạp cài đặt quản trò từ', path.relative(process.cwd(), FILE));
  } catch (e) {
    console.error('[settings] File cài đặt lỗi, dùng mặc định:', e.message);
  }
}

function payload() {
  const limits = Object.fromEntries(Object.entries(FIELDS).map(([k, f]) => [k, [f.min, f.max, f.step]]));
  return { values: snap(), defaults: DEFAULTS, limits };
}

function update(obj) {
  apply(obj);
  const saved = save();
  return { ok: true, saved, settings: payload() };
}

function reset() {
  apply(DEFAULTS);
  try { if (fs.existsSync(FILE)) fs.unlinkSync(FILE); } catch (e) { /* bỏ qua */ }
  return { ok: true, saved: true, settings: payload() };
}

module.exports = { load, payload, update, reset };
