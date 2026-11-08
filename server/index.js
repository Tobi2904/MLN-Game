'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const os = require('os');
const express = require('express');
const { Server } = require('socket.io');
const QRCode = require('qrcode');
const C = require('./config');
const { Game } = require('./game');
const { loadQuestions } = require('./questions');
const Settings = require('./settings');

Settings.load(); // cài đặt quản trò đã lưu (nếu có) — phải nạp trước khi tạo Game

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  perMessageDeflate: false,
  pingInterval: 10000,
  pingTimeout: 20000,
  maxHttpBufferSize: 1e4,
});

const game = new Game(io);

// Phiên bản do GitHub Actions ghi lúc deploy (commit + thời gian)
let VERSION = 'dev';
try {
  VERSION = fs.readFileSync(path.join(__dirname, '..', '.deploy-version'), 'utf8').trim() || 'dev';
} catch (e) { /* chạy local */ }

let questionStatus = { ok: false, count: 0, errors: [] };
function reloadQuestions() {
  try {
    const r = loadQuestions();
    game.setQuestions(r.list);
    questionStatus = { ok: true, count: r.list.length, errors: r.errors.slice(0, 20) };
    console.log(`[questions] Đã nạp ${r.list.length} câu hỏi từ ${r.file}`);
    r.errors.forEach((e) => console.warn('[questions] ' + e));
  } catch (e) {
    questionStatus = { ok: false, count: game.questions.length, errors: ['Lỗi đọc file câu hỏi: ' + e.message] };
    console.error('[questions] Lỗi đọc file:', e.message);
  }
  return questionStatus;
}
reloadQuestions();

function joinUrl(req) {
  if (C.PUBLIC_URL) return C.PUBLIC_URL + '/';
  return `${req.protocol}://${req.get('host')}/`;
}

app.disable('x-powered-by');
app.get('/qr.svg', async (req, res) => {
  try {
    const svg = await QRCode.toString(joinUrl(req), {
      type: 'svg',
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#0b1020', light: '#ffffff' },
    });
    res.type('image/svg+xml').set('Cache-Control', 'no-store').send(svg);
  } catch (e) {
    res.status(500).send('QR error');
  }
});
app.get('/info', (req, res) => res.json({ joinUrl: joinUrl(req) }));
app.get('/health', (req, res) => res.json({ ok: true, state: game.state, players: game.players.size, version: VERSION }));
// Trang HTML gắn số phiên bản vào JS/CSS để điện thoại không giữ bản cũ sau mỗi lần deploy
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const pageCache = new Map();
function versionedPage(file) {
  if (!pageCache.has(file) || VERSION === 'dev') {
    const v = encodeURIComponent(VERSION);
    const html = fs.readFileSync(path.join(PUBLIC_DIR, file), 'utf8')
      .replace('<html lang="vi">', `<html lang="vi" data-v="${VERSION.replace(/"/g, '')}">`)
      .replace(/(src|href)="(\/(?:js|css)\/[^"?]+)"/g, `$1="$2?v=${v}"`);
    pageCache.set(file, html);
  }
  return pageCache.get(file);
}
const sendPage = (file) => (req, res) => res.set('Cache-Control', 'no-cache').type('html').send(versionedPage(file));
app.get(['/', '/index.html'], sendPage('index.html'));
app.get(['/host', '/host.html'], sendPage('host.html'));
app.use(express.static(PUBLIC_DIR, { extensions: ['html'] }));

const reply = (ack, v) => {
  if (typeof ack === 'function') ack(v);
};

io.on('connection', (socket) => {
  const auth = socket.handshake.auth || {};

  if (auth.role === 'host') {
    if (auth.key !== C.HOST_KEY) {
      socket.emit('hostError', 'Sai mật khẩu quản trò');
      socket.disconnect(true);
      return;
    }
    game.addHost(socket);
    socket.emit('questions', questionStatus);
    socket.emit('settings', Settings.payload());
    // Đổi cài đặt trận: chỉ khi đang ở phòng chờ để không lệch giữa các máy giữa trận
    socket.on('host:settings', (d, ack) => {
      if (game.state !== 'lobby') return reply(ack, { ok: false, error: 'Chỉ đổi cài đặt được ở phòng chờ' });
      const res = d && d.reset ? Settings.reset() : Settings.update(d && d.values);
      game.settingsChanged();
      for (const h of game.hosts) h.emit('settings', res.settings);
      reply(ack, res);
    });
    socket.on('host:start', (d, ack) => reply(ack, game.start(d && d.minutes)));
    socket.on('host:end', (d, ack) => {
      game.finish('host');
      reply(ack, { ok: true });
    });
    socket.on('host:reset', (d, ack) => {
      game.reset();
      reply(ack, { ok: true });
    });
    socket.on('host:reload', (d, ack) => {
      const st = reloadQuestions();
      for (const h of game.hosts) h.emit('questions', st);
      reply(ack, st);
    });
    socket.on('disconnect', () => game.removeHost(socket));
    return;
  }

  socket.on('join', (d, ack) => reply(ack, game.join(socket, d)));
  socket.on('i', (d) => {
    const p = game.playerOf(socket);
    if (p) game.input(p, d);
  });
  socket.on('a', () => {
    const p = game.playerOf(socket);
    if (p) game.attack(p);
  });
  socket.on('ans', (i) => {
    const p = game.playerOf(socket);
    if (p) game.answer(p, i);
  });
  socket.on('ping2', (t, ack) => reply(ack, t));
  socket.on('disconnect', () => game.leave(socket));
});

setInterval(() => {
  try {
    game.tick();
  } catch (e) {
    console.error('[tick] Lỗi:', e);
  }
}, 1000 / C.TICK_RATE);

setInterval(() => {
  if (game.state !== 'playing') return;
  const pf = game.perf;
  console.log(`[stats] ${game.players.size} người chơi | tick tb ${pf.avg.toFixed(2)}ms, max ${pf.peak.toFixed(2)}ms | RAM ${Math.round(process.memoryUsage().rss / 1048576)}MB`);
}, 30000);

process.on('uncaughtException', (e) => console.error('[uncaught]', e));
process.on('unhandledRejection', (e) => console.error('[unhandled]', e));

server.listen(C.PORT, () => {
  const ips = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const n of list || []) if (n.family === 'IPv4' && !n.internal) ips.push(n.address);
  }
  console.log('==============================================');
  console.log(' ĐẤU TRƯỜNG TRIẾT HỌC đang chạy');
  console.log(`  Người chơi : http://localhost:${C.PORT}/`);
  console.log(`  Máy chiếu  : http://localhost:${C.PORT}/host?key=${C.HOST_KEY}`);
  ips.forEach((ip) => console.log(`  Mạng LAN   : http://${ip}:${C.PORT}/`));
  if (C.PUBLIC_URL) console.log(`  QR trỏ tới : ${C.PUBLIC_URL}/`);
  if (C.HOST_KEY === 'triethoc') console.log('  ⚠ Đang dùng mã host mặc định — hãy đặt HOST_KEY trong file .env');
  console.log('==============================================');
});
