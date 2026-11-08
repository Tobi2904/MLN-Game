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
    s.on('settings', (d) => onSettings(d));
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
    if (d.state !== 'lobby') closeSettings();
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

  // ================= Cài đặt trận =================
  const sec = (v) => `${String(v).replace('.', ',')} giây`;
  const pct = (v) => `${Math.round(v * 100)}%`;
  const SET_GROUPS = [
    ['A', 'Bản đồ và câu hỏi', 'expand', [
      ['mapSize', 'Kích thước bản đồ', (v) => `${v} · ${v < 1900 ? 'nhỏ' : v <= 2800 ? 'vừa' : 'lớn'}`, () => 'Bản đồ nhỏ thì mọi người gặp nhau nhiều hơn'],
      ['orbDensity', 'Mật độ câu hỏi', (v) => `×${v.toFixed(1).replace('.', ',')}`, () => 'Số bong bóng câu hỏi trên bản đồ'],
    ]],
    ['A', 'Kiếm', 'sword', [
      ['swordBase', 'Độ dài kiếm lúc đầu', (v) => String(v), () => 'Kiếm ngắn thì phải trả lời câu hỏi để lên cấp mới chém xa'],
      ['swordPerLevel', 'Kiếm dài thêm mỗi cấp', (v) => `+${v}`, () => 'Càng lớn thì trả lời câu hỏi càng có lợi'],
      ['killMinXp', 'XP tối thiểu khi hạ gục', (v) => `${v} XP`, () => 'Mỗi câu trả lời đúng được 40 XP'],
    ]],
    ['B', 'Bất tử', 'shield', [
      ['answerShield', 'Sau khi trả lời câu hỏi', (v) => (v ? sec(v) : 'Tắt'), () => 'Chém người khác thì mất khiên ngay'],
      ['spawnShield', 'Lúc mới vào hoặc hồi sinh', (v) => (v ? sec(v) : 'Tắt'), () => ''],
    ]],
    ['B', 'Hồi sinh', 'refresh', [
      ['respawnWindow', 'Được hồi sinh trong', (v) => (v ? `${pct(v)} đầu trận` : 'Tắt'), (v) => {
        const m = +$('durSel').value;
        const s = Math.round(v * m * 60);
        return v ? `Với trận ${m} phút: ${Math.floor(s / 60)} phút ${s % 60 ? (s % 60) + ' giây ' : ''}đầu. Sau đó chết là bị loại` : 'Chết là bị loại luôn';
      }],
      ['respawnDelay', 'Thời gian chờ hồi sinh', sec, () => ''],
      ['respawnKeepXp', 'Giữ lại XP khi hồi sinh', pct, () => ''],
    ]],
    ['B', 'Kết thúc', 'trophy', [
      ['finaleSec', 'Màn ăn mừng người thắng', (v) => (v ? sec(v) : 'Tắt'), () => ''],
    ]],
  ];
  const SET_FIELDS = new Map();
  const SetUI = { data: null, open: false, raf: 0 };

  for (const [col, title, icon, fields] of SET_GROUPS) {
    const g = S.el('fieldset', 'set-group');
    const lg = S.el('legend');
    lg.append(S.icon(icon), document.createTextNode(title));
    g.append(lg);
    for (const [k, label, fmt, hint] of fields) {
      const wrap = S.el('div', 'set-field');
      const top = S.el('div', 'set-top');
      const lab = S.el('label', null, label);
      lab.htmlFor = 'set_' + k;
      const out = S.el('output', 'set-val');
      const def = S.el('button', 'set-def');
      def.type = 'button';
      top.append(lab, def, out);
      const input = document.createElement('input');
      input.type = 'range';
      input.id = 'set_' + k;
      const h = S.el('div', 'set-hint');
      wrap.append(top, input, h);
      g.append(wrap);
      const f = { input, out, def, h, fmt, hint };
      SET_FIELDS.set(k, f);
      input.addEventListener('input', () => {
        paintField(k);
        $('setMsg').textContent = '';
      });
      def.addEventListener('click', () => {
        input.value = SetUI.data.defaults[k];
        paintField(k);
      });
    }
    $(col === 'A' ? 'setColA' : 'setColB').append(g);
  }

  function paintField(k) {
    const f = SET_FIELDS.get(k);
    const v = +f.input.value;
    const d = SetUI.data && SetUI.data.defaults[k];
    f.out.textContent = f.fmt(v);
    const changed = d !== undefined && Math.abs(v - d) > 1e-9;
    f.def.textContent = changed ? `Mặc định ${f.fmt(d)}` : '';
    f.def.hidden = !changed;
    f.def.title = 'Đặt lại về mặc định';
    f.h.textContent = f.hint(v);
    f.input.style.setProperty('--p', ((v - +f.input.min) / (+f.input.max - +f.input.min)) * 100 + '%');
  }

  function fillForm(values) {
    for (const [k, f] of SET_FIELDS) {
      const [min, max, step] = SetUI.data.limits[k];
      Object.assign(f.input, { min, max, step });
      f.input.value = values[k];
      paintField(k);
    }
  }

  function formValues() {
    const v = {};
    for (const [k, f] of SET_FIELDS) v[k] = +f.input.value;
    return v;
  }

  function renderSummary() {
    const el = $('setSummary');
    el.textContent = '';
    if (!SetUI.data) return;
    const v = SetUI.data.values;
    const items = [
      ['expand', `Bản đồ ${v.mapSize}`],
      ['question', `Câu hỏi ×${v.orbDensity.toFixed(1).replace('.', ',')}`],
      ['sword', `Kiếm ${v.swordBase} +${v.swordPerLevel}/cấp`],
      ['shield', `Khiên ${String(v.answerShield).replace('.', ',')}s`],
      ['refresh', v.respawnWindow ? `Hồi sinh ${pct(v.respawnWindow)}` : 'Không hồi sinh'],
    ];
    for (const [ic, t] of items) el.append(S.iconText('span', 'set-chip', ic, t));
  }

  function onSettings(d) {
    SetUI.data = d;
    renderSummary();
    if (!SetUI.open) fillForm(d.values);
  }

  function openSettings() {
    if (!SetUI.data) return;
    fillForm(SetUI.data.values);
    $('setMsg').textContent = '';
    $('setModal').classList.remove('hidden');
    SetUI.open = true;
    drawPreviewLoop();
    $('set_mapSize').focus();
  }
  function closeSettings() {
    $('setModal').classList.add('hidden');
    SetUI.open = false;
    cancelAnimationFrame(SetUI.raf);
  }

  $('setBtn').addEventListener('click', openSettings);
  $('setSummary').addEventListener('click', openSettings);
  $('setClose').addEventListener('click', closeSettings);
  $('setCancel').addEventListener('click', closeSettings);
  $('setModal').addEventListener('pointerdown', (e) => {
    if (e.target === $('setModal')) closeSettings();
  });
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && SetUI.open) closeSettings();
  });
  $('durSel').addEventListener('change', () => SET_FIELDS.has('respawnWindow') && SetUI.data && paintField('respawnWindow'));

  $('setForm').addEventListener('submit', (e) => {
    e.preventDefault();
    $('setMsg').textContent = 'Đang lưu…';
    H.socket.emit('host:settings', { values: formValues() }, (r) => {
      if (!r || !r.ok) {
        $('setMsg').textContent = (r && r.error) || 'Không lưu được';
        return;
      }
      SetUI.data = r.settings;
      renderSummary();
      closeSettings();
      Sfx.play('tap');
      if (!r.saved) alert('Đã áp dụng nhưng không ghi được file cài đặt: khởi động lại máy chủ sẽ về mặc định.');
    });
  });
  $('setReset').addEventListener('click', () => {
    H.socket.emit('host:settings', { reset: true }, (r) => {
      if (!r || !r.ok) {
        $('setMsg').textContent = (r && r.error) || 'Không khôi phục được';
        return;
      }
      SetUI.data = r.settings;
      fillForm(r.settings.values);
      renderSummary();
      $('setMsg').textContent = 'Đã khôi phục mặc định';
    });
  });

  // Xem trước: linh vật cấp 1 / 5 / 10 vung kiếm, cùng một tỉ lệ để so độ dài
  function drawPreviewLoop() {
    cancelAnimationFrame(SetUI.raf);
    const step = () => {
      if (!SetUI.open) return;
      drawPreview();
      SetUI.raf = requestAnimationFrame(step);
    };
    step();
  }
  function drawPreview() {
    const cv = $('setPreview');
    if (!H.cfg || !cv.clientWidth) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const W = cv.clientWidth;
    const Hh = cv.clientHeight;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(Hh * dpr)) {
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(Hh * dpr);
    }
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, Hh);
    const v = formValues();
    const saved = S.cfg;
    S.cfg = { ...H.cfg, player: { ...H.cfg.player, baseSword: v.swordBase, swordPerLevel: v.swordPerLevel } };
    try {
      const levels = [1, 5, 10];
      const rowH = Hh / levels.length;
      const x0 = 46;
      const maxReach = Math.max(...levels.map((L) => S.radiusOf(L) + S.swordOf(L)));
      const r10 = S.radiusOf(levels[levels.length - 1]);
      // linh vật cao ~116 đơn vị khung (66 phía trên tâm, 50 phía dưới tính cả bóng), 1 đơn vị = r/36
      const sc = Math.min(1.2, (W - x0 - 22) / maxReach, (rowH - 32) / ((116 / 36) * r10));
      const arc = H.cfg.swing.arc;
      const t = performance.now() / 1000;
      levels.forEach((L, i) => {
        const top = i * rowH;
        const reach = Math.round(S.radiusOf(L) + S.swordOf(L));
        ctx.font = `800 13px ${S.FONT}`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillStyle = S.C.ink;
        ctx.fillText(`Cấp ${L}`, 8, top + 8);
        ctx.font = `600 12px ${S.FONT}`;
        ctx.fillStyle = '#4a4f7d';
        ctx.fillText(`tầm chém ${reach}`, 62, top + 9);
        if (i) {
          ctx.fillStyle = '#dde3fb';
          ctx.fillRect(8, top, W - 16, 1.5);
        }
        ctx.save();
        ctx.translate(x0, top + 28 + (66 / 36) * S.radiusOf(L) * sc);
        // Vạch tầm chém
        ctx.beginPath();
        ctx.arc(0, 0, reach * sc, -0.32, 0.32);
        ctx.setLineDash([5, 5]);
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = S.C.coral;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.scale(sc, sc);
        // Hướng mặt lệch lên để kiếm lúc nghỉ nằm ngang, không vẽ vệt chém
        S.drawPlayer(ctx, { id: -100 - L, x: 0, y: 0, f: arc * 0.85, lv: L, sw: 0, fl: 0, hp: 100, mv: false },
          { name: '', color: '#ff5a5f', skin: 0 }, { t, scale: sc, names: false, me: false });
        ctx.restore();
      });
    } finally {
      S.cfg = saved;
    }
  }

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
