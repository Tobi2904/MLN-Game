/* Linh vật người chơi: SVG vẽ tay, khăn quàng mang màu riêng của từng người */
(function (global) {
  'use strict';
  const INK = '#1b1d3a';
  const SW = 4.5; // độ dày nét viền

  // Mỗi linh vật: tên, màu thân, màu bóng, màu bụng, phần vẽ phía sau thân (back) và phía trước (front)
  const SKINS = [
    {
      key: 'owl',
      name: 'Cú Minerva',
      body: '#a0714f', shade: '#7f553a', belly: '#f4dfc2',
      back: '',
      front: () => `
        <path d="M44 82 l4 4 l4 -4 M56 88 l4 4 l4 -4 M68 82 l4 4 l4 -4" fill="none" stroke="${INK}" stroke-opacity=".35" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
        <circle cx="46" cy="55" r="15" fill="#f8ead6" stroke="${INK}" stroke-width="3"/>
        <circle cx="74" cy="55" r="15" fill="#f8ead6" stroke="${INK}" stroke-width="3"/>
        ${eye(46, 55, 9.5, 10.5, 5.5)}${eye(74, 55, 9.5, 10.5, 5.5)}
        <path d="M55 66 L65 66 L60 75 Z" fill="#ffc93c" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>
        <path d="M30 23 L60 11 L90 23 L60 35 Z" fill="${INK}"/>
        <path d="M44 25 L44 33 Q60 40 76 33 L76 25" fill="${INK}"/>
        <path d="M60 23 L84 27 L85 38" fill="none" stroke="#ffc93c" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
        <circle cx="85" cy="40" r="3.5" fill="#ffc93c" stroke="${INK}" stroke-width="2"/>`,
    },
    {
      key: 'cat',
      name: 'Mèo Biện Chứng',
      body: '#9aa8c0', shade: '#7b89a4', belly: '#eef1f7',
      back: `
        <path d="M27 44 L31 9 L56 27 Z" fill="#9aa8c0" stroke="${INK}" stroke-width="${SW}" stroke-linejoin="round"/>
        <path d="M93 44 L89 9 L64 27 Z" fill="#9aa8c0" stroke="${INK}" stroke-width="${SW}" stroke-linejoin="round"/>
        <path d="M33 30 L34 17 L45 25 Z M87 30 L86 17 L75 25 Z" fill="#ff9fb4"/>`,
      front: () => `
        <path d="M54 25 L57 34 M60 23 L60 33 M66 25 L63 34" stroke="${INK}" stroke-opacity=".5" stroke-width="3.5" stroke-linecap="round"/>
        ${eye(47, 54)}${eye(73, 54)}
        <path d="M56 63 L64 63 L60 68 Z" fill="#ff8fab" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>
        <path d="M53 70 Q56.5 74 60 70 Q63.5 74 67 70" fill="none" stroke="${INK}" stroke-width="2.5" stroke-linecap="round"/>
        <path d="M33 64 L15 60 M33 69 L15 71 M87 64 L105 60 M87 69 L105 71" stroke="${INK}" stroke-width="2.5" stroke-linecap="round"/>`,
    },
    {
      key: 'rooster',
      name: 'Gà Duy Vật',
      body: '#fff6e6', shade: '#ead6b6', belly: '#ffffff',
      back: `
        <path d="M30 54 C12 40 6 52 8 62 C16 56 22 58 28 64 Z" fill="#2ed3a0" stroke="${INK}" stroke-width="3.5" stroke-linejoin="round"/>
        <path d="M28 64 C8 62 4 76 10 82 C16 74 22 74 28 76 Z" fill="#3156f5" stroke="${INK}" stroke-width="3.5" stroke-linejoin="round"/>
        <path d="M42 28 C38 10 52 7 53 20 C52 5 68 5 65 20 C68 8 83 12 77 29 Z" fill="#ff4d4d" stroke="${INK}" stroke-width="${SW}" stroke-linejoin="round"/>`,
      front: () => `
        ${eye(47, 52)}${eye(73, 52)}
        <path d="M51 62 L69 62 L60 73 Z" fill="#ffc93c" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>
        <ellipse cx="60" cy="79" rx="4.5" ry="6.5" fill="#ff4d4d" stroke="${INK}" stroke-width="2.5"/>`,
    },
    {
      key: 'pig',
      name: 'Heo Thực Tiễn',
      body: '#ffa8bc', shade: '#ef849e', belly: '#ffd3dd',
      back: `
        <path d="M30 40 L24 12 L52 26 Z" fill="#ef849e" stroke="${INK}" stroke-width="${SW}" stroke-linejoin="round"/>
        <path d="M90 40 L96 12 L68 26 Z" fill="#ef849e" stroke="${INK}" stroke-width="${SW}" stroke-linejoin="round"/>`,
      front: () => `
        ${eye(46, 52)}${eye(74, 52)}
        <ellipse cx="60" cy="67" rx="12" ry="8.5" fill="#ff8fab" stroke="${INK}" stroke-width="3"/>
        <ellipse cx="55.5" cy="67" rx="2" ry="3.2" fill="${INK}"/>
        <ellipse cx="64.5" cy="67" rx="2" ry="3.2" fill="${INK}"/>`,
    },
    {
      key: 'buffalo',
      name: 'Trâu Lao Động',
      body: '#6f80a6', shade: '#56668c', belly: '#aab6d0',
      back: `
        <path d="M42 30 C26 32 10 24 12 4 C18 16 30 20 48 22 Z" fill="#fff1d6" stroke="${INK}" stroke-width="${SW}" stroke-linejoin="round"/>
        <path d="M78 30 C94 32 110 24 108 4 C102 16 90 20 72 22 Z" fill="#fff1d6" stroke="${INK}" stroke-width="${SW}" stroke-linejoin="round"/>
        <ellipse cx="20" cy="44" rx="11" ry="6" fill="#56668c" stroke="${INK}" stroke-width="3.5" transform="rotate(-15 20 44)"/>
        <ellipse cx="100" cy="44" rx="11" ry="6" fill="#56668c" stroke="${INK}" stroke-width="3.5" transform="rotate(15 100 44)"/>`,
      front: () => `
        <path d="M54 24 Q60 16 66 24 Q60 22 54 24 Z" fill="${INK}"/>
        ${eye(46, 50)}${eye(74, 50)}
        <ellipse cx="60" cy="68" rx="16" ry="10.5" fill="#aab6d0" stroke="${INK}" stroke-width="3"/>
        <ellipse cx="54" cy="67" rx="2.2" ry="3.4" fill="${INK}"/>
        <ellipse cx="66" cy="67" rx="2.2" ry="3.4" fill="${INK}"/>
        <circle cx="60" cy="80" r="5.5" fill="none" stroke="#ffc93c" stroke-width="3.5"/>`,
    },
    {
      key: 'tiger',
      name: 'Hổ Mâu Thuẫn',
      body: '#ffab2e', shade: '#ee8a14', belly: '#fff2dc',
      back: `
        <circle cx="35" cy="28" r="11" fill="#ffab2e" stroke="${INK}" stroke-width="${SW}"/>
        <circle cx="85" cy="28" r="11" fill="#ffab2e" stroke="${INK}" stroke-width="${SW}"/>
        <circle cx="35" cy="28" r="5" fill="${INK}"/><circle cx="85" cy="28" r="5" fill="${INK}"/>`,
      front: () => `
        <path d="M52 23 L56 35 L60 23 Z M60 23 L64 35 L68 23 Z" fill="${INK}"/>
        <path d="M22 54 L37 58 L22 62 Z M23 68 L36 70 L24 75 Z M98 54 L83 58 L98 62 Z M97 68 L84 70 L96 75 Z" fill="${INK}"/>
        <path d="M38 43 L53 47 M82 43 L67 47" stroke="${INK}" stroke-width="3.5" stroke-linecap="round"/>
        ${eye(46, 54)}${eye(74, 54)}
        <ellipse cx="60" cy="70" rx="15" ry="9.5" fill="#fff6e8" stroke="${INK}" stroke-width="2.5"/>
        <path d="M55 64 L65 64 L60 70 Z" fill="${INK}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>
        <path d="M60 70 L60 74 M54 75 Q60 79 66 75" fill="none" stroke="${INK}" stroke-width="2.5" stroke-linecap="round"/>`,
    },
    {
      key: 'rabbit',
      name: 'Thỏ Nhận Thức',
      body: '#f4f1fa', shade: '#d6cfe8', belly: '#ffffff',
      back: `
        <ellipse cx="45" cy="22" rx="9" ry="20" fill="#f4f1fa" stroke="${INK}" stroke-width="${SW}" transform="rotate(-12 45 22)"/>
        <ellipse cx="45" cy="22" rx="4" ry="13" fill="#ff9fb4" transform="rotate(-12 45 22)"/>
        <ellipse cx="77" cy="22" rx="9" ry="20" fill="#f4f1fa" stroke="${INK}" stroke-width="${SW}" transform="rotate(14 77 22)"/>
        <ellipse cx="77" cy="22" rx="4" ry="13" fill="#ff9fb4" transform="rotate(14 77 22)"/>`,
      front: () => `
        ${eye(47, 54)}${eye(73, 54)}
        <ellipse cx="60" cy="64" rx="4.5" ry="3.2" fill="#ff8fab" stroke="${INK}" stroke-width="2"/>
        <path d="M60 67 L60 70 M53 69 Q56.5 72 60 70 Q63.5 72 67 69" fill="none" stroke="${INK}" stroke-width="2.5" stroke-linecap="round"/>
        <rect x="56" y="70" width="8" height="7" rx="1.5" fill="#ffffff" stroke="${INK}" stroke-width="2"/>
        <path d="M60 70 L60 77" stroke="${INK}" stroke-width="1.5"/>
        <path d="M36 64 L22 62 M36 68 L22 70 M84 64 L98 62 M84 68 L98 70" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>`,
    },
    {
      key: 'frog',
      name: 'Ếch Đáy Giếng',
      body: '#5ccc6c', shade: '#3fa955', belly: '#d8f5c6',
      back: `
        <circle cx="41" cy="30" r="15" fill="#5ccc6c" stroke="${INK}" stroke-width="${SW}"/>
        <circle cx="79" cy="30" r="15" fill="#5ccc6c" stroke="${INK}" stroke-width="${SW}"/>`,
      front: () => `
        <circle cx="41" cy="30" r="15" fill="#5ccc6c"/>
        <circle cx="79" cy="30" r="15" fill="#5ccc6c"/>
        ${eye(41, 30, 9, 9.5, 5)}${eye(79, 30, 9, 9.5, 5)}
        <path d="M36 58 Q60 80 84 58" fill="none" stroke="${INK}" stroke-width="3.5" stroke-linecap="round"/>
        <circle cx="54" cy="49" r="1.8" fill="${INK}"/><circle cx="66" cy="49" r="1.8" fill="${INK}"/>`,
    },
  ];

  // Mắt to kiểu hoạt hình, con ngươi hơi lệch về phía trước (bên phải)
  function eye(cx, cy, rx = 8, ry = 9.5, pr = 4.6) {
    return `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="#fff" stroke="${INK}" stroke-width="3"/>
      <circle cx="${cx + rx * 0.28}" cy="${cy + ry * 0.12}" r="${pr}" fill="${INK}"/>
      <circle cx="${cx + rx * 0.28 - pr * 0.35}" cy="${cy + ry * 0.12 - pr * 0.4}" r="${pr * 0.36}" fill="#fff"/>`;
  }

  const BODY = 'M60 22 C85 22 98 40 98 64 C98 90 84 106 60 106 C36 106 22 90 22 64 C22 40 35 22 60 22 Z';

  function svg(i, scarf) {
    const s = SKINS[((i % SKINS.length) + SKINS.length) % SKINS.length];
    const blush = s.key === 'frog' || s.key === 'owl' ? '' : `
      <ellipse cx="35" cy="67" rx="6" ry="3.5" fill="#ff6f91" fill-opacity=".45"/>
      <ellipse cx="85" cy="67" rx="6" ry="3.5" fill="#ff6f91" fill-opacity=".45"/>`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="120" height="120">
      <defs><clipPath id="b${i}"><path d="${BODY}"/></clipPath></defs>
      ${s.back}
      <ellipse cx="46" cy="106" rx="11" ry="7" fill="${s.shade}" stroke="${INK}" stroke-width="${SW}"/>
      <ellipse cx="74" cy="106" rx="11" ry="7" fill="${s.shade}" stroke="${INK}" stroke-width="${SW}"/>
      <g clip-path="url(#b${i})">
        <rect x="0" y="0" width="120" height="120" fill="${s.shade}"/>
        <circle cx="55" cy="58" r="43" fill="${s.body}"/>
        <ellipse cx="60" cy="88" rx="23" ry="17" fill="${s.belly}"/>
        <path d="M18 76 Q60 94 102 76 L102 87 Q60 105 18 87 Z" fill="${scarf}"/>
        <path d="M18 80 Q60 98 102 80" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="2.5"/>
        <path d="M18 76 Q60 94 102 76 M18 87 Q60 105 102 87" fill="none" stroke="${INK}" stroke-width="3"/>
        <ellipse cx="40" cy="38" rx="9" ry="5.5" fill="#fff" fill-opacity=".5" transform="rotate(-35 40 38)"/>
      </g>
      <path d="${BODY}" fill="none" stroke="${INK}" stroke-width="${SW}" stroke-linejoin="round"/>
      <path d="M33 86 L21 103 L30 106 L33 99 L38 105 L44 90 Z" fill="${scarf}" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>
      <ellipse cx="24" cy="72" rx="7" ry="9" fill="${s.body}" stroke="${INK}" stroke-width="3.5"/>
      <ellipse cx="96" cy="72" rx="7" ry="9" fill="${s.body}" stroke="${INK}" stroke-width="3.5"/>
      ${blush}
      ${s.front()}
    </svg>`;
  }

  const uris = new Map();
  function uri(i, scarf) {
    const k = i + scarf;
    let u = uris.get(k);
    if (!u) {
      u = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg(i, scarf));
      uris.set(k, u);
    }
    return u;
  }

  // Bộ nhớ đệm: mỗi cặp (linh vật, màu khăn) được vẽ sẵn ra canvas để vẽ game cho nhanh
  const cache = new Map();
  const RES = 160;
  function get(i, scarf) {
    const k = i + scarf;
    let c = cache.get(k);
    if (c) return c.ready ? c.canvas : null;
    c = { ready: false, canvas: null };
    cache.set(k, c);
    const img = new Image();
    img.onload = () => {
      const cv = document.createElement('canvas');
      cv.width = RES;
      cv.height = RES;
      cv.getContext('2d').drawImage(img, 0, 0, RES, RES);
      c.canvas = cv;
      c.ready = true;
    };
    img.src = uri(i, scarf);
    return null;
  }

  function img(i, scarf, cls) {
    const el = document.createElement('img');
    el.className = cls || 'mascot';
    el.alt = SKINS[i % SKINS.length].name;
    el.draggable = false;
    el.src = uri(i, scarf || '#ff5a5f');
    return el;
  }

  global.Sprites = { SKINS, INK, svg, uri, get, img, count: SKINS.length };
})(window);
