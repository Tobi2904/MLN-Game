#!/usr/bin/env node
/*
 * Kiểm tra nhanh toàn bộ game (chạy trong CI trước khi deploy):  npm test
 *  1. File câu hỏi hợp lệ
 *  2. JS phía trình duyệt không lỗi cú pháp
 *  3. Server khởi động, các trang trả về 200
 *  4. Host sai mã bị từ chối
 *  5. 20 người chơi giả vào phòng → host bắt đầu → nhặt & trả lời câu hỏi → màn ăn mừng → kết thúc → có bảng xếp hạng
 */
'use strict';
const path = require('path');
const fs = require('fs');
const vm = require('vm');
const { spawn } = require('child_process');
const { io } = require('socket.io-client');
const os = require('os');

const ROOT = path.join(__dirname, '..');
const PORT = 6000 + Math.floor(Math.random() * 1000);
const BASE = `http://127.0.0.1:${PORT}`;
const KEY = 'ci-test-key';
const N = 20;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let server = null;
let finished = false;
const serverLog = [];
const sockets = [];

function cleanup() {
  for (const s of sockets) s.close();
  if (server && server.exitCode === null) server.kill();
}
function fail(msg) {
  if (finished) return;
  finished = true;
  console.error('❌ ' + msg);
  if (serverLog.length) console.error('--- log server ---\n' + serverLog.join(''));
  cleanup();
  process.exit(1);
}
const ok = (msg) => console.log('✅ ' + msg);

function withTimeout(promise, ms, msg) {
  let t;
  return Promise.race([promise, new Promise((_, rej) => (t = setTimeout(() => rej(new Error(msg)), ms)))]).finally(() => clearTimeout(t));
}
async function waitFor(cond, ms, msg) {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error(msg);
    await sleep(50);
  }
}
function connect(opts) {
  const s = io(BASE, { transports: ['websocket'], forceNew: true, reconnection: false, ...opts });
  sockets.push(s);
  return s;
}

setTimeout(() => fail('Quá thời gian 90 giây'), 90000).unref();

async function main() {
  // 1. Câu hỏi
  const { loadQuestions } = require('../server/questions');
  const q = loadQuestions();
  if (q.errors.length) fail('File câu hỏi có lỗi:\n   ' + q.errors.join('\n   '));
  if (q.list.length < 5) fail(`Chỉ có ${q.list.length} câu hỏi (cần ít nhất 5)`);
  ok(`Nạp ${q.list.length} câu hỏi hợp lệ`);

  // 2. Cú pháp JS phía trình duyệt
  const jsDir = path.join(ROOT, 'public', 'js');
  for (const f of fs.readdirSync(jsDir).filter((x) => x.endsWith('.js'))) {
    try {
      new vm.Script(fs.readFileSync(path.join(jsDir, f), 'utf8'), { filename: f });
    } catch (e) {
      fail(`Lỗi cú pháp public/js/${f}: ${e.message}`);
    }
  }
  ok('JS phía trình duyệt không lỗi cú pháp');

  // 3. Khởi động server (cài đặt quản trò ghi ra file tạm, không đụng data/settings.json thật)
  const SETTINGS_FILE = path.join(os.tmpdir(), `pa-settings-${PORT}.json`);
  try { fs.unlinkSync(SETTINGS_FILE); } catch (e) { /* chưa có */ }
  server = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), HOST_KEY: KEY, PUBLIC_URL: '', FINALE_SEC: '1', SETTINGS_FILE: SETTINGS_FILE },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout.on('data', (d) => serverLog.push(d.toString()));
  server.stderr.on('data', (d) => serverLog.push(d.toString()));
  server.on('exit', (c) => fail(`Server thoát bất ngờ (code ${c})`));

  let up = false;
  for (let i = 0; i < 50 && !up; i++) {
    try {
      up = (await fetch(BASE + '/health')).ok;
    } catch (e) { /* chưa lên */ }
    if (!up) await sleep(200);
  }
  if (!up) fail('Server không khởi động được');
  ok('Server khởi động');

  for (const p of ['/', '/host', '/qr.svg', '/info', '/socket.io/socket.io.js', '/js/player.js', '/js/host.js', '/js/shared.js', '/js/sprites.js', '/js/sfx.js', '/css/style.css', '/img/icons.svg', '/fonts/fonts.css']) {
    const r = await fetch(BASE + p);
    if (r.status !== 200) fail(`GET ${p} trả về ${r.status}`);
  }
  ok('Các trang và tài nguyên trả về 200');

  // 4. Host sai mã
  await withTimeout(
    new Promise((res) => connect({ auth: { role: 'host', key: 'sai-ma' } }).on('hostError', res)),
    5000,
    'Host nhập sai mã nhưng không bị từ chối'
  );
  ok('Host sai mã bị từ chối');

  // 5. Người chơi
  const st = { snaps: 0, questions: 0, answers: 0, victory: 0, ended: 0, ranking: 0 };
  const clients = [];
  for (let i = 0; i < N; i++) {
    const s = connect();
    const c = { s, id: null, pos: null, orbs: new Map() };
    s.on('init', (d) => {
      c.cfg = d.cfg;
      c.id = d.you;
      c.orbs = new Map(d.orbs.map((o) => [o[0], o]));
    });
    s.on('s', (m) => {
      st.snaps++;
      c.pos = m.p.find((p) => p[0] === c.id) || null;
      if (m.oa) for (const o of m.oa) c.orbs.set(o[0], o);
      if (m.od) for (const id of m.od) c.orbs.delete(id);
    });
    s.on('q', () => {
      st.questions++;
      setTimeout(() => s.emit('ans', 0), 150);
    });
    s.on('qr', () => st.answers++);
    s.on('victory', (v) => {
      if (v && v.name) st.victory++;
    });
    s.on('ended', (r) => {
      st.ended++;
      st.ranking = r.ranking.length;
    });
    const res = await withTimeout(new Promise((r) => s.emit('join', { name: 'CI ' + i, token: 'ci-token-' + i, skin: i % 8 }, r)), 5000, 'Người chơi không vào được');
    if (!res || !res.ok) fail('Người chơi vào phòng bị lỗi: ' + JSON.stringify(res));
    clients.push(c);
  }
  ok(`${N} người chơi vào phòng chờ`);

  const host = connect({ auth: { role: 'host', key: KEY } });
  const set0 = await withTimeout(new Promise((res) => host.once('settings', res)), 5000, 'Host không nhận được cài đặt trận');
  if (!set0.values || set0.values.swordBase !== set0.defaults.swordBase) fail('Cài đặt ban đầu sai: ' + JSON.stringify(set0));
  const upd = await withTimeout(new Promise((res) => host.emit('host:settings', { values: { swordBase: 24, mapSize: 2000, answerShield: 999 } }, res)), 5000, 'Đổi cài đặt không phản hồi');
  if (!upd.ok || upd.settings.values.swordBase !== 24 || upd.settings.values.answerShield !== 10) fail('Đổi cài đặt sai: ' + JSON.stringify(upd));
  await sleep(300);
  if (clients[0].cfg.player.baseSword !== 24 || clients[0].cfg.mapSize !== 2000) fail('Người chơi không nhận cấu hình mới');
  if (!fs.existsSync(SETTINGS_FILE)) fail('Cài đặt không được lưu ra file');
  const rs = await withTimeout(new Promise((res) => host.emit('host:settings', { reset: true }, res)), 5000, 'Khôi phục mặc định không phản hồi');
  if (!rs.ok || rs.settings.values.swordBase !== set0.defaults.swordBase || fs.existsSync(SETTINGS_FILE)) fail('Khôi phục mặc định sai');
  ok('Quản trò đổi, lưu và khôi phục cài đặt trận');

  const started = await withTimeout(
    new Promise((res) => host.emit('host:start', { minutes: 1 }, res)),
    5000,
    'Host không bắt đầu được trận'
  );
  const blocked = await withTimeout(new Promise((res) => host.emit('host:settings', { values: { swordBase: 60 } }, res)), 5000, 'Đổi cài đặt giữa trận không phản hồi');
  if (blocked.ok) fail('Đổi được cài đặt giữa trận');
  if (!started || !started.ok) fail('Bắt đầu trận lỗi: ' + JSON.stringify(started));
  ok('Host bắt đầu trận');

  st.snaps = 0;
  const steer = setInterval(() => {
    for (const c of clients) {
      if (!c.pos) continue;
      let best = null;
      let bd = Infinity;
      for (const o of c.orbs.values()) {
        const d = Math.hypot(o[1] - c.pos[1], o[2] - c.pos[2]);
        if (d < bd) {
          bd = d;
          best = o;
        }
      }
      if (best) {
        const dx = best[1] - c.pos[1];
        const dy = best[2] - c.pos[2];
        const d = Math.hypot(dx, dy) || 1;
        c.s.emit('i', [dx / d, dy / d]);
      }
      if (Math.random() < 0.05) c.s.emit('a');
    }
  }, 100);
  await sleep(8000);
  clearInterval(steer);

  const rate = st.snaps / N / 8;
  if (rate < 12) fail(`Tốc độ cập nhật thấp: ${rate.toFixed(1)} lần/giây (mong đợi ~20)`);
  ok(`Mỗi người chơi nhận ${rate.toFixed(1)} cập nhật/giây`);
  if (st.questions < 1) fail('Trong 8 giây không ai nhặt được câu hỏi');
  if (st.answers < 1) fail('Không nhận được kết quả chấm câu trả lời');
  ok(`${st.questions} câu hỏi được hỏi, ${st.answers} câu đã chấm`);

  host.emit('host:end', null, () => {});
  await waitFor(() => st.victory === N, 3000, 'Không phải ai cũng thấy màn ăn mừng người thắng');
  ok('Màn ăn mừng người chiến thắng');
  await waitFor(() => st.ended === N, 5000, 'Không phải ai cũng nhận được kết quả trận');
  if (st.ranking !== N) fail(`Bảng xếp hạng có ${st.ranking} người, mong đợi ${N}`);
  ok('Kết thúc trận, bảng xếp hạng đầy đủ');

  const log = serverLog.join('');
  if (/\[tick\] Lỗi|\[uncaught\]|\[unhandled\]/.test(log)) fail('Server báo lỗi trong lúc chạy');

  finished = true;
  server.removeAllListeners('exit');
  cleanup();
  console.log('\n🎉 Tất cả kiểm tra đều qua');
  process.exit(0);
}

main().catch((e) => fail(e.message || String(e)));
