// 단지 분포 지도(기초·상세자료 3쪽)와 표지 지도: 입지현황 지도와 같은 색·글씨로 넓은 범위를 그린다.
// 지도 자료(Overpass)를 못 받으면 예전 방식(mapImage, 지도 타일)으로 대신한다.
const AM_W = 1200,
  AM_H = 805, // 3쪽 그림 칸 8.05 x 5.4in
  AM_COVER = { W: 1200, H: 1074 }; // 표지 그림 칸 8.383 x 7.5in
async function amFetch(b, mpp) {
  const B = `(${b.map(v => v.toFixed(5)).join(',')})`,
    minor = mpp <= 5.5 ? '|residential|unclassified|living_street' : '',
    q =
      `[out:json][timeout:30];(way[highway~"^(motorway|trunk|primary|secondary|tertiary|motorway_link|trunk_link|primary_link${minor})$"]${B};` +
      (mpp <= 2.6 ? `way[building]${B};` : '') +
      `way[natural~"^(water|wood)$"]${B};way[waterway=riverbank]${B};way[leisure=park]${B};way[landuse=forest]${B};way[railway~"^(subway|light_rail|rail)$"][!service]${B};);out tags geom;` +
      `(relation[natural~"^(water|wood)$"]${B};relation[leisure=park]${B};relation[landuse=forest]${B};);out body geom;node[railway~"^(station|halt)$"][name]${B};out body;`;
  return smQuery('area' + B, q, 32000);
}
// 겹친 번호를 서로 밀어 떼어 놓는다 (원래 자리에서 멀어지면 선으로 잇는다)
function amSpread(ms, fixed, W, H) {
  for (let it = 0; it < 200; it++) {
    let moved = false;
    ms.forEach((a, i) => {
      for (const b of ms.slice(i + 1).concat(fixed)) {
        const need = b.gap || 40;
        let dx = a.x - b.x,
          dy = a.y - b.y,
          d = Math.hypot(dx, dy);
        if (d >= need) continue;
        if (d < 0.01) [dx, dy, d] = [Math.cos(i * 2.4 + 0.4), Math.sin(i * 2.4 + 0.4), 1];
        const m = (need - Math.min(d, need)) / (b.gap ? 1 : 2) + 0.3;
        a.x += (dx / d) * m;
        a.y += (dy / d) * m;
        if (!b.gap) {
          b.x -= (dx / d) * m;
          b.y -= (dy / d) * m;
        }
        moved = true;
      }
      a.x = Math.max(24, Math.min(W - 24, a.x));
      a.y = Math.max(24, Math.min(H - 24, a.y));
    });
    if (!moved) break;
  }
}
function amDraw(D, o, view, center, marks, sido) {
  const { W, H, mpp } = view,
    K = 2,
    kx = (111320 * Math.cos((view.lat * Math.PI) / 180)) / mpp,
    ky = 110950 / mpp,
    px = p => [W / 2 + (p.lon - view.lon) * kx, H / 2 - (p.lat - view.lat) * ky],
    [SX, SY] = px(center),
    FN = "'Malgun Gothic','맑은 고딕','Apple SD Gothic Neo','Noto Sans KR','Noto Sans CJK KR',sans-serif",
    T = e => e.tags || {};
  const cv = document.createElement('canvas');
  cv.width = W * K;
  cv.height = H * K;
  const g = cv.getContext('2d');
  g.scale(K, K);
  g.lineJoin = g.lineCap = 'round';
  const path = (r, close) => {
    r.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
    if (close) g.closePath();
  };
  const fill = (e, col) => {
    g.beginPath();
    smRings(e, px).forEach(r => path(r, true));
    g.fillStyle = col;
    g.fill('evenodd');
  };
  g.fillStyle = '#F6F6F6';
  g.fillRect(0, 0, W, H);
  const solid = D.filter(e => e.type !== 'node');
  for (const e of solid) if (T(e).natural === 'wood' || T(e).landuse === 'forest') fill(e, '#E9F0E9');
  for (const e of solid) if (T(e).leisure === 'park') fill(e, '#DCE9DF');
  for (const e of solid) if (T(e).natural === 'water' || T(e).waterway === 'riverbank') fill(e, '#D3DFE8');
  const k = Math.max(0.55, Math.min(1, 2.6 / mpp)),
    HW = { motorway: 12, trunk: 10, primary: 10, secondary: 8, tertiary: 5.5, motorway_link: 4, trunk_link: 4, primary_link: 4, residential: 2.6, unclassified: 2.6, living_street: 2.4 },
    roads = solid.filter(e => HW[T(e).highway] && T(e).tunnel !== 'yes').sort((a, b) => HW[T(a).highway] - HW[T(b).highway]);
  for (const e of roads) {
    const w = HW[T(e).highway];
    g.beginPath();
    path(smRings(e, px)[0]);
    g.lineWidth = w * k;
    g.strokeStyle = w > 5 ? '#DDDEE1' : '#FFFFFF';
    g.stroke();
  }
  for (const e of solid) if (T(e).building) fill(e, '#EBECED');
  // 대상지에서 500m·1km
  const kit = smKit(g, W, H, FN),
    { used, label, font, pill } = kit;
  const rings = o.cover ? [500] : [500, 1000];
  for (const m of rings) {
    g.beginPath();
    g.arc(SX, SY, m / mpp, 0, 6.2832);
    g.setLineDash([1, 5]);
    g.lineWidth = 1.6;
    g.strokeStyle = 'rgba(42,47,56,.6)';
    g.stroke();
    g.setLineDash([]);
  }
  const lines = smRails(solid, px, sido, mpp),
    stroke = (ws, w, col) => {
      g.lineWidth = w;
      g.strokeStyle = col;
      ws.forEach(r => {
        g.beginPath();
        path(r);
        g.stroke();
      });
    };
  lines.filter(l => !l.l).forEach(l => stroke(l.w, 2, '#B4B9C1'));
  lines.filter(l => l.l).forEach(l => stroke(l.w, 7.5, '#FFFFFF'));
  lines.filter(l => l.l).forEach(l => stroke(l.w, 4.2, l.l[1]));
  // 번호 자리 먼저 잡고, 역 이름·도로명은 남는 자리에
  used.push([SX - 40, SY - 58, SX + 40, SY + 18]);
  const ms = marks.map(m => {
    const [x, y] = px(m);
    return { x, y, x0: x, y0: y, t: m.t, sale: m.sale };
  });
  amSpread(ms, [{ x: SX, y: SY, gap: 36 }, { x: SX, y: SY - 40, gap: 48 }], W, H);
  ms.forEach(m => used.push([m.x - 20, m.y - 20, m.x + 20, m.y + 20]));
  const inBox = p => p[0] > 12 && p[0] < W - 12 && p[1] > 12 && p[1] < H - 12;
  const st = smStations(D, px, lines, mpp, SX, SY)
    .filter(s => s.lines.length && inBox(s.p))
    .sort((a, b) => a.d - b.d);
  st.forEach(s => used.push([s.p[0] - 7, s.p[1] - 7, s.p[0] + 7, s.p[1] + 7]));
  st.forEach(s => pill(s, 16));
  for (const l of lines) for (const q of l.w.flat()) if (inBox(q)) used.push([q[0] - 4, q[1] - 4, q[0] + 4, q[1] + 4]);
  const rl = {};
  for (const e of roads) {
    const n = T(e)['name:ko'] || T(e).name || '';
    if (!/^(motorway|trunk|primary|secondary)$/.test(T(e).highway) || !n || /길$|교$|고가|지하차도|IC$|JC$/.test(n)) continue;
    smRings(e, px)[0].filter(inBox).forEach(p => (rl[n] = rl[n] || []).push(p));
  }
  const span = a => Math.hypot(Math.max(...a.map(p => p[0])) - Math.min(...a.map(p => p[0])), Math.max(...a.map(p => p[1])) - Math.min(...a.map(p => p[1])));
  Object.entries(rl)
    .sort((a, b) => span(b[1]) - span(a[1]))
    .slice(0, 6)
    .forEach(([n, a]) => {
      const want = W * 0.3,
        c2 = a.slice().sort((p, q) => Math.abs(Math.hypot(p[0] - W / 2, p[1] - H / 2) - want) - Math.abs(Math.hypot(q[0] - W / 2, q[1] - H / 2) - want));
      c2.slice(0, 25).some(p => label(n, p, 14, '#7C848F', false, [[0, 14], [0, -14], [34, 0], [-34, 0]]));
    });
  for (const m of rings) {
    const R = m / mpp,
      t = m >= 1000 ? m / 1000 + 'km' : m + 'm';
    [135, 45, 180, 225, 315, 0].some(a => {
      const p = [SX + Math.cos((a * Math.PI) / 180) * (R + 20), SY + Math.sin((a * Math.PI) / 180) * (R + 12)];
      return inBox(p) && label(t, p, 14, '#6B737E', false, [[0, 0]]);
    });
  }
  // 옮긴 번호는 원래 자리와 선으로 잇기
  for (const m of ms) {
    if (Math.hypot(m.x - m.x0, m.y - m.y0) < 8) continue;
    const col = m.sale ? '#E8710A' : '#1B2F55';
    g.beginPath();
    g.moveTo(m.x0, m.y0);
    g.lineTo(m.x, m.y);
    g.lineWidth = 1.6;
    g.strokeStyle = col;
    g.stroke();
    g.beginPath();
    g.arc(m.x0, m.y0, 3.5, 0, 6.2832);
    g.fillStyle = col;
    g.fill();
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const m of ms) {
    g.beginPath();
    if (m.sale) g.rect(m.x - 16, m.y - 16, 32, 32);
    else g.arc(m.x, m.y, 17, 0, 6.2832);
    g.fillStyle = m.sale ? '#E8710A' : '#1B2F55';
    g.fill();
    g.lineWidth = 2.4;
    g.strokeStyle = '#fff';
    g.stroke();
    g.fillStyle = '#fff';
    font(17, true);
    g.fillText(m.t, m.x, m.y + 1);
  }
  for (const [r, col] of [[14, '#fff'], [9, '#E3000F']]) {
    g.beginPath();
    g.arc(SX, SY, r, 0, 6.2832);
    g.fillStyle = col;
    g.fill();
  }
  g.fillStyle = '#E3000F';
  g.fillRect(SX - 29, SY - 47, 58, 27);
  font(19, true);
  g.fillStyle = '#fff';
  g.fillText('SITE', SX, SY - 33);
  return cv.toDataURL('image/jpeg', 0.9);
}
// 그림을 비율에 맞게 가운데로 자르기 (예전 지도를 표지에 쓸 때 눌려 보이지 않게)
async function amCrop(data, ratio) {
  const im = new Image();
  await new Promise((ok, no) => {
    im.onload = ok;
    im.onerror = no;
    im.src = data;
  });
  const w = Math.min(im.naturalWidth, im.naturalHeight * ratio),
    h = w / ratio,
    cv = document.createElement('canvas');
  cv.width = Math.round(w);
  cv.height = Math.round(h);
  cv.getContext('2d').drawImage(im, (im.naturalWidth - w) / 2, (im.naturalHeight - h) / 2, w, h, 0, 0, cv.width, cv.height);
  return cv.toDataURL('image/jpeg', 0.9);
}
// 3쪽 지도와 표지 지도를 함께 만든다. 돌려주는 값: { data, tiles, cover }
async function reportMaps(center, pts, pts2, sido) {
  const all = [center].concat(pts, pts2),
    la = all.map(p => p.lat),
    lo = all.map(p => p.lon),
    lat = (Math.max(...la) + Math.min(...la)) / 2,
    lon = (Math.max(...lo) + Math.min(...lo)) / 2,
    cos = 111320 * Math.cos((lat * Math.PI) / 180),
    mpp = Math.max(2, ((Math.max(...lo) - Math.min(...lo)) * cos) / (AM_W - 160), ((Math.max(...la) - Math.min(...la)) * 110950) / (AM_H - 170)),
    main = { W: AM_W, H: AM_H, mpp, lat, lon },
    cov = Object.assign({ mpp: Math.max(2, Math.min(3.2, mpp * 0.75)), lat: center.lat, lon: center.lon }, AM_COVER),
    box = v => [v.lat - ((v.H / 2) * v.mpp) / 110950, v.lon - ((v.W / 2) * v.mpp) / cos, v.lat + ((v.H / 2) * v.mpp) / 110950, v.lon + ((v.W / 2) * v.mpp) / cos],
    a = box(main),
    b = box(cov);
  try {
    const D = await amFetch([Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])], mpp),
      marks = pts.map((p, i) => ({ lat: p.lat, lon: p.lon, t: String(i + 1) })).concat(pts2.map((p, i) => ({ lat: p.lat, lon: p.lon, t: String.fromCharCode(65 + i), sale: true })));
    return { data: amDraw(D, {}, main, center, marks, sido), tiles: true, cover: amDraw(D, { cover: true }, cov, center, [], sido) };
  } catch (e) {
    const mi = await mapImage(center, pts, 1640, 1100, pts2);
    if (mi && mi.tiles) mi.cover = await amCrop(mi.data, AM_COVER.W / AM_COVER.H).catch(() => null);
    return mi;
  }
}
