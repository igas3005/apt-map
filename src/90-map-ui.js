// 지도 핀, 목록·상세 화면, 주소 검색
/* ---------- 지도 ---------- */
function setCenter(lat, lon, label, o) {
  o = o || {};
  S.center = { lat, lon, label };
  smLabel();
  S.sel = null;
  $('#detail').hidden = true;
  xsel = null;
  X.silv = [];
  renderExtraPins();
  $('#maphint').style.display = 'none';
  const ll = new kakao.maps.LatLng(lat, lon);
  if (!centerMarker) centerMarker = new kakao.maps.Marker({ position: ll, map });
  else {
    centerMarker.setPosition(ll);
    centerMarker.setMap(map);
  }
  if (!circle)
    circle = new kakao.maps.Circle({
      center: ll,
      radius: S.rad,
      strokeWeight: 2,
      strokeColor: '#4655d6',
      strokeOpacity: 0.85,
      strokeStyle: 'dashed',
      fillColor: '#4655d6',
      fillOpacity: 0.06,
      map,
    });
  else {
    circle.setPosition(ll);
    circle.setRadius(S.rad);
    circle.setMap(map);
  }
  map.setCenter(ll);
  refresh(!o.keepView);
}
// 지도 핀 하나: 아파트·오피스텔·토지·상가·분양이 모두 이것을 쓴다. arr에 모아 두었다가 clearPins로 한꺼번에 지운다
function addPin(arr, { lat, lon, cls, html, title, z, dot, onClick }) {
  const el = document.createElement('div');
  el.className = cls;
  if (!dot) el.innerHTML = html;
  el.title = title;
  el.addEventListener('click', e => {
    e.stopPropagation();
    onClick();
  });
  const ov = new kakao.maps.CustomOverlay({
    position: new kakao.maps.LatLng(lat, lon),
    content: el,
    xAnchor: dot ? 0.5 : 0.12,
    yAnchor: dot ? 0.5 : 1,
    zIndex: z,
    clickable: true,
  });
  ov.setMap(map);
  arr.push(ov);
}
function clearPins(arr) {
  for (const o of arr) o.setMap(null);
  arr.length = 0;
}
// 확대 수준이 바뀌었을 때 핀 모양(점/가격표, 이름 표시)이 달라지는 경우에만 다시 그린다
let PIN_LV = '';
const pinLv = () => (map.getLevel() >= 6 ? 'dot' : map.getLevel() <= 4 ? 'name' : 'tag');
function onZoom() {
  const v = pinLv();
  if (v === PIN_LV) return;
  PIN_LV = v;
  if (!isLC()) renderPins();
}
function renderPins() {
  clearPins(S.ov);
  clearPins(LC.ov);
  if (S.asset === 'offi') {
    renderOffiPins();
    return;
  }
  clearPins(OF.ov);
  if (isLC()) {
    renderLCPins();
    return;
  }
  if (!map) return;
  const lvl = map.getLevel(),
    items = S.list.slice(0, 300),
    dots = lvl >= 6 && items.length > 120;
  for (const it of items) {
    const c = C[it.id],
      s = S.sum.get(it.id),
      sel = S.sel === it.id;
    addPin(S.ov, {
      lat: c.lat,
      lon: c.lon,
      dot: dots,
      cls: (dots ? 'dot' : 'pin') + (s ? '' : ' none') + (sel ? ' sel' : ''),
      html: (s ? `<small>${s.py}평</small><b>${eok(s.val)}</b>` : '<small>거래없음</small><b>-</b>') + (lvl <= 4 || sel ? `<i class="nm">${esc(c.name)}</i>` : ''),
      title: c.name,
      z: sel ? 20 : 1,
      onClick: () => select(it.id, false),
    });
  }
}

/* ---------- 목록 / 상세 ---------- */
function renderList() {
  const el = $('#list');
  if (S.asset === 'offi') {
    renderOffiList();
    return;
  }
  if (isLC()) {
    renderLCList();
    return;
  }
  if (S.tab === 'sale') {
    renderSaleList();
    return;
  }
  if (!S.center) {
    el.innerHTML = '<div class="empty">주소를 검색하거나 지도를 클릭하면<br>반경 안의 단지와 시세가 여기에 나와요.</div>';
    return;
  }
  const n = S.list.length;
  let h = `<div class="lh"><b>${esc(S.center.label || '선택한 위치')}</b> 반경 ${radiusTxt(S.rad)} · 단지 ${n.toLocaleString('ko-KR')}개${n > 300 ? ' (가까운 300개 표시)' : ''}</div>`;
  if (!n) h += '<div class="empty">이 반경에 등록된 단지가 없어요.<br>반경을 넓혀 보세요.</div>';
  h += S.list
    .slice(0, 300)
    .map(it => {
      const c = C[it.id],
        s = S.sum.get(it.id),
        inf = infoLine(c);
      const px = s
        ? `<div class="px"><b>${eok(s.val)}</b><small>${s.py}평 · ${s.cnt}건</small></div>`
        : S.hasData
          ? '<div class="px"><small>거래 없음</small></div>'
          : '';
      return `<div class="item${S.sel === it.id ? ' sel' : ''}" data-id="${it.id}"><div class="n"><div class="nm">${esc(c.name)}</div><div class="ad">${esc(c.umd)} ${esc(c.jibun)} · ${distTxt2(it.d)}</div>${inf ? `<div class="inf">${inf}</div>` : ''}</div>${px}</div>`;
    })
    .join('');
  if (X.silv.length)
    h +=
      `<div class="lh"><b>분양권·입주권 거래 단지</b> ${X.silv.length}곳 (입주 전)</div>` +
      X.silv
        .map(g => {
          const b = silvBest(g.trades);
          return `<div class="item" data-vid="${esc(g.key)}"><div class="n"><div class="nm">${esc(g.name)}</div><div class="ad">${esc(g.addr)} · ${Math.round(g.d)}m</div></div><div class="px"><b>${eok(b.val)}</b><small>${b.py}평 · ${b.n}건</small></div></div>`;
        })
        .join('');
  el.innerHTML = h;
}
function select(id, pan) {
  if (xsel) {
    xsel = null;
    renderExtraPins();
  }
  S.sel = id;
  S.dtype = null;
  renderDetail();
  renderPins();
  renderList();
  if (pan) map.panTo(new kakao.maps.LatLng(C[id].lat, C[id].lon));
  const it = document.querySelector(`.item[data-id="${id}"]`);
  if (it) it.scrollIntoView({ block: 'nearest' });
}
function chart(arr) {
  const W = 360,
    H = 130,
    pl = 36,
    pb = 18,
    pt = 6,
    pr = 4,
    ms = recentMonths(S.months),
    byM = groupBy(arr, t => Math.floor(t[0] / 100));
  const vals = ms.map(m => {
    const v = (byM.get(m) || []).map(t => t[3]);
    return v.length ? { m, v: med(v), n: v.length } : { m, v: null, n: 0 };
  });
  const all = vals.filter(x => x.v != null).map(x => x.v);
  if (!all.length) return '';
  const mx = Math.max(...all) * 1.08,
    bw = (W - pl - pr) / ms.length,
    ih = H - pt - pb;
  let s = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="월별 중위 거래가">`;
  for (let k = 0; k <= 3; k++) {
    const y = pt + ih - (ih * k) / 3;
    s += `<line x1="${pl}" x2="${W - pr}" y1="${y}" y2="${y}" stroke="var(--line)"/><text x="${pl - 4}" y="${y + 3.5}" font-size="10" text-anchor="end" fill="var(--mute)">${((mx * k) / 3 / 10000).toFixed(mx >= 100000 ? 0 : 1)}억</text>`;
  }
  vals.forEach((o, k) => {
    const x = pl + k * bw + bw * 0.15,
      w = bw * 0.7,
      last = k >= vals.length - 2;
    if (o.v != null) {
      const h = (ih * o.v) / mx;
      s += `<rect x="${x}" y="${pt + ih - h}" width="${w}" height="${h}" rx="2" fill="var(--accent)" ${last ? 'opacity=".4"' : ''}><title>${String(o.m).slice(2, 4)}.${String(o.m).slice(4)} 중위 ${eokFull(o.v)} (${o.n}건)</title></rect>`;
    }
    if (k % (ms.length > 8 ? 2 : 1) === 0)
      s += `<text x="${x + w / 2}" y="${H - 5}" font-size="10" text-anchor="middle" fill="var(--mute)">${String(o.m).slice(2, 4)}.${String(o.m).slice(4)}</text>`;
  });
  return s + '</svg>';
}
// 단지(아파트·오피스텔) 상세의 거래 부분: 전용면적 타입 칩 · 중위/최고/최저 · 월별 차트 · 최근 15건 · 주석
// all: 기간 안 거래 [계약일, 전용, 층, 만원], sel: 고른 타입('all' 또는 typeOf 값)
function tradeBlock(all, sel, o) {
  const types = new Map();
  for (const t of all) types.set(o.typeOf(t), (types.get(o.typeOf(t)) || 0) + 1);
  const arr = sel === 'all' ? all : all.filter(t => o.typeOf(t) === sel),
    am = arr.map(t => t[3]),
    ch = chart(arr);
  return (
    '<div class="chips">' +
    [...types.keys()]
      .sort((a, b) => a - b)
      .map(k => `<button data-t="${k}" class="${sel === k ? 'on' : ''}">${o.chip(k)} ${types.get(k)}</button>`)
      .join('') +
    `<button data-t="all" class="${sel === 'all' ? 'on' : ''}">전체 ${all.length}</button></div>` +
    `<div class="kv"><div><small>거래 ${arr.length}건 중위</small><b>${eokFull(med(am))}</b></div><div><small>최고</small><b>${eokFull(Math.max(...am))}</b></div><div><small>최저</small><b>${eokFull(Math.min(...am))}</b></div></div>` +
    (ch ? `<div class="sec">월별 중위 거래가</div>${ch}` : '') +
    '<div class="sec">최근 거래</div><table><tr><th>계약일</th><th>전용</th><th>층</th><th>거래가</th></tr>' +
    arr
      .slice()
      .sort((a, b) => b[0] - a[0])
      .slice(0, 15)
      .map(t => `<tr><td>${ds(t[0])}</td><td>${o.area(t[1])}</td><td>${t[2]}</td><td><b>${eokFull(t[3])}</b></td></tr>`)
      .join('') +
    `</table><div class="note">${o.note}</div>`
  );
}
function renderDetail() {
  const el = $('#detail'),
    c = C[S.sel];
  if (!c) {
    el.hidden = true;
    return;
  }
  el.hidden = false;
  const cut = cutoff(),
    all = tradesOf(S.sel).filter(t => t[0] >= cut);
  const dom = dominant(all.filter(t => t[1] >= bandOf().a && t[1] < bandOf().b), true) || dominant(all, true);
  if (S.dtype == null) S.dtype = dom ? dom.k : 'all';
  let h = `<button class="x" id="dx">닫기</button><h2>${esc(c.name)}</h2><div class="ad">${esc(c.sido)} ${esc(c.gu)} ${esc(c.umd)} ${esc(c.jibun)}${infoLine(c) ? '<br>' + infoLine(c) : ''}</div>`;
  if (!S.hasData) h += '<div class="note">국토부 인증키를 입력하면 시세가 표시돼요.</div>';
  else if (!all.length)
    h += `<div class="note">최근 ${S.months}개월 거래가 없어요. 기간을 늘리거나, 실거래 신고 단지명이 달라 매칭되지 않았을 수 있어요.</div>`;
  else
    h += tradeBlock(all, S.dtype, {
      typeOf: t => Math.floor(t[1] + 1e-6), // 전용면적은 소수점 버림 (84.97㎡→84㎡, 보고서와 같은 기준)
      chip: k => `${k}㎡ (${pyeong(k)}평)`,
      area: a => `${a}㎡ (${pyeong(a)}평)`,
      note: '연한 막대는 신고 기한(계약 후 30일) 때문에 아직 집계 중일 수 있는 최근 두 달이에요. 전용면적은 소수점 버림(84.97㎡→84㎡), 평형은 공급면적 추정치(전용률 75.8% 가정)예요. 직거래는 빼고 계산했어요.',
    });
  const dv = directOf(S.sel).filter(t => t[0] >= cut);
  if (dv.length)
    h +=
      `<details class="direct"><summary>직거래 ${dv.length}건 (시세 계산 제외)</summary><table><tr><th>계약일</th><th>전용</th><th>층</th><th>거래가</th></tr>` +
      dv
        .slice()
        .sort((a, b) => b[0] - a[0])
        .slice(0, 20)
        .map(t => `<tr><td>${ds(t[0])}</td><td>${t[1]}㎡</td><td>${t[2]}</td><td>${eokFull(t[3])}</td></tr>`)
        .join('') +
      '</table><div class="note">가족 간 거래·공공기관 일괄 매입처럼 시세와 동떨어진 값이 많아 중위가·최근 거래가·보고서에서 뺐어요.</div></details>';
  const sv = (SILVC.get(S.sel) || []).filter(t => t[0] >= cut);
  if (sv.length) h += `<div class="sec">분양권·입주권 실거래 (${sv.length}건)</div>` + silvTable(sv);
  el.innerHTML = h;
  $('#dx').onclick = () => {
    S.sel = null;
    el.hidden = true;
    renderPins();
    renderList();
  };
  el.querySelectorAll('.chips button').forEach(
    b =>
      (b.onclick = () => {
        S.dtype = b.dataset.t === 'all' ? 'all' : +b.dataset.t;
        renderDetail();
      }),
  );
}

/* ---------- 검색 ---------- */
let sugItems = [],
  sugOn = -1,
  deb = 0,
  sugSeq = 0;
function search(q, cb) {
  const m = q.match(/^(-?\d{2}\.\d+)\s*[, ]\s*(-?\d{2,3}\.\d+)$/);
  if (m) return cb([{ label: `좌표 ${m[1]}, ${m[2]}`, sub: '입력한 좌표', lat: +m[1], lon: +m[2] }]);
  const out = [];
  let pending = 2;
  const OK = kakao.maps.services.Status.OK;
  const done = () => {
    if (--pending === 0) cb(out);
  };
  geocoder.addressSearch(q, (r, st) => {
    if (st === OK)
      r.slice(0, 5).forEach(x =>
        out.push({
          label: x.address_name + (x.road_address && x.road_address.address_name ? ` (${x.road_address.address_name})` : ''),
          sub: '주소',
          lat: +x.y,
          lon: +x.x,
        }),
      );
    done();
  });
  places.keywordSearch(q, (r, st) => {
    if (st === OK) r.slice(0, 5).forEach(x => out.push({ label: x.place_name, sub: x.address_name, lat: +x.y, lon: +x.x }));
    done();
  });
}
function showSug(items) {
  sugItems = items;
  sugOn = -1;
  const sg = $('#sug');
  if (!items.length) {
    sg.innerHTML = '<div style="cursor:default">검색 결과가 없어요. 주소를 더 자세히 쓰거나 지도를 클릭해 보세요.</div>';
    sg.style.display = 'block';
    return;
  }
  sg.innerHTML = items.map((s, k) => `<div data-k="${k}">${esc(s.label)}<small>${esc(s.sub)}</small></div>`).join('');
  sg.style.display = 'block';
}
function choose(k) {
  const s = sugItems[k];
  if (!s) return;
  clearTimeout(deb);
  sugSeq++;
  $('#sug').style.display = 'none';
  $('#q').value = s.label;
  setCenter(s.lat, s.lon, s.label);
}
function doSearch(pick) {
  const q = $('#q').value.trim();
  if (!q) return;
  clearTimeout(deb); // Enter 뒤에 자동완성 검색이 다시 떠서 결과를 덮지 않게 한다
  const seq = ++sugSeq;
  search(q, items => {
    if (seq !== sugSeq) return; // 늦게 도착한 앞 검색어의 결과는 버린다
    showSug(items);
    if (pick && items.length) choose(0);
  });
}
