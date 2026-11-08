(() => {
  'use strict';
  const S = window.Shared;
  const $ = (id) => document.getElementById(id);
  const TAU = Math.PI * 2;
  const INTERP_DELAY = 110; // ms hiển thị trễ để nội suy mượt
  const JOY_R = 56;
  const DEAD_ZONE = 0.12;
  const UNKNOWN = { name: '…', color: '#adb5bd' };

  const storage = (area) => ({
    get(k) {
      try { return window[area].getItem(k); } catch (e) { return null; }
    },
    set(k, v) {
      try { window[area].setItem(k, v); } catch (e) { /* bỏ qua */ }
    },
  });
  const local = storage('localStorage');
  const sess = storage('sessionStorage');

  let token = local.get('pa_token');
  if (!token || token.length < 8) {
    token = 'p' + Math.random().toString(36).slice(2) + Date.now().toString(36);
    local.set('pa_token', token);
  }

  const socket = io({ autoConnect: false, reconnectionDelay: 400, reconnectionDelayMax: 2000 });

  const G = {
    cfg: null,
    myId: null,
    joined: false,
    wantJoin: false,
    state: 'none',
    duration: 900,
    elapsed: 0,
    elapsedAt: 0,
    roster: new Map(),
    orbs: new Map(),
    zone: null,
    interp: S.createInterp(),
    me: null,
    alive: false,
    inGame: false,
    lb: null,
    disp: null,
    facing: 0,
    input: { x: 0, y: 0 },
    keys: {},
    joy: null,
    localSwingAt: -1,
    lastAttackAt: -1e9,
    spectateId: null,
    rtt: 60,
    q: null,
    qAnswered: false,
    qToken: 0,
    name: local.get('pa_name') || '',
    sentX: 0,
    sentY: 0,
    sentAt: 0,
  };

  const vibrate = (p) => {
    try { if (navigator.vibrate) navigator.vibrate(p); } catch (e) { /* bỏ qua */ }
  };
  const textCache = {};
  const setText = (id, v) => {
    if (textCache[id] !== v) {
      textCache[id] = v;
      $(id).textContent = v;
    }
  };

  // ================= Màn hình =================
  const SCREENS = ['screenJoin', 'screenLobby', 'screenEnd'];
  function showScreen(id) {
    for (const s of SCREENS) $(s).classList.toggle('hidden', s !== id);
    $('hud').classList.toggle('hidden', id !== null);
    if (id === null) resize();
  }

  function applyState() {
    if (!G.joined) return showScreen('screenJoin');
    if (G.state === 'lobby') {
      showScreen('screenLobby');
      hideDead();
      updateLobby();
    } else if (G.state === 'playing') {
      showScreen(null);
      updateSpecMsg();
    } else if (G.state === 'ended') {
      showScreen('screenEnd');
      hideDead();
    }
  }

  // ================= Vào game =================
  $('nameInput').value = G.name;
  $('joinForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const n = $('nameInput').value.trim();
    if (!n) return;
    G.name = n;
    local.set('pa_name', n);
    G.wantJoin = true;
    sess.set('pa_active', '1');
    $('joinErr').textContent = '';
    tryFullscreen();
    requestWakeLock();
    if (socket.connected) doJoin();
    else socket.connect();
  });

  $('renameBtn').addEventListener('click', () => {
    G.joined = false;
    showScreen('screenJoin');
    $('nameInput').focus();
  });

  function doJoin() {
    socket.emit('join', { name: G.name, token }, (res) => {
      if (!res || !res.ok) {
        G.joined = false;
        showScreen('screenJoin');
        $('joinErr').textContent = (res && res.error) || 'Không vào được, thử lại nhé';
        return;
      }
      G.myId = res.id;
    });
  }

  socket.on('connect', () => {
    $('conn').classList.add('hidden');
    $('joinErr').textContent = '';
    if (G.wantJoin) doJoin();
  });
  socket.on('disconnect', (reason) => {
    if (G.joined && reason !== 'io server disconnect') $('conn').classList.remove('hidden');
  });
  socket.on('connect_error', () => {
    if (G.wantJoin && !G.joined) $('joinErr').textContent = 'Chưa kết nối được máy chủ, đang thử lại…';
  });
  socket.on('replaced', () => {
    G.wantJoin = false;
    G.joined = false;
    showScreen('screenJoin');
    $('joinErr').textContent = 'Bạn đã mở game ở tab hoặc thiết bị khác.';
  });

  // ================= Dữ liệu từ server =================
  socket.on('init', (d) => {
    G.cfg = d.cfg;
    S.setConfig(d.cfg);
    G.joined = true;
    G.myId = d.you;
    G.state = d.state;
    G.duration = d.duration;
    G.elapsed = d.elapsed;
    G.elapsedAt = performance.now();
    setRoster(d.roster);
    G.orbs.clear();
    for (const o of d.orbs) G.orbs.set(o[0], o);
    G.zone = d.zone;
    G.interp.clear();
    G.disp = null;
    G.me = d.me;
    G.inGame = !!(d.me && d.me.inGame);
    G.alive = !!(d.me && d.me.alive);
    G.localSwingAt = -1;
    G.joy = null;
    G.spectateId = null;
    closeQuestion(true);
    hideDead();
    if (d.me && d.me.dead && d.state === 'playing') showDead(d.me.dead);
    updateMeHud();
    if (d.state === 'ended' && d.results) renderEnd(d.results);
    applyState();
  });

  function setRoster(list) {
    G.roster.clear();
    for (const r of list) G.roster.set(r[0], { name: r[1], color: r[2], on: r[3] });
    updateLobby();
  }
  socket.on('roster', setRoster);

  function updateLobby() {
    if (G.state !== 'lobby') return;
    $('lobbyCount').textContent = G.roster.size;
    const me = G.roster.get(G.myId);
    const chip = $('lobbyName');
    chip.textContent = me ? me.name : G.name;
    chip.style.setProperty('--c', me ? me.color : '#ffd43b');
  }

  socket.on('s', (m) => {
    if (G.state !== 'playing') return;
    G.interp.push(m);
    G.zone = m.z;
    G.elapsed = m.e;
    G.elapsedAt = performance.now();
    if (m.oa) for (const o of m.oa) G.orbs.set(o[0], o);
    if (m.od) for (const id of m.od) G.orbs.delete(id);
  });

  socket.on('me', (m) => {
    G.me = m;
    G.inGame = m.inGame;
    G.alive = m.alive;
    updateMeHud();
    updateSpecMsg();
  });

  function updateMeHud() {
    const m = G.me;
    if (!m) return;
    $('hudLv').textContent = m.level;
    const pct = m.next ? ((m.xp - m.cur) / (m.next - m.cur)) * 100 : 100;
    $('hudXp').style.width = S.clamp(pct, 0, 100) + '%';
    $('hudKills').textContent = m.kills;
    $('hudCorrect').textContent = m.correct;
    $('hudRank').textContent = m.rank || '–';
  }

  socket.on('lb', (d) => {
    G.lb = d;
    $('hudAlive').textContent = d.alive;
    renderMiniLb();
  });

  function lbRow(rank, id, xp, alive) {
    const info = G.roster.get(id) || UNKNOWN;
    const li = S.el('li', id === G.myId ? 'me' : '');
    if (!alive) li.classList.add('dead');
    const dot = S.el('i');
    dot.style.background = info.color;
    li.append(S.el('span', 'rk', rank), dot, S.el('span', 'nm', info.name), S.el('span', 'xp', xp));
    return li;
  }

  function renderMiniLb() {
    const ol = $('miniLb');
    ol.textContent = '';
    if (!G.lb) return;
    G.lb.top.slice(0, 3).forEach((r, i) => ol.appendChild(lbRow(i + 1, r[0], r[1], r[4])));
    if (G.me && G.me.rank > 3 && G.me.inGame) ol.appendChild(lbRow(G.me.rank, G.myId, G.me.xp, G.me.alive));
  }

  socket.on('kill', (k) => {
    const line = S.el('div', 'feed-line');
    const v = S.el('b', null, k.v);
    v.style.color = k.vc;
    if (k.cause === 'zone') {
      line.append(v, document.createTextNode(' bị vòng bo nuốt chửng 🌀'));
    } else {
      const a = S.el('b', null, k.k);
      a.style.color = k.kc;
      line.append(a, document.createTextNode(' ⚔️ '), v);
    }
    const feed = $('feed');
    feed.prepend(line);
    while (feed.children.length > 4) feed.lastChild.remove();
    setTimeout(() => line.classList.add('fade'), 3500);
    setTimeout(() => line.remove(), 4200);
    if (k.kid === G.myId) {
      toast(`🗡️ Bạn đã hạ gục ${k.v}! +${k.gain} XP`);
      vibrate(60);
    }
  });

  socket.on('lv', (d) => {
    centerMsg(`⬆️ LÊN CẤP ${d.level}!`, 'Kiếm của bạn dài hơn ⚔️');
    vibrate([30, 40, 30]);
  });

  socket.on('dead', (d) => {
    G.alive = false;
    G.joy = null;
    closeQuestion(true);
    showDead(d);
    vibrate(250);
  });

  socket.on('respawn', (d) => {
    G.alive = true;
    G.disp = null;
    hideDead();
    toast(`✨ Hồi sinh! Được bảo vệ ${d.shield} giây`);
  });

  socket.on('ended', (res) => {
    G.state = 'ended';
    G.joy = null;
    closeQuestion(true);
    renderEnd(res);
    applyState();
  });

  // ================= Bị hạ gục / xem trận =================
  let deadTimer = null;
  function showDead(d) {
    hideDead();
    $('deadTitle').textContent = d.cause === 'zone' ? 'Bạn bị vòng bo nuốt chửng!' : `Bạn bị ${d.by || 'ai đó'} hạ gục!`;
    G.spectateId = d.byId || null;
    if (d.respawnIn != null) {
      const until = performance.now() + d.respawnIn * 1000;
      const tick = () => {
        const s = Math.max(0, Math.ceil((until - performance.now()) / 1000));
        $('deadSub').textContent = `Hồi sinh sau ${s} giây… (giữ lại 50% XP)`;
      };
      tick();
      deadTimer = setInterval(tick, 250);
      $('spectateBtn').classList.add('hidden');
    } else {
      $('deadSub').textContent = `Bạn đã bị loại · Hạng #${d.place}. Cùng xem ai là người trụ lại cuối cùng!`;
      $('spectateBtn').classList.remove('hidden');
    }
    $('deadOverlay').classList.remove('hidden');
  }

  function hideDead() {
    clearInterval(deadTimer);
    deadTimer = null;
    $('deadOverlay').classList.add('hidden');
  }

  $('spectateBtn').addEventListener('click', () => {
    $('deadOverlay').classList.add('hidden');
    updateSpecMsg();
  });

  function updateSpecMsg() {
    let msg = '';
    if (G.state === 'playing') {
      if (!G.inGame) msg = '👀 Trận đang diễn ra — bạn đang xem. Chờ ván sau nhé! (chạm để đổi người)';
      else if (G.me && G.me.dead && G.me.dead.place) msg = '👀 Đang xem trận · chạm màn hình để đổi người';
    }
    setText('specMsg', msg);
    $('specMsg').classList.toggle('hidden', !msg);
  }

  function spectateTarget(players) {
    if (!players.length) return null;
    let p = G.spectateId ? players.find((x) => x.id === G.spectateId) : null;
    if (!p) {
      const leader = G.lb && G.lb.top.find((r) => r[4]);
      p = (leader && players.find((x) => x.id === leader[0])) || players[0];
      G.spectateId = p.id;
    }
    return p;
  }

  function cycleSpectate() {
    const latest = G.interp.latest();
    if (!latest) return;
    const ids = [...latest.players.keys()];
    if (!ids.length) return;
    const i = ids.indexOf(G.spectateId);
    G.spectateId = ids[(i + 1) % ids.length];
    const info = G.roster.get(G.spectateId);
    if (info) toast('👀 Đang xem: ' + info.name);
  }

  // ================= Kết thúc =================
  function renderEnd(res) {
    const mine = res.ranking.find((r) => r.id === G.myId);
    const place = $('endPlace');
    const stats = $('endStats');
    place.textContent = '';
    stats.textContent = '';
    if (mine) {
      place.append(
        S.el('div', 'lbl', mine.place === 1 ? '🏆 VÔ ĐỊCH!' : 'Hạng của bạn'),
        S.el('div', 'num', `#${mine.place}`),
        S.el('div', 'of', `trên ${res.ranking.length} người chơi`)
      );
      for (const [ic, v, l] of [['⭐', mine.xp, 'XP'], ['⚔️', mine.kills, 'hạ gục'], ['✅', mine.correct, 'câu đúng'], ['❌', mine.wrong, 'câu sai']]) {
        const d = S.el('div', 'st');
        d.append(S.el('b', null, `${ic} ${v}`), S.el('span', null, l));
        stats.appendChild(d);
      }
    } else {
      place.append(S.el('div', 'lbl', 'Bạn đã xem trận này'));
    }
    S.renderPodium($('endPodium'), res.ranking);
    S.renderAwards($('endAwards'), res.awards);
  }

  // ================= Câu hỏi =================
  socket.on('q', (q) => {
    G.q = q;
    G.qAnswered = false;
    G.qToken++;
    G.joy = null;
    G.input.x = 0;
    G.input.y = 0;
    $('qText').textContent = q.text;
    const box = $('qOpts');
    box.textContent = '';
    q.options.forEach((opt, i) => {
      const b = S.el('button', 'qopt');
      b.type = 'button';
      b.append(S.el('span', 'ql', 'ABCD'[i]), S.el('span', 'qt', opt));
      b.addEventListener('click', () => chooseAnswer(i, b));
      box.appendChild(b);
    });
    $('qStreak').textContent = q.streak >= 1 ? `🔥 Chuỗi đúng ${q.streak}` : '';
    $('qFeedback').textContent = '';
    $('qFeedback').className = 'qfeedback';
    $('qExplain').classList.add('hidden');
    $('qModal').classList.remove('hidden'); // phải hiện trước thì thanh thời gian mới chạy animation
    const bar = $('qTimerBar');
    bar.style.transition = 'none';
    bar.style.width = (q.time / q.total) * 100 + '%';
    void bar.offsetWidth;
    bar.style.transition = `width ${q.time}s linear`;
    bar.style.width = '0%';
  });

  function chooseAnswer(i, btn) {
    if (G.qAnswered || !G.q) return;
    G.qAnswered = true;
    btn.classList.add('chosen');
    for (const b of $('qOpts').children) b.disabled = true;
    socket.emit('ans', i);
  }

  socket.on('qr', (r) => {
    const btns = [...$('qOpts').children];
    btns.forEach((b) => (b.disabled = true));
    if (btns[r.ci]) btns[r.ci].classList.add('correct');
    if (!r.correct && r.choice >= 0 && btns[r.choice]) btns[r.choice].classList.add('wrong');
    const bar = $('qTimerBar');
    const w = getComputedStyle(bar).width;
    bar.style.transition = 'none';
    bar.style.width = w;
    const fb = $('qFeedback');
    if (r.correct) {
      fb.textContent = `✅ Chính xác! +${r.gain} XP`;
      fb.className = 'qfeedback ok';
      vibrate(30);
    } else {
      fb.textContent = r.timeout ? '⏰ Hết giờ!' : '❌ Chưa đúng rồi!';
      fb.className = 'qfeedback bad';
    }
    if (r.explain) {
      $('qExplain').textContent = '💡 ' + r.explain;
      $('qExplain').classList.remove('hidden');
    }
    const t = G.qToken;
    setTimeout(() => {
      if (G.qToken === t) closeQuestion(false);
    }, Math.max(600, r.hold * 1000 - 120));
  });

  function closeQuestion(force) {
    G.q = null;
    G.qAnswered = false;
    if (force) G.qToken++;
    $('qModal').classList.add('hidden');
  }

  // ================= Thông báo =================
  let toastT = null;
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastT);
    toastT = setTimeout(() => t.classList.remove('show'), 2200);
  }

  let cmT = null;
  function centerMsg(big, small) {
    const c = $('centerMsg');
    c.textContent = '';
    c.append(S.el('div', 'big', big));
    if (small) c.append(S.el('div', 'small', small));
    c.classList.remove('show');
    void c.offsetWidth;
    c.classList.add('show');
    clearTimeout(cmT);
    cmT = setTimeout(() => c.classList.remove('show'), 1800);
  }

  // ================= Điều khiển =================
  const canvas = $('game');
  const ctx = canvas.getContext('2d');
  const atk = $('attackBtn');

  canvas.addEventListener('pointerdown', (e) => {
    if (G.state !== 'playing') return;
    e.preventDefault();
    if (!G.alive) return cycleSpectate();
    if (G.joy) return;
    G.joy = { id: e.pointerId, ox: e.clientX, oy: e.clientY, dx: 0, dy: 0 };
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* bỏ qua */ }
  });
  canvas.addEventListener('pointermove', (e) => {
    const j = G.joy;
    if (!j || e.pointerId !== j.id) return;
    let dx = e.clientX - j.ox;
    let dy = e.clientY - j.oy;
    const d = Math.hypot(dx, dy);
    if (d > JOY_R) {
      // joystick "trôi" theo ngón tay
      j.ox += (dx / d) * (d - JOY_R);
      j.oy += (dy / d) * (d - JOY_R);
      dx = (dx / d) * JOY_R;
      dy = (dy / d) * JOY_R;
    }
    j.dx = dx / JOY_R;
    j.dy = dy / JOY_R;
  });
  const endJoy = (e) => {
    if (G.joy && e.pointerId === G.joy.id) G.joy = null;
  };
  canvas.addEventListener('pointerup', endJoy);
  canvas.addEventListener('pointercancel', endJoy);
  canvas.addEventListener('lostpointercapture', endJoy);

  atk.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    atk.classList.add('press');
    doAttack();
  });
  const atkUp = () => atk.classList.remove('press');
  atk.addEventListener('pointerup', atkUp);
  atk.addEventListener('pointercancel', atkUp);
  atk.addEventListener('pointerleave', atkUp);
  atk.addEventListener('contextmenu', (e) => e.preventDefault());

  // Chặn cuộn/zoom của trình duyệt khi đang chơi
  document.addEventListener('touchmove', (e) => {
    if (G.state === 'playing' && !G.q && (e.target === canvas || e.target.closest('#attackBtn'))) e.preventDefault();
  }, { passive: false });
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  document.addEventListener('dblclick', (e) => e.preventDefault());

  addEventListener('keydown', (e) => {
    if (e.target && e.target.tagName === 'INPUT') return;
    if (G.q && /^Digit[1-4]$/.test(e.code)) {
      const i = +e.code.slice(5) - 1;
      const b = $('qOpts').children[i];
      if (b) chooseAnswer(i, b);
      return;
    }
    G.keys[e.code] = true;
    if (e.code === 'Space' || e.code === 'KeyJ') {
      e.preventDefault();
      doAttack();
    }
  });
  addEventListener('keyup', (e) => {
    G.keys[e.code] = false;
  });
  addEventListener('blur', () => {
    G.keys = {};
    G.joy = null;
  });

  function doAttack() {
    if (G.state !== 'playing' || !G.alive || G.q || !G.cfg) return;
    const now = performance.now();
    if (now - G.lastAttackAt < G.cfg.swing.cooldown * 1000) return;
    G.lastAttackAt = now;
    G.localSwingAt = now;
    socket.emit('a');
  }

  function readInput() {
    let x = 0;
    let y = 0;
    if (G.joy) {
      x = G.joy.dx;
      y = G.joy.dy;
      const m = Math.hypot(x, y);
      if (m < DEAD_ZONE) {
        x = 0;
        y = 0;
      } else {
        const k = Math.min(1, (m - DEAD_ZONE) / (1 - DEAD_ZONE)) / m;
        x *= k;
        y *= k;
      }
    } else {
      const K = G.keys;
      if (K.ArrowLeft || K.KeyA) x -= 1;
      if (K.ArrowRight || K.KeyD) x += 1;
      if (K.ArrowUp || K.KeyW) y -= 1;
      if (K.ArrowDown || K.KeyS) y += 1;
      const m = Math.hypot(x, y);
      if (m > 0) {
        x /= m;
        y /= m;
      }
    }
    if (G.q || !G.alive) {
      x = 0;
      y = 0;
    }
    G.input.x = x;
    G.input.y = y;
    if (Math.hypot(x, y) > 0.08) G.facing = Math.atan2(y, x);
  }

  setInterval(() => {
    if (!socket.connected || G.state !== 'playing' || !G.inGame) return;
    readInput();
    const x = Math.round(G.input.x * 20) / 20;
    const y = Math.round(G.input.y * 20) / 20;
    const now = performance.now();
    if (x !== G.sentX || y !== G.sentY || now - G.sentAt > 1000) {
      socket.emit('i', [x, y]);
      G.sentX = x;
      G.sentY = y;
      G.sentAt = now;
    }
  }, 50);

  setInterval(() => {
    if (!socket.connected) return;
    const t0 = performance.now();
    socket.emit('ping2', t0, () => {
      G.rtt = G.rtt * 0.7 + (performance.now() - t0) * 0.3;
      setText('ping', Math.round(G.rtt) + 'ms');
    });
  }, 3000);

  function tryFullscreen() {
    const el = document.documentElement;
    const fn = el.requestFullscreen || el.webkitRequestFullscreen;
    if (!fn || document.fullscreenElement || !matchMedia('(pointer: coarse)').matches) return;
    try {
      const p = fn.call(el, { navigationUI: 'hide' });
      if (p && p.catch) p.catch(() => {});
    } catch (e) { /* bỏ qua */ }
  }

  let wakeLock = null;
  async function requestWakeLock() {
    try {
      if ('wakeLock' in navigator && !wakeLock) {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', () => (wakeLock = null));
      }
    } catch (e) { /* cần HTTPS — không sao */ }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      if (G.joined) requestWakeLock();
    } else {
      G.joy = null;
      G.keys = {};
    }
  });

  // ================= Vẽ =================
  const mm = $('minimap');
  const mctx = mm.getContext('2d');
  let W = 0;
  let H = 0;
  let DPR = 1;

  function resize() {
    DPR = Math.min(2, window.devicePixelRatio || 1);
    W = innerWidth;
    H = innerHeight;
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    const ms = Math.min(W, H) < 500 ? 84 : 112;
    mm.style.width = ms + 'px';
    mm.style.height = ms + 'px';
    mm.width = Math.round(ms * DPR);
    mm.height = Math.round(ms * DPR);
  }
  addEventListener('resize', resize);
  resize();

  function drawMinimap(focus) {
    if (!G.cfg) return;
    const s = mm.width;
    const k = s / G.cfg.mapSize;
    mctx.setTransform(1, 0, 0, 1, 0, 0);
    mctx.clearRect(0, 0, s, s);
    mctx.fillStyle = 'rgba(10,16,40,0.78)';
    mctx.fillRect(0, 0, s, s);
    const z = G.zone;
    if (z) {
      mctx.beginPath();
      mctx.rect(0, 0, s, s);
      mctx.arc(z[0] * k, z[1] * k, z[2] * k, 0, TAU);
      mctx.fillStyle = 'rgba(255,45,85,0.35)';
      mctx.fill('evenodd');
      mctx.beginPath();
      mctx.arc(z[0] * k, z[1] * k, z[2] * k, 0, TAU);
      mctx.strokeStyle = '#ff5a78';
      mctx.lineWidth = 1.5 * DPR;
      mctx.stroke();
      if (z[5] < z[2] - 1) {
        mctx.setLineDash([3 * DPR, 3 * DPR]);
        mctx.beginPath();
        mctx.arc(z[3] * k, z[4] * k, z[5] * k, 0, TAU);
        mctx.strokeStyle = '#fff';
        mctx.lineWidth = DPR;
        mctx.stroke();
        mctx.setLineDash([]);
      }
    }
    if (focus) {
      mctx.beginPath();
      mctx.arc(focus.x * k, focus.y * k, 3.4 * DPR, 0, TAU);
      mctx.fillStyle = '#ffd43b';
      mctx.fill();
      mctx.lineWidth = DPR;
      mctx.strokeStyle = '#000';
      mctx.stroke();
    }
    mctx.strokeStyle = 'rgba(255,255,255,0.25)';
    mctx.lineWidth = DPR;
    mctx.strokeRect(0.5, 0.5, s - 1, s - 1);
  }

  function drawJoystick() {
    const j = G.joy;
    ctx.beginPath();
    ctx.arc(j.ox, j.oy, JOY_R, 0, TAU);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(j.ox + j.dx * JOY_R, j.oy + j.dy * JOY_R, 24, 0, TAU);
    ctx.fillStyle = 'rgba(255,255,255,0.38)';
    ctx.fill();
  }

  // Mũi tên chỉ tới quả cầu gần nhất khi không thấy quả nào trên màn hình
  function drawOrbPointer(me, vr) {
    let best = null;
    let bd = Infinity;
    for (const o of G.orbs.values()) {
      const d = (o[1] - me.x) ** 2 + (o[2] - me.y) ** 2;
      if (d < bd) {
        bd = d;
        best = o;
      }
    }
    if (!best || S.inView(vr, best[1], best[2], -30)) return;
    const a = Math.atan2(best[2] - me.y, best[1] - me.x);
    const x = W / 2 + Math.cos(a) * (W / 2 - 40);
    const y = H / 2 + Math.sin(a) * (H / 2 - 40);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    ctx.beginPath();
    ctx.moveTo(14, 0);
    ctx.lineTo(-8, -10);
    ctx.lineTo(-8, 10);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255,201,40,0.9)';
    ctx.fill();
    ctx.restore();
    ctx.font = `800 14px ${S.FONT}`;
    ctx.fillStyle = '#ffc928';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', x - Math.cos(a) * 22, y - Math.sin(a) * 22);
  }

  function updateLiveHud(sm) {
    const el = G.elapsed + Math.min(1, (performance.now() - G.elapsedAt) / 1000);
    setText('hudTime', '⏱ ' + S.fmtTime(G.duration - el));
    const z = G.zone;
    let zm = '';
    if (z) {
      if (z[6]) zm = '⚠️ Bo đang thu hẹp!';
      else if (z[7] > 0) zm = '⭕ Bo thu hẹp sau ' + S.fmtTime(z[7]);
    }
    setText('zoneMsg', zm);
    $('zoneMsg').classList.toggle('warn', !!(z && z[6]));
    const alive = !!(sm && G.alive);
    const hp = alive ? sm[7] : 100;
    const outside = alive && !!(sm[5] & 8);
    $('hpCard').classList.toggle('hidden', hp >= 100 && !outside);
    $('hudHp').style.width = Math.max(0, hp) + '%';
    $('vignette').classList.toggle('hidden', !outside);
    atk.classList.toggle('hidden', !alive);
  }

  let lastT = performance.now();
  let hudT = 0;
  let mmT = 0;
  let lastCd = -1;

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - lastT) / 1000);
    lastT = now;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    if (G.state !== 'playing' || !G.cfg) {
      ctx.fillStyle = '#0b1020';
      ctx.fillRect(0, 0, W, H);
      return;
    }
    readInput();
    const players = G.interp.sample(INTERP_DELAY);
    const latest = G.interp.latest();
    const sm = latest ? latest.players.get(G.myId) : null;

    // Vị trí của chính mình: dự đoán trước để điều khiển không bị trễ
    let meP = null;
    if (sm && G.alive) {
      const lv = sm[4];
      const swinging = G.localSwingAt >= 0;
      const sp = sm[5] & 1 || G.q ? 0 : S.speedOf(lv) * (swinging ? G.cfg.swing.moveFactor : 1);
      const lead = Math.min(0.25, (now - latest.recv) / 1000 + G.rtt / 2000);
      const M = G.cfg.mapSize;
      const tx = S.clamp(sm[1] + G.input.x * sp * lead, 0, M);
      const ty = S.clamp(sm[2] + G.input.y * sp * lead, 0, M);
      if (!G.disp || Math.hypot(tx - G.disp.x, ty - G.disp.y) > 220) G.disp = { x: tx, y: ty };
      else {
        const k = 1 - Math.exp(-dt * 18);
        G.disp.x += (tx - G.disp.x) * k;
        G.disp.y += (ty - G.disp.y) * k;
      }
      let sw = 0;
      if (swinging) {
        const p = (now - G.localSwingAt) / (G.cfg.swing.duration * 1000);
        if (p >= 1) G.localSwingAt = -1;
        else sw = Math.max(1, p * 100);
      }
      meP = { id: G.myId, x: G.disp.x, y: G.disp.y, f: G.facing, lv, fl: sm[5], sw, hp: sm[7] };
    } else {
      G.disp = null;
    }

    const cam = meP || spectateTarget(players) || { x: G.cfg.mapSize / 2, y: G.cfg.mapSize / 2, lv: 1 };
    const viewSize = 620 + S.swordOf(cam.lv || 1) * 2;
    const scale = Math.min(W, H) / viewSize;
    const view = { cx: cam.x, cy: cam.y, scale, w: W, h: H };
    const t = now / 1000;

    ctx.fillStyle = '#070a18';
    ctx.fillRect(0, 0, W, H);
    ctx.setTransform(scale * DPR, 0, 0, scale * DPR, (W / 2 - cam.x * scale) * DPR, (H / 2 - cam.y * scale) * DPR);
    S.drawMap(ctx, view);
    S.drawZone(ctx, view, G.zone);
    const vr = S.viewRect(view);
    for (const o of G.orbs.values()) if (S.inView(vr, o[1], o[2], 40)) S.drawOrb(ctx, o, t);
    for (const p of players) {
      if (meP && p.id === G.myId) continue;
      const reach = S.radiusOf(p.lv) + S.swordOf(p.lv);
      if (!S.inView(vr, p.x, p.y, reach + 40)) continue;
      S.drawPlayer(ctx, p, G.roster.get(p.id) || UNKNOWN, { scale, t, me: false });
    }
    if (meP) S.drawPlayer(ctx, meP, G.roster.get(G.myId) || UNKNOWN, { scale, t, me: true });

    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    if (meP) drawOrbPointer(meP, vr);
    if (G.joy) drawJoystick();

    const cd = S.clamp(1 - (now - G.lastAttackAt) / (G.cfg.swing.cooldown * 1000), 0, 1);
    const cdr = Math.round(cd * 20) / 20;
    if (cdr !== lastCd) {
      lastCd = cdr;
      atk.style.setProperty('--cd', cdr);
    }
    if (now - hudT > 200) {
      hudT = now;
      updateLiveHud(sm);
    }
    if (now - mmT > 150) {
      mmT = now;
      drawMinimap(meP || cam);
    }
  }
  requestAnimationFrame(frame);

  // Chỉ dùng khi test tự động: mở /?debug
  if (/[?&]debug\b/.test(location.search)) window.__pa = { G, socket };

  // Tải lại trang giữa trận -> tự vào lại
  if (G.name && sess.get('pa_active')) {
    G.wantJoin = true;
    socket.connect();
  }
})();
