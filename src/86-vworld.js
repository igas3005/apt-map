// 토지: 지번이 가려진 거래를 브이월드 연속지적도의 필지 면적·지목과 대조해 지번을 추정한다.
// 같은 동에서 지목이 같고 면적이 맞는 필지가 딱 하나면 그 필지로 보고 지도에 찍고(추정), 여러 개면 후보 개수만 표시한다.
let VWKEY = loadKey('vworld_key', 'vworld'),
  NEDKEY = loadKey('vworld_ned_key', 'ned'); // 국가중점(NED) 키 — 후보 필지의 공부상 면적·용도지역 조회용
let VWN = 0;
const VWERR = { msg: '' },
  VWCODE = new Map(), // 동 키 -> 법정동코드 10자리
  VWPARC = new Map(); // 법정동코드+묶음(13자리) -> 필지 목록(이번 방문 동안 메모리 보관)
const VW_JM = {
  대: '대', 전: '전', 답: '답', 과수원: '과', 임야: '임', 목장용지: '목', 광천지: '광', 염전: '염', 공장용지: '장', 학교용지: '학', 주차장: '차',
  주유소용지: '주', 창고용지: '창', 도로: '도', 철도용지: '철', 제방: '제', 하천: '천', 구거: '구', 유지: '유', 양어장: '양', 수도용지: '수',
  공원: '공', 체육용지: '체', 유원지: '원', 종교용지: '종', 사적지: '사', 묘지: '묘', 잡종지: '잡',
};
const vwJm = k => {
  k = String(k || '').trim();
  if (VW_JM[k]) return VW_JM[k];
  for (const n in VW_JM) if (k.startsWith(n)) return VW_JM[n];
  return '';
};
// ---- 공통 호출 도구 ----
// JSONP: 응답이 늦거나 끊기면 ms 뒤 실패로 본다 (to: 시간 초과, net: 접속 실패 — 둘 다 다시 시도 대상)
function jsonp(url, ms, label) {
  return new Promise((res, rej) => {
    const cb = 'vwcb' + ++VWN,
      s = document.createElement('script');
    const done = () => {
      clearTimeout(t);
      window[cb] = () => {}; // 시간 초과 뒤 늦게 도착한 응답은 버린다
      s.remove();
    };
    const t = setTimeout(() => {
      done();
      rej({ msg: label + ' 응답 시간 초과', to: true });
    }, ms);
    window[cb] = d => {
      done();
      res(d);
    };
    s.onerror = () => {
      done();
      rej({ msg: label + ' 접속 실패', net: true });
    };
    s.src = url + (url.includes('?') ? '&' : '?') + 'callback=' + cb;
    document.head.appendChild(s);
  });
}
// fetch + JSON, ms 뒤 중단. 브라우저가 막으면(CORS) cors 표시
async function fetchJson(url, ms, label) {
  const ac = new AbortController(),
    tm = setTimeout(() => ac.abort(), ms);
  try {
    return await (await fetch(url, { signal: ac.signal })).json();
  } catch (e) {
    throw e.name === 'AbortError' ? { msg: label + ' 응답 시간 초과', to: true } : { msg: label + '를 브라우저에서 부르지 못했어요 (CORS)', net: true, cors: true };
  } finally {
    clearTimeout(tm);
  }
}
// 시간 초과·접속 실패면 waits[i]만큼 쉬었다가 다시 시도한다. fn(i)는 i번째 시도
const RETRY_WAITS = [0, 1500, 4000];
async function withRetry(fn, ok = e => e.to || e.net) {
  let last;
  for (let i = 0; i < RETRY_WAITS.length; i++) {
    if (RETRY_WAITS[i]) await sleep(RETRY_WAITS[i]);
    try {
      return await fn(i);
    } catch (e) {
      last = e;
      if (!ok(e)) throw e;
    }
  }
  throw last;
}
// 키에 등록된 도메인 표기(도메인만 / https:// / http://)를 몰라서, 인증키 오류면 표기를 바꿔 다시 시도하고 통한 표기를 기억한다
const domVariants = () => [location.hostname, 'https://' + location.hostname, 'http://' + location.hostname];
let VWDOM = '';
async function vwCall(params, ms) {
  let d;
  for (const dom of VWDOM ? [VWDOM] : domVariants()) {
    d = await jsonp('https://api.vworld.kr/req/data?' + new URLSearchParams(Object.assign({ domain: dom }, params)), ms || 25000, '브이월드');
    const r = d && d.response;
    if (r && r.status === 'ERROR' && /인증키|도메인|key/i.test((r.error && (r.error.text || r.error.code)) || '')) continue;
    VWDOM = dom;
    return d;
  }
  return d;
}
// 지적도 묶음 조회: 20초 → 35초 → 35초로 기다리며 최대 3번
const vwCallRetry = params => withRetry(i => vwCall(params, i ? 35000 : 20000));
// 폴리곤 면적(㎡) — 필지 하나는 작아서 위도 기준 평면 근사로 충분
function vwArea(geom) {
  const rings = geom.type === 'MultiPolygon' ? geom.coordinates.map(p => p[0]) : geom.type === 'Polygon' ? [geom.coordinates[0]] : [];
  let sum = 0;
  for (const r of rings) {
    const la = r[0][1],
      kx = 111320 * Math.cos((la * Math.PI) / 180),
      ky = 110574;
    let a = 0;
    for (let i = 0; i < r.length - 1; i++) a += r[i][0] * kx * (r[i + 1][1] * ky) - r[i + 1][0] * kx * (r[i][1] * ky);
    sum += Math.abs(a) / 2;
  }
  return sum;
}
const vwCenter = geom => {
  const r = (geom.type === 'MultiPolygon' ? geom.coordinates[0][0] : geom.coordinates[0]) || [];
  let x = 0,
    y = 0;
  for (const p of r) {
    x += p[0];
    y += p[1];
  }
  return r.length ? [y / r.length, x / r.length] : null;
};
// ---- 필지 묶음 단위 조회 ----
// 예전에는 법정동 필지 전체(수천~수만 필지, 경계 좌표 포함)를 한꺼번에 받아 시간 초과가 잦았다.
// 지금은 PNU(법정동10 + 산구분1 + 본번4 + 부번4) 앞 13자리 = '법정동 + 산구분 + 본번 앞 2자리' 묶음만 받는다.
// 예) 가려진 지번 1** → 본번 0100~0199 → 묶음 '101' 하나. 공시지가용 공개 지번 123-4 → 같은 묶음 '101'.
// 묶음 하나는 보통 수십~수백 필지라 한 쪽(1,000건)으로 끝나고, 받은 묶음은 브라우저에 30일 저장해 다시 받지 않는다.
const vwKeyOf = jb => {
  const m = String(jb || '').replace(/\s+/g, '').match(/^(산)?(\d{1,4})(?!\d)/);
  return m ? (m[1] ? '2' : '1') + m[2].padStart(4, '0').slice(0, 2) : null;
};
// 가려진 지번이 걸칠 수 있는 묶음들. 본번이 거의 다 가려져(예: ****) 묶음이 10개를 넘으면 null(추정 안 함)
function vwMaskKeys(mask, kind) {
  const s = String(mask || '').replace(/\s+/g, ''),
    san = /^산/.test(s),
    b = s.replace(/^산/, '').split('-')[0];
  if (!/^[\d*]{1,4}$/.test(b)) return null;
  let heads = [''];
  for (const ch of b.padStart(4, '0').slice(0, 2)) heads = heads.flatMap(h => (ch === '*' ? [...'0123456789'].map(d => h + d) : [h + ch]));
  if (heads.length > 10) return null;
  const ss = san ? ['2'] : vwJm(kind) === '임' ? ['1', '2'] : ['1']; // 산 표기가 없어도 임야는 산 번지일 수 있다
  return ss.flatMap(x => heads.map(h => x + h));
}
// 예전 판이 저장해 둔 동 전체 필지 목록(30일 이내)이 있으면 다시 받지 않고 잘라 쓴다
const VWOLD = new Map();
async function vwOld(code10) {
  if (!VWOLD.has(code10)) {
    let rows = null;
    try {
      const hit = await IDB.get('month', MONTH_VER + '|vw2|' + code10 + '|200001');
      if (hit && Date.now() - hit.t < 30 * DAY) rows = hit.rows;
    } catch (e) {}
    VWOLD.set(code10, rows);
  }
  return VWOLD.get(code10);
}
// 한 묶음의 필지: [지번, 지목글자, 면적㎡, 위도, 경도, 공시지가, 공시연도]
async function vwParcels(code10, bk) {
  const id = code10 + bk;
  if (VWPARC.has(id)) return VWPARC.get(id);
  const old = await vwOld(code10);
  if (old) {
    const rows = old.filter(r => vwKeyOf(r[0]) === bk);
    VWPARC.set(id, rows);
    return rows;
  }
  const rows = await cachedMonth('vw3', id, '200001', async () => {
    const out = [];
    for (let page = 1; page <= 10; page++) {
      const d = await vwCallRetry({
        service: 'data', request: 'GetFeature', data: 'LP_PA_CBND_BUBUN', key: VWKEY,
        attrFilter: 'pnu:like:' + id, size: 1000, page, format: 'json', geometry: 'true', crs: 'EPSG:4326',
      });
      const r = d && d.response;
      if (!r) throw { msg: '브이월드 응답을 읽지 못했어요', to: true };
      if (r.status === 'NOT_FOUND') break;
      if (r.status !== 'OK') throw { msg: '브이월드 오류: ' + ((r.error && (r.error.text || r.error.code)) || r.status) + ` [키 ${VWKEY.length}자, 전송 도메인 ${location.hostname}]` };
      const fs = (r.result && r.result.featureCollection && r.result.featureCollection.features) || [];
      for (const f of fs) {
        const pr = f.properties || {},
          pnu = String(pr.pnu || ''),
          g = f.geometry;
        if (pnu.length < 19 || !g || !pnu.startsWith(id)) continue;
        const bun = +pnu.slice(11, 15),
          bu = +pnu.slice(15, 19),
          jb = (pnu[10] === '2' ? '산' : '') + bun + (bu ? '-' + bu : ''),
          jm = String(pr.jibun || '').trim().slice(-1),
          c = vwCenter(g),
          ar = vwArea(g);
        if (c && ar > 0) out.push([jb, jm, Math.round(ar * 10) / 10, +c[0].toFixed(6), +c[1].toFixed(6), +pr.jiga || 0, +pr.gosi_year || 0]);
      }
      if (page >= +((r.page && r.page.total) || 1)) break;
    }
    return out;
  });
  VWPARC.set(id, rows);
  return rows;
}
// 이번 조회의 실패 관리: 시간 초과가 묶음 3개 연속이면 브이월드가 멈춘 것으로 보고 남은 묶음은 건너뛴다(다시 시도 버튼으로 이어 받기).
// 인증키·도메인 오류는 모든 요청이 실패하므로 VWERR에 남기고 바로 멈춘다.
const VWPEND = new Map(),
  VWBAD = new Set();
let VWDOWN = 0;
function vwReset() {
  VWERR.msg = '';
  NEDERR.msg = '';
  Object.assign(NEDST, { try: 0, got: 0, ok: 0, one: 0, fail: 0 });
  NED.bad = 0;
  VWDOWN = 0;
  VWBAD.clear();
}
function vwGet(code10, bk) {
  const id = code10 + bk;
  if (VWPARC.has(id)) return Promise.resolve(VWPARC.get(id));
  if (VWERR.msg || VWDOWN >= 3) {
    VWBAD.add(id);
    return Promise.resolve(null);
  }
  if (!VWPEND.has(id))
    VWPEND.set(
      id,
      vwParcels(code10, bk)
        .then(
          r => {
            VWDOWN = 0;
            return r;
          },
          e => {
            VWBAD.add(id);
            if (e.to || e.net) VWDOWN++;
            else VWERR.msg = e.msg || '브이월드 조회 실패';
            return null;
          },
        )
        .finally(() => VWPEND.delete(id)),
    );
  return VWPEND.get(id);
}
// 여러 필지 묶음의 법정동 코드를 동마다 한 번씩만 찾는다
async function vwDongCodes(groups, tok) {
  const one = new Map();
  for (const g of groups) if (!one.has(g.code + '|' + g.umd)) one.set(g.code + '|' + g.umd, g);
  await pool([...one.values()], 4, async g => {
    if (tok === S.token) await vwDongCode(g);
  });
}
function vwDongCode(g) {
  const k = g.code + '|' + g.umd;
  if (VWCODE.has(k)) return Promise.resolve(VWCODE.get(k));
  const p = LCDONG.get(k);
  if (!p) return Promise.resolve('');
  return new Promise(res =>
    geocoder.coord2RegionCode(p[1], p[0], (r, st) => {
      const b = st === kakao.maps.services.Status.OK && (r || []).find(x => x.region_type === 'B');
      const c = b ? b.code : '';
      VWCODE.set(k, c);
      res(c);
    }),
  );
}
// 가려진 지번 패턴(예: 1**)을 정규식으로: '*'은 숫자 한 자리, 부번 유무는 모르므로 허용
function vwMaskRe(m) {
  const s = String(m || '').replace(/\s+/g, '').replace(/^산/, '');
  if (!s || !/\*/.test(s)) return null;
  const e = s.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '\\d');
  return new RegExp('^산?' + e + (s.includes('-') ? '' : '(-\\d+)?') + '$');
}
// 반경 안 필지에 개별공시지가(원/㎡)를 붙인다: 토지는 모든 필지, 상가는 통건물로 추정한 필지만. 필요한 묶음만 받는다.
async function vwEnrich(kind, groups, tok) {
  if (!VWKEY) return;
  const todo = groups.filter(g => !g.masked && g.jiga === undefined && (kind !== 'nrg' || g.est) && vwKeyOf(g.jibun));
  if (!todo.length) return;
  await vwDongCodes(todo, tok);
  const by = groupBy(
    todo.filter(g => VWCODE.get(g.code + '|' + g.umd)),
    g => VWCODE.get(g.code + '|' + g.umd) + vwKeyOf(g.jibun),
  );
  let n = 0,
    fail = 0;
  await pool([...by.keys()], 3, async id => {
    if (tok !== S.token) return;
    const rows = await vwGet(id.slice(0, 10), id.slice(10));
    if (!rows) {
      fail += by.get(id).length;
      return;
    }
    const ix = new Map(rows.map(r => [r[0], r]));
    for (const g of by.get(id)) {
      const r = ix.get(g.jibun);
      g.jiga = r && r[5] > 0 ? { v: r[5], y: r[6] } : null;
    }
    if (by.size > 5) status(`개별공시지가 확인 중… ${++n}/${by.size}`);
  });
  if (LC.vw) LC.vw.jfail = fail;
}
// ---- 국가중점(NED) 토지특성: 후보 필지의 공부상 면적·용도지역·지목 ----
// 지적도 경계로 계산한 면적은 공부 면적과 몇 % 차이가 나서 후보가 여러 개 남는다. 후보만 필지별로 공부 면적을 받아 거래면적과 정확히 맞춘다.
const NEDERR = { msg: '' };
const vwPnu = (code10, jb) => {
  const m = String(jb).match(/^(산)?(\d+)(?:-(\d+))?$/);
  return m ? code10 + (m[1] ? '2' : '1') + m[2].padStart(4, '0') + (m[3] || '0').padStart(4, '0') : '';
};
// 호출 상태: way 처음 통한 방식('fetch'|'jsonp'), ok 처음 통한 [키, 도메인], 동시 실행 수·연속 실패·마지막 호출 시각·대기열
const NED = { way: '', ok: null, run: 0, bad: 0, last: 0, q: [] };
const nedBox = d => (d && (d.landCharacteristicss || d.landCharacteristics)) || {};
// 국가중점 키가 거부되면(INCORRECT_KEY) 2D데이터 키와 도메인 표기 3가지를 차례로 시도하고, 처음 통한 조합을 기억한다
async function nedFetch(pnu) {
  const combos = NED.ok ? [NED.ok] : [...new Set([NEDKEY, VWKEY].filter(Boolean))].flatMap(k => domVariants().map(d => [k, d]));
  let last;
  for (const c of combos) {
    const d = await nedFetch1(pnu, c[0], c[1]);
    if (!NED.ok && /KEY|DOMAIN/i.test(nedBox(d).resultCode || '')) {
      last = d;
      continue;
    }
    NED.ok = c;
    return d;
  }
  return last;
}
// fetch로 먼저 부르고, 브라우저가 막으면 JSONP로. 한 번 통한 방식은 일시 장애로 보고 그 방식으로만 다시 시도한다
async function nedFetch1(pnu, key, domain) {
  const url = 'https://api.vworld.kr/ned/data/getLandCharacteristics?' + new URLSearchParams({ key, domain, pnu, format: 'json', numOfRows: '100', pageNo: '1' });
  let last;
  for (const w of NED.way ? [NED.way] : ['fetch', 'jsonp']) {
    try {
      const d = await withRetry(
        i => (w === 'fetch' ? fetchJson : jsonp)(url, 15000 + i * 10000, '국가중점 API'),
        e => (e.to || e.net) && !(e.cors && !NED.way),
      );
      NED.way = w;
      return d;
    } catch (e) {
      last = e;
      if (!e.cors || NED.way) throw e;
    }
  }
  throw last;
}
// 응답에서 가장 최근 기준연도 행을 고른다: { ar 공부면적㎡, zone 용도지역, jm 지목 }
function nedPick(d) {
  const box = nedBox(d);
  let f = box.field || [];
  if (!Array.isArray(f)) f = [f];
  if (!f.length) {
    const code = box.resultCode || (d && d.response && d.response.status) || '';
    const msg = box.resultMsg || (d && d.response && d.response.error && d.response.error.text) || '';
    if (code && !/^(0+|NORMAL|OK|NOT_FOUND)$/i.test(code) && !/정상|없음/.test(msg))
      throw { msg: '국가중점 API 오류: ' + (msg || code) + (/KEY/i.test(code) ? ' (브이월드 인증키 관리에서 국가중점 API 사용 여부·서비스 URL 확인 필요)' : '') };
    return null;
  }
  f.sort((a, b) => (+b.stdrYear || 0) - (+a.stdrYear || 0));
  const r = f[0];
  return { ar: parseFloat(r.lndpclAr) || 0, zone: String(r.prposArea1Nm || '').trim(), jm: String(r.lndcgrCodeNm || '').trim() };
}
// 필지 하나의 공부상 정보. 30일 저장 + 이번 방문 동안 메모리 보관(여러 거래가 같은 후보 필지를 동시에 물어도 한 번만 부른다). 실패하면 메모리에서 지워 다음에 다시 부른다
const NEDMEM = new Map();
function nedLand(pnu) {
  if (!NEDMEM.has(pnu)) {
    const p = cachedMonth('ned1', pnu, '200001', async () => {
      const r = nedPick(await nedSlot(() => nedFetch(pnu)));
      NEDST.got++;
      if (r && r.ar > 0) NEDST.ok++;
      return r;
    });
    p.catch(() => NEDMEM.delete(pnu));
    NEDMEM.set(pnu, p);
  }
  return NEDMEM.get(pnu);
}
// 이번 조회의 공부상 면적 대조 현황 (화면 안내용): 대조한 거래, 새로 받은 필지, 면적이 있는 필지, 1필지로 좁힌 거래, 응답 실패 필지
const NEDST = { try: 0, got: 0, ok: 0, one: 0, fail: 0 };
// 동시에 2건, 0.25초 간격으로만 부른다 (한꺼번에 많이 부르면 브이월드가 끊는다)
async function nedSlot(fn) {
  while (NED.run >= 2) await new Promise(r => NED.q.push(r));
  NED.run++;
  const gap = NED.last + 250 - Date.now();
  NED.last = Math.max(Date.now(), NED.last + 250);
  if (gap > 0) await sleep(gap);
  try {
    return await fn();
  } finally {
    NED.run--;
    const n = NED.q.shift();
    if (n) n();
  }
}
// 후보 필지들 중 공부 면적이 거래면적과 같고(±0.1㎡) 용도지역도 같은 필지만 남긴다. 한 필지 실패는 그 필지만 '모름'으로 후보에 두고,
// 연속 12번 실패하거나 인증키 오류일 때만 이번 조회의 대조를 멈춘다. 전부 못 받으면 null(원래 후보 유지)
async function nedNarrow(code10, t, hit) {
  NEDST.try++;
  if (!NEDKEY || NEDERR.msg || hit.length > 30) return null;
  const info = await Promise.all(
    hit.map(async p => {
      if (NEDERR.msg) return [p, undefined];
      try {
        const r = await nedLand(vwPnu(code10, p[0]));
        NED.bad = 0;
        return [p, r];
      } catch (e) {
        if (!e.to && !e.net) NEDERR.msg = e.msg || '국가중점 API 조회 실패';
        else if (++NED.bad >= 12) NEDERR.msg = (e.msg || '국가중점 API 접속 실패') + ' (연속 12회)';
        NEDST.fail++;
        return [p, undefined];
      }
    }),
  );
  t.nedPart = info.some(([, r]) => r === undefined); // 못 받은 필지가 있으면 다음 조회 때 이어서 대조
  if (info.every(([, r]) => r === undefined)) return null;
  const tz = zn(t.zone);
  return info.filter(([, r]) => r === undefined || (r && r.ar > 0 && Math.abs(r.ar - t.area) <= 0.1 && (!tz || !r.zone || zn(r.zone) === tz))).map(([p]) => p);
}
// 가려진 지번 거래 중 아직 대조하지 않았거나(t.vw 없음) 공부면적을 다 못 받은(t.nedPart) 거래
const vwTodo = t => (!t.vw || t.nedPart) && !t.share && vwJm(t.kind);
// 거래마다 걸칠 수 있는 필지 묶음 id(법정동코드+묶음)를 붙인다
function vwJobs(ms, st) {
  const jobs = [];
  for (const g of ms) {
    const code = VWCODE.get(g.code + '|' + g.umd);
    if (!code) continue;
    for (const t of g.trades.filter(vwTodo)) {
      const ks = vwMaskKeys(t.jibun, t.kind);
      if (ks) jobs.push({ g, t, ids: ks.map(k => code + k) });
      else st.skip++;
    }
  }
  return jobs;
}
// 지목·지적도 면적·지번 패턴으로 1차 후보 → (국가중점 키가 있으면) 공부상 면적·용도지역으로 다시 좁힌다
async function vwCandidates(t, ids, st) {
  const jm = vwJm(t.kind),
    re = vwMaskRe(t.jibun),
    ned = NEDKEY && !NEDERR.msg,
    tol = ned ? Math.max(t.area * 0.045, 2.5) : Math.max(t.area * 0.03, 2), // 공부 면적으로 다시 맞출 수 있으면 조금 넓게 추린다
    hit = ids.flatMap(i => VWPARC.get(i)).filter(p => p[1] === jm && Math.abs(p[2] - t.area) <= tol && (!re || re.test(p[0])));
  if (!ned || !hit.length) return hit;
  const nh = await nedNarrow(ids[0].slice(0, 10), t, hit);
  if (!nh) return hit;
  t.ned = true;
  st.ned++;
  if (nh.length === 1) NEDST.one++;
  return nh.length ? nh : hit; // 공부 면적이 맞는 필지가 없으면(분할·합병 등) 지적도 면적 후보를 그대로 둔다
}
// 가려진 묶음 g의 거래 t를 추정 필지 p의 묶음으로 옮긴다 (없으면 새로 만들어 near에 더함)
function vwPlace(g, t, p, near, inNear) {
  const key = g.code + '|' + g.umd + '|' + p[0];
  let pg = LCD.land.get(key);
  if (!pg) LCD.land.set(key, (pg = { key, code: g.code, umd: g.umd, sgg: g.sgg, jibun: p[0], masked: false, est: true, trades: [], pe: [p[3], p[4]], p: undefined }));
  g.trades.splice(g.trades.indexOf(t), 1);
  Object.assign(t, { mj: t.jibun, jibun: p[0], est: true, cand: 0 });
  pg.trades.push(t);
  if (!inNear.has(pg)) {
    inNear.add(pg);
    near.push(pg);
  }
}
// near: 반경 근처 필지 묶음들. 가려진 묶음의 거래를 필지로 옮기고 새 필지 묶음을 near에 더한다.
async function vwEstimate(kind, near, tok) {
  vwReset();
  const st = { est: 0, cand: 0, none: 0, fail: 0, skip: 0, jfail: 0, ned: 0 };
  LC.vw = st;
  if (!VWKEY || kind !== 'land') return;
  const ms = near.filter(g => g.masked && g.trades.some(vwTodo));
  if (!ms.length) return;
  // 1) 법정동 코드 → 2) 거래가 걸치는 묶음을 한 번씩만 받는다
  await vwDongCodes(ms, tok);
  const jobs = vwJobs(ms, st),
    need = [...new Set(jobs.flatMap(j => j.ids))];
  let n = 0;
  await pool(need, 3, async id => {
    if (tok !== S.token) return;
    await vwGet(id.slice(0, 10), id.slice(10));
    status(`필지 면적 대조 중… ${++n}/${need.length}${need.length > 3 ? ' (처음 한 번만 오래 걸려요)' : ''}`);
  });
  if (tok !== S.token) return;
  // 3) 대조: 1필지면 그 필지로 옮기고, 여러 필지면 후보 지번을 남긴다
  const inNear = new Set(near);
  let m = 0;
  await pool(jobs, 3, async ({ g, t, ids }) => {
    if (tok !== S.token) return;
    if (ids.some(i => !VWPARC.has(i))) {
      st.fail++; // 못 받은 묶음이 있으면 t.vw를 남기지 않아 다시 시도 때 이어서 대조한다
      return;
    }
    if (NEDKEY && jobs.length > 3) status(`공부상 면적 대조 중… ${++m}/${jobs.length}`);
    t.vw = true;
    const hit = await vwCandidates(t, ids, st);
    if (hit.length === 1) {
      vwPlace(g, t, hit[0], near, inNear);
      st.est++;
    } else if (hit.length > 1) {
      t.cand = hit.length;
      t.candTxt = hit.slice(0, 6).map(p => p[0]).join(', ') + (hit.length > 6 ? ' …' : '');
      st.cand++;
    } else st.none++;
  });
}
// ---- 화면 안내 문구 ----
const vwFailTxt = v =>
  `브이월드 응답이 늦어 ${[v.fail ? `가려진 거래 ${v.fail}건의 지번 추정` : '', v.jfail ? `${v.jfail}곳의 공시지가` : ''].filter(Boolean).join('과 ')}을(를) 못 했어요.`;
function vwStatusLines(v) {
  if (VWERR.msg) return [VWERR.msg + ' — 지번 추정 없이 표시해요.'];
  const m = [];
  if (v.est || v.cand) m.push(`가려진 거래 중 ${v.est}건은 필지로 추정했고 ${v.cand}건은 후보가 여러 개라 동 묶음에 남겼어요.`);
  if (NEDERR.msg) m.push(NEDERR.msg + ` — 남은 거래는 지적도 면적으로만 추정했어요 (그 전까지 ${NEDST.one}건을 1필지로 좁힘).`);
  else if (S.asset === 'land' && NEDKEY && NEDST.try)
    m.push(
      `공부상 면적 대조: 후보가 있는 거래 ${NEDST.try}건 중 ${NEDST.one}건을 1필지로 좁힘 (새로 받은 필지 ${NEDST.got}개, 면적 확인 ${NEDST.ok}개${NEDST.fail ? `, 응답 실패 ${NEDST.fail}개 — 같은 위치를 다시 조회하면 이어서 받아요` : ''}).`,
    );
  if (v.fail || v.jfail) m.push(vwFailTxt(v) + ' 목록 위 「브이월드 다시 시도」로 이어 받을 수 있어요(받은 부분은 저장돼 바로 나와요).');
  return m;
}
// 대상지(검색·클릭한 위치)의 용도지역 — 브이월드 용도지역 도면(도시·관리·농림·자연환경보전) 4종을 점으로 조회
const VWZONE = new Map();
async function vwZoneAt(lat, lon) {
  if (!VWKEY) return '';
  const k = lat.toFixed(5) + ',' + lon.toFixed(5);
  if (VWZONE.has(k)) return VWZONE.get(k);
  const pickZone = d => {
    const fs = (d && d.response && d.response.status === 'OK' && d.response.result && d.response.result.featureCollection && d.response.result.featureCollection.features) || [];
    for (const f of fs) {
      const pr = f.properties || {},
        v = pr.uname || pr.prpos_area_dstrc_nm || Object.values(pr).find(x => typeof x === 'string' && /(지역)$/.test(x.trim()));
      if (v) return String(v).trim();
    }
    return '';
  };
  const rs = await Promise.all(
    ['LT_C_UQ111', 'LT_C_UQ112', 'LT_C_UQ113', 'LT_C_UQ114'].map(data =>
      vwCall({ service: 'data', request: 'GetFeature', data, key: VWKEY, geomFilter: `POINT(${lon} ${lat})`, size: 10, format: 'json', geometry: 'false', crs: 'EPSG:4326' }, 15000)
        .then(pickZone)
        .catch(() => null),
    ),
  );
  const z = rs.find(x => x) || '';
  if (z || rs.every(x => x === '')) VWZONE.set(k, z); // 실패(null)가 섞였으면 저장하지 않고 다음에 다시 조회
  return z;
}
