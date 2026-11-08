'use strict';
const fs = require('fs');
const path = require('path');

// Nạp file .env ở thư mục gốc dự án (nếu có) — không cần thư viện ngoài
(function loadEnv() {
  const file = path.join(__dirname, '..', '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (/^\s*#/.test(line)) continue;
    const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    let v = m[2];
    if (/^(['"]).*\1$/.test(v)) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
})();

const num = (v, d) => (v !== undefined && v !== '' && Number.isFinite(+v) ? +v : d);
const env = (k, d, min, max) => Math.min(max, Math.max(min, num(process.env[k], d)));

// Các thông số chỉnh được trong .env (xem .env.example). Giá trị ngoài khoảng cho phép sẽ bị kẹp lại.
const MAP_SIZE = Math.round(env('MAP_SIZE', 2400, 1200, 4000));
const MAP_SCALE = MAP_SIZE / 2400; // vòng bo co giãn theo bản đồ
const ORB_DENSITY = env('ORB_DENSITY', 1, 0.3, 3);

module.exports = {
  PORT: num(process.env.PORT, 3000),
  HOST_KEY: process.env.HOST_KEY || 'triethoc',
  // Link mà mã QR trỏ tới, ví dụ http://1.2.3.4:3000 — để trống thì tự lấy theo địa chỉ trình duyệt của host
  PUBLIC_URL: (process.env.PUBLIC_URL || '').trim().replace(/\/+$/, ''),
  MAX_PLAYERS: num(process.env.MAX_PLAYERS, 80),

  TICK_RATE: 20, // số lần cập nhật / giây
  MAP_SIZE,
  DEFAULT_MINUTES: 15,

  RESPAWN_WINDOW_FRAC: env('RESPAWN_WINDOW', 0.2, 0, 1), // 20% đầu trận (3 phút / 15 phút) chết được hồi sinh
  RESPAWN_DELAY: env('RESPAWN_DELAY', 3, 1, 15), // giây
  RESPAWN_KEEP_XP: env('RESPAWN_KEEP_XP', 0.5, 0, 1), // hồi sinh giữ lại 50% XP
  SPAWN_SHIELD: env('SPAWN_SHIELD', 3, 0, 10), // giây bất tử khi vừa xuất hiện
  FINALE_SEC: num(process.env.FINALE_SEC, 6), // màn ăn mừng người thắng trước khi hiện bảng xếp hạng

  PLAYER: {
    baseRadius: 22,
    radiusPerLevel: 2.2,
    baseSword: env('SWORD_BASE', 28, 10, 80), // độ dài kiếm lúc cấp 1 (tính từ mép thân)
    swordPerLevel: env('SWORD_PER_LEVEL', 13, 0, 30), // mỗi cấp kiếm dài thêm
    baseSpeed: 230,
    speedPerLevel: 6,
    minSpeed: 160,
    maxHp: 100,
    regen: 4, // máu hồi / giây khi ở trong bo
    maxLevel: 12,
    xpBase: 40, // XP để lên cấp 2
    xpStep: 20, // mỗi cấp sau cần thêm
  },

  SWING: {
    duration: 0.28, // thời gian 1 nhát chém (giây)
    cooldown: 0.7, // thời gian hồi chiêu
    arc: 1.3, // nửa góc quét (radian) ~ 75° mỗi bên
    moveFactor: 0.7, // tốc độ khi đang chém
  },

  QUESTION: {
    timeLimit: 12, // giây để trả lời
    xpCorrect: 40,
    streakBonus: 10, // thưởng thêm mỗi câu đúng liên tiếp
    maxStreakBonus: 30,
    holdCorrect: 1.1, // giây hiển thị kết quả (vẫn được bảo vệ)
    holdWrong: 2.6,
    releaseShield: env('ANSWER_SHIELD', 3, 0, 10), // giây bất tử sau khi đóng câu hỏi (tấn công thì mất)
    wrongLockout: 3, // trả lời sai: không nhặt được câu hỏi trong X giây
    orbRadius: 18,
    noQuestionXp: 20, // nếu chưa nạp câu hỏi nào
  },

  KILL: {
    minXp: env('KILL_MIN_XP', 20, 0, 200), // XP tối thiểu khi hạ gục (câu đúng được 40)
    stealFrac: 0.4, // hạ gục ai thì hút 40% XP của người đó
  },

  ORBS: {
    base: 8 * ORB_DENSITY,
    perPlayer: 1.3 * ORB_DENSITY,
    areaPer: 25000 / ORB_DENSITY, // tối đa 1 quả cầu / 25.000 đơn vị diện tích bo
    min: 3,
    max: Math.round(90 * ORB_DENSITY),
  },

  ZONE: {
    dpsMin: 5, // máu mất / giây ở ngoài bo (đầu trận)
    dpsMax: 30, // cuối trận
    // Mốc thời gian theo tỉ lệ thời lượng trận. Hai mốc liền nhau cùng bán kính = bo đứng yên.
    keyframes: [
      { at: 0.0, r: 1700 * MAP_SCALE },
      { at: 0.2, r: 1700 * MAP_SCALE },
      { at: 0.4, r: 900 * MAP_SCALE },
      { at: 0.5, r: 900 * MAP_SCALE },
      { at: 0.7, r: 420 * MAP_SCALE },
      { at: 0.78, r: 420 * MAP_SCALE },
      { at: 0.93, r: 110 * MAP_SCALE },
      { at: 1.0, r: 110 * MAP_SCALE },
    ],
  },
};
