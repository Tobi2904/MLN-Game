(() => {
  'use strict';
  const S = window.Shared;
  const SP = window.Sprites;
  const Sfx = window.Sfx.init('pa_host_sound', 0.9);
  const Music = Sfx.music.init('pa_host_music');
  const $ = (id) => document.getElementById(id);
  const UNKNOWN = { name: '…', color: '#9aa3c7', skin: 0 };
  const store = {
    get(k) {
      try { return localStorage.getItem(k); } catch (e) { return null; }
    },
    set(k, v) {
      try { localStorage.setItem(k, v); } catch (e) { /* bỏ qua */ }
    },
  };

  const H = {
    socket: null,
    cfg: null,
    state: 'none',
    duration: 900,
    elapsed: 0,
    elapsedAt: 0,
    respawnWindow: 180,
    roster: new Map(),
    seen: new Set(),
    orbs: new Map(),
    zone: null,
    interp: S.createInterp(),
    fx: S.createFx(),
    lb: null,
    victory: null,
    cam: null,
    lastShrink: 0,
  };
  const confetti = S.createConfetti($('confetti'));

  // ================= Âm thanh =================
  function syncMusic() {
    if (H.state === 'playing' && Music.on) Music.start();
    else Music.stop();
  }
  addEventListener('pointerdown', () => {
    Sfx.unlock();
    syncMusic();
  }, { capture: true, passive: true });
  function renderToggles() {
    for (const b of document.querySelectorAll('.sound-toggle')) {
      b.querySelector('use').setAttribute('href', '/img/icons.svg#' + (Sfx.muted ? 'mute' : 'volume'));
      b.classList.toggle('off', Sfx.muted);
    }
    for (const b of document.querySelectorAll('.music-toggle')) b.classList.toggle('off', !Music.on);
  }
  for (const b of document.querySelectorAll('.sound-toggle')) {
    b.addEventListener('click', () => {
      Sfx.toggle();
      renderToggles();
    });
  }
  for (const b of document.querySelectorAll('.music-toggle')) {
    b.addEventListener('click', () => {
      Music.toggle();
      syncMusic();
      renderToggles();
    });
  }
  renderToggles();

  const SECTIONS = ['hKey', 'hLobby', 'hGame', 'hEnd'];
  function show(id) {
    for (const s of SECTIONS) $(s).classList.toggle('hidden', s !== id);
    if (id === 'hGame') resize();
    if (id === 'hEnd') $('hEnd').scrollTop = 0;
    syncMusic();
  }

  const brand = $('hBrand');
  [0, 5, 7, 1, 3].forEach((i, k) => {
    const im = SP.img(i, ['#ffc93c', '#2ed3a0', '#ff5a5f', '#f15bb5', '#00bbf9'][k], 'mascot');
    im.style.setProperty('--i', k);
    brand.appendChild(im);
  });

  // ================= Kết nối =================
  const params = new URLSearchParams(location.search);
  let key = params.get('key') || store.get('pa_hostkey') || '';
  if (params.get('key')) history.replaceState(null, '', location.pathname); // giấu mã khỏi thanh địa chỉ khi chiếu

  function showKeyForm(err) {
    show('hKey');
    $('keyErr').textContent = err || '';
    $('keyInput').focus();
  }

  $('keyForm').addEventListener('submit', (e) => {
    e.preventDefault();
    Sfx.unlock();
    key = $('keyInput').value.trim();
    if (key) connect(key);
  });

  function connect(k) {
    if (H.socket) {
      H.socket.removeAllListeners();
      H.socket.disconnect();
    }
    const s = io({ auth: { role: 'host', key: k } });
    H.socket = s;
    s.on('hostError', (msg) => {
      store.set('pa_hostkey', '');
      showKeyForm(msg);
    });
    s.on('connect', () => { S.checkVersion(); $('conn').classList.add('hidden'); });
    s.on('disconnect', (reason) => {
      if (reason !== 'io server disconnect') $('conn').classList.remove('hidden');
    });
    s.on('init', (d) => {
      store.set('pa_hostkey', k);
      onInit(d);
    });
    s.on('roster', setRoster);
    s.on('s', onSnap);
    s.on('lb', onLb);
    s.on('kill', onKill);
    s.on('victory', (v) => {
      H.state = 'finale';
      showVictory(v, true);
      syncMusic();
    });
    s.on('ended', (res) => {
      H.state = 'ended';
      hideVictory();
      renderEnd(res);
      show('hEnd');
      S.revealPodium($('hPodium'), Sfx);
    });
    s.on('questions', renderQStatus);
    s.on('stats', (st) => {
      $('hStats').textContent = `Kết nối ${st.connected}/${st.players} · tick ${st.tickAvg}ms (max ${st.tickMax}) · RAM ${st.mem}MB`;
    });
  }

  if (key) connect(key);
  else showKeyForm();

  fetch('/info')
    .then((r) => r.json())
    .then((d) => ($('joinUrl').textContent = d.joinUrl.replace(/\/$/, '')))
    .catch(() => {});

  // ================= Dữ liệu =================
  function onInit(d) {
    const prev = H.state;
    H.cfg = d.cfg;
    S.setConfig(d.cfg);
    H.state = d.state;
    H.duration = d.duration;
    H.elapsed = d.elapsed;
    H.elapsedAt = performance.now();
    H.respawnWindow = d.respawnWindow;
    setRoster(d.roster);
    H.orbs.clear();
    for (const o of d.orbs) H.orbs.set(o[0], o);
    H.zone = d.zone;
    H.interp.clear();
    H.fx.clear();
    H.lb = null;
    H.cam = null;
    hideVictory();
    $('hFeed').textContent = '';
    $('hLb').textContent = '';
    if (d.state === 'lobby') show('hLobby');
    else if (d.state === 'playing' || d.state === 'finale') {
      show('hGame');
      if (d.victory) showVictory(d.victory, false);
      if (prev === 'lobby' && d.state === 'playing') Sfx.play('start');
    } else {
      if (d.results) renderEnd(d.results);
      $('hPodium').classList.add('reveal', 'instant');
      show('hEnd');
    }
  }

  function setRoster(list) {
    H.roster.clear();
    for (const r of list) H.roster.set(r[0], { name: r[1], color: r[2], on: r[3], skin: r[4] || 0 });
    $('hCount').textContent = H.roster.size;
    const chips = $('hChips');
    const empty = $('hEmpty');
    chips.textContent = '';
    chips.appendChild(empty);
    empty.classList.toggle('hidden', H.roster.size > 0);
    let fresh = false;
    for (const [id, r] of H.roster) {
      const c = S.el('span', 'chip');
      c.style.setProperty('--c', r.color);
      c.append(SP.img(r.skin, r.color, 'mascot'), S.el('span', null, r.name));
      if (!r.on) c.classList.add('off');
      if (!H.seen.has(id)) {
        c.classList.add('new');
        H.seen.add(id);
        fresh = true;
      }
      chips.appendChild(c);
    }
    if (fresh && H.state === 'lobby') Sfx.play('join');
    $('startBtn').disabled = H.roster.size === 0;
  }

  function renderQStatus(st) {
    const el = $('qStatus');
    el.textContent = '';
    if (!st) return;
    el.append(S.iconText('div', st.count ? 'ok' : 'bad', st.count ? 'book' : 'cross', st.count ? `Đã nạp ${st.count} câu hỏi` : 'Chưa có câu hỏi nào'));
    for (const e of st.errors || []) el.append(S.el('div', 'bad small', '• ' + e));
  }

  function onSnap(m) {
    if (H.state !== 'playing' && H.state !== 'finale') return;
    H.interp.push(m);
    H.zone = m.z;
    H.elapsed = m.e;
    H.elapsedAt = performance.now();
    if (m.oa) for (const o of m.oa) H.orbs.set(o[0], o);
    if (m.od) for (const id of m.od) H.orbs.delete(id);
    if (m.z[6] && !H.lastShrink && H.state === 'playing') Sfx.play('zone');
    H.lastShrink = m.z[6];
    Music.setIntensity(m.z[6] ? 1 : m.z[7] <= 0 ? 2 : 0);
  }

  function onLb(d) {
    H.lb = d;
    $('hAlive').textContent = d.alive;
    $('hTotal').textContent = d.total;
    const ol = $('hLb');
    ol.textContent = '';
    d.top.forEach((r, i) => {
      const info = H.roster.get(r[0]) || UNKNOWN;
      const li = S.el('li', r[4] ? '' : 'dead');
      const k = S.el('span', 'k');
      k.append(S.icon('sword'), document.createTextNode(String(r[2])));
      li.append(
        S.el('span', 'rk', i + 1),
        SP.img(info.skin, info.color, 'mascot'),
        S.el('span', 'nm', info.name),
        S.el('span', 'lv', 'Lv' + r[3]),
        k,
        S.el('span', 'xp', r[1])
      );
      ol.appendChild(li);
    });
  }

  function onKill(k) {
    const line = S.el('div', 'feed-line');
    const v = S.el('b', null, k.v);
    v.style.setProperty('--c', k.vc);
    if (k.cause === 'zone') {
      line.append(v, document.createTextNode(' bị vòng bo nuốt chửng'));
    } else {
      const a = S.el('b', null, k.k);
      a.style.setProperty('--c', k.kc);
      line.append(a, document.createTextNode(' hạ gục '), v);
    }
    const feed = $('hFeed');
    feed.prepend(line);
    while (feed.children.length > 8) feed.lastChild.remove();
    const l = H.interp.latest();
    const p = l && l.players.get(k.vid);
    if (p) H.fx.burst(p[1], p[2], k.vc, true);
    Sfx.play('hit');
  }

  // ================= Màn chiến thắng =================
  let vTimer = null;
  function showVictory(v, fresh) {
    H.victory = v;
    $('vTitle').textContent = 'Chiến thắng!';
    $('vMascot').src = SP.uri(v.skin || 0, v.color);
    $('vName').textContent = v.name;
    $('vSub').textContent = v.reason === 'last' ? 'Người trụ lại cuối cùng' : `Dẫn đầu khi kết thúc · ${v.xp} XP · ${v.kills} lần hạ gục`;
    const el = $('victory');
    el.classList.remove('hidden', 'go');
    void el.offsetWidth;
    el.classList.add('go');
    clearTimeout(vTimer);
    if (fresh) {
      Sfx.play('victory');
      vTimer = setTimeout(() => confetti.start(v.ms ? v.ms - 900 : 4500), 900);
    } else confetti.start(2500);
  }
  function hideVictory() {
    clearTimeout(vTimer);
    H.victory = null;
    $('victory').classList.add('hidden');
    $('victory').classList.remove('go');
  }

  function renderEnd(res) {
    S.renderPodium($('hPodium'), res.ranking);
    S.renderAwards($('hAwards'), res.awards);
    const ol = $('hRest');
    ol.textContent = '';
    res.ranking.slice(3, 13).forEach((r) => {
      const li = S.el('li');
      const meta = S.el('span', 'xp');
      meta.append(document.createTextNode(`${r.xp} XP · `), S.icon('sword'), document.createTextNode(` ${r.kills} · `), S.icon('check'), document.createTextNode(` ${r.correct}`));
      li.append(S.el('span', 'rk', '#' + r.place), SP.img(r.skin || 0, r.color, 'mascot'), S.el('span', 'nm', r.name), meta);
      ol.appendChild(li);
    });
  }

  // ================= Nút điều khiển =================
  $('startBtn').addEventListener('click', () => {
    Sfx.unlock();
    const minutes = +$('durSel').value;
    H.socket.emit('host:start', { minutes }, (r) => {
      if (!r || !r.ok) alert((r && r.error) || 'Không bắt đầu được');
    });
  });
  $('reloadBtn').addEventListener('click', () => H.socket.emit('host:reload', null, renderQStatus));
  $('endBtn').addEventListener('click', () => {
    if (H.state === 'finale' || confirm('Kết thúc trận ngay bây giờ?')) H.socket.emit('host:end', null, () => {});
  });
  $('resetBtn').addEventListener('click', () => H.socket.emit('host:reset', null, () => {}));

  // Phím F: bật/tắt toàn màn hình
  addEventListener('keydown', (e) => {
    if (e.target && /INPUT|SELECT/.test(e.target.tagName)) return;
    if (e.code === 'KeyF') {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      else document.documentElement.requestFullscreen().catch(() => {});
    }
  });

  // ================= Vẽ bản đồ toàn trận =================
  const canvas = $('hCanvas');
  const ctx = canvas.getContext('2d');
  let W = 0;
  let Hh = 0;
  let DPR = 1;
  function resize() {
    const wrap = canvas.parentElement;
    DPR = Math.min(2, window.devicePixelRatio || 1);
    W = wrap.clientWidth;
    Hh = wrap.clientHeight;
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(Hh * DPR);
    canvas.style.width = W + 'px';
    canvas.style.height = Hh + 'px';
  }
  addEventListener('resize', resize);

  let hudT = 0;
  function updateHud() {
    const el = H.elapsed + Math.min(1, (performance.now() - H.elapsedAt) / 1000);
    $('hTimer').textContent = S.fmtTime(H.duration - el);
    const z = H.zone;
    let zm = '';
    if (H.state === 'finale') zm = 'Trận đấu đã kết thúc';
    else if (z) {
      if (z[6]) zm = 'Bo đang thu hẹp!';
      else if (z[7] > 0) zm = 'Bo thu hẹp sau ' + S.fmtTime(z[7]);
      else zm = 'Vòng bo cuối cùng!';
    }
    $('hZone').textContent = zm;
    $('hZone').classList.toggle('warn', !!(z && z[6]) && H.state === 'playing');
    const late = H.state === 'finale' ? 0 : H.respawnWindow - el;
    $('hPhase').textContent = H.state === 'finale' ? '' : late > 0 ? `Còn được hồi sinh: ${S.fmtTime(late)}` : 'Từ giờ bị hạ là bị loại!';
    $('hPhase').classList.toggle('warn', late <= 0);
    $('lateQr').classList.toggle('hidden', late <= 0);
    if (late > 0) $('lateLeft').textContent = S.fmtTime(late);
  }

  let lastT = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - lastT) / 1000);
    lastT = now;
    if ((H.state !== 'playing' && H.state !== 'finale') || !H.cfg) return;
    if (!W) resize();
    const M = H.cfg.mapSize;
    const players = H.interp.sample(110);

    // Camera: cả bản đồ; khi có người thắng thì lướt tới và phóng to vào người đó
    const z = H.zone;
    const half = Math.min(M / 2, z ? Math.max(z[2], z[5], 380) + 70 : M / 2) * 1.03;
    let goal = {
      x: z ? S.clamp(z[0], half, M - half) : M / 2,
      y: z ? S.clamp(z[1], half, M - half) : M / 2,
      s: Math.min(W, Hh) / (half * 2),
    };
    if (half >= (M / 2) * 1.03) goal = { x: M / 2, y: M / 2, s: Math.min(W, Hh) / (M * 1.03) };
    let rate = 1.2;
    if (H.victory) {
      const w = players.find((p) => p.id === H.victory.id);
      if (w) goal = { x: w.x, y: w.y, s: Math.min(W, Hh) / 540 };
      rate = 3.5;
    }
    if (!H.cam) H.cam = { ...goal };
    const k = 1 - Math.exp(-dt * rate);
    H.cam.x += (goal.x - H.cam.x) * k;
    H.cam.y += (goal.y - H.cam.y) * k;
    H.cam.s += (goal.s - H.cam.s) * k;
    const scale = H.cam.s;
    const view = { cx: H.cam.x, cy: H.cam.y, scale, w: W, h: Hh };
    const t = now / 1000;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.fillStyle = S.C.blue;
    ctx.fillRect(0, 0, W, Hh);
    ctx.setTransform(scale * DPR, 0, 0, scale * DPR, (W / 2 - H.cam.x * scale) * DPR, (Hh / 2 - H.cam.y * scale) * DPR);
    S.drawMap(ctx, view);
    S.drawZone(ctx, view, H.zone);
    const vr = S.viewRect(view);
    for (const o of H.orbs.values()) if (S.inView(vr, o[1], o[2], 40)) S.drawOrb(ctx, o, t);
    const leader = H.lb && H.lb.top.find((r) => r[4]);
    const crownId = H.victory ? H.victory.id : leader ? leader[0] : null;
    players.sort((a, b) => a.y - b.y);
    for (const p of players) {
      S.drawPlayer(ctx, p, H.roster.get(p.id) || UNKNOWN, { scale, t, me: false });
      if (p.id === crownId) {
        const r = S.radiusOf(p.lv);
        S.drawCrown(ctx, p.x, p.y - (r / 36) * 52 - 30 / scale, 26 / scale);
      }
    }
    H.fx.update(dt);
    H.fx.draw(ctx, scale);
    if (now - hudT > 250) {
      hudT = now;
      updateHud();
    }
  }
  requestAnimationFrame(frame);
})();
