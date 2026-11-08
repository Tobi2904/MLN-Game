/* Dùng chung cho màn hình người chơi và màn hình máy chiếu */
(function (global) {
  'use strict';
  const TAU = Math.PI * 2;
  const S = { cfg: null, TAU };

  S.FONT = '"Be Vietnam Pro", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  S.setConfig = (cfg) => { S.cfg = cfg; };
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

  S.drawMap = (ctx, v) => {
    const M = S.cfg.mapSize;
    const r = S.viewRect(v);
    ctx.fillStyle = '#121a3a';
    ctx.fillRect(0, 0, M, M);

    // Biểu tượng Φ mờ giữa bản đồ
    ctx.save();
    ctx.globalAlpha = 0.05;
    ctx.fillStyle = '#ffd43b';
    ctx.font = `800 900px ${S.FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Φ', M / 2, M / 2 + 40);
    ctx.restore();

    const g = 120;
    const x0 = Math.max(0, Math.floor(r.x0 / g) * g);
    const x1 = Math.min(M, r.x1);
    const y0 = Math.max(0, Math.floor(r.y0 / g) * g);
    const y1 = Math.min(M, r.y1);
    ctx.beginPath();
    for (let x = x0; x <= x1; x += g) {
      ctx.moveTo(x, Math.max(0, r.y0));
      ctx.lineTo(x, Math.min(M, r.y1));
    }
    for (let y = y0; y <= y1; y += g) {
      ctx.moveTo(Math.max(0, r.x0), y);
      ctx.lineTo(Math.min(M, r.x1), y);
    }
    ctx.strokeStyle = 'rgba(140,160,255,0.08)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(140,160,255,0.4)';
    ctx.lineWidth = 8;
    ctx.strokeRect(0, 0, M, M);
  };

  // z = [x, y, r, nx, ny, nr, shrinking, until]
  S.drawZone = (ctx, v, z) => {
    if (!z) return;
    const r = S.viewRect(v);
    ctx.save();
    ctx.beginPath();
    ctx.rect(r.x0 - 20, r.y0 - 20, r.x1 - r.x0 + 40, r.y1 - r.y0 + 40);
    ctx.arc(z[0], z[1], z[2], 0, TAU);
    ctx.fillStyle = 'rgba(255, 45, 85, 0.17)';
    ctx.fill('evenodd');
    ctx.beginPath();
    ctx.arc(z[0], z[1], z[2], 0, TAU);
    ctx.lineWidth = Math.max(5, 3 / v.scale);
    ctx.strokeStyle = 'rgba(255, 90, 120, 0.95)';
    ctx.stroke();
    if (z[5] < z[2] - 1) {
      ctx.setLineDash([24, 18]);
      ctx.lineWidth = Math.max(3, 2 / v.scale);
      ctx.strokeStyle = 'rgba(255,255,255,0.6)';
      ctx.beginPath();
      ctx.arc(z[3], z[4], z[5], 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  };

  S.drawOrb = (ctx, o, t) => {
    const R = S.cfg.orbRadius;
    const x = o[1];
    const y = o[2];
    const pulse = 1 + Math.sin(t * 4 + o[0]) * 0.09;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter'; // quầng sáng cộng màu cho rực hơn
    ctx.beginPath();
    ctx.arc(x, y, R * 2 * pulse, 0, TAU);
    ctx.fillStyle = 'rgba(120, 90, 10, 0.55)';
    ctx.fill();
    ctx.restore();
    ctx.beginPath();
    ctx.arc(x, y, R * pulse, 0, TAU);
    ctx.fillStyle = '#ffc928';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#fff1b8';
    ctx.stroke();
    ctx.fillStyle = '#4a2c00';
    ctx.font = `800 ${R * 1.35}px ${S.FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', x, y + R * 0.08);
  };

  function drawSword(ctx, x, y, ang, r, L, lv) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    const x0 = r * 0.55;
    const tip = r + L;
    const w = 6 + lv * 0.7;
    const gold = lv >= 8;
    ctx.fillStyle = '#6b4423';
    ctx.fillRect(x0, -3, 12, 6);
    ctx.fillStyle = '#e8b931';
    ctx.fillRect(x0 + 12, -w * 0.9 - 3, 5, w * 1.8 + 6);
    const b0 = x0 + 17;
    if (lv >= 5) {
      ctx.save();
      ctx.globalAlpha *= 0.28;
      ctx.lineWidth = w * 2;
      ctx.lineCap = 'round';
      ctx.strokeStyle = gold ? '#ffd43b' : '#74c0fc';
      ctx.beginPath();
      ctx.moveTo(b0, 0);
      ctx.lineTo(tip - w * 0.5, 0);
      ctx.stroke();
      ctx.restore();
    }
    ctx.beginPath();
    ctx.moveTo(b0, -w / 2);
    ctx.lineTo(tip - w * 1.3, -w / 2);
    ctx.lineTo(tip, 0);
    ctx.lineTo(tip - w * 1.3, w / 2);
    ctx.lineTo(b0, w / 2);
    ctx.closePath();
    const grad = ctx.createLinearGradient(0, -w / 2, 0, w / 2);
    grad.addColorStop(0, gold ? '#fff6c8' : '#ffffff');
    grad.addColorStop(0.5, gold ? '#ffcf3f' : '#c9d3e6');
    grad.addColorStop(1, gold ? '#b8860b' : '#7d8aa3');
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.stroke();
    ctx.restore();
  }

  const easeOut = (t) => 1 - (1 - t) * (1 - t);
  const swordAnim = new Map();

  // p: {id,x,y,f,lv,fl,sw,hp}; info: {name,color}; o: {scale, me, t, names}
  S.drawPlayer = (ctx, p, info, o) => {
    const r = S.radiusOf(p.lv);
    const L = S.swordOf(p.lv);
    const arc = S.cfg.swing.arc;
    const t = o.t;
    let a = swordAnim.get(p.id);
    if (!a) {
      a = { sw: false, endAt: -9 };
      swordAnim.set(p.id, a);
    }
    const rest = p.f - arc * 0.85;
    let ang;
    let trailTo = null;
    if (p.sw > 0) {
      ang = p.f - arc + 2 * arc * easeOut(Math.min(1, p.sw / 100));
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
    if (p.fl & 4) ctx.globalAlpha = 0.5;

    if (trailTo !== null) {
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.arc(p.x, p.y, r + L, p.f - arc, trailTo);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255,255,255,0.17)';
      ctx.fill();
    }

    // Thân
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, TAU);
    ctx.fillStyle = info.color;
    ctx.fill();
    ctx.lineWidth = Math.max(2, r * 0.12);
    ctx.strokeStyle = 'rgba(0,0,0,0.38)';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(p.x - r * 0.3, p.y - r * 0.35, r * 0.33, 0, TAU);
    ctx.fillStyle = 'rgba(255,255,255,0.2)';
    ctx.fill();
    // Mắt
    for (const s of [-1, 1]) {
      const ea = p.f + s * 0.5;
      const ex = p.x + Math.cos(ea) * r * 0.5;
      const ey = p.y + Math.sin(ea) * r * 0.5;
      ctx.beginPath();
      ctx.arc(ex, ey, r * 0.22, 0, TAU);
      ctx.fillStyle = '#fff';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(ex + Math.cos(p.f) * r * 0.08, ey + Math.sin(p.f) * r * 0.08, r * 0.11, 0, TAU);
      ctx.fillStyle = '#16162a';
      ctx.fill();
    }

    drawSword(ctx, p.x, p.y, ang, r, L, p.lv);

    // Khiên
    if (p.fl & 1) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, r + 12, 0, TAU);
      ctx.fillStyle = 'rgba(77,212,255,0.16)';
      ctx.fill();
      ctx.setLineDash([10, 8]);
      ctx.lineDashOffset = -t * 30;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(77,212,255,0.95)';
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = `${r * 0.9}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('📖', p.x + r * 0.95, p.y - r * 0.95);
    } else if (p.fl & 2) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, r + 9, 0, TAU);
      ctx.fillStyle = 'rgba(255,255,255,0.13)';
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = 'rgba(255,255,255,0.6)';
      ctx.stroke();
    }

    // Máu (chỉ hiện khi bị mất máu)
    if (p.hp < 100) {
      const bw = r * 2;
      const bh = Math.max(4, 4 / o.scale);
      const by = p.y + r + 6 / o.scale;
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(p.x - bw / 2, by, bw, bh);
      ctx.fillStyle = p.hp > 40 ? '#51cf66' : '#ff6b6b';
      ctx.fillRect(p.x - bw / 2, by, (bw * Math.max(0, p.hp)) / 100, bh);
    }

    // Tên + cấp
    if (o.names !== false) {
      const fs = (o.me ? 14 : 12.5) / o.scale;
      const label = info.name + (p.fl & 4 ? ' 📴' : '');
      const ny = p.y - r - 7 / o.scale;
      ctx.font = `700 ${fs}px ${S.FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.lineJoin = 'round';
      ctx.lineWidth = fs * 0.3;
      ctx.strokeStyle = 'rgba(5,8,20,0.85)';
      ctx.strokeText(label, p.x, ny);
      ctx.fillStyle = o.me ? '#ffd43b' : '#ffffff';
      ctx.fillText(label, p.x, ny);
      const tw = ctx.measureText(label).width;
      const bx = p.x - tw / 2 - fs * 0.85;
      const by = ny - fs * 0.52;
      ctx.beginPath();
      ctx.arc(bx, by, fs * 0.62, 0, TAU);
      ctx.fillStyle = p.lv >= 8 ? '#f59f00' : '#4c6ef5';
      ctx.fill();
      ctx.font = `800 ${fs * 0.72}px ${S.FONT}`;
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#fff';
      ctx.fillText(String(p.lv), bx, by + fs * 0.04);
    }
    ctx.restore();
  };

  // ===== Kết quả trận =====
  S.renderPodium = (el, ranking) => {
    el.textContent = '';
    const medals = ['🥇', '🥈', '🥉'];
    for (const i of [1, 0, 2]) {
      const r = ranking[i];
      if (!r) continue;
      const col = S.el('div', 'pod pod' + (i + 1));
      const av = S.el('div', 'pod-av', medals[i]);
      av.style.background = r.color;
      col.append(av, S.el('div', 'pod-name', r.name), S.el('div', 'pod-xp', `${r.xp} XP · ⚔️ ${r.kills}`), S.el('div', 'pod-bar', String(i + 1)));
      el.appendChild(col);
    }
  };

  S.renderAwards = (el, aw) => {
    el.textContent = '';
    if (!aw) return;
    const pct = (r) => Math.round((r.correct / Math.max(1, r.correct + r.wrong)) * 100);
    const items = [
      ['⚔️', 'Chiến binh', aw.warrior, (r) => `${r.kills} lần hạ gục`],
      ['📚', 'Nhà hiền triết', aw.scholar, (r) => `${r.correct} câu trả lời đúng`],
      ['🎯', 'Chính xác nhất', aw.sharp, (r) => `${pct(r)}% câu đúng`],
    ];
    for (const [ic, title, r, desc] of items) {
      if (!r) continue;
      const card = S.el('div', 'award');
      const nm = S.el('div', 'aw-n', r.name);
      nm.style.color = r.color;
      card.append(S.el('div', 'aw-ic', ic), S.el('div', 'aw-t', title), nm, S.el('div', 'aw-d', desc(r)));
      el.appendChild(card);
    }
  };

  global.Shared = S;
})(window);
