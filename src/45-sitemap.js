// 입지현황 지도(상세자료 PPT): OpenStreetMap 도로·건물·철도·공원·학교를 받아 위치도 양식(표·범례 없음, SITE + 반경 500m)으로 직접 그린다.
// 개발계획·정비구역 경계는 공개 API가 없어 넣지 않는다. 필요하면 따로 만든 위치도 그림을 '위치도 넣기'로 골라 이 쪽을 바꾼다.
const SM = { W: 1600, H: 706, MPP: 1.5, K: 2 }; // 논리 크기(px), 1px당 m, 그림 배율. 비율은 PPT 본문 폭 12.23 x 5.4in
const SM_HOSTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const SM_CACHE = new Map(); // '위도,경도' -> OSM 자료. 한 곳이 수 MB라 최근 SM_KEEP개만 둔다
const SM_KEEP = 3;
const SM_WAITS = [0, 4000, 10000]; // 지도 자료 서버가 붐비면(502·504) 쉬었다가 다시 받는다
let SM_MISS = false; // 지도 자료를 못 받아 입지현황 쪽을 뺐는지 (완료 문구에 알림)
let SM_FILE = null; // 사용자가 고른 위치도 { data, w, h, sat, lat, lon, name }
async function smFetch(c) {
  const key = c.lat.toFixed(5) + ',' + c.lon.toFixed(5);
  const dy = ((SM.H / 2) * SM.MPP + 60) / 111000,
    dx = ((SM.W / 2) * SM.MPP + 60) / (111000 * Math.cos((c.lat * Math.PI) / 180)),
    B = `(${(c.lat - dy).toFixed(6)},${(c.lon - dx).toFixed(6)},${(c.lat + dy).toFixed(6)},${(c.lon + dx).toFixed(6)})`;
  const q =
    `[out:json][timeout:40];(way[highway~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|living_street|motorway_link|trunk_link|primary_link|secondary_link)$"]${B};` +
    `way[building]${B};way[natural~"^(water|wood)$"]${B};relation[natural~"^(water|wood)$"]${B};way[waterway=riverbank]${B};way[leisure~"^(park|garden|stadium)$"]${B};relation[leisure~"^(park|garden|stadium)$"]${B};` +
    `way[landuse~"^(forest|grass)$"]${B};nwr[amenity~"^(school|university|hospital|townhall)$"][name]${B};nwr[shop~"^(mall|department_store|supermarket)$"][name]${B};` +
    `way[railway~"^(subway|light_rail|rail)$"][!service]${B};node[railway~"^(station|halt)$"][name]${B};);out body geom;`;
  return smQuery(key, q, 45000);
}
async function smQuery(key, q, ms) {
  if (SM_CACHE.has(key)) return SM_CACHE.get(key);
  let last = null;
  for (const [i, h] of SM_WAITS.flatMap(() => SM_HOSTS).entries()) {
    const wait = i % SM_HOSTS.length ? 0 : SM_WAITS[i / SM_HOSTS.length];
    if (wait) await sleep(wait);
    const ac = new AbortController(),
      to = setTimeout(() => ac.abort(), ms);
    try {
      const r = await fetch(h, { method: 'POST', body: new URLSearchParams({ data: q }), signal: ac.signal });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      if (j.elements && j.elements.length) {
        SM_CACHE.set(key, j.elements);
        while (SM_CACHE.size > SM_KEEP) SM_CACHE.delete(SM_CACHE.keys().next().value);
        return j.elements;
      }
      throw new Error(j.remark || '자료 없음');
    } catch (e) {
      last = e;
      if (e.name === 'AbortError') break; // 제한 시간을 다 쓴 경우는 더 기다리지 않는다
    } finally {
      clearTimeout(to);
    }
  }
  throw last || new Error('지도 자료 조회 실패');
}
// 관계(relation)의 선 조각을 이어 고리로 만든다
function smRings(e, px) {
  const P = g => g.filter(Boolean).map(px);
  if (e.type === 'way') return [P(e.geometry || [])];
  let segs = (e.members || []).filter(m => m.type === 'way' && m.geometry && m.role !== 'inner').map(m => m.geometry.filter(Boolean));
  segs = segs.filter(s => s.length > 1);
  const out = [],
    k = p => p.lat.toFixed(6) + p.lon.toFixed(6);
  while (segs.length) {
    let r = segs.pop().slice(),
      go = true;
    while (go && k(r[0]) !== k(r[r.length - 1])) {
      const E = k(r[r.length - 1]),
        i = segs.findIndex(s => k(s[0]) === E || k(s[s.length - 1]) === E);
      go = i >= 0;
      if (go) {
        const s = segs.splice(i, 1)[0];
        r = r.concat((k(s[0]) === E ? s : s.slice().reverse()).slice(1));
      }
    }
    out.push(P(r));
  }
  return out;
}
// 노선 이름 → [표시 글자, 색]. 지하철이 아닌 일반 철도는 null
function smLine(name, sido) {
  const s = String(name || '');
  const T = [
    [/신분당/, '신', '#D4003B'],
    [/수인|분당/, '수', '#F5A200'],
    [/경의|중앙선/, '경', '#77C4A3'],
    [/경춘/, '춘', '#0C8E72'],
    [/공항철도|인천국제공항선/, '공', '#0090D2'],
    [/경강/, '강', '#0054A6'],
    [/서해선/, '서', '#8FC31F'],
    [/GTX|수도권\s*광역급행/i, 'G', '#9A6292'],
    [/신림선/, '림', '#6789CA'],
    [/우이/, '우', '#B7C452'],
    [/김포/, '김', '#AD8605'],
    [/용인|에버라인/, '용', '#6FB245'],
    [/의정부/, '의', '#FDA600'],
    [/동해선/, '동', '#0054A6'],
  ];
  if (/고속/.test(s)) return null;
  // 수도권 전철은 지도 자료에 원래 선로 이름으로 올라 있는 구간이 많다
  const cap = !sido || /서울|경기|인천/.test(sido);
  if (cap && /경원선|경인선|경부선/.test(s)) return ['1', '#0052A4'];
  if (cap && /안산선|과천선|진접선/.test(s)) return ['4', '#00A5DE'];
  if (cap && /일산선/.test(s)) return ['3', '#EF7C1C'];
  if (cap && /하남선/.test(s)) return ['5', '#996CAC'];
  if (cap && /별내선/.test(s)) return ['8', '#E6186C'];
  for (const [re, t, c] of T) if (re.test(s)) return [t, c];
  const m = s.match(/(\d)\s*호선/);
  if (!m) return null;
  const C = {
    서울: { 1: '#0052A4', 2: '#00A84D', 3: '#EF7C1C', 4: '#00A5DE', 5: '#996CAC', 6: '#CD7C2F', 7: '#747F00', 8: '#E6186C', 9: '#BDB092' },
    인천: { 1: '#759CCE', 2: '#F5A251' },
    부산: { 1: '#F06A00', 2: '#81BF48', 3: '#BB8C00', 4: '#217DCB' },
    대구: { 1: '#D93F5C', 2: '#00AA80', 3: '#FFB100' },
    대전: { 1: '#007448' },
    광주: { 1: '#009088' },
  };
  const city = ['인천', '부산', '대구', '대전', '광주'].find(x => s.includes(x)) || (['부산', '대구', '대전', '광주'].includes(sido) ? sido : '서울');
  return [m[1], C[city][m[1]] || '#5B6573'];
}
// 상하행 두 선로를 한 줄로: 이미 그린 같은 노선과 나란한(약 30m 이내) 구간은 뺀다
function smThin(ways, near) {
  const acc = [];
  const covered = p =>
    acc.some(w => {
      for (let i = 1; i < w.length; i++) {
        const [ax, ay] = w[i - 1],
          bx = w[i][0] - ax,
          by = w[i][1] - ay,
          L = bx * bx + by * by;
        if (!L) continue;
        const t = ((p[0] - ax) * bx + (p[1] - ay) * by) / L;
        if ((t < 0 && i === 1) || (t > 1 && i === w.length - 1)) continue; // 끝을 벗어난 곳은 이어지는 구간
        const u = Math.max(0, Math.min(1, t));
        if (Math.hypot(p[0] - ax - u * bx, p[1] - ay - u * by) < near) return true;
      }
      return false;
    });
  for (const w of ways.slice().sort((a, b) => b.length - a.length)) {
    const d = [];
    for (let i = 1; i < w.length; i++) {
      const n = Math.max(1, Math.ceil(Math.hypot(w[i][0] - w[i - 1][0], w[i][1] - w[i - 1][1]) / 12));
      for (let j = i === 1 ? 0 : 1; j <= n; j++) d.push([w[i - 1][0] + ((w[i][0] - w[i - 1][0]) * j) / n, w[i - 1][1] + ((w[i][1] - w[i - 1][1]) * j) / n]);
    }
    let run = [];
    const runs = [];
    d.forEach(p => {
      if (covered(p)) {
        if (run.length > 1) runs.push(run);
        run = [];
      } else run.push(p);
    });
    if (run.length > 1) runs.push(run);
    acc.push(...runs);
  }
  // 빼면서 생긴 짧은 틈을 잇는다
  const ends = acc.flatMap((w, i) => [[w[0], i], [w[w.length - 1], i]]);
  for (const [p, i] of ends) {
    const o = ends.filter(e => e[1] !== i).map(e => [Math.hypot(e[0][0] - p[0], e[0][1] - p[1]), e[0]]).sort((a, b) => a[0] - b[0])[0];
    if (o && o[0] > 0.5 && o[0] < near * 1.8) acc.push([p, o[1]]);
  }
  return acc;
}
// 글자·역 이름표 그리기 도구 (입지현황 지도와 단지 분포 지도가 같이 쓴다)
function smKit(g, W, H, FN) {
  // 글자 자리: 겹치면 옆자리를 찾고, 없으면 적지 않는다
  const used = [];
  const free = b => b[0] > 6 && b[1] > 6 && b[2] < W - 6 && b[3] < H - 6 && !used.some(u => b[0] < u[2] + 4 && b[2] > u[0] - 4 && b[1] < u[3] + 3 && b[3] > u[1] - 3);
  const font = (s, b) => (g.font = `${b ? 'bold ' : ''}${s}px ${FN}`);
  const label = (t, p, size, col, bold, tries) => {
    font(size, bold);
    const w = g.measureText(t).width,
      h = size * 1.15;
    for (const [dx, dy] of tries || [[0, 0], [0, h], [0, -h], [w * 0.6, 0], [-w * 0.6, 0]]) {
      const x = p[0] + dx,
        y = p[1] + dy,
        b = [x - w / 2, y - h / 2, x + w / 2, y + h / 2];
      if (!free(b)) continue;
      used.push(b);
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineWidth = 4;
      g.strokeStyle = 'rgba(255,255,255,.88)';
      g.strokeText(t, x, y);
      g.fillStyle = col;
      g.fillText(t, x, y);
      return true;
    }
    return false;
  };
  const pill = (s, fs) => {
    const k = fs / 20;
    font(fs, true);
    const tw = g.measureText(s.name).width,
      w = s.lines.length * 23 * k + tw + 22 * k,
      h = 32 * k;
    const spot = [[14 * k, 12 * k], [14 * k, -44 * k], [-w - 14 * k, 12 * k], [-w - 14 * k, -44 * k], [-w / 2, 16 * k], [-w / 2, -48 * k]].map(([dx, dy]) => [s.p[0] + dx, s.p[1] + dy]).find(([x, y]) => free([x, y, x + w, y + h]));
    if (spot) {
      const [x, y] = spot;
      used.push([x, y, x + w, y + h]);
      g.beginPath();
      g.roundRect(x, y, w, h, h / 2);
      g.fillStyle = '#fff';
      g.fill();
      g.lineWidth = 1;
      g.strokeStyle = '#C9CED5';
      g.stroke();
      let bx = x + 19 * k;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      for (const [t, col] of s.lines) {
        g.beginPath();
        g.arc(bx, y + h / 2, 10 * k, 0, 6.2832);
        g.fillStyle = col;
        g.fill();
        g.fillStyle = '#fff';
        font(13 * k, true);
        g.fillText(t, bx, y + h / 2 + 1);
        bx += 23 * k;
      }
      font(fs, true);
      g.fillStyle = '#2A2F38';
      g.textAlign = 'left';
      g.fillText(s.name, x + (10 + s.lines.length * 23 + (s.lines.length ? 0 : 1)) * k, y + h / 2 + 1);
    }
    g.beginPath();
    g.arc(s.p[0], s.p[1], 7.5 * k, 0, 6.2832);
    g.fillStyle = '#fff';
    g.fill();
    g.lineWidth = 3.2 * k;
    g.strokeStyle = '#2A2F38';
    g.stroke();
  };
  return { used, free, label, font, pill };
}
// 그림판: 배율 K로 만든 캔버스와 선·면 도구 (입지현황 지도와 단지 분포 지도가 같이 쓴다)
const SM_FONT = "'Malgun Gothic','맑은 고딕','Apple SD Gothic Neo','Noto Sans KR','Noto Sans CJK KR',sans-serif";
function smBoard(W, H, K, px) {
  const cv = document.createElement('canvas');
  cv.width = W * K;
  cv.height = H * K;
  const g = cv.getContext('2d');
  g.scale(K, K);
  g.lineJoin = g.lineCap = 'round';
  g.fillStyle = '#F6F6F6';
  g.fillRect(0, 0, W, H);
  // 도형 좌표는 여러 번 쓰이므로 한 번만 계산한다
  const RC = new Map(),
    rings = e => {
      if (!RC.has(e)) RC.set(e, smRings(e, px));
      return RC.get(e);
    };
  const path = (pts, close) => {
    pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
    if (close) g.closePath();
  };
  const fill = (e, col, st) => {
    g.beginPath();
    rings(e).forEach(r => path(r, true));
    g.fillStyle = col;
    g.fill('evenodd');
    if (st) {
      g.strokeStyle = st;
      g.lineWidth = 0.5;
      g.stroke();
    }
  };
  const strokeAll = (ws, w, col) => {
    g.lineWidth = w;
    g.strokeStyle = col;
    ws.forEach(r => {
      g.beginPath();
      path(r);
      g.stroke();
    });
  };
  // 그림을 꺼내고 캔버스 메모리(수십 MB)를 바로 돌려준다
  const done = () => {
    const data = cv.toDataURL('image/jpeg', 0.9);
    cv.width = cv.height = 0;
    return data;
  };
  return { g, rings, path, fill, strokeAll, done };
}
const smSpan = a => {
  const x = a.map(p => p[0]),
    y = a.map(p => p[1]);
  return Math.hypot(maxOf(x) - minOf(x), maxOf(y) - minOf(y));
};
function smRails(solid, px, sido, MPP) {
  const T = e => e.tags || {};
  const rails = solid.filter(e => T(e).railway && T(e).railway !== 'station'),
    byLine = new Map();
  for (const e of rails) {
    const l = smLine(T(e).name || T(e).ref, sido);
    if (!l && T(e).railway !== 'rail') continue;
    const key = l ? l[0] + l[1] : '-';
    if (!byLine.has(key)) byLine.set(key, { l, w: [] });
    byLine.get(key).w.push(smRings(e, px)[0]);
  }
  return [...byLine.values()].map(o => ({ l: o.l, w: smThin(o.w, 34 / MPP) }));
}
function smStations(D, px, lines, MPP, CX, CY) {
  // 역: 같은 이름은 하나로, 100m 안을 지나는 노선을 배지로
  const st = [];
  for (const e of D.filter(e => e.type === 'node' && /station|halt/.test((e.tags || {}).railway || ''))) {
    const name = String((e.tags || {})['name:ko'] || (e.tags || {}).name || '').replace(/\s*\(.*\)$/, '').replace(/역$/, '') + '역',
      p = px(e),
      o = st.find(s => s.name === name && Math.hypot(s.p[0] - p[0], s.p[1] - p[1]) < 400 / MPP);
    if (o) o.all.push(p);
    else st.push({ name, p, all: [p] });
  }
  for (const s of st) {
    s.p = [0, 1].map(i => s.all.reduce((a, p) => a + p[i], 0) / s.all.length);
    s.d = Math.hypot(s.p[0] - CX, s.p[1] - CY) * MPP;
    // 표시 점은 가장 가까운 노선 위로 옮긴다
    const on = lines.flatMap(o => o.w.flat()).map(q => [Math.hypot(q[0] - s.p[0], q[1] - s.p[1]), q]).sort((a, b) => a[0] - b[0])[0];
    s.lines = lines.filter(o => o.l && o.w.some(r => r.some(q => s.all.some(p => Math.hypot(q[0] - p[0], q[1] - p[1]) < 100 / MPP)))).map(o => o.l);
    if (on && on[0] < 90 / MPP) s.p = on[1];
  }
  return st;
}
function smShort(n) {
  const M = { Homeplus: '홈플러스', 'E-Mart': '이마트', Emart: '이마트', 'Lotte Mart': '롯데마트', Costco: '코스트코' };
  return (M[n] || String(n))
    .replace(/^서울(?=.+(초등|중|고등)학교$)/, '')
    .replace(/초등학교$/, '초')
    .replace(/고등학교$/, '고')
    .replace(/중학교$/, '중')
    .slice(0, 14);
}
async function siteMapImage(c, sido) {
  const D = await smFetch(c),
    { W, H, MPP, K } = SM,
    kx = (111320 * Math.cos((c.lat * Math.PI) / 180)) / MPP,
    ky = 110950 / MPP,
    CX = W / 2,
    CY = H / 2 + 8,
    px = p => [CX + (p.lon - c.lon) * kx, CY - (p.lat - c.lat) * ky],
    R500 = 500 / MPP;
  const { g, rings, path, fill, strokeAll, done } = smBoard(W, H, K, px);
  const T = e => e.tags || {},
    nm = e => T(e)['name:ko'] || T(e).name || '';
  const area = e =>
    e.type === 'node'
      ? 0
      : rings(e).reduce((s, r) => s + Math.abs(r.reduce((a, p, i) => a + p[0] * r[(i + 1) % r.length][1] - r[(i + 1) % r.length][0] * p[1], 0)) / 2, 0) * MPP * MPP;
  // 화면 안에 보이는 부분의 가운데
  const mid = e => {
    const r = rings(e).flat(),
      x = r.map(p => Math.max(0, Math.min(W, p[0]))),
      y = r.map(p => Math.max(0, Math.min(H, p[1])));
    return [(minOf(x) + maxOf(x)) / 2, (minOf(y) + maxOf(y)) / 2];
  };
  const solid = D.filter(e => e.type !== 'node');
  for (const e of solid) if (/^(wood)$/.test(T(e).natural || '') || /forest|grass/.test(T(e).landuse || '')) fill(e, '#E9F0E9');
  const water = solid.filter(e => /water/.test(T(e).natural || '') || T(e).waterway === 'riverbank');
  water.forEach(e => fill(e, '#D3DFE8'));
  const HW = { motorway: 13, trunk: 11, primary: 11, secondary: 9, tertiary: 6.5, motorway_link: 5, trunk_link: 5, primary_link: 4.5, secondary_link: 4, residential: 3, unclassified: 3, living_street: 2.6 };
  const roads = solid.filter(e => HW[T(e).highway] && T(e).tunnel !== 'yes').sort((a, b) => HW[T(a).highway] - HW[T(b).highway]);
  for (const e of roads) {
    const w = HW[T(e).highway];
    g.beginPath();
    path(rings(e)[0]);
    g.lineWidth = w;
    g.strokeStyle = w > 6 ? '#DDDEE1' : '#FFFFFF';
    g.stroke();
  }
  for (const e of solid) if (T(e).building) fill(e, '#EBECED', '#E0E2E4');
  // 공원·학교·대형 상업시설 면
  const inBox = p => p[0] > 10 && p[0] < W - 10 && p[1] > 10 && p[1] < H - 10;
  const parks = solid.filter(e => /park|garden/.test(T(e).leisure || '') && area(e) > 1200),
    schools = solid.filter(e => /school|university/.test(T(e).amenity || '') && /(초등학교|중학교|고등학교|대학교|대학)$/.test(nm(e))),
    // 폐점·폐원한 곳이 남아 있을 수 있어 상업시설·병원은 카카오 장소 검색에서도 나오는 것만 쓴다
    live = async (arr, cat) => {
      const ok = await Promise.all(
        arr.map(async e => {
          const [x, y] = mid(e),
            r = await kakaoNear({ kw: smShort(nm(e)) }, { lat: c.lat - (y - CY) / ky, lon: c.lon + (x - CX) / kx }, 300, z => cat.test(z.category_name || '') && !/주차|ATM|장례/.test(z.category_name + z.place_name));
          return !!(r && r.items.length);
        }),
      );
      return arr.filter((e, i) => ok[i]);
    },
    shops = await live(solid.filter(e => T(e).shop && area(e) > 2500 && inBox(mid(e))), /마트|백화점|쇼핑|아울렛|복합/),
    hosp = await live(solid.filter(e => T(e).amenity === 'hospital' && area(e) > 3000 && /병원|의료원/.test(nm(e)) && inBox(mid(e))), /병원|의료/);
  parks.forEach(e => fill(e, 'rgba(63,154,102,.26)'));
  water.forEach(e => fill(e, '#D3DFE8'));
  schools.forEach(e => fill(e, 'rgba(132,146,166,.28)'));
  shops.forEach(e => fill(e, 'rgba(217,70,111,.24)'));
  // 반경 500m
  g.beginPath();
  g.arc(CX, CY, R500, 0, 6.2832);
  g.setLineDash([1, 5]);
  g.lineWidth = 1.8;
  g.strokeStyle = 'rgba(42,47,56,.75)';
  g.stroke();
  g.setLineDash([]);
  // 철도
  const lines = smRails(solid, px, sido, MPP);
  lines.filter(o => !o.l).forEach(o => strokeAll(o.w, 2.5, '#A9AFB8'));
  lines.filter(o => o.l).forEach(o => strokeAll(o.w, 9, '#FFFFFF'));
  lines.filter(o => o.l).forEach(o => strokeAll(o.w, 5, o.l[1]));
  const { used, label, font, pill } = smKit(g, W, H, SM_FONT);
  used.push([CX - 45, CY - 66, CX + 45, CY + 20]);
  const st = smStations(D, px, lines, MPP, CX, CY);
  st.sort((a, b) => a.d - b.d);
  const seen = st.filter(s => inBox(s.p));
  for (const s of seen) used.push([s.p[0] - 9, s.p[1] - 9, s.p[0] + 9, s.p[1] + 9]);
  seen.forEach(s => pill(s, 20));
  // 노선 위에는 글자를 놓지 않는다
  for (const o of lines) for (const q of o.w.flat()) if (inBox(q)) used.push([q[0] - 5, q[1] - 5, q[0] + 5, q[1] + 5]);
  // 시설 이름 (많아야 12개): 상업시설 → 학교 → 공원 → 공공·의료
  const pub = hosp.concat(solid.filter(e => (T(e).amenity === 'townhall' || T(e).leisure === 'stadium') && area(e) > 3000 && !/동$/.test(nm(e))));
  const near = (a, b) => Math.hypot(mid(a)[0] - CX, mid(a)[1] - CY) - Math.hypot(mid(b)[0] - CX, mid(b)[1] - CY);
  const names = new Set();
  let left = 12;
  const put = (arr, max, col) => {
    let k = 0;
    for (const e of arr.slice().sort(near)) {
      const t = smShort(nm(e));
      if (k >= max || !left) break;
      if (!t || names.has(t) || !inBox(mid(e)) || !label(t, mid(e), 18, col, false)) continue;
      names.add(t);
      k++;
      left--;
    }
  };
  put(shops, 3, '#B32B55');
  put(schools, 5, '#2A2F38');
  put(parks.filter(e => nm(e) && area(e) > 5000), 3, '#2B6E49');
  put(pub, 3, '#2A2F38');
  // 도로명: 화면에 길게 보이는 간선도로 5개
  const rl = {};
  for (const e of roads) {
    if (!/trunk$|primary$|secondary$/.test(T(e).highway) || !nm(e) || /길$/.test(nm(e))) continue;
    rings(e)[0].filter(inBox).forEach(p => (rl[nm(e)] = rl[nm(e)] || []).push(p));
  }
  Object.entries(rl)
    .sort((a, b) => smSpan(b[1]) - smSpan(a[1]))
    .slice(0, 5)
    .forEach(([n, a]) => {
      const c2 = a.slice().sort((p, q) => Math.abs(Math.hypot(p[0] - CX, p[1] - CY) - 420) - Math.abs(Math.hypot(q[0] - CX, q[1] - CY) - 420));
      c2.slice(0, 25).some(p => label(n, p, 15.5, '#7C848F', false, [[0, 16], [0, -16], [36, 0], [-36, 0]]));
    });
  label('500m', [CX + R500 * 0.79 + 26, CY + R500 * 0.62 + 8], 15.5, '#6B737E', false);
  // 대상지
  for (const [r, col] of [[15, '#fff'], [10, '#E3000F']]) {
    g.beginPath();
    g.arc(CX, CY, r, 0, 6.2832);
    g.fillStyle = col;
    g.fill();
  }
  g.fillStyle = '#E3000F';
  g.fillRect(CX - 33, CY - 52, 66, 30);
  font(22, true);
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('SITE', CX, CY - 36);
  return { data: done() };
}
// 고른 위치도 그림 읽기. 위치도 양식(16:9, 흰 여백에 제목)이면 제목을 빼고 지도 부분만 쓴다
async function smReadFile(file) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('PNG나 JPG 그림 파일만 넣을 수 있어요.');
  const url = URL.createObjectURL(file);
  try {
    const im = await new Promise((ok, no) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => no(new Error('그림을 읽지 못했어요.'));
      i.src = url;
    });
    const w = im.naturalWidth,
      h = im.naturalHeight,
      cv = document.createElement('canvas');
    cv.width = 160;
    cv.height = 90;
    let g = cv.getContext('2d', { willReadFrequently: true });
    g.drawImage(im, 0, 0, 160, 90);
    const small = g.getImageData(0, 0, 160, 90).data,
      white = (x, y) => [0, 1, 2].every(k => small[(y * 160 + x) * 4 + k] > 250);
    let form = Math.abs(w / h - 16 / 9) < 0.02;
    for (let y = 0; form && y < 90; y++) if (!white(1, y) || !white(158, y)) form = false;
    for (let x = 0; form && x < 160; x += 3) if (!white(x, 0)) form = false;
    const [sx, sy, sw, sh] = form ? [0.03, 104 / 900, 0.94, 765 / 900] : [0, 0, 1, 1],
      z = Math.min(1, 3200 / (w * sw));
    cv.width = Math.round(w * sw * z);
    cv.height = Math.round(h * sh * z);
    g = cv.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, cv.width, cv.height);
    g.drawImage(im, w * sx, h * sy, w * sw, h * sh, 0, 0, cv.width, cv.height);
    // 바탕이 어두우면 위성사진으로 보고 출처를 덧붙인다 (밝기는 줄인 그림에서 지도 부분만 본다)
    let s = 0,
      n = 0;
    if (form)
      for (let y = 11; y < 86; y++)
        for (let x = 6; x < 154; x++, n += 3) for (let k = 0; k < 3; k++) s += small[(y * 160 + x) * 4 + k];
    const out = { data: cv.toDataURL('image/jpeg', 0.92), w: cv.width, h: cv.height, sat: form && s / n < 130 };
    cv.width = cv.height = 0;
    return out;
  } finally {
    URL.revokeObjectURL(url);
  }
}
const smFileOn = () => (SM_FILE && S.center && hav(S.center.lat, S.center.lon, SM_FILE.lat, SM_FILE.lon) < 30 ? SM_FILE : null);
// 화면: '위치도 넣기' 칸. 고른 그림은 그때의 대상지에만 쓰고, 대상지를 바꾸면 자동 지도로 돌아간다
function smLabel() {
  const t = $('#smname'),
    f = smFileOn();
  if (!t) return;
  t.textContent = f ? f.name : '자동 지도 (지하철·학교·공원)';
  $('#smdel').style.display = f ? '' : 'none';
}
function smSetup() {
  const d = document.createElement('div');
  d.id = 'smbox';
  d.style.cssText = 'grid-column:1/-1;display:flex;align-items:center;gap:6px;font-size:12px;color:#6b7785';
  d.innerHTML =
    '<span style="flex:none">상세자료 위치도</span><span id="smname" style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#222831"></span>' +
    '<button type="button" id="smadd" style="flex:none;padding:3px 8px">위치도 넣기</button><button type="button" id="smdel" style="flex:none;padding:3px 8px">빼기</button><input type="file" id="smfile" accept="image/png,image/jpeg,image/webp" hidden>';
  $('.ctrl').appendChild(d);
  $('#smadd').onclick = () => {
    if (!S.center) return status('먼저 주소를 검색해 대상지를 정해 주세요.', true);
    $('#smfile').click();
  };
  $('#smdel').onclick = () => {
    SM_FILE = null;
    smLabel();
  };
  $('#smfile').onchange = async () => {
    const f = $('#smfile').files[0],
      c = S.center;
    $('#smfile').value = '';
    if (!f || !c) return;
    try {
      SM_FILE = Object.assign(await smReadFile(f), { lat: c.lat, lon: c.lon, name: f.name });
      status('위치도를 넣었어요. 상세자료 PPT를 만들면 들어가요.');
    } catch (e) {
      status(e.message || '그림을 읽지 못했어요.', true);
    }
    smLabel();
  };
  smLabel();
}
// 상세자료 첫 쪽: 사업지 주변 입지현황. 제목의 개수는 다음 쪽(입지환경)과 같은 카카오 검색 결과로 센다
async function addSiteMapSlide(K, env) {
  const { page, F, LX, LW, MUTE } = K,
    top = 1.42,
    bh = 5.4,
    f = smFileOn(),
    cnt = (rs, lab) => {
      const s = new Set(rs.flatMap(r => (r ? r.items : [])).filter(x => +x.distance <= 500).map(x => String(x.place_name).split(' ')[0]));
      return s.size ? `${lab} ${s.size}곳` : '';
    },
    txt = [cnt([env.sub], '지하철역'), cnt([env.el, env.mi, env.hi], '초·중·고'), cnt([env.park], '공원')].filter(Boolean).join(', '),
    head = '사업지 주변 입지현황' + (txt ? `: 반경 500m 안 ${txt}` : '');
  SM_MISS = false;
  reportStep('기초자료 준비 중… 입지현황 지도');
  if (f) {
    const w = Math.min(LW, (bh * f.w) / f.h),
      h = (w * f.h) / f.w,
      sl = page(head, 'SITE LOCATION');
    sl.addImage({ data: f.data, x: LX + (LW - w) / 2, y: top + (bh - h) / 2, w, h, altText: '사업지 주변 입지현황 지도' });
    if (f.sat) sl.addText('위성사진 © Kakao', { x: LX + LW - 3, y: 6.84, w: 3, h: 0.15, fontFace: F, fontSize: 7.5, color: MUTE, align: 'right', margin: 0, isTextBox: true });
    return;
  }
  let m = null;
  try {
    m = await siteMapImage(S.center, K.sido);
  } catch (e) {
    SM_MISS = true;
    return;
  }
  const sl = page(head, 'SITE LOCATION');
  sl.addImage({ data: m.data, x: LX, y: top, w: LW, h: bh, altText: '사업지 주변 입지현황 지도' });
}
