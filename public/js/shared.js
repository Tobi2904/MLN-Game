/* Dùng chung cho màn hình người chơi và màn hình máy chiếu */
(function (global) {
  'use strict';
  const TAU = Math.PI * 2;
  const S = { cfg: null, TAU };

  // Bảng màu của game
  const C = (S.C = {
    ink: '#1b1d3a',
    blue: '#3156f5',
    blueDeep: '#2340c9',
    sun: '#ffc93c',
    coral: '#ff5a5f',
    mint: '#2ed3a0',
    floor: '#eef1ff',
    floor2: '#e2e8ff',
    line: '#d0d9ff',
    white: '#ffffff',
  });

  S.FONT = '"Be Vietnam Pro", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  S.DISPLAY = '"Dela Gothic One", "Be Vietnam Pro", system-ui, sans-serif';
  S.setConfig = (cfg) => { S.cfg = cfg; };

  // Máy chủ vừa deploy bản mới (socket kết nối lại) -> tải lại trang để lấy JS/CSS mới.
  // Chỉ thử một lần cho mỗi phiên bản để không bao giờ lặp tải lại.
  S.checkVersion = () => {
    const mine = document.documentElement.dataset.v;
    if (!mine) return;
    fetch('/health', { cache: 'no-store' })
      .then((r) => r.json())
      .then((h) => {
        if (!h.version || h.version === mine) return;
        let tried = null;
        try { tried = sessionStorage.getItem('pa_reload_v'); } catch (e) { /* bỏ qua */ }
        if (tried === h.version) return;
        try { sessionStorage.setItem('pa_reload_v', h.version); } catch (e) { return; }
        location.reload();
      })
      .catch(() => {});
  };
  S.clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  S.lerp = (a, b, t) => a + (b - a) * t;
  S.angDiff = (a, b) => {
    let d = (b - a) % TAU;
    if (d > Math.PI) d -= TAU;
    if (d < -Math.PI) d += TAU;
    return d;
  };
  S.lerpAngle = (a, b, t) => a + S.angDiff(a, b) * t;
  S.radiusOf = (L) => S.cfg.player.baseRadius + (L - 1) * S.cfg.player.radiusPerLevel;
  S.swordOf = (L) => S.cfg.player.baseSword + (L - 1) * S.cfg.player.swordPerLevel;
  S.speedOf = (L) => Math.max(S.cfg.player.minSpeed, S.cfg.player.baseSpeed - (L - 1) * S.cfg.player.speedPerLevel);
  S.fmtTime = (s) => {
    s = Math.max(0, Math.ceil(s));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  };
  S.el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  // Icon từ bộ /img/icons.svg
  S.icon = (name, cls) => {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'ic' + (cls ? ' ' + cls : ''));
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS(NS, 'use');
    use.setAttribute('href', '/img/icons.svg#' + name);
    svg.appendChild(use);
    return svg;
  };
  // Dòng chữ có icon phía trước
  S.iconText = (tag, cls, icon, text) => {
    const e = S.el(tag, cls);
    e.append(S.icon(icon), document.createTextNode(text));
    return e;
  };
  S.easeOut = (t) => 1 - Math.pow(2, -10 * t);

  // ===== Bộ đệm snapshot + nội suy chuyển động mượt =====
  S.createInterp = function () {
    return {
      snaps: [],
      offset: null,
      push(msg) {
        const now = performance.now();
        const off = msg.t - now;
        this.offset = this.offset === null ? off : this.offset + (off - this.offset) * 0.1;
        const players = new Map();
        for (const a of msg.p) players.set(a[0], a);
        this.snaps.push({ t: msg.t, players, recv: now });
        if (this.snaps.length > 40) this.snaps.shift();
      },
      latest() {
        return this.snaps[this.snaps.length - 1] || null;
      },
      clear() {
        this.snaps = [];
        this.offset = null;
      },
      sample(delay) {
        const n = this.snaps.length;
        if (!n) return [];
        const rt = performance.now() + this.offset - delay;
        let a = this.snaps[0];
        let b = this.snaps[n - 1];
        if (rt >= b.t) a = b;
        else if (rt <= a.t) b = a;
        else {
          for (let i = n - 1; i > 0; i--) {
            if (this.snaps[i - 1].t <= rt) {
              a = this.snaps[i - 1];
              b = this.snaps[i];
              break;
            }
          }
        }
        const k = a === b ? 1 : (rt - a.t) / (b.t - a.t);
        const out = [];
        for (const [id, pb] of b.players) {
          const pa = a.players.get(id);
          if (!pa) {
            out.push({ id, x: pb[1], y: pb[2], f: pb[3], lv: pb[4], fl: pb[5], sw: pb[6], hp: pb[7] });
            continue;
          }
          const sw = pa[6] && pb[6] ? S.lerp(pa[6], pb[6], k) : k < 0.5 ? pa[6] : pb[6];
          out.push({
            id,
            x: S.lerp(pa[1], pb[1], k),
            y: S.lerp(pa[2], pb[2], k),
            f: S.lerpAngle(pa[3], pb[3], k),
            lv: pb[4],
            fl: pb[5],
            sw,
            hp: pb[7],
            mv: Math.hypot(pb[1] - pa[1], pb[2] - pa[2]) > 0.5,
          });
        }
        return out;
      },
    };
  };

  // ===== Vẽ =====
  S.viewRect = (v) => {
    const hw = v.w / 2 / v.scale;
    const hh = v.h / 2 / v.scale;
    return { x0: v.cx - hw, y0: v.cy - hh, x1: v.cx + hw, y1: v.cy + hh };
  };

  S.inView = (r, x, y, pad) => x > r.x0 - pad && x < r.x1 + pad && y > r.y0 - pad && y < r.y1 + pad;

  function rrect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
    else ctx.rect(x, y, w, h);
  }

  // Sàn đấu: ô bàn cờ nhạt, vòng tròn giữa sân, viền đậm
  S.drawMap = (ctx, v) => {
    const M = S.cfg.mapSize;
    const r = S.viewRect(v);
    rrect(ctx, 0, 0, M, M, 60);
    ctx.fillStyle = C.floor;
    ctx.fill();
    const T = 200;
    const tx0 = Math.max(0, Math.floor(r.x0 / T));
    const tx1 = Math.min(M / T - 1, Math.floor(r.x1 / T));
    const ty0 = Math.max(0, Math.floor(r.y0 / T));
    const ty1 = Math.min(M / T - 1, Math.floor(r.y1 / T));
    ctx.save();
    rrect(ctx, 0, 0, M, M, 60);
    ctx.clip();
    ctx.fillStyle = C.floor2;
    ctx.beginPath();
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) if ((tx + ty) % 2 === 0) ctx.rect(tx * T, ty * T, T, T);
    }
    ctx.fill();
    ctx.restore();
    ctx.lineWidth = 10;
    ctx.strokeStyle = C.line;
    ctx.beginPath();
    ctx.arc(M / 2, M / 2, 300, 0, TAU);
    ctx.moveTo(M / 2 + 60, M / 2);
    ctx.arc(M / 2, M / 2, 60, 0, TAU);
    ctx.stroke();
    rrect(ctx, 0, 0, M, M, 60);
    ctx.lineWidth = 14;
    ctx.strokeStyle = C.ink;
    ctx.stroke();
  };

  // Hoạ tiết sọc cảnh báo bên ngoài vòng bo
  let stripe = null;
  function stripePattern(ctx) {
    if (stripe) return stripe;
    const c = document.createElement('canvas');
    c.width = 48;
    c.height = 48;
    const g = c.getContext('2d');
    g.strokeStyle = 'rgba(255, 90, 95, 0.32)';
    g.lineWidth = 12;
    g.beginPath();
    for (let i = -48; i <= 96; i += 48) {
      g.moveTo(i, 48);
      g.lineTo(i + 48, 0);
    }
    g.stroke();
    stripe = ctx.createPattern(c, 'repeat');
    return stripe;
  }

  // z = [x, y, r, nx, ny, nr, shrinking, until]
  S.drawZone = (ctx, v, z) => {
    if (!z) return;
    const r = S.viewRect(v);
    const M = S.cfg.mapSize;
    ctx.save();
    rrect(ctx, 0, 0, M, M, 60);
    ctx.clip();
    ctx.beginPath();
    ctx.rect(r.x0 - 40, r.y0 - 40, r.x1 - r.x0 + 80, r.y1 - r.y0 + 80);
    ctx.arc(z[0], z[1], z[2], 0, TAU);
    ctx.fillStyle = 'rgba(255, 90, 95, 0.16)';
    ctx.fill('evenodd');
    ctx.fillStyle = stripePattern(ctx);
    ctx.fill('evenodd');
    if (z[5] < z[2] - 1) {
      ctx.setLineDash([26, 20]);
      ctx.lineWidth = Math.max(4, 2 / v.scale);
      ctx.strokeStyle = 'rgba(27, 29, 58, 0.45)';
      ctx.beginPath();
      ctx.arc(z[3], z[4], z[5], 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.beginPath();
    ctx.arc(z[0], z[1], z[2], 0, TAU);
    ctx.lineWidth = Math.max(8, 4 / v.scale);
    ctx.strokeStyle = C.coral;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(z[0], z[1], Math.max(0, z[2] - Math.max(8, 4 / v.scale)), 0, TAU);
    ctx.lineWidth = Math.max(3, 1.5 / v.scale);
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.stroke();
    ctx.restore();
  };

  // Quả cầu câu hỏi: bong bóng vàng nhấp nhô
  S.drawOrb = (ctx, o, t) => {
    const R = S.cfg.orbRadius;
    const x = o[1];
    const bob = Math.sin(t * 3.2 + o[0] * 1.7) * 3.5;
    const y = o[2] - 5 + bob;
    ctx.beginPath();
    ctx.ellipse(x, o[2] + R * 0.95, R * (0.8 - bob * 0.02), R * 0.26, 0, 0, TAU);
    ctx.fillStyle = 'rgba(27, 29, 58, 0.16)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y, R, 0, TAU);
    ctx.fillStyle = C.sun;
    ctx.fill();
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = C.ink;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(x - R * 0.38, y - R * 0.42, R * 0.3, R * 0.17, -0.7, 0, TAU);
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.fill();
    ctx.fillStyle = C.ink;
    ctx.font = `${R * 1.15}px ${S.DISPLAY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', x + 0.5, y + R * 0.06);
  };

  function drawSword(ctx, x, y, ang, r, L, lv) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    const x0 = r * 0.62;
    const tip = r + L;
    const w = 7 + lv * 0.6;
    const gold = lv >= 8;
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2.8;
    ctx.strokeStyle = C.ink;
    rrect(ctx, x0, -3.8, 14, 7.6, 3);
    ctx.fillStyle = C.coral;
    ctx.fill();
    ctx.stroke();
    const b0 = x0 + 19;
    ctx.beginPath();
    ctx.moveTo(b0, -w / 2);
    ctx.lineTo(tip - w * 1.25, -w / 2);
    ctx.lineTo(tip, 0);
    ctx.lineTo(tip - w * 1.25, w / 2);
    ctx.lineTo(b0, w / 2);
    ctx.closePath();
    ctx.fillStyle = gold ? '#ffd54a' : '#ffffff';
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(b0 + 5, 0);
    ctx.lineTo(tip - w * 1.7, 0);
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(2, w * 0.24);
    ctx.strokeStyle = gold ? '#e09a00' : lv >= 5 ? C.mint : '#b8c5ff';
    ctx.stroke();
    ctx.lineWidth = 2.8;
    ctx.strokeStyle = C.ink;
    rrect(ctx, x0 + 13, -w * 0.95 - 2, 6.5, w * 1.9 + 4, 3);
    ctx.fillStyle = C.sun;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  S.drawCrown = (ctx, x, y, s) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s / 24, s / 24);
    ctx.beginPath();
    ctx.moveTo(-10, 6);
    ctx.lineTo(-12, -6);
    ctx.lineTo(-5, -1);
    ctx.lineTo(0, -9);
    ctx.lineTo(5, -1);
    ctx.lineTo(12, -6);
    ctx.lineTo(10, 6);
    ctx.closePath();
    ctx.fillStyle = C.sun;
    ctx.fill();
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = C.ink;
    ctx.stroke();
    ctx.restore();
  };

  const swordAnim = new Map();

  // p: {id,x,y,f,lv,fl,sw,hp,mv}; info: {name,color,skin}; o: {scale, me, t, names}
  S.drawPlayer = (ctx, p, info, o) => {
    const r = S.radiusOf(p.lv);
    const L = S.swordOf(p.lv);
    const arc = S.cfg.swing.arc;
    const t = o.t;
    const u = r / 36; // 1 đơn vị trong hình linh vật (khung 120)
    let a = swordAnim.get(p.id);
    if (!a) {
      a = { sw: false, endAt: -9, flip: Math.cos(p.f) < 0 };
      swordAnim.set(p.id, a);
    }
    const cf = Math.cos(p.f);
    if (cf < -0.25) a.flip = true;
    else if (cf > 0.25) a.flip = false;
    const rest = p.f - arc * 0.85;
    let ang;
    let trailTo = null;
    if (p.sw > 0) {
      ang = p.f - arc + 2 * arc * S.easeOut(Math.min(1, p.sw / 100));
      trailTo = ang;
      a.sw = true;
    } else {
      if (a.sw) {
        a.sw = false;
        a.endAt = t;
      }
      const since = t - a.endAt;
      ang = since < 0.18 ? S.lerpAngle(p.f + arc, rest, since / 0.18) : rest;
    }

    ctx.save();
    if (p.fl & 4) ctx.globalAlpha = 0.45;

    // Bóng dưới chân
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + 41 * u, 30 * u, 8.5 * u, 0, 0, TAU);
    ctx.fillStyle = 'rgba(27, 29, 58, 0.18)';
    ctx.fill();
    if (o.me) {
      ctx.beginPath();
      ctx.ellipse(p.x, p.y + 41 * u, 40 * u, 13 * u, 0, 0, TAU);
      ctx.setLineDash([10 * u, 7 * u]);
      ctx.lineDashOffset = -t * 30 * u;
      ctx.lineWidth = 4 * u;
      ctx.strokeStyle = C.sun;
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Vệt chém
    if (trailTo !== null) {
      const a0 = p.f - arc;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r + L, a0, trailTo);
      ctx.arc(p.x, p.y, r * 0.85, trailTo, a0, true);
      ctx.closePath();
      ctx.fillStyle = info.color;
      ctx.globalAlpha *= 0.32;
      ctx.fill();
      ctx.globalAlpha /= 0.32;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r + L, a0 + (trailTo - a0) * 0.35, trailTo);
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.stroke();
    }

    const behind = Math.sin(ang) < -0.3;
    if (behind) drawSword(ctx, p.x, p.y, ang, r, L, p.lv);

    // Linh vật (nhún nhảy nhẹ khi di chuyển)
    const hop = p.mv || o.me ? Math.abs(Math.sin(t * 9 + p.id)) * 3 * u : 0;
    const img = global.Sprites && global.Sprites.get(info.skin || 0, info.color);
    ctx.save();
    ctx.translate(p.x, p.y - hop);
    if (a.flip) ctx.scale(-1, 1);
    if (img) ctx.drawImage(img, -60 * u, -66 * u, 120 * u, 120 * u);
    else {
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, TAU);
      ctx.fillStyle = info.color;
      ctx.fill();
      ctx.lineWidth = 4 * u;
      ctx.strokeStyle = C.ink;
      ctx.stroke();
    }
    ctx.restore();

    if (!behind) drawSword(ctx, p.x, p.y, ang, r, L, p.lv);

    // Khiên: đang trả lời câu hỏi / vừa hồi sinh
    if (p.fl & 1) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, r + 16 * u + 6, 0, TAU);
      ctx.fillStyle = 'rgba(49, 86, 245, 0.12)';
      ctx.fill();
      ctx.setLineDash([12, 9]);
      ctx.lineDashOffset = -t * 30;
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = C.blue;
      ctx.stroke();
      ctx.setLineDash([]);
      const bx = p.x + 36 * u;
      const by = p.y - 44 * u;
      const br = 11 * u + 3;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, TAU);
      ctx.fillStyle = C.blue;
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = `${br * 1.2}px ${S.DISPLAY}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('?', bx, by + br * 0.06);
    } else if (p.fl & 2) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, r + 12 * u + 4, 0, TAU);
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(49, 86, 245, 0.55)';
      ctx.stroke();
    }

    // Máu (chỉ hiện khi bị mất máu)
    if (p.hp < 100) {
      const bw = Math.max(36, r * 1.8);
      const bh = Math.max(6, 5 / o.scale);
      const by = p.y + 52 * u;
      rrect(ctx, p.x - bw / 2, by, bw, bh, bh / 2);
      ctx.fillStyle = C.ink;
      ctx.fill();
      const iw = Math.max(0, (bw - 4) * Math.max(0, p.hp) / 100);
      if (iw > 0) {
        rrect(ctx, p.x - bw / 2 + 2, by + 2, iw, bh - 4, (bh - 4) / 2);
        ctx.fillStyle = p.hp > 40 ? C.mint : C.coral;
        ctx.fill();
      }
    }

    // Tên + cấp
    if (o.names !== false) {
      const fs = (o.me ? 14 : 12.5) / o.scale;
      const label = info.name;
      const ny = p.y - 52 * u - 6 / o.scale;
      ctx.font = `700 ${fs}px ${S.FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.lineJoin = 'round';
      ctx.lineWidth = fs * 0.34;
      ctx.strokeStyle = '#fff';
      const tw = ctx.measureText(label).width;
      const bw = fs * 1.35;
      const cx = p.x + bw * 0.55;
      ctx.strokeText(label, cx, ny);
      ctx.fillStyle = o.me ? C.blue : C.ink;
      ctx.fillText(label, cx, ny);
      const bx = cx - tw / 2 - bw - fs * 0.2;
      const by = ny - fs * 1.12;
      rrect(ctx, bx, by, bw, fs * 1.08, fs * 0.3);
      ctx.fillStyle = p.lv >= 8 ? C.sun : C.ink;
      ctx.fill();
      ctx.lineWidth = fs * 0.14;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
      ctx.font = `800 ${fs * 0.74}px ${S.FONT}`;
      ctx.textBaseline = 'middle';
      ctx.fillStyle = p.lv >= 8 ? C.ink : '#fff';
      ctx.fillText(String(p.lv), bx + bw / 2, by + fs * 0.56);
    }
    ctx.restore();
  };

  // ===== Hiệu ứng trong thế giới game: nổ khi bị hạ, chữ +XP bay lên =====
  S.createFx = function () {
    const parts = [];
    const texts = [];
    const rings = [];
    return {
      burst(x, y, color, big) {
        const n = big ? 26 : 16;
        for (let i = 0; i < n; i++) {
          const a = Math.random() * TAU;
          const sp = 160 + Math.random() * (big ? 420 : 300);
          parts.push({
            x, y,
            vx: Math.cos(a) * sp,
            vy: Math.sin(a) * sp - 60,
            life: 0, max: 0.55 + Math.random() * 0.4,
            size: 5 + Math.random() * 8,
            color: i % 4 === 0 ? '#fff' : i % 4 === 1 ? C.ink : i % 4 === 2 ? C.sun : color,
            rot: Math.random() * TAU,
            vr: (Math.random() - 0.5) * 14,
            star: i % 3 === 0,
          });
        }
        rings.push({ x, y, life: 0, max: 0.45, r: big ? 120 : 80 });
      },
      float(x, y, text, color) {
        texts.push({ x, y, text, color: color || C.sun, life: 0, max: 1.2 });
      },
      update(dt) {
        for (let i = parts.length - 1; i >= 0; i--) {
          const p = parts[i];
          p.life += dt;
          if (p.life >= p.max) {
            parts.splice(i, 1);
            continue;
          }
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.vx *= 1 - dt * 3.5;
          p.vy = p.vy * (1 - dt * 3.5) + 300 * dt;
          p.rot += p.vr * dt;
        }
        for (let i = texts.length - 1; i >= 0; i--) {
          texts[i].life += dt;
          if (texts[i].life >= texts[i].max) texts.splice(i, 1);
        }
        for (let i = rings.length - 1; i >= 0; i--) {
          rings[i].life += dt;
          if (rings[i].life >= rings[i].max) rings.splice(i, 1);
        }
      },
      draw(ctx, scale) {
        for (const g of rings) {
          const k = g.life / g.max;
          ctx.beginPath();
          ctx.arc(g.x, g.y, 20 + g.r * S.easeOut(k), 0, TAU);
          ctx.lineWidth = 10 * (1 - k) + 1;
          ctx.strokeStyle = `rgba(27,29,58,${0.6 * (1 - k)})`;
          ctx.stroke();
        }
        for (const p of parts) {
          const k = 1 - p.life / p.max;
          ctx.save();
          ctx.globalAlpha = Math.min(1, k * 2);
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          const s = p.size * (0.5 + k * 0.5);
          if (p.star) {
            ctx.beginPath();
            for (let i = 0; i < 8; i++) {
              const rr = i % 2 ? s * 0.4 : s;
              const aa = (i * Math.PI) / 4;
              ctx.lineTo(Math.cos(aa) * rr, Math.sin(aa) * rr);
            }
            ctx.closePath();
            ctx.fill();
          } else ctx.fillRect(-s / 2, -s / 2, s, s * 0.7);
          ctx.restore();
        }
        for (const tx of texts) {
          const k = tx.life / tx.max;
          const fs = 22 / scale;
          ctx.save();
          ctx.globalAlpha = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
          ctx.font = `${fs * (k < 0.15 ? 0.6 + k * 2.7 : 1)}px ${S.DISPLAY}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.lineJoin = 'round';
          ctx.lineWidth = fs * 0.28;
          ctx.strokeStyle = C.ink;
          const y = tx.y - S.easeOut(k) * 70;
          ctx.strokeText(tx.text, tx.x, y);
          ctx.fillStyle = tx.color;
          ctx.fillText(tx.text, tx.x, y);
          ctx.restore();
        }
      },
      clear() {
        parts.length = 0;
        texts.length = 0;
        rings.length = 0;
      },
    };
  };

  // ===== Pháo giấy toàn màn hình cho màn chiến thắng =====
  S.createConfetti = function (canvas) {
    const ctx = canvas.getContext('2d');
    const COLORS = [C.sun, C.coral, C.mint, C.blue, '#ffffff', '#f15bb5', '#00bbf9'];
    let pieces = [];
    let until = 0;
    let running = false;
    let last = 0;
    let W = 0;
    let H = 0;
    let DPR = 1;
    function size() {
      DPR = Math.min(2, global.devicePixelRatio || 1);
      W = canvas.clientWidth || global.innerWidth;
      H = canvas.clientHeight || global.innerHeight;
      canvas.width = Math.round(W * DPR);
      canvas.height = Math.round(H * DPR);
    }
    function spawn(n, burst) {
      for (let i = 0; i < n; i++) {
        pieces.push({
          x: burst ? W / 2 + (Math.random() - 0.5) * 80 : Math.random() * W,
          y: burst ? H * 0.42 : -20 - Math.random() * 60,
          vx: burst ? (Math.random() - 0.5) * 900 : (Math.random() - 0.5) * 60,
          vy: burst ? -300 - Math.random() * 600 : 90 + Math.random() * 140,
          w: 7 + Math.random() * 7,
          h: 10 + Math.random() * 10,
          rot: Math.random() * TAU,
          vr: (Math.random() - 0.5) * 10,
          ph: Math.random() * TAU,
          color: COLORS[(Math.random() * COLORS.length) | 0],
        });
      }
    }
    function frame(now) {
      if (!running) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (now < until && pieces.length < 260) spawn(3, false);
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      ctx.clearRect(0, 0, W, H);
      for (let i = pieces.length - 1; i >= 0; i--) {
        const p = pieces[i];
        p.vy = Math.min(p.vy + 520 * dt, 260);
        p.vx *= 1 - dt * 1.6;
        p.x += (p.vx + Math.sin(now / 300 + p.ph) * 40) * dt;
        p.y += p.vy * dt;
        p.rot += p.vr * dt;
        if (p.y > H + 30) {
          pieces.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.scale(1, Math.cos(now / 160 + p.ph));
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }
      if (now >= until && !pieces.length) {
        running = false;
        ctx.clearRect(0, 0, W, H);
        canvas.classList.add('hidden');
        return;
      }
      requestAnimationFrame(frame);
    }
    return {
      start(ms) {
        canvas.classList.remove('hidden');
        size();
        until = performance.now() + (ms || 4000);
        spawn(120, true);
        if (!running) {
          running = true;
          last = performance.now();
          requestAnimationFrame(frame);
        }
      },
      stop() {
        until = 0;
        pieces = [];
      },
    };
  };

  // ===== Kết quả trận =====
  const mascot = (r, cls) => (global.Sprites ? global.Sprites.img(r.skin || 0, r.color, cls) : S.el('span', cls));

  S.renderPodium = (el, ranking) => {
    el.textContent = '';
    for (const i of [1, 0, 2]) {
      const r = ranking[i];
      if (!r) continue;
      const col = S.el('div', 'pod pod' + (i + 1));
      const name = S.el('div', 'pod-name', r.name);
      const meta = S.el('div', 'pod-xp');
      meta.append(S.el('b', null, String(r.xp)), document.createTextNode(' XP · '), S.icon('sword'), document.createTextNode(String(r.kills)));
      const bar = S.el('div', 'pod-bar');
      bar.append(S.el('span', null, String(i + 1)));
      col.append(mascot(r, 'pod-av'), name, meta, bar);
      el.appendChild(col);
    }
  };

  S.renderAwards = (el, aw) => {
    el.textContent = '';
    if (!aw) return;
    const pct = (r) => Math.round((r.correct / Math.max(1, r.correct + r.wrong)) * 100);
    const items = [
      ['sword', 'Chiến binh', aw.warrior, (r) => `${r.kills} lần hạ gục`],
      ['book', 'Nhà hiền triết', aw.scholar, (r) => `${r.correct} câu trả lời đúng`],
      ['target', 'Chính xác nhất', aw.sharp, (r) => `${pct(r)}% câu đúng`],
    ];
    for (const [ic, title, r, desc] of items) {
      if (!r) continue;
      const card = S.el('div', 'award');
      const head = S.el('div', 'aw-t');
      head.append(S.icon(ic), document.createTextNode(title));
      const who = S.el('div', 'aw-who');
      who.append(mascot(r, 'aw-av'), S.el('span', 'aw-n', r.name));
      card.append(head, who, S.el('div', 'aw-d', desc(r)));
      el.appendChild(card);
    }
  };

  // Hiện bục vinh quang lần lượt hạng 3 → 2 → 1, mỗi bậc một tiếng trống
  S.revealPodium = (el, sfx) => {
    el.classList.remove('reveal', 'instant');
    void el.offsetWidth;
    el.classList.add('reveal');
    if (!sfx) return;
    const T = { pod3: 0.25, pod2: 0.95, pod1: 1.75 };
    for (const c of el.children) {
      const k = Object.keys(T).find((x) => c.classList.contains(x));
      if (k) setTimeout(() => sfx.play(k === 'pod1' ? 'levelup' : 'podium'), T[k] * 1000);
    }
  };

  global.Shared = S;
})(window);
