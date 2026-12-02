// 시장조사 PPT 공통: 위치도 이미지, 글꼴·색·표·KPI(reportKit), 표지, 상세자료 공통 쪽
/* ---------- 시장조사 기초자료 PPT (브라우저에서 바로 생성) ---------- */
// 범위: 대상지 반경(화면에서 고른 반경에서 시작, 준공 5년 이내 단지가 3개 미만이면 최대 3km까지 자동 확대). 준공 5년 이내 → 10년 이내 → 전체.
// 분양: 청약홈 공고 중 최근 2년·반경 3km 이내(없으면 같은 시·군 가까운 순 3건)를 단지 요약과 함께 위치도·분양 슬라이드에 넣는다.
// 실거래: 단지별 최근 1년, 1년 내 거래가 없으면 최근 2년. 단지별 면적타입 요약(최고·최저·중위·평균)과 최근 5건.
function loadScript(src) {
  return new Promise((res, rej) => {
    if (window.PptxGenJS) return res();
    const el = document.createElement('script');
    el.src = src;
    el.onload = res;
    el.onerror = () => rej(new Error('PPT 라이브러리를 불러오지 못했어요.'));
    document.head.appendChild(el);
  });
}
// 위치도: OpenStreetMap 배경 위에 대상지와 비교 단지를 번호로 찍어 이미지로 만든다. 배경을 못 받으면 배경 없이 위치 관계만 그린다.
async function mapImage(center, pts, W, H, pts2) {
  pts2 = pts2 || [];
  const X0 = (lon, z) => ((lon + 180) / 360) * 256 * 2 ** z,
    Y0 = (lat, z) => ((1 - Math.log(Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180)) / Math.PI) / 2) * 256 * 2 ** z;
  const all = [center].concat(pts, pts2);
  let z = 17;
  for (; z > 8; z--) {
    const xs = all.map(p => X0(p.lon, z)),
      ys = all.map(p => Y0(p.lat, z));
    if (Math.max(...xs) - Math.min(...xs) <= W - 260 && Math.max(...ys) - Math.min(...ys) <= H - 220) break;
  }
  const xs = all.map(p => X0(p.lon, z)),
    ys = all.map(p => Y0(p.lat, z)),
    ox = (Math.min(...xs) + Math.max(...xs)) / 2 - W / 2,
    oy = (Math.min(...ys) + Math.max(...ys)) / 2 - H / 2;
  const draw = async withTiles => {
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const g = cv.getContext('2d');
    g.fillStyle = '#EEF1F5';
    g.fillRect(0, 0, W, H);
    let got = 0;
    if (withTiles) {
      const jobs = [];
      for (let tx = Math.floor(ox / 256); tx <= Math.floor((ox + W) / 256); tx++)
        for (let ty = Math.floor(oy / 256); ty <= Math.floor((oy + H) / 256); ty++)
          jobs.push(
            new Promise(res => {
              const im = new Image();
              im.crossOrigin = 'anonymous';
              const to = setTimeout(() => res(), 9000);
              im.onload = () => {
                clearTimeout(to);
                try {
                  g.drawImage(im, Math.round(tx * 256 - ox), Math.round(ty * 256 - oy));
                  got++;
                } catch (e) {}
                res();
              };
              im.onerror = () => {
                clearTimeout(to);
                res();
              };
              im.src = `https://tile.openstreetmap.org/${z}/${tx}/${ty}.png`;
            }),
          );
      if (jobs.length > 60) return null;
      await Promise.all(jobs);
      g.fillStyle = 'rgba(255,255,255,.28)';
      g.fillRect(0, 0, W, H);
    } else {
      g.strokeStyle = '#DDE2E9';
      g.lineWidth = 1;
      for (let x = 0; x < W; x += 80) {
        g.beginPath();
        g.moveTo(x, 0);
        g.lineTo(x, H);
        g.stroke();
      }
      for (let y = 0; y < H; y += 80) {
        g.beginPath();
        g.moveTo(0, y);
        g.lineTo(W, y);
        g.stroke();
      }
    }
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    pts.forEach((p, i) => {
      const x = X0(p.lon, z) - ox,
        y = Y0(p.lat, z) - oy;
      g.beginPath();
      g.arc(x, y, 26, 0, 6.283);
      g.fillStyle = '#1B2F55';
      g.fill();
      g.lineWidth = 3.5;
      g.strokeStyle = '#fff';
      g.stroke();
      g.fillStyle = '#fff';
      g.font = 'bold 26px sans-serif';
      g.fillText(String(i + 1), x, y + 2);
    });
    pts2.forEach((p, i) => {
      const x = X0(p.lon, z) - ox,
        y = Y0(p.lat, z) - oy;
      g.fillStyle = '#E8710A';
      g.fillRect(x - 24, y - 24, 48, 48);
      g.lineWidth = 3.5;
      g.strokeStyle = '#fff';
      g.strokeRect(x - 24, y - 24, 48, 48);
      g.fillStyle = '#fff';
      g.font = 'bold 26px sans-serif';
      g.fillText(String.fromCharCode(65 + i), x, y + 2);
    });
    const cx = X0(center.lon, z) - ox,
      cy = Y0(center.lat, z) - oy;
    g.beginPath();
    g.arc(cx, cy, 20, 0, 6.283);
    g.fillStyle = '#D93025';
    g.fill();
    g.lineWidth = 4;
    g.strokeStyle = '#fff';
    g.stroke();
    g.font = 'bold 28px sans-serif';
    const tw = g.measureText('대상지').width + 26;
    g.fillStyle = '#D93025';
    g.fillRect(cx - tw / 2, cy - 70, tw, 40);
    g.fillStyle = '#fff';
    g.fillText('대상지', cx, cy - 49);
    // 축척 막대
    const mpp = (156543.03392 * Math.cos((center.lat * Math.PI) / 180)) / 2 ** z,
      steps = [100, 200, 500, 1000, 2000, 5000],
      sm = steps.find(v => v / mpp >= 110) || 5000,
      sw = sm / mpp;
    g.fillStyle = 'rgba(255,255,255,.9)';
    g.fillRect(18, H - 54, sw + 24, 38);
    g.fillStyle = '#1B2430';
    g.fillRect(30, H - 28, sw, 4);
    g.font = '17px sans-serif';
    g.textAlign = 'left';
    g.fillText(sm >= 1000 ? sm / 1000 + 'km' : sm + 'm', 30, H - 40);
    if (withTiles) {
      g.font = '15px sans-serif';
      const t = '© OpenStreetMap contributors',
        w2 = g.measureText(t).width + 16;
      g.fillStyle = 'rgba(255,255,255,.85)';
      g.fillRect(W - w2 - 8, H - 32, w2, 24);
      g.fillStyle = '#333';
      g.fillText(t, W - w2, H - 20);
    }
    try {
      return { data: withTiles && got > 0 ? cv.toDataURL('image/jpeg', 0.88) : cv.toDataURL('image/png'), tiles: withTiles && got > 0 };
    } catch (e) {
      return null;
    }
  };
  let r = null;
  try {
    r = await draw(true);
  } catch (e) {}
  if (!r || !r.tiles) r = await draw(false);
  return r;
}
const ymdAgo = m => ymdOf(new Date(S.asOf.getFullYear(), S.asOf.getMonth() - m, S.asOf.getDate()));
// PPT 공통 부품: 글꼴·색·표·KPI·쪽 머리글. 아파트·오피스텔 PPT가 같이 쓴다. src는 각 쪽 하단 출처 문구의 앞부분.
function reportKit(pres, src) {
  // 글꼴: 나눔스퀘어(기본) / KoPubWorld돋움 / 맑은 고딕 — 파일에 글꼴은 포함되지 않으므로 보는 PC에 설치돼 있어야 한다 (없으면 PowerPoint가 대체 글꼴로 표시)
  const FONTS = {
    ns: ['나눔스퀘어', '나눔스퀘어 ExtraBold'],
    kp: ['KoPubWorld돋움체 Medium', 'KoPubWorld돋움체 Bold'],
    mg: ['맑은 고딕', '맑은 고딕'],
  };
  let fk = 'mg';
  try {
    fk = localStorage.getItem('rfont') || 'mg';
  } catch (e) {}
  const [F, FH] = FONTS[fk] || FONTS.mg,
    HB = fk === 'mg'; // 맑은 고딕은 제목·숫자를 굵게
  // 색: 시행사형 운용사색 (남색 머리글·청색 포인트·회청색 면)
  const NAVY = '1B2F55',
    INK = '222831',
    MUTE = '5B6B85',
    LINE = 'C5CCD8',
    BG = 'E9EDF3',
    ACC = '3E6AA8',
    GOLD = '3E6AA8',
    GOLDBG = 'DCE6F4',
    ZEBRA = 'F6F8FB',
    WARN = 'C2410C',
    LX = 0.55,
    LW = 12.23;
  const today = S.asOf.getFullYear() + '.' + String(S.asOf.getMonth() + 1).padStart(2, '0') + '.' + String(S.asOf.getDate()).padStart(2, '0');
  const n = v => (v == null || isNaN(v) ? '-' : Math.round(v).toLocaleString('ko-KR')),
    mean = a => a.reduce((x, y) => x + y, 0) / a.length;
  const TH = (t, f) => ({ text: t, options: { bold: true, color: 'FFFFFF', fill: { color: typeof f === 'string' ? f : NAVY }, align: 'center' } });
  const cell = (t, o) => ({ text: String(t), options: Object.assign({ align: 'center' }, o || {}) });
  const tbl = (sl, data, x, y, w, colW, fs, rowH) => {
    data.forEach((rw, ri) => {
      if (ri && ri % 2 === 0)
        rw.forEach(c => {
          if (c && c.options && !c.options.fill) c.options.fill = { color: ZEBRA };
        });
    });
    return sl.addTable(data, {
      x,
      y,
      w,
      colW,
      fontFace: F,
      fontSize: fs || 9,
      border: { type: 'solid', pt: 0.5, color: LINE },
      valign: 'middle',
      margin: [2, 5, 2, 5],
      rowH: rowH || 0.28,
      color: INK,
    });
  };
  let pageNo = 1;
  const page = (headline, tag) => {
    const sl = pres.addSlide();
    pageNo++;
    sl.background = { color: 'FFFFFF' };
    sl.addText(tag, { x: LX, y: 0.2, w: 8, h: 0.24, fontFace: F, fontSize: 9, color: MUTE, margin: 0, isTextBox: true });
    sl.addText('사보이상사 개발사업부  |  ' + today, { x: LX + LW - 5, y: 0.2, w: 5, h: 0.24, fontFace: F, fontSize: 9, color: MUTE, align: 'right', margin: 0, isTextBox: true });
    sl.addShape(pres.ShapeType.rect, { x: LX, y: 0.5, w: 0.7, h: 0.74, fill: { color: NAVY }, line: { color: NAVY, width: 0 } });
    sl.addText(String(pageNo), { x: LX, y: 0.5, w: 0.7, h: 0.74, fontFace: FH, bold: HB, fontSize: 20, color: 'FFFFFF', align: 'center', valign: 'middle', margin: 0, isTextBox: true });
    sl.addShape(pres.ShapeType.rect, { x: LX + 0.7, y: 0.5, w: LW - 0.7, h: 0.74, fill: { color: BG }, line: { color: BG, width: 0 } });
    sl.addText(headline, {
      x: LX + 0.95,
      y: 0.5,
      w: LW - 1.15,
      h: 0.74,
      fontFace: FH,
      bold: HB,
      fontSize: 18,
      color: NAVY,
      margin: 0,
      valign: 'middle',
      isTextBox: true,
      fit: 'shrink',
    });
    sl.addShape(pres.ShapeType.rect, { x: LX, y: 1.24, w: LW, h: 0.025, fill: { color: ACC }, line: { color: ACC, width: 0 } });
    sl.addShape(pres.ShapeType.rect, { x: LX, y: 7.02, w: LW, h: 0.01, fill: { color: LINE }, line: { color: LINE, width: 0 } });
    sl.addText(`출처: ${src}, 지도 © OpenStreetMap · 기준일 ${today} · 해제 거래 제외 · 참고용`, {
      x: LX,
      y: 7.08,
      w: 10.5,
      h: 0.22,
      fontFace: F,
      fontSize: 8,
      color: MUTE,
      margin: 0,
      isTextBox: true,
    });
    return sl;
  };
  const kpi = (sl, x, y, w, label, value, sub) => {
    sl.addShape(pres.ShapeType.rect, { x, y, w, h: 1.15, fill: { color: BG }, line: { color: LINE, width: 0.75 } });
    sl.addText(label, { x: x + 0.2, y: y + 0.12, w: w - 0.34, h: 0.24, fontFace: F, fontSize: 9.5, color: MUTE, margin: 0, isTextBox: true });
    sl.addText(value, {
      x: x + 0.2,
      y: y + 0.36,
      w: w - 0.34,
      h: 0.48,
      fontFace: FH,
      bold: HB,
      fontSize: 24,
      color: NAVY,
      margin: 0,
      isTextBox: true,
      fit: 'shrink',
    });
    sl.addText(sub || '', {
      x: x + 0.2,
      y: y + 0.84,
      w: w - 0.34,
      h: 0.22,
      fontFace: F,
      fontSize: 8.5,
      color: MUTE,
      margin: 0,
      isTextBox: true,
      fit: 'shrink',
    });
  };
  const chartBase = () => ({
    catAxisLabelFontFace: F,
    valAxisLabelFontFace: F,
    catAxisLabelFontSize: 9,
    valAxisLabelFontSize: 9,
    catAxisLabelColor: MUTE,
    valAxisLabelColor: MUTE,
    valGridLine: { color: 'E6E9EE', size: 0.5 },
    catGridLine: { style: 'none' },
    showLegend: false,
    dataLabelFontFace: F,
    dataLabelFontSize: 8.5,
    dataLabelColor: INK,
    valAxisLabelFormatCode: '#,##0',
    dataLabelFormatCode: '#,##0',
  });
  // 표·차트 위 소제목 (11pt 굵게)
  const sub = (sl, text, x, y, w) => sl.addText(text, { x, y, w, h: 0.26, fontFace: F, fontSize: 11, bold: true, color: INK, margin: 0, isTextBox: true });
  return { pres, F, FH, HB, NAVY, INK, MUTE, LINE, BG, ACC, GOLD, GOLDBG, ZEBRA, WARN, LX, LW, today, n, mean, TH, cell, tbl, page, kpi, chartBase, sub };
}
/* ---------- 아파트·오피스텔 시장조사 PPT가 같이 쓰는 조회·쪽 부품 ----------
   두 PPT에서 모양이 같은 쪽(위치도·추이·요약표·단지/건물별 본문·조사 기준·기준과 한계)과 준비 단계(건물 정보·주변 분양)를 여기 둔다.
   아파트/오피스텔에서 다른 것은 글자(명칭·단위)와 평당가 계산뿐이라 인자로 받는다. 한쪽만 고치면 다른 쪽도 같이 바뀐다. */
const distTxt = d => (d < 1000 ? Math.round(d) + 'm' : (d / 1000).toFixed(1) + 'km'); // 대상지에서 거리
const radiusTxt = v => (v >= 1000 ? v / 1000 + 'km' : v + 'm'); // 조사 반경
const ymLabel = m => String(m).slice(2, 4) + '.' + String(m).slice(4); // 202601 → 26.01
// 최근 cnt개월 연월(오래된 달부터): [202412, …, 202611]
function recentMonths(cnt) {
  const ms = [];
  for (let k = cnt - 1; k >= 0; k--) {
    const d = new Date(S.asOf.getFullYear(), S.asOf.getMonth() - k, 1);
    ms.push(d.getFullYear() * 100 + d.getMonth() + 1);
  }
  return ms;
}
// 값 범위 글자: 모두 같으면 '1,200', 다르면 '1,100~1,300' (n은 reportKit의 숫자 표기)
const rangeTxt = (n, v) =>
  !v.length ? '' : Math.round(Math.min(...v)) === Math.round(Math.max(...v)) ? n(v[0]) : n(Math.min(...v)) + '~' + n(Math.max(...v));
// 건물 정보(세대·호수·층수)를 3건씩 조회해 저장. 인증·접속 오류가 나면 남은 건은 건너뛴다. label: 진행 표시 앞 글자
async function fillBld(list, keyOf, fetchOne, label) {
  let dn = 0;
  await pool(list, 3, async x => {
    if (bldErr) return;
    try {
      BLDC.put(keyOf(x), await fetchOne(x));
    } catch (e) {
      if (e.kind === 'key' || e.kind === 'net') bldErr = e;
    }
    status(`${label} ${++dn}/${list.length}`);
  });
}
// 주변 분양(청약홈): cut2(최근 2년) 이후 공고 중 같은 시·군 → 반경 R(최소 3km) 안 가까운 순 9건, 없으면 가까운 순 3건(far)
async function nearbySales(sido, city, cut2, radUsed) {
  const R = Math.max(radUsed, 3000),
    o = { sales: [], note: '', far: false, noGeo: [], R, RTxt: R / 1000 + 'km' };
  try {
    const from = String(cut2).replace(/(\d{4})(\d{2})(\d{2})/, '$1-$2-$3'),
      rows = (await salesOf(sido)).filter(r0 => String(r0.RCRIT_PBLANC_DE || '') >= from && String(r0.HSSPLY_ADRES || '').includes(city)),
      geo = [];
    await pool(rows, 4, async r0 => {
      const p = await geocodeSale(r0.HSSPLY_ADRES, r0.HOUSE_NM);
      if (p) geo.push({ r0, lat: p[0], lon: p[1], approx: p[2], d: hav(S.center.lat, S.center.lon, p[0], p[1]) });
      else o.noGeo.push(r0);
    });
    geo.sort((a, b) => a.d - b.d);
    o.sales = geo.filter(x => x.d <= R);
    if (!o.sales.length && geo.length) {
      o.sales = geo.slice(0, 3);
      o.far = true;
    }
    if (!rows.length)
      o.note =
        ST.log && !SALES.has(saleKey(sido)) ? '청약홈 서버가 자료를 주지 않아 분양 사례를 넣지 못했습니다.' : '최근 2년 내 청약홈 공고가 없습니다.';
    else if (!geo.length) o.note = '분양 단지의 위치를 확인하지 못했습니다.';
  } catch (e) {
    o.note = '청약홈 분양정보를 조회하지 못했습니다.';
  }
  o.sales = o.sales.slice(0, 9);
  return o;
}
// 분양 공고 표 칸에 쓰는 값
const saleAddr = r0 =>
  String(r0.HSSPLY_ADRES || '')
    .replace(/^\S+(특별시|광역시|도)\s*/, '')
    .replace(/\(.*?\)/g, '')
    .trim();
const saleMoveYm = r0 =>
  parseInt(
    String(r0.MVN_PREARNGE_YM || '')
      .replace(/\D/g, '')
      .slice(0, 6),
    10,
  ) || 0;
const moveCell = (K, ym, ymNow) => K.cell(ym ? (ym >= ymNow ? '입주 전' : '입주 후') : '-', ym >= ymNow ? { bold: true, color: 'E8710A' } : {});
// 주변 분양 사례 표의 한 줄 (아파트·오피스텔 공통). extra: 단지명 다음에 넣을 칸(오피스텔 유형 등)
function saleCells(K, i, x, ymNow, top, pp, cr, extra = []) {
  const r0 = x.r0;
  return [
    K.cell(String.fromCharCode(65 + i), { bold: true, color: 'E8710A' }),
    K.cell(r0.RCRIT_PBLANC_DE || '-'),
    K.cell(r0.HOUSE_NM || '', { align: 'left', bold: true }),
    ...extra,
    K.cell(saleAddr(r0), { align: 'left' }),
    K.cell((x.approx ? '~' : '') + distTxt(x.d)),
    K.cell(K.n(+r0.TOT_SUPLY_HSHLDCO)),
    K.cell(r0.MVN_PREARNGE_YM || '-'),
    moveCell(K, saleMoveYm(r0), ymNow),
    K.cell(top),
    K.cell(pp, { bold: true, color: K.NAVY }),
    K.cell(cr),
  ];
}
// PPT 만들기 공통: 버튼 잠금/풀기, 대상지 행정구역
function reportBtns(on) {
  for (const id of ['rpt', 'rpt2']) {
    const b = document.getElementById(id);
    if (b) b.disabled = !on;
  }
}
async function reportRegion(label) {
  status(label + ' 준비 중… 대상지 확인');
  const reg = await centerRegion();
  if (!reg || !reg.code) throw new Error('대상지의 행정구역을 확인하지 못했어요.');
  return { reg, code5: String(reg.code).slice(0, 5), d1: reg.region_1depth_name || '', d2: reg.region_2depth_name || '', d3: reg.region_3depth_name || '' };
}
// 청약 경쟁률(접수 건수 ÷ 공급 세대). 1순위 구분이 있으면 1순위만, allIfNoRank면 구분이 없을 때 전체로 계산
function compRatio(cmp, allIfNoRank) {
  if (!(Array.isArray(cmp) && cmp.length && cmp[0].REQ_CNT !== undefined)) return '-';
  const c1 = allIfNoRank && !cmp.some(z => z.SUBSCRPT_RANK_CODE !== undefined) ? cmp : cmp.filter(z => String(z.SUBSCRPT_RANK_CODE) === '1'),
    req = c1.reduce((a, z) => a + (+String(z.REQ_CNT).replace(/,/g, '') || 0), 0),
    ty = new Map();
  for (const z of c1) ty.set(z.HOUSE_TY, +z.SUPLY_HSHLDCO || 0);
  const sup = [...ty.values()].reduce((a, z) => a + z, 0);
  return sup > 0 ? (req / sup).toFixed(2) + ' : 1' : '-';
}
// 요약 쪽 왼쪽 아래: 막대 차트(제목·차트·설명). emptyTxt가 있으면 막대가 없을 때 그 문구를 넣는다
function barBlock(K, sl, { title, name, bars, note, emptyTxt }) {
  const { pres, F, NAVY, sub, MUTE, LX, chartBase } = K;
  sub(sl, title, LX, 2.8, 7.4);
  if (bars.length)
    sl.addChart(
      pres.ChartType.bar,
      [{ name, labels: bars.map(b => b.name), values: bars.map(b => b.v) }],
      Object.assign(chartBase(), {
        x: LX,
        y: 3.08,
        w: 7.4,
        h: 3.3,
        barDir: 'bar',
        chartColors: [NAVY],
        showValue: true,
        dataLabelPosition: 'outEnd',
        barGapWidthPct: 55,
        valAxisMinVal: 0,
      }),
    );
  else if (emptyTxt) sl.addText(emptyTxt, { x: LX, y: 3.2, w: 7.4, h: 0.3, fontFace: F, fontSize: 10, color: MUTE, margin: 0, isTextBox: true });
  sl.addText(note, { x: LX, y: 6.45, w: 7.4, h: 0.5, fontFace: F, fontSize: 8.5, color: MUTE, margin: 0, valign: 'top', isTextBox: true });
}
// 요약 쪽 오른쪽: '조사 기준' 상자
function criteriaBox(K, sl, lines) {
  const { pres, F, INK, BG, sub } = K;
  sl.addShape(pres.ShapeType.rect, { x: 8.1, y: 2.72, w: 4.68, h: 4.2, fill: { color: BG }, line: { color: BG, width: 0 } });
  sub(sl, '조사 기준', 8.3, 2.85, 4.4);
  sl.addText(
    lines.map((t, i, a) => ({ text: t, options: { bullet: true, breakLine: i < a.length - 1 } })),
    { x: 8.3, y: 3.2, w: 4.33, h: 3.6, fontFace: F, fontSize: 9.5, color: INK, margin: 0, valign: 'top', paraSpaceAfter: 6, isTextBox: true },
  );
}
// 위치도 쪽: 왼쪽 지도, 오른쪽 번호표(비교 대상 → 분양 단지)
// pts: [{ name, year, d }] (지도 번호 순), noun: '비교 단지' | '오피스텔', unit: '개' | '곳'(josa: '가' | '이'), listRef: 번호가 같은 요약표 이름
function locationSlide(K, { mi, pts, salePts, noun, unit, josa, colName, listRef, restTxt }) {
  const { F, NAVY, MUTE, LX, TH, cell, tbl, page } = K;
  const far = Math.max(...pts.map(r => r.d)),
    sl = page(`대상지에서 ${distTxt(far)} 안에 ${noun} ${pts.length}${unit}, 분양 단지 ${salePts.length}${unit}${josa} 분포`, 'LOCATION');
  if (mi) sl.addImage({ data: mi.data, x: LX, y: 1.4, w: 8.05, h: 5.4 });
  sl.addText(
    mi && mi.tiles
      ? `원형 번호는 ${noun}(${listRef}와 동일), 주황 사각형 알파벳은 분양 단지입니다.`
      : `배경지도를 받지 못해 위치 관계만 표시했습니다. 원형 번호는 ${noun}, 주황 사각형 알파벳은 분양 단지입니다.`,
    { x: LX, y: 6.82, w: 8.2, h: 0.16, fontFace: F, fontSize: 7.5, color: MUTE, margin: 0, isTextBox: true },
  );
  const nC = salePts.length ? 12 : 18;
  tbl(
    sl,
    [['No.', colName, '준공', '거리'].map(TH)]
      .concat(pts.slice(0, nC).map((r, i) => [cell(i + 1, { bold: true, color: NAVY }), cell(r.name, { align: 'left' }), cell(r.year || '-'), cell(distTxt(r.d))]))
      .concat(
        salePts
          .slice(0, 6)
          .map((x, i) => [
            cell(String.fromCharCode(65 + i), { bold: true, color: 'E8710A' }),
            cell(String(x.r0.HOUSE_NM || '') + ' (분양)', { align: 'left' }),
            cell(String(x.r0.MVN_PREARNGE_YM || '').slice(0, 4) || '-'),
            cell(distTxt(x.d)),
          ]),
      ),
    8.95,
    1.4,
    3.83,
    [0.45, 2.1, 0.6, 0.68],
    8.5,
    0.27,
  );
  if (pts.length > nC)
    sl.addText(restTxt(nC + 1, pts.length - nC), { x: 8.95, y: 6.7, w: 3.8, h: 0.2, fontFace: F, fontSize: 8, color: MUTE, margin: 0, isTextBox: true });
  return sl;
}
// 추이 쪽: 왼쪽 월별 중위 평당가(선), 오른쪽 월별 거래 건수(막대). vals: [[계약일, 평당가]] 최근 24개월, pLabel: '평당가' | '전용 평당가'
function trendSlide(K, { ms, vals, title, pLabel }) {
  const { pres, F, NAVY, sub, MUTE, GOLD, LX, page, chartBase } = K;
  const byM = ms.map(m => {
    const v = vals.filter(([ymd]) => Math.floor(ymd / 100) === m);
    return { m, lab: ymLabel(m), cnt: v.length, p: v.length ? Math.round(med(v.map(x => x[1]))) : null };
  });
  const withP = byM.filter(x => x.p != null),
    sl = page(title, 'PRICE & VOLUME TREND');
  sub(sl, `월별 중위 ${pLabel} (만원, 거래가 있는 달만)`, LX, 1.4, 6);
  if (withP.length > 1)
    sl.addChart(
      pres.ChartType.line,
      [{ name: '중위 ' + pLabel, labels: withP.map(x => x.lab), values: withP.map(x => x.p) }],
      Object.assign(chartBase(), { x: LX, y: 1.7, w: 6.0, h: 5.1, chartColors: [GOLD], lineSize: 2.25, lineDataSymbolSize: 6, catAxisLabelFontSize: 8 }),
    );
  else sl.addText('월별 추이를 그릴 만큼 거래가 없습니다.', { x: LX, y: 1.8, w: 6, h: 0.3, fontFace: F, fontSize: 10, color: MUTE, margin: 0, isTextBox: true });
  sub(sl, '월별 거래 건수 (최근 24개월)', 6.9, 1.4, 5.9);
  sl.addChart(
    pres.ChartType.bar,
    [{ name: '거래 건수', labels: byM.map(x => x.lab), values: byM.map(x => x.cnt) }],
    Object.assign(chartBase(), { x: 6.9, y: 1.7, w: 5.88, h: 5.1, barDir: 'col', chartColors: [NAVY], catAxisLabelFontSize: 7.5, barGapWidthPct: 40, valAxisMinVal: 0 }),
  );
  return byM;
}
// 요약표 쪽(16행씩 나눠 여러 쪽). title(i): i번째 행부터의 쪽 제목
function comparablePages(K, { head, rows, colW, title, note }) {
  const { F, MUTE, LX, LW, tbl, page } = K;
  for (let i = 0; i < Math.max(rows.length, 1); i += 16) {
    const sl = page(title(i), 'COMPARABLE SET');
    tbl(sl, [head].concat(rows.slice(i, i + 16)), LX, 1.4, LW, colW, 9, 0.3);
    sl.addText(note, { x: LX, y: 6.72, w: LW, h: 0.22, fontFace: F, fontSize: 8, color: MUTE, margin: 0, isTextBox: true });
  }
}
// 단지·건물별 쪽 본문 (머리글 아래 전부)
//  왼쪽: 면적별 요약표(types) + 주력 면적(tA) 최근 5건 / 오른쪽: 월별 중위 평당가 추이 + 둘째 면적(tB) 최근 5건
//  r: { tr(요약 기간 거래), all(최근 2년 거래), span }, ga: 면적 → 최근 2년 거래, ppy(t): 거래 평당가
//  o: 아파트/오피스텔 글자 — typeTitle, pyHead('공급(평)'|'전용(평)'), pyOf(면적)→'25평', recentHead(면적 열 제목), recentArea(t), aPrefix(''|'전용 '), pLabel
function profileBody(K, sl, r, { types, ga, tA, tB, ms, ppy }, o) {
  const { pres, F, NAVY, INK, MUTE, GOLD, LX, TH, cell, tbl, n, mean, chartBase } = K;
  const title = (t, x, y, w) => sl.addText(t, { x, y, w, h: 0.26, fontFace: F, fontSize: 11, bold: true, color: INK, margin: 0, isTextBox: true });
  title(o.typeTitle, LX, 1.75, 7);
  const st = [['전용', o.pyHead, '건수', '최고가', '최저가', '중위가', '평균가', o.pLabel].map(TH)].concat(
    types.map(([kk, v]) => {
      const am = v.map(t => t[3]);
      return [
        cell(kk + '㎡'),
        cell(o.pyOf(kk)),
        cell(v.length),
        cell(n(Math.max(...am))),
        cell(n(Math.min(...am))),
        cell(n(med(am)), { bold: true, color: NAVY }),
        cell(n(mean(am))),
        cell(n(med(v.map(ppy))), { bold: true }),
      ];
    }),
  );
  tbl(sl, st, LX, 2.05, 7.0, [0.8, 0.85, 0.6, 0.95, 0.95, 0.95, 0.95, 0.95], 9, 0.29);
  const y1 = 2.05 + 0.29 * st.length + 0.28;
  const recent = k => {
    const v = (ga.get(k) || []).slice().sort((a, b) => b[0] - a[0]);
    return [['계약일', o.recentHead, '층', '거래가(만원)', '평당가(만원)'].map(TH)].concat(
      v.slice(0, 5).map(t => [cell(ds(t[0])), cell(o.recentArea(t)), cell(t[2]), cell(n(t[3]), { bold: true }), cell(n(ppy(t)))]),
    );
  };
  title(`${o.aPrefix}${tA}㎡ 최근 실거래 5건 (최근 2년 ${(ga.get(tA) || []).length}건 중)`, LX, y1, 7);
  tbl(sl, recent(tA), LX, y1 + 0.3, 7.0, [1.2, 2.0, 0.8, 1.6, 1.4], 9, 0.29);
  const cm = ms
    .map(mm => {
      const v = r.all.filter(t => Math.floor(t[0] / 100) === mm);
      return v.length ? { lab: ymLabel(mm), p: Math.round(med(v.map(ppy))) } : null;
    })
    .filter(Boolean);
  title(`월별 중위 ${o.pLabel} (최근 2년, 만원)`, 7.9, 1.75, 4.9);
  if (cm.length > 1)
    sl.addChart(
      pres.ChartType.line,
      [{ name: '중위 ' + o.pLabel, labels: cm.map(x => x.lab), values: cm.map(x => x.p) }],
      Object.assign(chartBase(), { x: 7.9, y: 2.05, w: 4.88, h: tB != null ? 2.25 : 4.75, chartColors: [GOLD], lineSize: 2.25, lineDataSymbolSize: 6, catAxisLabelFontSize: 8 }),
    );
  else sl.addText('추이를 그릴 만큼 거래가 없습니다.', { x: 7.9, y: 2.15, w: 4.8, h: 0.3, fontFace: F, fontSize: 10, color: MUTE, margin: 0, isTextBox: true });
  if (tB != null) {
    title(`${o.aPrefix}${tB}㎡ 최근 실거래 5건 (최근 2년 ${(ga.get(tB) || []).length}건 중)`, 7.9, 4.42, 4.88);
    tbl(
      sl,
      recent(tB).map((rw, i) => (i ? [rw[0], cell(`${rw[1].text.split(' ')[0]}`), rw[2], rw[3], rw[4]] : rw)),
      7.9,
      4.72,
      4.88,
      [0.95, 1.0, 0.5, 1.2, 1.23],
      8.5,
      0.29,
    );
  }
}
// 단지·건물별 쪽 머리글 아래 한 줄 (준공·세대·층·지번·거리·거래 건수)
const profileLine = (K, sl, items) =>
  sl.addText(items.filter(Boolean).join('  ·  '), { x: K.LX, y: 1.3, w: K.LW, h: 0.26, fontFace: K.F, fontSize: 10, color: K.MUTE, margin: 0, isTextBox: true });
// 거래를 전용면적(소수점 버림) 묶음으로: Map(면적 → 거래들)
const groupByArea = trades => groupBy(trades, t => Math.floor(t[1] + 1e-6));
// '이 자료의 기준과 한계' 쪽 (빈 줄은 뺀다)
function methodSlide(K, lines) {
  const { pres, F, INK, BG, LX, LW, page } = K;
  const sl = page('이 자료의 기준과 한계', 'METHODOLOGY');
  sl.addShape(pres.ShapeType.rect, { x: LX - 0.12, y: 1.3, w: LW + 0.24, h: 5.62, fill: { color: BG }, line: { color: BG, width: 0 } });
  sl.addText(
    lines.filter(Boolean).map((t, i, a) => ({ text: t, options: { bullet: true, breakLine: i < a.length - 1 } })),
    { x: LX + 0.12, y: 1.45, w: LW - 0.24, h: 5.35, fontFace: F, fontSize: 11, color: INK, margin: 0, valign: 'top', paraSpaceAfter: 7, isTextBox: true, fit: 'shrink' },
  );
  return sl;
}
// 상세자료에만 들어가는 쪽: 입지환경·인구·연령·입주예정. 아파트·오피스텔 PPT가 같이 쓴다.
// K: reportKit 결과 + { reg(법정동 코드 정보), d2(시군구), d3(읍면동), sido }
async function addDetailSlides(K) {
  const { pres, page, kpi, tbl, cell, TH, chartBase, F, LX, LW, NAVY, sub, MUTE, GOLD, GOLDBG, n, reg, d3 } = K;
  let sl;
  // 입지환경 (카카오 지도 검색)
  status('기초자료 준비 중… 입지환경 조회');
  {
    const env = await locEnv(S.center),
      er = envRows(env);
    sl = page(er.head, 'LOCATION ENVIRONMENT');
    const mk = rows =>
      [['구분', '시설', '이름', '거리', '도보'].map(TH)].concat(
        rows.map(r => r.map((t, i) => cell(t, i === 0 ? { bold: true, color: NAVY } : i === 2 ? { align: 'left' } : {}))),
      );
    tbl(sl, mk(er.L), LX, 1.45, 6.0, [0.75, 1.55, 2.25, 0.8, 0.65], 9, 0.34);
    tbl(sl, mk(er.R), LX + 6.25, 1.45, 5.9, [0.75, 1.5, 2.2, 0.8, 0.65], 9, 0.34);
    sl.addText(
      [
        '거리는 대상지에서 직선거리이고, 도보 시간은 80m/분으로 환산한 추정입니다(실제 경로·고저차와 다릅니다).',
        '카카오맵 장소 검색 결과 기준이며, 개수는 최대 45곳까지만 집계됩니다. 학교 배정(학구도)은 따로 확인해야 합니다.',
        '버스·광역교통(GTX 등)과 개발계획은 이 쪽에 포함하지 않았습니다.',
      ].map((t, i, a) => ({ text: t, options: { bullet: true, breakLine: i < a.length - 1 } })),
      { x: LX + 6.25, y: 4.7, w: 5.9, h: 1.6, fontFace: F, fontSize: 9, color: MUTE, margin: 0, valign: 'top', paraSpaceAfter: 4, isTextBox: true },
    );
  }
  // 인구·세대 (행정안전부 주민등록)
  let popRes = null;
  status('기초자료 준비 중… 인구·세대 조회');
  {
    let pd = null,
      perr = '';
    try {
      pd = await popData(reg);
      popRes = pd;
    } catch (e) {
      perr = e.message || '조회하지 못했습니다';
    }
    const lab = ym => `'${String(ym).slice(2, 4)}.${String(ym).slice(4)}`,
      pct = (a, b) => (b ? (a / b - 1) * 100 : null),
      pt = v => (v == null ? '-' : (v >= 0 ? '+' : '') + v.toFixed(1) + '%');
    if (!pd || pd.ser.length < 2 || !pd.ser[pd.ser.length - 1].s) {
      sl = page('인구·세대 자료를 불러오지 못했습니다', 'DEMAND · POPULATION');
      sl.addText(perr || '조회 결과가 없습니다.', {
        x: LX,
        y: 1.5,
        w: LW,
        h: 0.4,
        fontFace: F,
        fontSize: 11,
        color: MUTE,
        margin: 0,
        isTextBox: true,
      });
    } else {
      const ser = pd.ser,
        A = ser[0],
        Z = ser[ser.length - 1],
        yrs = Math.round((Z.ym - A.ym) / 100),
        pop = ser.map(x => (x.s ? x.s.pop : 0)),
        hhs = ser.map(x => (x.s ? x.s.hh : 0));
      const gp = pct(Z.s.pop, A.s.pop),
        gh = pct(Z.s.hh, A.s.hh),
        per = Z.s.hh ? Z.s.pop / Z.s.hh : 0,
        per0 = A.s.hh ? A.s.pop / A.s.hh : 0;
      const mine = Z.d.find(x => x.name === d3) || null,
        mine0 = mine ? A.d.find(x => x.name === d3) : null;
      sl = page(
        `${pd.sggName} 인구 ${n(Z.s.pop)}명(${yrs}년 ${pt(gp)}), 세대수 ${n(Z.s.hh)}세대(${pt(gh)}) · 세대당 ${per.toFixed(2)}명`,
        'DEMAND · POPULATION',
      );
      const kg = 0.21,
        kw3 = (LW - kg * 2) / 3;
      kpi(sl, LX, 1.4, kw3, `${pd.sggName} 주민등록 인구`, `${n(Z.s.pop)}명`, `${lab(A.ym)} 대비 ${pt(gp)} (${n(Z.s.pop - A.s.pop)}명)`);
      kpi(
        sl,
        LX + kw3 + kg,
        1.4,
        kw3,
        `${pd.sggName} 세대수`,
        `${n(Z.s.hh)}세대`,
        `${lab(A.ym)} 대비 ${pt(gh)} · 세대당 ${per0.toFixed(2)} → ${per.toFixed(2)}명`,
      );
      kpi(
        sl,
        LX + (kw3 + kg) * 2,
        1.4,
        kw3,
        mine ? `${d3} 인구 · 세대수` : '대상지 동',
        mine ? `${n(mine.pop)}명 · ${n(mine.hh)}세대` : '-',
        mine && mine0
          ? `${lab(A.ym)} 대비 인구 ${pt(pct(mine.pop, mine0.pop))}, 세대수 ${pt(pct(mine.hh, mine0.hh))}`
          : mine
            ? '비교 시점 자료 없음'
            : '대상지 동을 목록에서 찾지 못함',
      );
      sub(sl, `${pd.sggName} 인구 (명)`, LX, 2.75, 3.7);
      sl.addChart(
        pres.ChartType.bar,
        [{ name: '인구', labels: ser.map(x => lab(x.ym)), values: pop }],
        Object.assign(chartBase(), {
          x: LX,
          y: 3.05,
          w: 3.75,
          h: 3.1,
          barDir: 'col',
          chartColors: [NAVY],
          showValue: true,
          dataLabelFormatCode: '#,##0',
          dataLabelFontSize: 7.5,
          barGapWidthPct: 45,
          valAxisMinVal: Math.floor((Math.min(...pop) * 0.9) / 1000) * 1000,
        }),
      );
      sub(sl, `${pd.sggName} 세대수 (세대)`, LX + 3.95, 2.75, 3.7);
      sl.addChart(
        pres.ChartType.bar,
        [{ name: '세대수', labels: ser.map(x => lab(x.ym)), values: hhs }],
        Object.assign(chartBase(), {
          x: LX + 3.95,
          y: 3.05,
          w: 3.75,
          h: 3.1,
          barDir: 'col',
          chartColors: [GOLD],
          showValue: true,
          dataLabelFormatCode: '#,##0',
          dataLabelFontSize: 7.5,
          barGapWidthPct: 45,
          valAxisMinVal: Math.floor((Math.min(...hhs) * 0.9) / 1000) * 1000,
        }),
      );
      sub(sl, `읍면동별 (${lab(Z.ym)} · ${lab(A.ym)} 대비)`, LX + 7.95, 2.75, 4.2);
      const rowsD = Z.d
        .slice()
        .sort((a, b) => b.pop - a.pop)
        .slice(0, 10)
        .map(x => {
          const o = A.d.find(y => y.name === x.name),
            me = x.name === d3,
            st = me ? { bold: true, fill: { color: GOLDBG } } : {};
          return [
            cell(x.name, Object.assign({ align: 'left' }, st)),
            cell(n(x.pop), st),
            cell(n(x.hh), st),
            cell(x.hh ? (x.pop / x.hh).toFixed(2) : '-', st),
            cell(o ? pt(pct(x.pop, o.pop)) : '-', st),
          ];
        });
      tbl(
        sl,
        [['동', '인구', '세대수', '세대당', `인구 ${yrs}년`].map(TH)].concat(rowsD),
        LX + 7.95,
        3.05,
        4.2,
        [1.15, 0.85, 0.85, 0.6, 0.75],
        8.5,
        0.29,
      );
      sl.addText(
        [
          `행정안전부 주민등록 인구 및 세대현황(법정동 기준, 매년 ${String(pd.ym0).slice(4).replace(/^0/, '')}월 말 기준, 2022.10 이후만 조회 가능). 거주자·거주불명자·재외국민을 포함합니다.`,
          '주민등록 기준이라 실거주 인구와 다를 수 있고, 전입전출(인구 이동)은 포함하지 않았습니다. 연령 구성은 다음 쪽에 있습니다.',
        ].map((t, i, a) => ({ text: t, options: { bullet: true, breakLine: i < a.length - 1 } })),
        { x: LX, y: 6.3, w: LW, h: 0.62, fontFace: F, fontSize: 8.5, color: MUTE, margin: 0, valign: 'top', paraSpaceAfter: 3, isTextBox: true },
      );
    }
  }
  status('기초자료 준비 중… 연령 구성 조회');
  await addAgeSlide(K, popRes);
  status('기초자료 준비 중… 입주예정 조회');
  await addSupplySlide(K, popRes);
}
// 표지: 왼쪽 제목·요약, 오른쪽 위치도(배경지도를 못 받으면 도형으로 대체). 흰 바탕, 하단 남색 띠
function coverSlide(K, mi, title, area, info) {
  const { pres, F, FH, HB, NAVY, INK, MUTE, LINE, BG, ACC, today } = K;
  const sl = pres.addSlide();
  sl.background = { color: 'FFFFFF' };
  if (mi && mi.tiles) {
    sl.addImage({ data: mi.data, x: 7.3, y: 0, w: 6.033, h: 6.85, sizing: { type: 'cover', w: 6.033, h: 6.85 } });
  } else {
    sl.addShape(pres.ShapeType.rect, { x: 7.3, y: 0, w: 6.033, h: 6.85, fill: { color: BG }, line: { color: BG, width: 0 } });
    for (let k = 0; k < 4; k++)
      sl.addShape(pres.ShapeType.ellipse, {
        x: 8.2 + k * 0.45,
        y: 1.35 + k * 0.45,
        w: 4.6 - k * 0.9,
        h: 4.6 - k * 0.9,
        fill: { color: BG },
        line: { color: LINE, width: 1 },
      });
  }
  sl.addText('시장조사 보고서', { x: 0.6, y: 0.8, w: 6, h: 0.3, fontFace: F, fontSize: 13, color: MUTE, margin: 0, isTextBox: true });
  sl.addShape(pres.ShapeType.rect, { x: 0.6, y: 1.2, w: 6.4, h: 0.035, fill: { color: NAVY }, line: { color: NAVY, width: 0 } });
  sl.addText(title, {
    x: 0.6,
    y: 1.65,
    w: 6.5,
    h: 1.9,
    fontFace: FH,
    bold: HB,
    fontSize: 34,
    color: NAVY,
    margin: 0,
    valign: 'top',
    isTextBox: true,
    paraSpaceAfter: 2,
  });
  sl.addText(area, { x: 0.6, y: 3.75, w: 6.5, h: 0.45, fontFace: FH, fontSize: 16, color: INK, margin: 0, isTextBox: true });
  sl.addShape(pres.ShapeType.rect, { x: 0.6, y: 4.45, w: 6.4, h: 1.85, fill: { color: BG }, line: { color: LINE, width: 0.75 } });
  sl.addText(info, {
    x: 0.85,
    y: 4.55,
    w: 5.95,
    h: 1.65,
    fontFace: F,
    fontSize: 10.5,
    color: INK,
    margin: 0,
    isTextBox: true,
    valign: 'middle',
    paraSpaceAfter: 4,
  });
  sl.addShape(pres.ShapeType.rect, { x: 0, y: 6.85, w: 13.333, h: 0.65, fill: { color: NAVY }, line: { color: NAVY, width: 0 } });
  sl.addText('사보이상사  개발사업부', { x: 0.6, y: 6.85, w: 6, h: 0.65, fontFace: FH, bold: HB, fontSize: 13, color: 'FFFFFF', margin: 0, valign: 'middle', isTextBox: true });
  sl.addText(today, { x: 8.3, y: 6.85, w: 4.4, h: 0.65, fontFace: F, fontSize: 12, color: 'FFFFFF', align: 'right', margin: 0, valign: 'middle', isTextBox: true });
}
