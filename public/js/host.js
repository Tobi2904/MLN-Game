(() => {
  'use strict';
  const S = window.Shared;
  const $ = (id) => document.getElementById(id);
  const UNKNOWN = { name: '…', color: '#adb5bd' };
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
    lb: null,
  };

  const SECTIONS = ['hKey', 'hLobby', 'hGame', 'hEnd'];
  function show(id) {
    for (const s of SECTIONS) $(s).classList.toggle('hidden', s !== id);
    if (id === 'hGame') resize();
    if (id === 'hEnd') $('hEnd').scrollTop = 0;
  }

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
    s.on('connect', () => $('conn').classList.add('hidden'));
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
    s.on('ended', (res) => {
      H.state = 'ended';
      renderEnd(res);
      show('hEnd');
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
    H.lb = null;
    $('hFeed').textContent = '';
    $('hLb').textContent = '';
    if (d.state === 'lobby') show('hLobby');
    else if (d.state === 'playing') show('hGame');
    else {
      if (d.results) renderEnd(d.results);
      show('hEnd');
    }
  }

  function setRoster(list) {
    H.roster.clear();
    for (const r of list) H.roster.set(r[0], { name: r[1], color: r[2], on: r[3] });
    $('hCount').textContent = H.roster.size;
    const chips = $('hChips');
    chips.textContent = '';
    for (const [id, r] of H.roster) {
      const c = S.el('span', 'chip', r.name);
      c.style.setProperty('--c', r.color);
      if (!r.on) c.classList.add('off');
      if (!H.seen.has(id)) {
        c.classList.add('new');
        H.seen.add(id);
      }
      chips.appendChild(c);
    }
    $('startBtn').disabled = H.roster.size === 0;
  }

  function renderQStatus(st) {
    const el = $('qStatus');
    el.textContent = '';
    if (!st) return;
    el.append(S.el('div', st.count ? 'ok' : 'bad', st.count ? `📚 Đã nạp ${st.count} câu hỏi` : '⚠️ Chưa có câu hỏi nào'));
    for (const e of st.errors || []) el.append(S.el('div', 'bad small', '• ' + e));
  }

  function onSnap(m) {
    if (H.state !== 'playing') return;
    H.interp.push(m);
    H.zone = m.z;
    H.elapsed = m.e;
    H.elapsedAt = performance.now();
    if (m.oa) for (const o of m.oa) H.orbs.set(o[0], o);
    if (m.od) for (const id of m.od) H.orbs.delete(id);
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
      const dot = S.el('i');
      dot.style.background = info.color;
      li.append(
        S.el('span', 'rk', i + 1),
        dot,
        S.el('span', 'nm', info.name),
        S.el('span', 'lv', 'Lv' + r[3]),
        S.el('span', 'k', '⚔️' + r[2]),
        S.el('span', 'xp', r[1])
      );
      ol.appendChild(li);
    });
  }

  function onKill(k) {
    const line = S.el('div', 'feed-line');
    const v = S.el('b', null, k.v);
    v.style.color = k.vc;
    if (k.cause === 'zone') {
      line.append(v, document.createTextNode(' bị vòng bo nuốt chửng 🌀'));
    } else {
      const a = S.el('b', null, k.k);
      a.style.color = k.kc;
      line.append(a, document.createTextNode(' ⚔️ hạ gục '), v);
    }
    const feed = $('hFeed');
    feed.prepend(line);
    while (feed.children.length > 8) feed.lastChild.remove();
  }

  function renderEnd(res) {
    S.renderPodium($('hPodium'), res.ranking);
    S.renderAwards($('hAwards'), res.awards);
    const ol = $('hRest');
    ol.textContent = '';
    res.ranking.slice(3, 13).forEach((r) => {
      const li = S.el('li');
      li.append(S.el('span', 'rk', '#' + r.place), S.el('span', 'nm', r.name), S.el('span', 'xp', `${r.xp} XP · ⚔️ ${r.kills} · ✅ ${r.correct}`));
      ol.appendChild(li);
    });
  }

  // ================= Nút điều khiển =================
  $('startBtn').addEventListener('click', () => {
    const minutes = +$('durSel').value;
    H.socket.emit('host:start', { minutes }, (r) => {
      if (!r || !r.ok) alert((r && r.error) || 'Không bắt đầu được');
    });
  });
  $('reloadBtn').addEventListener('click', () => H.socket.emit('host:reload', null, renderQStatus));
  $('endBtn').addEventListener('click', () => {
    if (confirm('Kết thúc trận ngay bây giờ?')) H.socket.emit('host:end', null, () => {});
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
    if (z) {
      if (z[6]) zm = '⚠️ Bo đang thu hẹp!';
      else if (z[7] > 0) zm = '⭕ Bo thu hẹp sau ' + S.fmtTime(z[7]);
      else zm = '🔥 Vòng bo cuối cùng!';
    }
    $('hZone').textContent = zm;
    $('hZone').classList.toggle('warn', !!(z && z[6]));
    const late = H.respawnWindow - el;
    $('hPhase').textContent = late > 0 ? `💫 Còn được hồi sinh: ${S.fmtTime(late)}` : '☠️ Từ giờ bị hạ là bị loại!';
    $('lateQr').classList.toggle('hidden', late <= 0);
    if (late > 0) $('lateLeft').textContent = S.fmtTime(late);
  }

  function frame(now) {
    requestAnimationFrame(frame);
    if (H.state !== 'playing' || !H.cfg) return;
    if (!W) resize();
    const M = H.cfg.mapSize;
    const scale = Math.min(W, Hh) / (M * 1.03);
    const view = { cx: M / 2, cy: M / 2, scale, w: W, h: Hh };
    const t = now / 1000;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.fillStyle = '#070a18';
    ctx.fillRect(0, 0, W, Hh);
    ctx.setTransform(scale * DPR, 0, 0, scale * DPR, (W / 2 - (M / 2) * scale) * DPR, (Hh / 2 - (M / 2) * scale) * DPR);
    S.drawMap(ctx, view);
    S.drawZone(ctx, view, H.zone);
    for (const o of H.orbs.values()) S.drawOrb(ctx, o, t);
    const players = H.interp.sample(110);
    const leader = H.lb && H.lb.top.find((r) => r[4]);
    for (const p of players) {
      S.drawPlayer(ctx, p, H.roster.get(p.id) || UNKNOWN, { scale, t, me: false });
      if (leader && p.id === leader[0]) {
        ctx.font = `${24 / scale}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText('👑', p.x, p.y - S.radiusOf(p.lv) - 26 / scale);
      }
    }
    if (now - hudT > 250) {
      hudT = now;
      updateHud();
    }
  }
  requestAnimationFrame(frame);
})();
