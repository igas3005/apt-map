// 자동 생성 파일 — 직접 고치지 말고 src/ 를 고친 뒤 scripts/build.sh 를 실행하세요.
(function () {
'use strict';

/* ===== src/00-core.js ===== */
// 기본: 공공데이터 요청 속도 제한, 설정값, 화면 상태(S), 공통 유틸
const $ = s => document.querySelector(s);
// 공공데이터포털은 짧은 시간에 요청이 몰리면 HTTP 429로 거절한다. 동시에 3건, 최소 간격을 두고 보내며 429면 기다렸다 다시 보낸다.
const _fetch = window.fetch.bind(window),
  _q = [];
let _active = 0,
  _last = 0;
const API_TIMEOUT = 40000; // 공공데이터 요청 하나의 제한 시간(ms)
const sleep = ms => new Promise(r => setTimeout(r, ms));
function _pump() {
  while (_active < 3 && _q.length) {
    const now = Date.now(),
      wait = Math.max(0, _last + 150 - now);
    _last = now + wait;
    _active++;
    setTimeout(_q.shift(), wait);
  }
}
function fetch(u, opt) {
  if (!/data\.go\.kr|odcloud\.kr/.test(String(u))) return _fetch(u, opt);
  return new Promise((res, rej) => {
    _q.push(async () => {
      try {
        let r;
        for (let a = 0; a < 5; a++) {
          // 응답 없는 요청이 동시 3칸을 계속 차지하면 뒤 조회가 모두 멈추므로 시간 제한을 둔다 (본문 받는 시간까지 포함)
          r = await _fetch(u, opt && opt.signal ? opt : Object.assign({}, opt, { signal: AbortSignal.timeout(API_TIMEOUT) }));
          if (r.status !== 429) break;
          if (a < 4) await sleep(900 * (a + 1) * (a + 1));
        }
        res(r);
      } catch (e) {
        rej(e);
      } finally {
        _active--;
        _pump();
      }
    });
    _pump();
  });
}
const cfg = window.APP_CONFIG || {};
const DEFKEY = window.APP_KEYS || {}; // site/keys.js 기본 인증키 (브라우저에 넣은 키가 우선)
// 브라우저에 저장한 키 → 없으면 사이트 기본 키
const loadKey = (ls, def) => {
  let v = '';
  try {
    v = localStorage.getItem(ls) || '';
  } catch (e) {}
  return v || DEFKEY[def] || '';
};
const saveKey = (ls, v) => {
  try {
    if (v) localStorage.setItem(ls, v);
    else localStorage.removeItem(ls);
  } catch (e) {}
};
const PY = 3.3058; // ㎡ -> 평
const SUPPLY = 1.32; // 공급/전용 대략 비율 (평형 표시용 추정치). 화면·보고서에는 전용률(전용/공급)로 표기
const exTxt = r => (100 / r).toFixed(1) + '%'; // 공급/전용 비율 → 전용률 글자 (1.32 → 75.8%)
const BANDS = [
  { k: 'all', t: '전체', a: 0, b: 1e9 },
  { k: 's', t: '~60㎡ (소형)', a: 0, b: 60.5 },
  { k: 'm', t: '60~85㎡ (중소형)', a: 60.5, b: 85.5 },
  { k: 'l', t: '85~102㎡ (중대형)', a: 85.5, b: 102.5 },
  { k: 'xl', t: '102㎡~ (대형)', a: 102.5, b: 1e9 },
];
const S = {
  oyear: 0,
  asset: 'apt',
  tab: 'trade',
  center: null,
  rad: 1000,
  radBy: { apt: 1000, offi: 1000, land: 500, nrg: 1000 }, // 유형별로 마지막에 고른 반경 (토지는 500m로 시작)
  months: 12,
  hhMax: 0, // 세대수 필터 (0 = 전체)
  ageMax: 0, // 준공 연차 필터 (0 = 전체, 연도 단위: 올해 - 준공연도)
  base: [], // 필터 적용 전 반경 안 전체 단지
  band: 'all',
  metric: 'latest',
  sort: 'dist',
  list: [],
  sum: new Map(),
  sel: null,
  dtype: null,
  ov: [],
  asOf: new Date(),
  hasData: false,
  token: 0,
};
let C = [],
  map,
  circle,
  centerMarker,
  geocoder,
  places;

/* ---------- 유틸 ---------- */
const esc = s => String(s).replace(/[&<>"]/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[m]);
function hav(a, b, c, d) {
  const t = Math.PI / 180,
    dl = (c - a) * t,
    dn = (d - b) * t;
  const x = Math.sin(dl / 2) ** 2 + Math.cos(a * t) * Math.cos(c * t) * Math.sin(dn / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(x));
}
// 배열을 key(x)별로 묶는다: Map(key → 원소들), 처음 나온 순서 유지
const groupBy = (arr, key) => {
  const m = new Map();
  for (const x of arr) {
    const k = key(x);
    const v = m.get(k);
    if (v) v.push(x);
    else m.set(k, [x]);
  }
  return m;
};
const nf = v => Math.round(v).toLocaleString('ko-KR'); // 1234.5 → '1,235'
// 큰 배열용 최소·최대 (Math.min(...a)는 원소가 십만 개쯤 되면 '호출 스택 초과'로 멈춘다)
const minOf = a => a.reduce((x, y) => (y < x ? y : x), Infinity);
const maxOf = a => a.reduce((x, y) => (y > x ? y : x), -Infinity);
// 같은 글자(지목·용도지역·동 이름 등)가 거래마다 따로 메모리를 차지하지 않게 하나로 모은다
const _str = new Map();
const intern = s => {
  const v = _str.get(s);
  if (v !== undefined) return v;
  _str.set(s, s);
  return s;
};
const med = a => {
  const s = a.slice().sort((x, y) => x - y),
    n = s.length;
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
};
function eok(m) {
  if (m >= 10000) {
    const v = Math.round(m / 1000) / 10;
    return (v % 1 === 0 ? v.toFixed(0) : v.toFixed(1)) + '억';
  }
  return Math.round(m).toLocaleString('ko-KR') + '만';
}
function eokFull(m) {
  m = Math.round(m);
  const e = Math.floor(m / 10000),
    r = m % 10000;
  return e ? e + '억' + (r ? ' ' + r.toLocaleString('ko-KR') + '만' : '') : r.toLocaleString('ko-KR') + '만';
}
const ds = y => {
  const s = String(y);
  return s.slice(2, 4) + '.' + s.slice(4, 6) + '.' + s.slice(6, 8);
};
const distTxt = d => (d < 1000 ? Math.round(d) + 'm' : (d / 1000).toFixed(1) + 'km'); // 대상지에서 거리 (PPT)
const distTxt2 = d => (d < 1000 ? Math.round(d) + 'm' : (d / 1000).toFixed(2) + 'km'); // 대상지에서 거리 (화면)
const radiusTxt = v => (v >= 1000 ? v / 1000 + 'km' : v + 'm'); // 조회 반경
const isoDate = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); // 이 PC 시간 기준 (toISOString은 오전 9시 전이면 하루 전 날짜가 된다)
const pyeong = a => Math.round((a * SUPPLY) / PY);
const ymdOf = d => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
const cutoff = () => ymdOf(new Date(S.asOf.getFullYear(), S.asOf.getMonth() - S.months, S.asOf.getDate()));
const bandOf = () => BANDS.find(b => b.k === S.band);
async function getJSON(u) {
  const r = await fetch(u, { cache: 'no-cache' });
  if (!r.ok) throw new Error(u + ' ' + r.status);
  return r.json();
}
// 외부 라이브러리(PPT·엑셀)를 한 번만 불러온다. 실패하면 다음에 다시 시도한다
const LIBS = new Map();
function loadLib(src, global, failMsg) {
  if (window[global]) return Promise.resolve();
  if (!LIBS.has(src))
    LIBS.set(
      src,
      new Promise((res, rej) => {
        const el = document.createElement('script');
        el.src = src;
        el.onload = res;
        el.onerror = () => {
          LIBS.delete(src);
          el.remove();
          rej(new Error(failMsg));
        };
        document.head.appendChild(el);
      }),
    );
  return LIBS.get(src);
}
const RT_STALE = { n: 0, t: 0 }; // 서버 실패로 저장본을 쓴 달 수·가장 오래된 저장 시각 (05-storage.js cachedMonth)
// 새 조회를 시작할 때 지운다 (조회 묶음마다 지우면 뒤이은 분양권 조회가 앞의 안내를 지워 버린다)
const STICKY = { msg: '', until: 0 }; // 다른 안내에 바로 덮이면 안 되는 문구 (보고서 중단 등): 20초 동안 함께 보여 준다
const sticky = msg => Object.assign(STICKY, { msg, until: Date.now() + 20000 });
const staleReset = () => Object.assign(RT_STALE, { n: 0, t: 0 });
function status(msg, err) {
  const el = $('#status');
  // 국토부 서버 실패로 저장본을 쓴 경우, 정상 안내 문구 뒤에 그 사실을 덧붙인다 (RT_STALE: 05-storage.js)
  if (!err && RT_STALE.n) {
    const d = new Date(RT_STALE.t);
    msg = (msg ? msg + ' · ' : '') + `국토부 서버가 응답하지 않아 ${RT_STALE.n}개월은 저장본(${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} 기준)으로 표시`;
  }
  if (!err && Date.now() < STICKY.until) msg = STICKY.msg + (msg ? ' · ' + msg : '');
  el.textContent = msg || '';
  el.className = 'status' + (err ? ' err' : '');
}

/* ===== src/05-storage.js ===== */
// 브라우저 저장소(IndexedDB): 건축물대장·좌표·월별 실거래 저장본
/* ---------- 브라우저 저장소 (IndexedDB) ---------- */
// 건축물대장·좌표·지난달까지의 실거래를 이 브라우저에 저장해 다시 조회하지 않는다.
// 예전에는 localStorage를 썼는데 약 5MB에서 저장이 조용히 멈춰 IndexedDB로 옮겼다(처음 열 때 자동 이전).
// IndexedDB를 쓸 수 없는 환경이면 저장 없이 매번 조회한다.
const DAY = 86400000;
const IDB = (() => {
  let dbp = null;
  const open = () =>
    dbp ||
    (dbp = new Promise(res => {
      try {
        const rq = indexedDB.open('apt-map', 1);
        rq.onupgradeneeded = () => {
          const db = rq.result;
          for (const st of ['bld', 'geo', 'month', 'mtime']) if (!db.objectStoreNames.contains(st)) db.createObjectStore(st);
        };
        rq.onsuccess = () => res(rq.result);
        rq.onerror = () => res(null);
        rq.onblocked = () => res(null);
      } catch (e) {
        res(null);
      }
    }));
  const req = r =>
    new Promise((res, rej) => {
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  const write = async (store, fn) => {
    const db = await open();
    if (!db) return;
    try {
      const tx = db.transaction(store, 'readwrite');
      fn(tx.objectStore(store));
      await new Promise(r => {
        tx.oncomplete = tx.onerror = tx.onabort = r;
      });
    } catch (e) {
      /* 저장 실패는 조회 결과에 영향이 없으므로 넘어간다 */
    }
  };
  return {
    ok: async () => !!(await open()),
    async get(store, key) {
      const db = await open();
      if (!db) return undefined;
      try {
        return await req(db.transaction(store).objectStore(store).get(key));
      } catch (e) {
        return undefined;
      }
    },
    async entries(store) {
      const db = await open();
      if (!db) return [];
      try {
        const os = db.transaction(store).objectStore(store),
          [ks, vs] = await Promise.all([req(os.getAllKeys()), req(os.getAll())]);
        return ks.map((k, i) => [k, vs[i]]);
      } catch (e) {
        return [];
      }
    },
    putMany: (store, pairs) =>
      pairs.length
        ? write(store, os => {
            for (const [k, v] of pairs) os.put(v, k);
          })
        : Promise.resolve(),
    delMany: (store, keys) =>
      keys.length
        ? write(store, os => {
            for (const k of keys) os.delete(k);
          })
        : Promise.resolve(),
  };
})();
// 키-값 캐시: 화면 코드는 메모리 객체(obj)를 그대로 읽고, 값을 넣을 때만 put()을 부른다. 바뀐 값만 모아서 저장한다.
// ttl(값) 지난 항목과 max개를 넘는 오래된 항목은 시작할 때 지운다.
function kvCache(store, obj, ttl, max) {
  const dirty = new Map();
  let timer = 0;
  const flush = () => {
    clearTimeout(timer);
    timer = 0;
    if (!dirty.size) return;
    const p = [...dirty];
    dirty.clear();
    IDB.putMany(store, p);
  };
  addEventListener('pagehide', flush); // 창을 닫을 때 남은 것을 저장
  return {
    // temp: 임시 값(다른 자료로 대신한 값)이라 화면에만 쓰고 저장하지 않는다
    put(k, v, temp) {
      obj[k] = v;
      if (temp) return;
      dirty.set(k, { v, t: Date.now() });
      // 값이 계속 들어와도 0.8초마다 저장한다 (예전에는 매번 미뤄져, 긴 조회 중 창을 닫으면 모두 잃었다)
      if (!timer) timer = setTimeout(flush, 800);
    },
    async load(legacyKey, keep) {
      const now = Date.now(),
        drop = [];
      const live = (await IDB.entries(store))
        .filter(([k, r]) => {
          const ok = r && now - r.t < ttl(r.v);
          if (!ok) drop.push(k);
          return ok;
        })
        .sort((a, b) => b[1].t - a[1].t);
      live.slice(max).forEach(([k]) => drop.push(k));
      for (const [k, r] of live.slice(0, max)) obj[k] = r.v;
      IDB.delMany(store, drop);
      let old = null;
      try {
        old = JSON.parse(localStorage.getItem(legacyKey) || 'null');
      } catch (e) {
        old = null;
      }
      if (!old || typeof old !== 'object') return;
      const pairs = Object.keys(old)
        .filter(k => !(k in obj) && (!keep || keep(k)))
        .map(k => {
          obj[k] = old[k];
          return [k, { v: old[k], t: now }];
        });
      if (await IDB.ok()) {
        await IDB.putMany(store, pairs);
        try {
          localStorage.removeItem(legacyKey);
        } catch (e) {
          /* 지우지 못해도 다음에 다시 시도 */
        }
      }
    },
  };
}
// 실거래 월별 원자료: 신고 기한(계약 후 30일)과 해제 신고 때문에 이번 달·지난달은 매번 새로 받고, 그 이전 달은 저장본을 쓴다.
// 저장본은 2~3개월 전 자료면 7일, 그보다 오래된 자료면 30일이 지나면 다시 받는다.
const MONTH_MAX = 4000,
  MONTH_VER = 'v1', // 저장 형식을 바꾸면 MONTH_VER를 올려 예전 저장본을 쓰지 않게 한다
  KIND_VER = { apt: 'v2', silv: 'v2', offi: 'v2' }; // 종류별 형식 버전 (v2: 직거래 여부 칸 추가, 2027-01)
function monthAge(ym) {
  const now = new Date();
  return (now.getFullYear() - +ym.slice(0, 4)) * 12 + (now.getMonth() + 1 - +ym.slice(4, 6));
}
// 이번 달·지난달도 저장해 두되 평소엔 쓰지 않고, 국토부 서버가 실패했을 때(밤늦게 자주 생김)만 비상용으로 쓴다.
// 만료된 저장본도 서버 실패 시에는 쓴다. 쓴 횟수와 가장 오래된 저장 시각은 RT_STALE에 모아 상태줄에 알린다.
const staleOk = e => e && (e.kind === 'net' || e.kind === 'quota' || e.retry);
const FRESH = 10 * 60000; // 방금(10분 안) 받은 이번 달·지난달 자료는 다시 받지 않는다
const MPEND = new Map(); // 받는 중인 달: 같은 달을 여러 곳에서 동시에 찾으면 한 번만 받는다
function cachedMonth(kind, f, ym, fetcher) {
  const key = (KIND_VER[kind] || MONTH_VER) + '|' + kind + '|' + f + '|' + ym;
  if (!MPEND.has(key))
    MPEND.set(
      key,
      cachedMonthRun(key, monthAge(ym), fetcher).finally(() => MPEND.delete(key)),
    );
  return MPEND.get(key);
}
async function cachedMonthRun(key, age, fetcher) {
  const hit = await IDB.get('month', key);
  if (hit && Date.now() - hit.t < (age < 2 ? FRESH : (age <= 3 ? 7 : 30) * DAY)) return hit.rows;
  let rows;
  try {
    rows = await fetcher();
  } catch (e) {
    if (hit && staleOk(e)) {
      RT_STALE.n++;
      if (!RT_STALE.t || hit.t < RT_STALE.t) RT_STALE.t = hit.t;
      return hit.rows;
    }
    throw e;
  }
  const t = Date.now();
  IDB.putMany('month', [[key, { t, rows }]]);
  IDB.putMany('mtime', [[key, t]]);
  return rows;
}
async function pruneMonths() {
  // 30일 지난 월 자료와 MONTH_MAX를 넘는 오래된 자료를 지운다 (시간표 'mtime'만 읽으므로 가볍다)
  const now = Date.now(),
    all = (await IDB.entries('mtime')).sort((a, b) => b[1] - a[1]);
  const drop = all.filter(([, t], i) => i >= MONTH_MAX || now - t >= 30 * DAY).map(([k]) => k);
  await Promise.all([IDB.delMany('month', drop), IDB.delMany('mtime', drop)]);
}
async function loadCaches() {
  // 시작할 때 한 번: 저장본 불러오기 + 예전 localStorage 캐시 이전·정리
  let ofix = true;
  try {
    ofix = !!localStorage.getItem('bld_ofix1');
  } catch (e) {
    ofix = true;
  }
  await Promise.all([BLDC.load('bld_v4', k => ofix || k.slice(0, 2) !== 'o|'), GEOC.load('geo_v1'), pruneMonths()]);
  try {
    if (!localStorage.getItem('bld_v4')) localStorage.removeItem('bld_ofix1');
  } catch (e) {
    /* 무시 */
  }
}

/* ===== src/07-api.js ===== */
// 공공데이터 조회 공통: 인증키, 한 쪽 요청·오류 판정, 실거래 한 달치 읽기, 월별 조회 작업 묶음, 동시 처리
// 아파트·분양권·오피스텔·토지·상가가 모두 이 함수들을 쓴다. 요청·오류·해제 거래 처리를 고칠 때는 여기 한 곳만 고친다.

// 공공데이터포털 인증키: 인코딩 키를 넣었으면 풀어서 보낸다 (URLSearchParams가 다시 인코딩)
function apiKey() {
  try {
    return decodeURIComponent(KEY);
  } catch (e) {
    return KEY;
  }
}
// 한 쪽 요청 → { total, items: [{항목: 값}] } (JSON·XML 모두). 오류는 { kind: 'net' | 'key' | 'api', msg }
// 국토부·게이트웨이가 잠깐 실패한 경우(게이트웨이 01·04·05·23, HTTP 429·5xx)는 0.8초·2초·4초 쉬고 최대 3번 다시 요청한다.
// 429는 요청 대기열(00-core.js fetch)이 이미 5번 다시 보낸 뒤라 여기서 또 반복하지 않는다(limit). 접속 끊김·시간 초과(slow)는 한 번만 더 해 본다.
const API_RETRY_WAIT = [800, 2000, 4000];
const API_SLOW = () => ({ kind: 'api', msg: '응답 시간 초과', retry: true, slow: true });
async function apiPageOnce(url, params, keyName) {
  let r;
  try {
    r = await fetch(url + '?' + new URLSearchParams(Object.assign({ [keyName]: apiKey() }, params)));
  } catch (e) {
    throw e && e.name === 'TimeoutError' ? API_SLOW() : { kind: 'net' };
  }
  let text;
  try {
    text = await r.text();
  } catch (e) {
    throw API_SLOW(); // 본문을 받다가 끊긴 경우
  }
  // 게이트웨이 오류 본문(OpenAPI_ServiceResponse)이 있으면 HTTP 상태보다 그 코드를 먼저 본다
  if (/OpenAPI_ServiceResponse|returnReasonCode/.test(text)) return parseAny(text);
  if (r.status === 401 || r.status === 403) throw { kind: 'key', msg: 'HTTP ' + r.status };
  if (!r.ok) throw { kind: 'api', msg: 'HTTP ' + r.status, retry: r.status === 429 || r.status >= 500, limit: r.status === 429 };
  return parseAny(text);
}
async function apiPage(url, params, keyName = 'serviceKey') {
  for (let i = 0; ; i++) {
    try {
      return await apiPageOnce(url, params, keyName);
    } catch (e) {
      const max = !e || e.limit ? 0 : e.kind === 'net' || e.slow ? 1 : e.retry ? API_RETRY_WAIT.length : 0;
      if (i >= max) throw e;
      await sleep(API_RETRY_WAIT[i]);
    }
  }
}

// 실거래 한 달치: 쪽을 끝까지 넘기며 해제 거래를 빼고, 항목마다 toRow(항목)를 불러 나온 행만 모은다(빈 값이면 버림).
// 한 쪽에 거래가 있는데 하나도 못 읽었으면 응답 항목 이름이 바뀐 것이라 이름을 그대로 보여 준다.
// 시군구 한 달 거래가 RT_MAX_PAGES×1,000건을 넘으면(사실상 없음) 일부만 쓰지 않고 오류로 알린다.
const RT_MAX_PAGES = 20;
const dealCanceled = o => String(o.cdealType || '').trim().toUpperCase() === 'O' || !!String(o.cdealDay || '').trim();
const dealAmt = o => parseInt(String(o.dealAmount || '').replace(/,/g, ''), 10);
const dealArea = o => Math.round(parseFloat(o.excluUseAr) * 100) / 100;
const dealYmd = o => +o.dealYear * 10000 + +o.dealMonth * 100 + +o.dealDay;
// 직거래: 가족 간 거래·공공기관 일괄 매입(예: 법인→공공기관 같은 날 132건 같은 값)이 섞여 시세를 왜곡하므로
// 아파트·분양권·오피스텔은 시세 계산(중위·최근 거래가·보고서)에서 뺀다. 아파트 상세에는 따로 보여 준다.
const dealDirect = o => (String(o.dealingGbn || '').trim() === '직거래' ? 1 : 0);
// 기관 서버가 한 번에 1,000건 응답을 못 만들고 04 "HTTP 에러"를 내는 경우가 있어(토지·상가 서버), 다시 해도 실패하면
// 그 API는 이후 한 쪽 200건으로 줄여 처음부터 다시 받는다 (RT_ROWS에 API별로 기억).
const RT_ROWS = new Map();
async function rtMonth(url, f, ym, toRow) {
  try {
    return await rtMonthRows(url, f, ym, toRow, RT_ROWS.get(url) || 1000);
  } catch (e) {
    if (!e || e.kind !== 'api' || !e.retry || e.limit || (RT_ROWS.get(url) || 1000) <= 200) throw e;
    RT_ROWS.set(url, 200);
    return rtMonthRows(url, f, ym, toRow, 200);
  }
}
async function rtMonthRows(url, f, ym, toRow, per) {
  const rows = [];
  const maxPages = RT_MAX_PAGES * Math.ceil(1000 / per);
  for (let page = 1; ; page++) {
    const out = await apiPage(url, { LAWD_CD: f, DEAL_YMD: ym, pageNo: page, numOfRows: per });
    let used = 0,
      canceled = 0;
    for (const o of out.items) {
      if (dealCanceled(o)) {
        canceled++;
        continue;
      }
      const row = toRow(o);
      if (row) {
        rows.push(row);
        used++;
      }
    }
    if (out.items.length && !used && !canceled) throw { kind: 'api', msg: '응답 항목 이름이 예상과 달라요: ' + Object.keys(out.items[0]).join(', ') };
    if (page * per >= out.total || !out.items.length) break;
    if (page >= maxPages) throw { kind: 'api', msg: `${f} ${ym} 거래가 ${RT_MAX_PAGES * 1000}건을 넘어 다 받지 못했어요` };
  }
  return rows;
}

// arr를 n개씩 동시에 처리
async function pool(arr, n, fn) {
  let i = 0;
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (i < arr.length) {
        const x = arr[i++];
        await fn(x);
      }
    }),
  );
}
// 한 달치 반영을 한 번만: 다 받은 달(done)은 건너뛰고, 받는 중인 달(pend)은 그 조회를 같이 기다린다.
// (검색 중에 PPT를 누르거나 위치를 바꿔 조회가 겹쳐도 같은 달 거래가 두 번 쌓이지 않게)
function monthOnce(done, pend, key, run) {
  if (done.has(key)) return Promise.resolve();
  if (!pend.has(key))
    pend.set(
      key,
      run()
        .then(() => {
          done.add(key);
        })
        .finally(() => pend.delete(key)),
    );
  return pend.get(key);
}
// 시군구(개편 전 옛 코드 포함) × 최근 months개월 조회를 3건씩 동시에. 첫 오류에서 남은 달은 건너뛰고 그 오류를 돌려준다.
// prefix: 같은 done/pend를 여러 종류가 나눠 쓸 때 키 앞에 붙이는 글자 (토지·상가)
async function ensureMonths({ codes, months, done, pend, run, progress, prefix = '' }) {
  const jobs = [],
    seen = new Set();
  touchRegions(codes);
  for (const c of codes)
    for (const f of [c].concat(LEGACY[c] || []))
      for (const ym of monthList(months)) {
        const k = prefix + f + '|' + ym;
        if (!done.has(k) && !seen.has(k)) {
          seen.add(k);
          jobs.push([f, ym, k]);
        }
      }
  let err = null,
    n = 0;
  await pool(jobs, 3, async ([f, ym, k]) => {
    if (err) return;
    try {
      await monthOnce(done, pend, k, () => run(f, ym));
    } catch (e) {
      err = e;
    }
    n++;
    if (!err && progress) progress(n, jobs.length);
  });
  return err;
}

// 실거래 조회 오류 안내 (아파트·오피스텔·토지·상가 공통). apiName: 공공데이터포털의 활용신청 이름
function rtErrText(name, apiName, e) {
  const m = e.msg || '';
  if (e.kind === 'net')
    return '브라우저에서 국토부 API에 접속하지 못했어요. 브라우저 보안 정책(CORS)이나 사내 네트워크 차단일 수 있어요. 이 문구를 그대로 알려 주세요.';
  if (e.kind === 'key')
    return `${name} 실거래 조회 권한 오류예요 (${m}). 인증키가 맞는지, 공공데이터포털에서 「${apiName}」 활용신청이 승인됐는지 확인하세요. 승인 직후에는 반영에 시간이 걸릴 수 있어요.`;
  if (e.kind === 'quota')
    return `오늘 「${apiName}」 호출 한도를 넘었어요 (${m}). 내일 다시 검색하거나 조회 기간을 줄여 보세요. 이미 받은 달은 저장돼 있어 다음엔 덜 불러요.`;
  if (e.limit) return '국토부 API가 요청이 너무 많다며 거절했어요 (HTTP 429). 잠시 뒤 다시 검색해 보세요. 계속되면 오늘 호출 한도를 넘은 것일 수 있어요.';
  if (e.retry)
    return `국토부 ${name} 실거래 서버가 응답을 못 했어요 (${m}). 인증키·활용신청은 정상이에요. 국토부 서버는 밤늦게 자주 멈춰요. 낮에 한 번 본 지역은 저장본으로 보여 주지만, 이 지역은 저장본이 없어요. 내일 다시 검색해 보세요.`;
  return `${name} 실거래 조회 오류: ${m || e.message || '알 수 없음'} — 이 문구를 그대로 알려 주세요.`;
}

/* ===== src/08-memory.js ===== */
// 메모리 정리: 여러 지역을 돌아보면 지난 지역의 거래가 계속 쌓이므로, 최근에 본 시군구만 남기고 비운다.
// 비운 지역도 월별 저장본(IndexedDB)이 있어 다시 보면 바로 나온다.
const REG_MAX = 8; // 메모리에 남길 시군구 수 (옛 코드·새 코드는 한 묶음으로 센다)
const REG = new Set(); // 최근에 조회한 시군구 묶음 (뒤쪽이 최근)
// 개편 전후 코드는 거래가 서로 얽혀 있어(LEGACY) 같이 비워야 같은 거래가 두 번 쌓이지 않는다
let FAM = null;
function famOf(code) {
  if (!FAM) {
    FAM = {};
    for (const [c, olds] of Object.entries(LEGACY)) for (const x of [c, ...olds]) FAM[x] = olds[0];
  }
  return FAM[code] || code;
}
function touchRegions(codes) {
  for (const c of codes) {
    const f = famOf(c);
    REG.delete(f);
    REG.add(f);
  }
}
// 새 조회를 시작할 때 부른다. 보고서를 만드는 중이거나 받는 중인 자료가 있으면 다음으로 미룬다
function trimRegions() {
  if (REG.size <= REG_MAX || REP || [DPEND, SPEND, OPEND, LCPEND, VWPEND].some(p => p.size)) return;
  const out = new Set([...REG].slice(0, REG.size - REG_MAX));
  const gone = code => out.has(famOf(code));
  const drop = (m, codeOf) => {
    for (const k of m.keys()) if (gone(codeOf(k))) m.delete(k);
  };
  const head = k => k.split('|')[0],
    c5 = k => k.slice(0, 5);
  for (const m of [DONE, SDONE, ODONE, SILVG, OFFI, LCD.land, LCD.nrg]) drop(m, head);
  drop(LCDONE, k => k.split('|')[1]);
  for (const m of [LIVE, LIVED, SILVC]) drop(m, id => C[id].code);
  for (const m of [VWPARC, VWOLD, NEDMEM]) drop(m, c5);
  keepOnly(UNM, u => !gone(u.f));
  for (const f of out) REG.delete(f);
}
// 배열을 새로 만들지 않고 조건에 맞는 원소만 남긴다
function keepOnly(arr, ok) {
  let n = 0;
  for (const x of arr) if (ok(x)) arr[n++] = x;
  arr.length = n;
}

/* ===== src/10-apt-trades.js ===== */
// 아파트 단지 목록(complexes.json)과 국토부 아파트 매매 실거래 조회·단지 매칭
/* ---------- 데이터 ---------- */
// 실거래는 사이트를 연 브라우저가 국토교통부 API를 직접 조회한다. 인증키는 이 브라우저(localStorage)에만 저장한다.
const API_LIST = [
  'https://apis.data.go.kr/1613000/RTMSDataSvcAptTradeDev/getRTMSDataSvcAptTradeDev',
  'https://apis.data.go.kr/1613000/RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade',
];
let apiIdx = 0,
  apiLocked = false;
// 2026년 개편으로 신설된 구는 개편 전 거래가 예전 시군구 코드에 남아 있을 수 있어 함께 조회한다.
// 시군구 코드 집합에 옛 코드(분구·통합 전)까지 더한 집합
const withLegacy = codes => {
  const all = new Set(codes);
  for (const c of codes) for (const x of LEGACY[c] || []) all.add(x);
  return all;
};
const LEGACY = {
  41591: ['41590'],
  41593: ['41590'],
  41595: ['41590'],
  41597: ['41590'],
  28125: ['28110', '28140'],
  28155: ['28110'],
  28275: ['28260'],
  28290: ['28260'],
};
const LIVED = new Map(), // 단지별 직거래 (시세 계산 제외, 상세 표시용)
  LIVE = new Map(),
  DONE = new Set(), // 다 받은 달 (시군구코드|연월)
  DPEND = new Map(), // 받는 중인 달
  IDX1 = new Map(),
  IDX2 = new Map(),
  UNM = [], // UNM: 단지 목록에 매칭되지 않아 버려진 실거래
  STATIC = new Set(), // 정적 단지 목록(수도권)에 있는 시군구 코드
  DYN = new Set(); // 실거래로 단지 목록을 새로 만든 시군구 코드(광역시·지방)
let KEY = loadKey('molit_key', 'molit');
const nn = s =>
  String(s || '')
    .replace(/\(.*?\)/g, '')
    .replace(/[\s·\-_.,/]/g, '')
    .toLowerCase()
    .replace(/아파트/g, '');
const push = (m, k, v) => {
  const a = m.get(k);
  if (a) a.push(v);
  else m.set(k, [v]);
};
async function loadComplexes() {
  const d = await getJSON('data/complexes.json');
  C = d.R.map((r, i) => {
    const p = d.L[r[0]].split('|');
    return { id: i, sido: p[0], gu: p[1], umd: p[2], code: p[3], name: r[1], jibun: r[2], lat: r[3], lon: r[4] };
  });
  for (const c of C) {
    STATIC.add(c.code);
    addIndex(c);
  }
  S.asOf = new Date();
  S.hasData = !!KEY;
}
function addIndex(c) {
  const last = c.umd.split(' ').pop();
  c.nn = nn(c.name);
  const names = [...new Set([last, c.umd, c.umd.split(' ')[0]])];
  for (const f of [c.code].concat(LEGACY[c.code] || []))
    for (const u of names) {
      push(IDX1, f + '|' + u + '|' + c.jibun, c.id);
      push(IDX2, f + '|' + u + '|' + c.nn, c.id);
    }
}
function matchRow(f, umd, jibun, name) {
  const n = nn(name),
    u2 = String(umd).split(' ').pop();
  let cand = IDX1.get(f + '|' + umd + '|' + jibun) || IDX1.get(f + '|' + u2 + '|' + jibun);
  if (cand) {
    if (cand.length === 1) return cand[0];
    const ex = cand.filter(i => C[i].nn === n);
    if (ex.length) return ex[0];
    const pt = n ? cand.filter(i => C[i].nn && (C[i].nn.includes(n) || n.includes(C[i].nn))) : [];
    return pt.length === 1 ? pt[0] : null;
  }
  cand = IDX2.get(f + '|' + umd + '|' + n) || IDX2.get(f + '|' + u2 + '|' + n);
  return cand && cand.length === 1 ? cand[0] : null;
}
function monthList(n) {
  const out = [];
  for (let k = 0; k <= n; k++) {
    const d = new Date(S.asOf.getFullYear(), S.asOf.getMonth() - k, 1);
    out.push(String(d.getFullYear() * 100 + d.getMonth() + 1));
  }
  return out;
}
// 아파트 한 달치 → [읍면동, 지번, 단지명, 계약일, 전용㎡, 층, 만원, 건축년도, 직거래(1/0)] (해제 거래 제외)
// 공공데이터포털 키에 따라 상세(Dev) API만 승인된 경우와 일반 API만 승인된 경우가 있어, 첫 성공 전까지는 인증 오류면 다른 쪽으로 바꿔 본다.
const aptRow = o => {
  const amt = dealAmt(o),
    area = dealArea(o),
    ymd = dealYmd(o);
  if (!amt || !area || !ymd) return null;
  return [String(o.umdNm || ''), String(o.jibun || ''), String(o.aptNm || ''), ymd, area, parseInt(o.floor, 10) || 0, amt, +o.buildYear || 0, dealDirect(o)];
};
async function aptRows(f, ym) {
  for (;;) {
    const used = apiIdx;
    try {
      const rows = await rtMonth(API_LIST[used], f, ym, aptRow);
      apiLocked = true;
      return rows;
    } catch (e) {
      if (e.kind === 'key' && !apiLocked) {
        if (used === apiIdx && apiIdx + 1 < API_LIST.length) {
          apiIdx++;
          continue;
        }
        if (used !== apiIdx) continue;
      }
      throw e;
    }
  }
}
async function fetchMonth(f, ym) {
  // 한 달치를 끝까지 받은 뒤에만 반영 (중간 실패 시 중복 방지). 다 받았다는 표시는 ensureMonths가 한다.
  const rows = await cachedMonth('apt', f, ym, () => aptRows(f, ym)),
    got = [];
  for (const [umd, jibun, name, ymd, area, floor, amt, by, dir] of rows) {
    const id = matchRow(f, umd, jibun, name),
      t = [ymd, area, floor, amt];
    if (dir) {
      // 직거래는 시세 계산에서 빼고 상세 화면에만 따로 보여 준다 (목록에 없는 단지의 직거래로 새 단지를 만들지도 않는다)
      if (id != null) push(LIVED, id, t);
      continue;
    }
    if (id == null) {
      UNM.push({ f, ym, umd: intern(umd), jibun: intern(jibun), name: intern(name), by, t }); // 거래도 함께 두어, 단지를 새로 찾으면 다시 받지 않고 옮긴다
      continue;
    }
    if (by) BY.set(id, by);
    got.push([id, t]);
  }
  for (const [id, t] of got) push(LIVE, id, t);
}
async function ensureTrades(codes, months) {
  S.liveErr = null;
  if (!KEY) return;
  const err = await ensureMonths({
    codes,
    months: months || S.months,
    done: DONE,
    pend: DPEND,
    run: fetchMonth,
    progress: (n, tot) => status(`실거래 조회 중… ${n}/${tot}`),
  });
  if (err) S.liveErr = err;
}
const liveErrText = e => rtErrText('아파트', '국토교통부_아파트 매매 실거래가 자료', e);
const tradesOf = id => LIVE.get(id) || [];
const directOf = id => LIVED.get(id) || [];

/* ===== src/20-building.js ===== */
// 건축물대장·K-apt(세대수·준공연도·층수)와 단지별 시세 요약
/* ---------- 건축물대장 표제부: 세대수·사용승인연도·층수 ---------- */
// 단지 지번으로 조회하고, 결과는 바뀌지 않는 값이라 이 브라우저에 저장해 다시 조회하지 않는다.
const BLD_API = 'https://apis.data.go.kr/1613000/BldRgstHubService/getBrTitleInfo';
const BLD = {}; // 지번 키 -> [세대수, 준공연도, 지상층, 지하층, 동수, 출처, 공급/전용 비율] | 0(못 찾음)
const BLDC = kvCache('bld', BLD, v => (v ? 180 : 30) * DAY, 30000); // 찾은 값은 180일, 못 찾은 지번은 30일 뒤 다시 조회
const BY = new Map();
let bldErr = null;
const bkey = c => c.code + '|' + c.umd + '|' + c.jibun;
async function regionCode(c) {
  const b = await regionB(c.lat, c.lon);
  if (b === undefined) throw { kind: 'geo', msg: '카카오 지도 응답 없음' }; // '못 찾음'으로 30일 저장되지 않게 구분한다
  return b && b.code ? String(b.code) : null;
}
// 새 조회를 시작할 때: 권한 문제가 아닌 일시 오류는 풀고 다시 시도한다 (예전에는 한 번 끊기면 새로고침 전까지 세대수가 안 나왔다)
function bldReset() {
  if (bldErr && bldErr.kind !== 'key') bldErr = null;
  if (kaptErr && kaptErr.kind !== 'key') kaptErr = null;
}
const bldFail = e => {
  if (e.kind === 'key' || e.kind === 'net' || e.kind === 'quota') bldErr = e;
};
const bldErrText = what =>
  bldErr.kind === 'key'
    ? `${what}(건축물대장) 조회가 거절됐어요 (${bldErr.msg || ''}). 활용신청 승인이 아직 반영되지 않았을 수 있어요. 잠시 뒤 새로고침해 보세요.`
    : bldErr.kind === 'quota'
      ? `오늘 건축물대장 조회 한도를 넘어 ${what}가 일부 비어 있어요. 내일 다시 보면 채워져요.`
      : `${what}(건축물대장) API에 접속하지 못했어요. 이 문구를 그대로 알려 주세요.`;
// 목록의 건물 정보를 4건씩 채운다 (아파트·오피스텔 공통). onStep: 0.5초마다와 끝에 부르는 화면 갱신
async function fillBldLive(todo, keyOf, fetchOne, tok, onStep) {
  let last = Date.now();
  await pool(todo, 4, async x => {
    if (tok !== S.token || bldErr) return;
    try {
      const v = await fetchOne(x);
      BLDC.put(keyOf(x), v, v && v.temp);
    } catch (e) {
      bldFail(e);
    }
    if (tok === S.token && Date.now() - last > 500) {
      last = Date.now();
      onStep();
    }
  });
  if (tok === S.token) onStep();
}
// --- K-apt(공동주택관리정보시스템): 단지 단위 세대수·동수·최고층·지하층. 있으면 이쪽을 우선한다. ---
// 서비스 버전이 계정·시기에 따라 달라 후보를 차례로 시도하고, 성공한 주소를 기억한다.
const KAPT_LIST = { urls: ['AptListService3/getLegaldongAptList3', 'AptListService4/getLegaldongAptList4', 'AptListService2/getLegaldongAptList'] };
const KAPT_BASE = {
  urls: ['AptBasisInfoServiceV4/getAphusBassInfoV4', 'AptBasisInfoServiceV5/getAphusBassInfoV5', 'AptBasisInfoServiceV3/getAphusBassInfoV3'],
};
const KLIST = new Map();
let kaptErr = null;
// 공공데이터포털 게이트웨이 오류(OpenAPI_ServiceResponse)를 코드별로 나눈다.
// 키·권한 문제(20·30·31·32·33)만 'key', 호출 한도(22)는 'quota', 기관 서버·일시 장애(01·04·05·23)는 다시 해 볼 수 있는 'api'.
// (예전에는 모두 'key'로 봐서, 국토부 서버가 잠깐 실패한 04 "HTTP 에러"도 "권한 오류"로 잘못 안내했다)
const GW_KEY = new Set(['20', '30', '31', '32', '33']),
  GW_RETRY = new Set(['01', '04', '05', '23']);
function gwError(code, msg) {
  code = String(code || '').trim();
  const m = (msg || '') + (code ? ' · 코드 ' + code : '');
  if (GW_KEY.has(code) || !code) return { kind: 'key', msg: m, gw: code };
  if (code === '22') return { kind: 'quota', msg: m, gw: code };
  return { kind: 'api', msg: m, gw: code, retry: GW_RETRY.has(code) };
}
function parseAny(text) {
  // JSON·XML 어느 쪽으로 와도 [{필드:값}] 로 바꾼다
  const t = text.trim();
  if (t[0] === '{') {
    const j = JSON.parse(t),
      r = j.response || j,
      h = r.header || {},
      b = r.body || {};
    if (h.resultCode && h.resultCode !== '00' && h.resultCode !== '000') throw { kind: 'api', msg: h.resultCode + ' ' + (h.resultMsg || '') };
    let it = b.items && b.items.item !== undefined ? b.items.item : b.items !== undefined ? b.items : b.item;
    if (!it) it = [];
    if (!Array.isArray(it)) it = [it];
    return { items: it.filter(x => x && typeof x === 'object'), total: +b.totalCount || it.length };
  }
  const doc = new DOMParser().parseFromString(t, 'text/xml');
  const g = n => {
    const e = doc.getElementsByTagName(n)[0];
    return e ? e.textContent.trim() : '';
  };
  if (doc.getElementsByTagName('parsererror').length) throw { kind: 'api', msg: t.slice(0, 80) };
  if (doc.documentElement.nodeName.indexOf('OpenAPI') === 0 || g('returnAuthMsg')) throw gwError(g('returnReasonCode'), g('returnAuthMsg') || g('errMsg'));
  const rc = g('resultCode');
  if (rc && rc !== '00' && rc !== '000') throw { kind: 'api', msg: rc + ' ' + g('resultMsg') };
  const items = [...doc.getElementsByTagName('item')].map(it => {
    const o = {};
    for (const ch of it.children) o[ch.nodeName] = ch.textContent.trim();
    return o;
  });
  return { items, total: +g('totalCount') || items.length };
}
async function callAny(group, params) {
  const order = group.ok != null ? [group.ok] : group.urls.map((_, i) => i);
  let last;
  for (const i of order) {
    try {
      const out = await apiPage('https://apis.data.go.kr/1613000/' + group.urls[i], params, 'ServiceKey');
      group.ok = i;
      return out;
    } catch (e) {
      last = e;
      last.url = group.urls[i];
    }
  }
  throw last;
}
function kaptList(bjd) {
  if (!KLIST.has(bjd))
    KLIST.set(
      bjd,
      (async () => {
        const all = [];
        for (let page = 1; page <= 5; page++) {
          const r = await callAny(KAPT_LIST, { bjdCode: bjd, pageNo: page, numOfRows: 200 });
          all.push(...r.items);
          if (page * 200 >= r.total || !r.items.length) break;
        }
        return all.map(x => ({ code: x.kaptCode, n: nn(x.kaptName) })).filter(x => x.code);
      })(),
    );
  return KLIST.get(bjd);
}
async function fetchKapt(c, rc) {
  let list;
  try {
    list = await kaptList(rc);
  } catch (e) {
    KLIST.delete(rc);
    throw e;
  }
  let cand = list.filter(x => x.n === c.nn);
  if (!cand.length && c.nn) cand = list.filter(x => x.n && (x.n.includes(c.nn) || c.nn.includes(x.n)));
  if (cand.length !== 1) return null;
  const r = await callAny(KAPT_BASE, { kaptCode: cand[0].code }),
    o = r.items[0];
  if (!o) return null;
  const hh = parseInt(o.kaptdaCnt, 10) || 0;
  if (!hh) return null;
  const ma = parseFloat(o.kaptMarea),
    pa = parseFloat(o.privArea),
    ratio = ma > 0 && pa > 0 && ma / pa >= 1.15 && ma / pa <= 1.6 ? Math.round((ma / pa) * 1000) / 1000 : 0;
  return [
    hh,
    +String(o.kaptUsedate || '').slice(0, 4) || 0,
    parseInt(o.kaptTopFloor, 10) || 0,
    parseInt(o.kaptBaseFloor, 10) || 0,
    parseInt(o.kaptDongCnt, 10) || 0,
    'K',
    ratio,
  ];
}
async function fetchBld(c) {
  const rc = await regionCode(c);
  if (!rc || rc.length < 10) return 0;
  let failed = !!kaptErr;
  if (!kaptErr) {
    try {
      const k = await fetchKapt(c, rc);
      if (k) return k;
    } catch (e) {
      kaptErr = e;
      failed = true;
    }
  }
  const v = await fetchLedger(c, rc);
  // K-apt가 일시 실패해 건축물대장으로 대신한 값은 저장하지 않는다 (전용률이 없는 값이 180일 남아 PPT 평당가가 추정치로 굳는 것을 막음)
  if (v && failed && kaptErr && kaptErr.kind !== 'key') v.temp = true;
  return v;
}
async function fetchLedger(c, rc, purp) {
  const m = c.jibun.match(/^(산)?(\d+)(?:-(\d+))?$/);
  if (!m) return 0;
  const rows = [];
  for (let page = 1; page <= 4; page++) {
    const out = await apiPage(BLD_API, {
      sigunguCd: rc.slice(0, 5),
      bjdongCd: rc.slice(5, 10),
      platGbCd: m[1] ? '1' : '0',
      bun: m[2].padStart(4, '0'),
      ji: (m[3] || '0').padStart(4, '0'),
      numOfRows: 100,
      pageNo: page,
    });
    for (const o of out.items) {
      const v = k => String(o[k] == null ? '' : o[k]).trim();
      rows.push({
        main: v('mainAtchGbCd') !== '1',
        pu: v('mainPurpsCdNm') + ' ' + v('etcPurps'),
        hh: (purp ? +v('hoCnt') || +v('hhldCnt') : +v('hhldCnt') || +v('hoCnt')) || 0,
        up: +v('grndFlrCnt') || 0,
        dn: +v('ugrndFlrCnt') || 0,
        y: +v('useAprDay').slice(0, 4) || 0,
      });
    }
    if (page * 100 >= out.total || !out.items.length) break;
  }
  let use = rows.filter(x => x.main && x.hh > 0);
  if (!use.length) use = rows.filter(x => x.main);
  if (!use.length) return 0;
  if (purp) {
    const pr = use.filter(x => x.pu.includes(purp) || x.pu.includes('오피스텔'));
    if (pr.length) use = pr;
  } // 오피스텔: 같은 지번의 아파트·상가 동은 빼고 업무시설(오피스텔) 동만 합산
  const ys = use.map(x => x.y).filter(y => y > 1900);
  return [
    use.reduce((a, x) => a + x.hh, 0),
    ys.length ? Math.min(...ys) : 0,
    Math.max(...use.map(x => x.up)),
    Math.max(...rows.map(x => x.dn)),
    use.filter(x => x.hh > 0).length,
  ]; // 지하층은 지하주차장 등 세대 없는 동·부속건축물까지 포함해 최댓값
}
async function loadBld(tok) {
  if (!KEY || bldErr || !geocoder || S.asset !== 'apt') return;
  const filtering = !!(S.hhMax || S.ageMax); // 필터가 켜져 있으면 반경 안 전체(최대 400개)의 세대수·준공연도를 확인
  const todo = (filtering ? S.base : S.list)
    .slice(0, filtering ? 400 : 80)
    .map(i => C[i.id])
    .filter(c => BLD[bkey(c)] === undefined);
  if (!todo.length) return;
  await fillBldLive(todo, bkey, fetchBld, tok, () => (filtering ? recompute() : renderList()));
  if (tok !== S.token) return;
  if (S.sel != null) renderDetail();
  if (bldErr && !S.liveErr) status(bldErrText('세대수·층수'), true);
}
// 같은 지번에 단지 목록이 여러 개인 경우(예: 마포래미안푸르지오 1~4단지 = 아현동 777): 세대수·동수는 지번(K-apt 단지) 전체 값이라
// 단지마다 그대로 쓰면 4배로 읽히므로 '합계'로 표시한다
let SLOT = null,
  SLOTN = 0;
function sameLot(c) {
  if (!SLOT || SLOTN !== C.length) {
    SLOT = new Map();
    for (const x of C) SLOT.set(bkey(x), (SLOT.get(bkey(x)) || 0) + 1);
    SLOTN = C.length;
  }
  return SLOT.get(bkey(c)) || 1;
}
function infoLine(c) {
  const b = BLD[bkey(c)],
    parts = [],
    y = (b && b[1]) || BY.get(c.id),
    lot = sameLot(c);
  if (b && b[0])
    parts.push(
      (lot > 1 ? `${lot}개 단지 합계 ` : '') + b[0].toLocaleString('ko-KR') + '세대' + (b[4] > 1 ? `(${b[4]}개동)` : ''),
    );
  const src = b
    ? b[5] === 'K'
      ? ''
      : ' <span class="src" title="K-apt에 없어 건축물대장 기준으로 표시. 지하층·세대수가 일부만 잡힐 수 있어요.">대장</span>'
    : '';
  if (y) parts.push(y + '년');
  if (b && b[2]) parts.push((b[3] ? `지하${b[3]}/` : '') + `지상${b[2]}층`);
  return parts.length ? parts.join(' · ') + src : '';
}
function dominant(arr, fl) {
  // 거래가 가장 많은 전용면적 타입 (fl: 소수점 버림으로 묶음, 84.97㎡→84)
  const g = groupBy(arr, t => (fl ? Math.floor(t[1] + 1e-6) : Math.round(t[1])));
  let best = null;
  for (const [k, v] of g) {
    const mx = Math.max(...v.map(t => t[0]));
    if (!best || v.length > best.v.length || (v.length === best.v.length && mx > best.mx)) best = { k, v, mx };
  }
  return best;
}
function summarize(id) {
  const cut = cutoff(),
    b = bandOf();
  const arr = tradesOf(id).filter(t => t[0] >= cut && t[1] >= b.a && t[1] < b.b);
  if (!arr.length) return null;
  const best = dominant(arr, true),
    latest = best.v.reduce((x, y) => (y[0] > x[0] ? y : x));
  const m = med(best.v.map(t => t[3]));
  return { n: arr.length, type: best.k, py: pyeong(best.k), cnt: best.v.length, latest, med: m, val: S.metric === 'latest' ? latest[3] : m };
}

/* ===== src/30-geo-env.js ===== */
// 분양권 자료 상수, 주소→좌표 변환, 입지환경(카카오 장소 검색)
/* ---------- 분양권·입주권 실거래 + 청약홈 분양정보·경쟁률 ---------- */
const SILV_API = 'https://apis.data.go.kr/1613000/RTMSDataSvcSilvTrade/getRTMSDataSvcSilvTrade';
const OD = 'https://api.odcloud.kr/api/';
const SIDO_OF = { 11: '서울', 41: '경기', 28: '인천' };
const SILVC = new Map(),
  SILVG = new Map(),
  SDONE = new Set(), // 분양권 실거래: 다 받은 달
  SPEND = new Map(), // 받는 중인 달
  SALES = new Map(),
  SALEX = new Map();
const GEO = {}; // 주소(또는 sale|주소|단지명) -> [위도, 경도(, 개략 여부)]
const GEOC = kvCache('geo', GEO, () => 180 * DAY, 30000);
const XOV = [];
let xsel = null;
const X = { silv: [], err: [] };
// 카카오 조회 한 번: 결과 배열, 없으면 null, 서버 오류·무응답이면 두 번 더 해 보고 undefined.
// '없음'과 '실패'를 나눠야, 잠깐 끊긴 것이 '위치 없음'으로 굳지 않는다.
async function kakaoAsk(call) {
  const St = kakao.maps.services.Status;
  for (const wait of [0, 500, 1500]) {
    if (wait) await sleep(wait);
    const [r, st] = await new Promise(res => {
      const to = setTimeout(() => res([null, St.ERROR]), 10000);
      call((r, st) => {
        clearTimeout(to);
        res([r, st]);
      });
    });
    if (st === St.OK) return r || [];
    if (st === St.ZERO_RESULT) return null;
  }
  return undefined;
}
// 좌표 → 법정동 정보 (없으면 null, 조회 실패면 undefined)
async function regionB(lat, lon) {
  const r = await kakaoAsk(cb => geocoder.coord2RegionCode(lon, lat, cb));
  return r ? r.find(x => x.region_type === 'B') || null : r;
}
// 주소 → [위도, 경도] (없으면 null, 조회 실패면 undefined). 같은 주소를 동시에 찾으면 한 번만 조회한다
const GPEND = new Map();
function geocodeAddr(addr) {
  if (GEO[addr]) return Promise.resolve(GEO[addr]);
  if (!GPEND.has(addr))
    GPEND.set(
      addr,
      kakaoAsk(cb => geocoder.addressSearch(addr, cb))
        .then(r => {
          if (!r) return r;
          const v = r[0] ? [+r[0].y, +r[0].x] : null;
          if (v) GEOC.put(addr, v);
          return v;
        })
        .finally(() => GPEND.delete(addr)),
    );
  return GPEND.get(addr);
}
async function geocodeLoose(addr) {
  // 공급위치가 '지구명 블록(경기도 ○○시 ○○동 646-2 일원)'처럼 괄호 안에 지번 주소가 있으면 그 주소부터 찾는다
  const inner = (String(addr || '').match(/\(([^()]*(?:시|군|구)\s[^()]*\d[^()]*)\)/) || [])[1];
  if (inner) {
    const v = await geocodeLoose(inner);
    if (v) return v;
  }
  const a = String(addr || '')
    .replace(/\(.*?\)/g, ' ')
    .replace(/(일원|일대|번지|외\s*\d+\s*필지).*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  const toks = a.split(' ');
  for (let k = 0; k < 3 && toks.length >= 3; k++) {
    const v = await geocodeAddr(toks.join(' '));
    if (v) return v;
    toks.pop();
  }
  return null;
}
// 분양 단지 위치: 주소 → 단지명 → 지구명 → 동 순으로 찾는다. 공공택지('○○지구 내 A-6블록')나 주소가 어긋난 공고는 주소만으로 못 찾는다.
// 반환 [lat, lon, approx]: approx=true면 지구·동 중심 정도의 개략 위치.
async function kwSearch(q, cityTok) {
  if (!places) return null;
  const r = await kakaoAsk(cb => places.keywordSearch(q, cb)),
    h = r && r.find(x => !cityTok || String(x.address_name || '').includes(cityTok));
  return h ? [+h.y, +h.x] : null;
}
// 입지환경: 카카오 로컬 검색으로 대상지 주변 시설까지의 거리·개수를 모은다 (직선거리 기준)
function kakaoNear(kind, c, radius, filt) {
  return new Promise(res => {
    if (!places || !window.kakao) return res(null);
    const S0 = kakao.maps.services,
      items = [];
    let fin = false;
    const end = v => {
      if (!fin) {
        fin = true;
        res(v);
      }
    };
    setTimeout(() => end(null), 9000);
    const cb = (r, st, pg) => {
      if (st === S0.Status.OK) {
        items.push(...r);
        if (pg.hasNextPage && pg.current < 3) pg.nextPage();
        else end({ total: pg.totalCount, items: filt ? items.filter(filt) : items });
      } else end(st === S0.Status.ZERO_RESULT ? { total: 0, items: [] } : null);
    };
    const opt = { location: new kakao.maps.LatLng(c.lat, c.lon), radius, sort: S0.SortBy.DISTANCE };
    try {
      if (kind.cat) places.categorySearch(kind.cat, cb, opt);
      else places.keywordSearch(kind.kw, cb, opt);
    } catch (e) {
      end(null);
    }
  });
}
async function locEnv(c) {
  const cn = x => String(x.category_name || ''),
    sch = re => x => re.test(cn(x)) && !/학원|교습|어린이집/.test(cn(x));
  const [sub, el, mi, hi, aca, kid, mart, dept, hosp, park] = await Promise.all([
    kakaoNear({ cat: 'SW8' }, c, 2000),
    kakaoNear({ kw: '초등학교' }, c, 1500, sch(/초등학교/)),
    kakaoNear({ kw: '중학교' }, c, 2000, sch(/중학교/)),
    kakaoNear({ kw: '고등학교' }, c, 3000, sch(/고등학교/)),
    kakaoNear({ cat: 'AC5' }, c, 1000),
    kakaoNear({ cat: 'PS3' }, c, 500),
    kakaoNear({ cat: 'MT1' }, c, 3000, x => /대형마트/.test(cn(x))),
    kakaoNear(
      { kw: '백화점' },
      c,
      5000,
      x => /백화점/.test(cn(x)) && !/혼수|이불|침구|커튼|커텐|의류|아울렛|매장\s*$/.test(String(x.place_name || '')),
    ),
    kakaoNear({ kw: '종합병원' }, c, 5000, x => /종합병원/.test(cn(x))),
    kakaoNear({ kw: '공원' }, c, 1500, x => /공원/.test(cn(x)) && !/주차/.test(cn(x))),
  ]);
  return { sub, el, mi, hi, aca, kid, mart, dept, hosp, park };
}
const walkMin = d => Math.max(1, Math.round(d / 80)),
  dm = distTxt;
function envRows(env) {
  // [구분, 시설, 이름, 거리, 도보] 목록과 제목 문장을 만든다
  const nearest = (r, k, grp, lab, rad) => {
    const arr = r ? r.items.slice(0, k) : null;
    if (!arr) return [[grp, lab, '조회하지 못함', '-', '-']];
    if (!arr.length) return [[grp, lab, `반경 ${dm(rad)} 안에 없음`, '-', '-']];
    return arr.map((x, i) => [i ? '' : grp, i ? '' : lab, String(x.place_name).slice(0, 18), dm(+x.distance), walkMin(+x.distance) + '분']);
  };
  const count = (r, grp, lab, rad, unit) => [
    [grp, lab, r ? `반경 ${dm(rad)} 안 ${r.total >= 45 ? '45' : r.total}${unit}${r.total >= 45 ? ' 이상' : ''}` : '조회하지 못함', '', ''],
  ];
  const L = [].concat(
    nearest(env.sub, 3, '교통', '지하철역', 2000),
    nearest(env.el, 2, '교육', '초등학교', 1500),
    nearest(env.mi, 1, '', '중학교', 2000),
    nearest(env.hi, 1, '', '고등학교', 3000),
    count(env.aca, '', '학원', 1000, '곳'),
    count(env.kid, '', '어린이집·유치원', 500, '곳'),
  );
  const R = [].concat(
    nearest(env.mart, 2, '생활', '대형마트', 3000),
    nearest(env.dept, 1, '', '백화점', 5000),
    nearest(env.hosp, 1, '의료', '종합병원', 5000),
    nearest(env.park, 2, '여가', '공원', 1500),
  );
  const f = r => (r && r.items[0] ? r.items[0] : null),
    s1 = f(env.sub),
    e1 = f(env.el),
    m1 = f(env.mart);
  const head =
    s1 || e1 || m1
      ? [
          '가장 가까운 ' +
            (s1 ? `지하철역 ${String(s1.place_name).slice(0, 14)} ${dm(+s1.distance)}(도보 약 ${walkMin(+s1.distance)}분)` : '지하철역 2km 밖'),
          e1 ? `초등학교 ${dm(+e1.distance)}` : '',
          m1 ? `대형마트 ${dm(+m1.distance)}` : '',
        ]
          .filter(Boolean)
          .join(', ')
      : '입지환경 정보를 불러오지 못했습니다';
  return { L, R, head };
}

/* ===== src/35-demand.js ===== */
// 수요·공급 자료: 인구·세대, 연령 구성, 입주예정 물량 (상세자료 PPT용 쪽 포함)
// 인구·세대: 행정안전부 법정동별 주민등록 인구 및 세대현황 (월 기준, 2022.10부터)
const POP_API = 'https://apis.data.go.kr/1741000/stdgPpltnHhStus/selectStdgPpltnHhStus';
async function popFetch(code, ym, lv, api) {
  const key = apiKey();
  let r;
  try {
    r = await fetch(
      (api || POP_API) +
        '?' +
        new URLSearchParams({ serviceKey: key, stdgCd: code, srchFrYm: ym, srchToYm: ym, lv, regSeCd: 1, type: 'JSON', numOfRows: 100, pageNo: 1 }),
    );
  } catch (e) {
    throw new Error('네트워크 오류로 인구 자료를 받지 못했습니다');
  }
  let j;
  try {
    j = JSON.parse(await r.text());
  } catch (e) {
    throw new Error('인구 API 응답을 해석하지 못했습니다 (HTTP ' + r.status + ')');
  }
  if (j.OpenAPI_ServiceResponse)
    throw new Error('인구 API 오류: ' + ((j.OpenAPI_ServiceResponse.cmmMsgHeader || {}).returnAuthMsg || 'HTTP ' + r.status));
  const R = j.Response,
    head = R && R.head;
  if (!head || String(head.resultCode) !== '0') throw new Error('인구 API 오류: ' + ((head && head.resultMsg) || 'HTTP ' + r.status));
  const it = R.items && R.items.item;
  return it ? [].concat(it) : [];
}
async function popData(reg) {
  const sgg = String(reg.code).slice(0, 5) + '00000',
    now = new Date();
  let ym0 = 0;
  for (let k = 1; k <= 4 && !ym0; k++) {
    const d = new Date(now.getFullYear(), now.getMonth() - k, 1),
      ym = d.getFullYear() * 100 + d.getMonth() + 1;
    try {
      if ((await popFetch(sgg, ym, 6)).length) ym0 = ym;
    } catch (e) {
      if (/서비스키|등록|인증|네트워크/.test(e.message) || k === 4) throw e;
    }
  }
  if (!ym0) throw new Error('최근 월의 인구 자료가 없습니다');
  const yms = [];
  for (let y = 0; y <= 4; y++) {
    const ym = ym0 - y * 100;
    if (ym >= 202210) yms.push(ym);
  }
  yms.reverse();
  const ser = await Promise.all(
    yms.map(async ym => {
      const [a, b] = await Promise.all([popFetch(sgg, ym, 6), popFetch(sgg, ym, 3)]);
      const g = x => ({ pop: +x.totNmprCnt || 0, hh: +x.hhCnt || 0, name: x.stdgNm || '', sgg: x.sggNm || '', code: x.stdgCd || '' });
      return { ym, s: a[0] ? g(a[0]) : null, d: b.map(g).filter(x => x.name) };
    }),
  );
  return { ym0, ser, sggName: (ser[ser.length - 1].s || {}).sgg || '' };
}
// 연령 구성: 행정안전부 성/연령별 주민등록 인구 (10세 단위, 시군구·읍면동)
const AGE_API = 'https://apis.data.go.kr/1741000/stdgSexdAgePpltn/selectStdgSexdAgePpltn';
const AGE_GRP = [
  ['0~9세', [0]],
  ['10대', [10]],
  ['20대', [20]],
  ['30대', [30]],
  ['40대', [40]],
  ['50대', [50]],
  ['60대', [60]],
  ['70대', [70]],
  ['80세 이상', [80, 90, 100]],
];
function ageBuckets(x) {
  const v = a => (+x['male' + a + 'AgeNmprCnt'] || 0) + (+x['feml' + a + 'AgeNmprCnt'] || 0);
  const b = AGE_GRP.map(g => g[1].reduce((s, a) => s + v(a), 0));
  return { b, tot: +x.totNmprCnt || b.reduce((s, a) => s + a, 0) };
}
async function ageData(reg, ym) {
  const sgg = String(reg.code).slice(0, 5) + '00000';
  const [a, b] = await Promise.all([popFetch(sgg, ym, 6, AGE_API), popFetch(sgg, ym, 3, AGE_API)]);
  if (!a[0]) throw new Error('연령별 인구 자료가 없습니다');
  const d3 = String(reg.region_3depth_name || '').split(' ')[0],
    dongRow = b.find(x => x.stdgNm === d3) || b.find(x => String(x.stdgCd) === String(reg.code)) || null;
  return {
    sgg: Object.assign({ name: a[0].sggNm || '' }, ageBuckets(a[0])),
    dong: dongRow ? Object.assign({ name: dongRow.stdgNm }, ageBuckets(dongRow)) : null,
  };
}
async function addAgeSlide(K, pd) {
  const { pres, page, kpi, tbl, cell, TH, chartBase, F, LX, LW, NAVY, sub, MUTE, GOLD, GOLDBG, n } = K;
  let ad = null,
    err = '';
  try {
    if (!pd || !pd.ym0) throw new Error('인구 기준월을 알 수 없습니다');
    ad = await ageData(K.reg, pd.ym0);
  } catch (e) {
    err = e.message || '조회하지 못했습니다';
  }
  let sl;
  if (!ad) {
    sl = page('연령 구성 자료를 불러오지 못했습니다', 'DEMAND · AGE');
    sl.addText(err || '조회 결과가 없습니다.', {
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
    return;
  }
  const S0 = ad.sgg,
    D0 = ad.dong,
    base = D0 || S0,
    sh = (o, idx) => (o.tot ? (idx.reduce((s, i) => s + o.b[i], 0) / o.tot) * 100 : 0),
    f1 = v => v.toFixed(1) + '%';
  const grp = [
    ['20~30대', [2, 3]],
    ['40~50대', [4, 5]],
    ['60대 이상', [6, 7, 8]],
  ];
  const nm = base.name,
    who = D0 ? `${D0.name}` : `${S0.name}`;
  sl = page(
    `${who} 20~30대 ${f1(sh(base, [2, 3]))}, 40~50대 ${f1(sh(base, [4, 5]))}, 60대 이상 ${f1(sh(base, [6, 7, 8]))}${D0 ? ` · ${S0.name} ${f1(sh(S0, [2, 3]))} / ${f1(sh(S0, [4, 5]))} / ${f1(sh(S0, [6, 7, 8]))}` : ''}`,
    'DEMAND · AGE',
  );
  const kg = 0.21,
    kw3 = (LW - kg * 2) / 3;
  grp.forEach((g, i) => {
    const a = sh(base, g[1]),
      b = sh(S0, g[1]);
    kpi(
      sl,
      LX + (kw3 + kg) * i,
      1.4,
      kw3,
      `${nm} ${g[0]} 비중`,
      f1(a),
      D0 ? `${S0.name} ${f1(b)} (${a - b >= 0 ? '+' : ''}${(a - b).toFixed(1)}%p)` : '시군구 기준(대상 동 자료 없음)',
    );
  });
  sub(sl, '연령대별 인구 비중 (%)', LX, 2.75, 7.2);
  const lbl = AGE_GRP.map(g => g[0]),
    ser = [{ name: S0.name, labels: lbl, values: S0.b.map(v => Math.round((v / S0.tot) * 1000) / 10) }];
  if (D0) ser.push({ name: D0.name, labels: lbl, values: D0.b.map(v => Math.round((v / D0.tot) * 1000) / 10) });
  sl.addChart(
    pres.ChartType.bar,
    ser,
    Object.assign(chartBase(), {
      x: LX,
      y: 3.05,
      w: 7.3,
      h: 3.15,
      barDir: 'col',
      barGrouping: 'clustered',
      chartColors: D0 ? [NAVY, GOLD] : [NAVY],
      showValue: true,
      dataLabelFormatCode: '0.0',
      dataLabelFontSize: 7.5,
      barGapWidthPct: 40,
      showLegend: true,
      legendPos: 't',
      legendFontSize: 9,
      legendFontFace: F,
    }),
  );
  sub(sl, '연령대별 인구 (명)', LX + 7.55, 2.75, 4.6);
  const head = ['연령대', S0.name].concat(D0 ? [D0.name] : []).map(TH);
  const rows = AGE_GRP.map((g, i) => {
    return [cell(g[0], { align: 'left' }), cell(n(S0.b[i]))].concat(D0 ? [cell(n(D0.b[i]), { fill: { color: GOLDBG } })] : []);
  });
  rows.push(
    [cell('합계', { bold: true, align: 'left' }), cell(n(S0.tot), { bold: true })].concat(
      D0 ? [cell(n(D0.tot), { bold: true, fill: { color: GOLDBG } })] : [],
    ),
  );
  tbl(sl, [head].concat(rows), LX + 7.55, 3.05, 4.6, D0 ? [1.4, 1.6, 1.6] : [2.0, 2.6], 8.5, 0.29);
  sl.addText(
    [
      `행정안전부 성/연령별 주민등록 인구(${String(pd.ym0).slice(0, 4)}년 ${+String(pd.ym0).slice(4)}월 기준, 10세 단위). 연령 구간은 공공데이터가 10세 단위로만 제공해 65세 이상 등 다른 구간은 만들 수 없습니다.`,
      '비중은 해당 지역 전체 주민등록 인구 중 연령대 인구의 비율입니다. 20~30대는 신혼·1~2인 가구, 40~50대는 자녀 양육·교체 수요, 60대 이상은 고령 가구로 읽는 참고 기준이며 실제 매수층은 별도로 판단해야 합니다.',
    ].map((t, i, a) => ({ text: t, options: { bullet: true, breakLine: i < a.length - 1 } })),
    { x: LX, y: 6.3, w: LW, h: 0.62, fontFace: F, fontSize: 8.5, color: MUTE, margin: 0, valign: 'top', paraSpaceAfter: 3, isTextBox: true },
  );
}
// 공급분석 — 입주예정물량: 청약홈 분양공고(최근 3년)의 입주예정월 기준. 인허가·착공물량은 포함하지 않는다.
async function addSupplySlide(K, pd) {
  const { pres, page, kpi, tbl, cell, TH, chartBase, F, LX, LW, NAVY, sub, MUTE, GOLDBG, n, d2, d3, sido } = K,
    offi = S.asset === 'offi',
    unit = offi ? '실' : '세대';
  let rows = [],
    err = '',
    total = 0;
  try {
    const all = await salesOf(sido);
    total = all.length;
    rows = all.filter(
      r =>
        String(r.HSSPLY_ADRES || '').includes(d2) &&
        /^\d{6}$/.test(String(r.MVN_PREARNGE_YM || '')) &&
        (!offi || typeOf(r).includes('오피스텔')) &&
        !/무순위|잔여세대|취소분|추가\s*모집|자격상실|계약취소|재공급/.test(String(r.HOUSE_NM || '')),
    );
  } catch (e) {
    err = e.message || e.msg || '청약홈 자료를 받지 못했습니다';
  }
  const now = new Date(),
    ym0 = now.getFullYear() * 100 + now.getMonth() + 1,
    ymEnd = (() => {
      const d = new Date(now.getFullYear(), now.getMonth() + 36, 1);
      return d.getFullYear() * 100 + d.getMonth() + 1;
    })();
  const seen = new Set(),
    list = [];
  rows
    .slice()
    .sort((a, b) => String(b.RCRIT_PBLANC_DE || '').localeCompare(String(a.RCRIT_PBLANC_DE || '')))
    .forEach(r => {
      const k = String(r.HOUSE_NM || '').replace(/\s/g, '') + '|' + String(r.HSSPLY_ADRES || '').replace(/\s/g, '');
      if (seen.has(k)) return;
      seen.add(k);
      list.push({
        nm: r.HOUSE_NM || '',
        ad: String(r.HSSPLY_ADRES || ''),
        ym: +r.MVN_PREARNGE_YM,
        hh: +r.TOT_SUPLY_HSHLDCO || 0,
        de: r.RCRIT_PBLANC_DE || '',
        mine: !!d3 && String(r.HSSPLY_ADRES || '').includes(d3),
      });
    });
  const fut = list.filter(x => x.ym >= ym0 && x.ym <= ymEnd).sort((a, b) => a.ym - b.ym || b.hh - a.hh),
    later = list.filter(x => x.ym > ymEnd).length;
  let sl;
  if (err || !fut.length) {
    sl = page(
      err ? '입주예정 자료를 불러오지 못했습니다' : `${d2} 향후 3년 입주예정 물량이 청약홈 공고에서 확인되지 않았습니다`,
      'SUPPLY · MOVE-IN',
    );
    sl.addText(
      err ||
        `청약홈 최근 3년 공고 ${n(total)}건 중 ${d2} ${offi ? '오피스텔' : '아파트'}로서 향후 36개월 안에 입주예정인 단지가 없습니다. 분양공고 없이 공급되는 물량(인허가·착공 단계 포함)은 이 쪽에 반영되지 않습니다.`,
      { x: LX, y: 1.5, w: LW, h: 0.8, fontFace: F, fontSize: 11, color: MUTE, margin: 0, valign: 'top', isTextBox: true },
    );
    return;
  }
  const sum = a => a.reduce((s, x) => s + x.hh, 0),
    yrOf = x => Math.floor(x.ym / 100),
    Yc = now.getFullYear();
  const mineAll = fut.filter(x => x.mine),
    tot = sum(fut),
    hh0 = pd && pd.ser && pd.ser[pd.ser.length - 1].s ? pd.ser[pd.ser.length - 1].s.hh : 0;
  sl = page(
    `${d2} 향후 3년 입주예정 ${n(tot)}${unit}(${fut.length}개 단지)${hh0 && !offi ? ` · 현재 세대수 대비 ${((tot / hh0) * 100).toFixed(1)}%` : ''}${mineAll.length ? ` · ${d3} ${n(sum(mineAll))}${unit}` : ''}`,
    'SUPPLY · MOVE-IN',
  );
  const kg = 0.21,
    kw3 = (LW - kg * 2) / 3,
    byY = y => sum(fut.filter(x => yrOf(x) === y));
  kpi(sl, LX, 1.4, kw3, `${Yc}년 잔여 입주예정`, `${n(byY(Yc))}${unit}`, `${d2} 청약홈 공고 단지 기준`);
  kpi(
    sl,
    LX + kw3 + kg,
    1.4,
    kw3,
    `${Yc + 1}년 입주예정`,
    `${n(byY(Yc + 1))}${unit}`,
    `${Yc + 2}년 ${n(byY(Yc + 2))}${unit} · ${Yc + 3}년 ${n(byY(Yc + 3))}${unit}`,
  );
  kpi(
    sl,
    LX + (kw3 + kg) * 2,
    1.4,
    kw3,
    d3 ? `${d3} 입주예정 (36개월)` : '대상지 동',
    mineAll.length ? `${n(sum(mineAll))}${unit} (${mineAll.length}개 단지)` : '없음',
    mineAll.length
      ? mineAll
          .slice(0, 2)
          .map(x =>
            x.nm
              .replace(/\(.*?\)/g, '')
              .trim()
              .slice(0, 12),
          )
          .join(', ')
      : `${d3 || '대상 동'} 주소의 공고 단지가 없음`,
  );
  const qOf = ym => {
      const y = Math.floor(ym / 100),
        m = ym % 100;
      return y * 10 + Math.ceil(m / 3);
    },
    qs = [];
  {
    let y = now.getFullYear(),
      q = Math.ceil((now.getMonth() + 1) / 3);
    for (let i = 0; i < 12; i++) {
      qs.push(y * 10 + q);
      if (++q > 4) {
        q = 1;
        y++;
      }
    }
  }
  const qv = qs.map(q => sum(fut.filter(x => qOf(x.ym) === q))),
    ql = qs.map(q => `'${String(Math.floor(q / 10)).slice(2)} ${q % 10}Q`);
  sub(sl, `${d2} 분기별 입주예정 (${unit})`, LX, 2.75, 6.0);
  sl.addChart(
    pres.ChartType.bar,
    [{ name: '입주예정', labels: ql, values: qv }],
    Object.assign(chartBase(), {
      x: LX,
      y: 3.05,
      w: 6.0,
      h: 3.15,
      barDir: 'col',
      chartColors: [NAVY],
      showValue: true,
      dataLabelFormatCode: '#,##0',
      dataLabelFontSize: 7.5,
      barGapWidthPct: 40,
    }),
  );
  sub(sl, '입주예정 단지 (입주 빠른 순)', LX + 6.25, 2.75, 5.9);
  const dongOf = ad => (ad.replace(/\(.*?\)/g, ' ').match(/\s([가-힣0-9]+(?:동|읍|면|리|가))(?:\s|$|\d)/) || [])[1] || '';
  const tr = fut.slice(0, 10).map(x => {
    const st = x.mine ? { bold: true, fill: { color: GOLDBG } } : {};
    return [
      cell(
        x.nm
          .replace(/\(.*?\)/g, '')
          .trim()
          .slice(0, 16),
        Object.assign({ align: 'left' }, st),
      ),
      cell(dongOf(x.ad), st),
      cell(n(x.hh), st),
      cell(String(x.ym).replace(/(\d{4})(\d{2})/, '$1.$2'), st),
    ];
  });
  tbl(sl, [['단지', '동', unit, '입주예정'].map(TH)].concat(tr), LX + 6.25, 3.05, 5.9, [2.6, 1.1, 0.9, 1.3], 8.5, 0.29);
  sl.addText(
    [
      `청약홈 분양공고(최근 3년, 입주예정월이 있는 단지) 기준이며 무순위·잔여세대 재공고는 중복으로 보고 뺐습니다. 입주예정월은 공고 당시 예정이라 실제와 달라질 수 있습니다.${later ? ` 36개월 뒤 입주 예정 ${later}개 단지는 제외했습니다.` : ''}${fut.length > 10 ? ` 표에는 ${fut.length}개 중 10개만 실었습니다.` : ''}`,
      '인허가·착공 단계의 물량, 분양공고 없이 공급되는 물량, 정비사업·택지 예정물량, 공공임대는 포함하지 않아 실제 공급은 이보다 많을 수 있습니다(시장 판단 때 별도로 감안).' +
        (offi ? ' 오피스텔은 청약홈 공고 대상 단지만 잡힙니다.' : ''),
    ].map((t, i, a) => ({ text: t, options: { bullet: true, breakLine: i < a.length - 1 } })),
    { x: LX, y: 6.3, w: LW, h: 0.62, fontFace: F, fontSize: 8.5, color: MUTE, margin: 0, valign: 'top', paraSpaceAfter: 3, isTextBox: true },
  );
}

/* ===== src/40-sale.js ===== */
// 분양권·입주권 실거래, 청약홈 분양정보·경쟁률 탭
async function geocodeSale(addr, name) {
  const k = 'sale|' + addr + '|' + name;
  if (GEO[k]) return GEO[k];
  const done = v => {
    if (v) GEOC.put(k, v);
    return v;
  };
  let v = await geocodeLoose(addr);
  if (v) return done([v[0], v[1], false]);
  const adr = String(addr || ''),
    nm = String(name || '')
      .replace(/\(.*?\)/g, ' ')
      .replace(
        /(신혼희망타운|공공분양주택?|공공분양|본청약|조합원 취소분|이익공유형 분양주택|잔여세대|무순위|추가\s*모집|입주자\s*모집공고).*$/,
        '',
      )
      .trim();
  const city = (adr.match(/(?:[가-힣]+(?:특별시|광역시|특별자치시|특별자치도|도))\s+(\S+시(?:\s+\S+구)?|\S+구|\S+군)/) || [])[1] || '',
    c1 = city.split(' ')[0];
  if (nm && (v = await kwSearch(city + ' ' + nm, c1))) return done([v[0], v[1], false]);
  const dist = (adr.match(/([가-힣A-Za-z0-9·\- ]+?(?:지구|역세권|도시개발구역|도시개발사업지구|산업단지))/) || [])[1];
  if (dist && (v = await kwSearch(city + ' ' + dist.trim().split(' ').slice(-2).join(' '), c1))) return done([v[0], v[1], true]);
  const dong = (adr.replace(/\(.*?\)/g, ' ').match(/\s([가-힣0-9]+(?:동|읍|면|리|가))[\s,]/) || [])[1];
  if (dong && (v = await kwSearch(city + ' ' + dong, c1))) return done([v[0], v[1], true]);
  if (nm && (v = await kwSearch(nm, c1))) return done([v[0], v[1], true]);
  return null;
}
const centerRegion = () => regionB(S.center.lat, S.center.lon);
// 분양권·입주권 한 달치 → [읍면동, 지번, 단지명, 시군구명, 계약일, 전용㎡, 층, 만원, 분양권/입주권, 직거래(1/0)] (해제 거래 제외)
const silvRow = o => {
  const amt = dealAmt(o),
    area = dealArea(o),
    ymd = dealYmd(o);
  if (!amt || !area || !ymd) return null;
  return [o.umdNm || '', o.jibun || '', o.aptNm || o.aptName || '', o.sggNm || '', ymd, area, parseInt(o.floor, 10) || 0, amt, o.ownershipGbn || o.ownershipGbnNm || '', dealDirect(o)];
};
const silvRows = (f, ym) => rtMonth(SILV_API, f, ym, silvRow);
// 국토부 ownershipGbn은 '입'(입주권) 또는 빈 값(분양권)으로 온다. 예전에는 '입주권' 글자로만 가려서 입주권이 분양권 전매가에 섞였다
const ownLabel = v => (/입/.test(String(v || '')) ? '입주권' : '분양권');
async function silvMonth(f, ym) {
  // 한 달치를 끝까지 받은 뒤에만 반영 (중간 실패 시 중복 방지). 다 받았다는 표시는 ensureMonths가 한다.
  for (const [umd, jibun, nm, sgg, ymd, area, floor, amt, own, dir] of await cachedMonth('silv', f, ym, () => silvRows(f, ym))) {
    if (dir) continue; // 직거래는 시세 계산에서 뺀다
    const t = [ymd, area, floor, amt, intern(ownLabel(own))],
      id = matchRow(f, umd, jibun, nm);
    if (id != null) push(SILVC, id, t);
    else {
      const k = f + '|' + umd + '|' + jibun + '|' + nn(nm);
      if (!SILVG.has(k)) SILVG.set(k, { key: k, code: f, umd, jibun, name: nm, sgg, trades: [] });
      SILVG.get(k).trades.push(t);
    }
  }
}
async function ensureSilv(codes, months) {
  const err = await ensureMonths({ codes, months: months || S.months, done: SDONE, pend: SPEND, run: silvMonth });
  if (err) X.err.push('분양권 실거래: ' + (err.kind === 'net' ? '접속 실패' : err.kind + ' ' + (err.msg || '')));
}
// 청약홈(공공데이터포털 odcloud) 한 쪽 받기
async function odPage(path, cond, page, perPage) {
  const q = new URLSearchParams({ page, perPage, serviceKey: apiKey() });
  for (const k in cond) q.set(`cond[${k}]`, cond[k]);
  let r;
  try {
    r = await fetch(OD + path + '?' + q);
  } catch (e) {
    throw { kind: 'net' };
  }
  if (!r.ok) {
    let t = '';
    try {
      t = (await r.text()).slice(0, 120);
    } catch (e) {}
    throw { kind: r.status === 401 || r.status === 403 ? 'key' : 'api', msg: 'HTTP ' + r.status + ' ' + t };
  }
  return r.json();
}
const odData = j => (Array.isArray(j.data) ? j.data : []);
const odGet = async (path, cond) => odData(await odPage(path, cond, 1, 1000));
// 청약홈 분양정보: 시도 단위로 받아 둔다. 조건 검색이 거절되면 조건 없이 받아 화면에서 거른다.
const ST = { meta: '', log: '', sido: '서울', q: '', years: 2, rows: null, err: null, loading: false, init: false, diag: '', ot: '', seq: 0 };
const SALEROW = new Map();
let salePin = null;
async function odPages(path, cond, maxPages) {
  const all = [];
  for (let page = 1; page <= maxPages; page++) {
    const j = await odPage(path, cond, page, 500),
      d = odData(j);
    ST.meta =
      `page ${page}: currentCount=${j.currentCount} matchCount=${j.matchCount} totalCount=${j.totalCount}` +
      (Array.isArray(j.data) ? '' : ' / 응답 키: ' + Object.keys(j).join(','));
    all.push(...d);
    if (d.length < 500) break;
  }
  return all;
}
const saleKey = sido => (S.asset === 'offi' ? 'o|' : '') + sido;
const rowId = r => (r._o ? 'o' : '') + r.HOUSE_MANAGE_NO;
// 오피스텔·도시형·생활숙박시설 분양정보 경로 (청약홈 'Urbty Ofctl' 계열). 이름이 다르면 오류 문구에 경로가 나온다.
const OFFI_SALE = {
  detail: 'ApplyhomeInfoDetailSvc/v1/getUrbtyOfctlLttotPblancDetail',
  mdl: 'ApplyhomeInfoDetailSvc/v1/getUrbtyOfctlLttotPblancMdl',
  cmp: 'ApplyhomeInfoCmpetRtSvc/v1/getUrbtyOfctlLttotPblancCmpet',
};
function salesOf(sido) {
  const offi = S.asset === 'offi',
    k = saleKey(sido);
  if (!SALES.has(k)) {
    const from = isoDate(new Date(S.asOf.getFullYear() - 3, S.asOf.getMonth(), S.asOf.getDate()));
    const path = offi ? OFFI_SALE.detail : 'ApplyhomeInfoDetailSvc/v1/getAPTLttotPblancDetail';
    const local = rows =>
      rows.filter(r => String(r.SUBSCRPT_AREA_CODE_NM || r.HSSPLY_ADRES || '').includes(sido) && String(r.RCRIT_PBLANC_DE || '') >= from);
    // 조건 검색이 거절되거나 0건이면 조건을 줄여 다시 받고 화면에서 거른다
    SALES.set(
      k,
      (async () => {
        const tries = [
          [{ 'SUBSCRPT_AREA_CODE_NM::EQ': sido, 'RCRIT_PBLANC_DE::GTE': from }, 6],
          [{ 'RCRIT_PBLANC_DE::GTE': from }, 12],
          [{}, 20],
        ];
        let last = null,
          log = [];
        for (const [cond, pages] of tries) {
          try {
            const rows = local(await odPages(path, cond, pages));
            if (offi)
              rows.forEach(r => {
                r._o = 1;
              });
            log.push(Object.keys(cond).length + '개 조건 → ' + rows.length + '건 (' + ST.meta + ')');
            if (rows.length) {
              ST.log = log.join(' / ');
              return rows;
            }
          } catch (e) {
            if (e.kind !== 'api') throw e;
            last = e;
            log.push(Object.keys(cond).length + '개 조건 → 오류 ' + (e.msg || '') + (offi ? ' [' + path.split('/').pop() + ']' : ''));
          }
        }
        ST.log = log.join(' / ');
        SALES.delete(k);
        if (last && log.every(x => x.includes('오류'))) throw last;
        return [];
      })().catch(e => {
        SALES.delete(k);
        throw e;
      }),
    );
  }
  return SALES.get(k);
}
async function loadSaleTab() {
  const seq = ++ST.seq; // 시도·유형을 바꿔 조회가 겹치면 마지막 것만 화면에 반영한다
  if (!KEY) {
    ST.rows = null;
    ST.err = null;
    renderSaleList();
    return;
  }
  ST.loading = true;
  ST.err = null;
  renderSaleList();
  try {
    const rows = await salesOf(ST.sido);
    if (seq !== ST.seq) return;
    ST.diag = rows.length && rows[0].HOUSE_NM === undefined ? '응답 항목이 예상과 달라요: ' + Object.keys(rows[0]).slice(0, 14).join(', ') : '';
    ST.rows = rows.slice().sort((a, b) => String(b.RCRIT_PBLANC_DE || '').localeCompare(String(a.RCRIT_PBLANC_DE || '')));
    for (const r of rows) SALEROW.set(rowId(r), r);
  } catch (e) {
    if (seq !== ST.seq) return;
    ST.rows = null;
    ST.err =
      e.kind === 'net'
        ? '청약홈 서버에 접속하지 못했어요 (브라우저 보안 정책 또는 네트워크 차단).'
        : e.kind === 'key'
          ? '청약홈 API 인증이 거절됐어요 (' + (e.msg || '') + '). 활용신청 승인이 반영됐는지 확인하세요.'
          : '청약홈 조회 오류: ' + (e.msg || '');
  }
  ST.loading = false;
  renderSaleList();
}
function renderSaleTab() {
  const el = $('#list');
  el.innerHTML = `<div class="lh"><div class="ctrl" style="margin:0"><label>시도<select id="ssido">${[...new Set(['서울', '경기', '인천', ...Object.values(OSIDO)])].map(x => `<option${x === ST.sido ? ' selected' : ''}>${x}</option>`).join('')}</select></label>
  <label>기간<select id="syears">${[1, 2, 3].map(y => `<option value="${y}"${y === ST.years ? ' selected' : ''}>최근 ${y}년</option>`).join('')}</select></label>
  <label>시군구·단지명<input id="sq" type="search" placeholder="예: 용인, 처인구" value="${esc(ST.q)}" style="padding:6px 8px;font-size:13px"></label>${
    S.asset === 'offi'
      ? `<label>유형<select id="sot">${[
          ['', '전체'],
          ['오피스텔', '오피스텔'],
          ['생활숙박', '생활숙박시설'],
          ['도시형', '도시형생활주택'],
          ['임대', '민간임대'],
        ]
          .map(x => `<option value="${x[0]}"${x[0] === ST.ot ? ' selected' : ''}>${x[1]}</option>`)
          .join('')}</select></label>`
      : ''
  }</div></div><div id="slist"></div>`;
  $('#ssido').onchange = () => {
    ST.sido = $('#ssido').value;
    loadSaleTab();
  };
  $('#syears').onchange = () => {
    ST.years = +$('#syears').value;
    renderSaleList();
  };
  $('#sq').oninput = () => {
    ST.q = $('#sq').value.trim();
    renderSaleList();
  };
  if ($('#sot'))
    $('#sot').onchange = () => {
      ST.ot = $('#sot').value;
      renderSaleList();
    };
  renderSaleList();
}
const typeOf = r => String(r.HOUSE_DTL_SECD_NM || r.HOUSE_SECD_NM || ''); // 세부 구분(오피스텔·생활숙박시설…)이 있으면 그것을, 없으면 큰 구분을 쓴다
function renderSaleList() {
  const el = document.getElementById('slist');
  if (!el || S.tab !== 'sale') return;
  let h = '';
  h +=
    '<div class="lh"><button id="sre" style="float:right;padding:2px 9px;font-size:12px">다시 조회</button><b>청약홈 분양정보' +
    (S.asset === 'offi' ? ' (오피스텔·도시형·생활숙박)' : '') +
    '</b> ';
  if (!KEY) h += '</div><div class="empty">국토부 인증키를 입력하면 조회돼요.</div>';
  else if (ST.loading) h += '조회 중…</div>';
  else if (ST.err) h += `</div><div class="status err" style="margin:10px 14px">${esc(ST.err)} 이 문구를 그대로 알려 주세요.</div>`;
  else if (!ST.rows) h += '</div>';
  else {
    const toks = ST.q.split(/\s+/).filter(Boolean);
    const yfrom = isoDate(new Date(S.asOf.getFullYear() - ST.years, S.asOf.getMonth(), S.asOf.getDate()));
    const inYears = ST.rows.filter(r => String(r.RCRIT_PBLANC_DE || '') >= yfrom);
    const rows = inYears.filter(r => {
      const t = String(r.HOUSE_NM || '') + ' ' + String(r.HSSPLY_ADRES || '');
      return toks.every(x => t.includes(x)) && (S.asset !== 'offi' || !ST.ot || typeOf(r).includes(ST.ot));
    });
    h += `${ST.sido} 최근 ${ST.years}년 ${inYears.length}건${toks.length ? ' 중 ' + rows.length + '건' : ''} <small>(받은 자료: 최근 3년 ${ST.rows.length}건)</small></div>`;
    if (ST.diag) h += `<div class="status err" style="margin:10px 14px">${esc(ST.diag)} 이 문구를 그대로 알려 주세요.</div>`;
    if (!rows.length) h += '<div class="empty">조건에 맞는 공고가 없어요.</div>';
    if (!ST.rows.length && ST.log)
      h += `<div class="status err" style="margin:10px 14px">청약홈 서버가 지금 자료를 한 건도 주지 않고 있어요 (조건 없이 물어도 0건). 서버 쪽 일시 현상일 수 있으니 잠시 뒤 '다시 조회'를 눌러 보세요.<br><small>진단: ${esc(ST.log)}</small></div>`;
    h += rows
      .slice(0, 200)
      .map(r => {
        const id = rowId(r);
        return `<div class="item${xsel === 's' + id ? ' sel' : ''}" data-sid="${esc(id)}"><div class="n"><div class="nm">${esc(r.HOUSE_NM || '(이름 없음)')}</div><div class="ad">${esc(r.HSSPLY_ADRES || '')}</div><div class="inf">${r._o && typeOf(r) ? esc(typeOf(r)) + ' · ' : ''}공고 ${esc(r.RCRIT_PBLANC_DE || '-')} · ${esc(r.TOT_SUPLY_HSHLDCO == null ? '-' : r.TOT_SUPLY_HSHLDCO)}${r._o ? '실' : '세대'}${r.MVN_PREARNGE_YM ? ' · 입주 ' + esc(r.MVN_PREARNGE_YM) : ''}</div></div><div class="px"><small>경쟁률</small></div></div>`;
      })
      .join('');
    if (rows.length > 200) h += '<div class="lh">최근 200건만 표시했어요. 시군구나 단지명으로 좁혀 보세요.</div>';
  }
  el.innerHTML = h;
  const re = document.getElementById('sre');
  if (re)
    re.onclick = () => {
      SALES.delete(saleKey(ST.sido));
      loadSaleTab();
    };
}
function setTab(t) {
  S.tab = t;
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  $('.ctrl').style.display = t === 'sale' ? 'none' : '';
  if (t === 'sale') {
    if (!ST.init) {
      ST.init = true;
      const c = S.asset === 'apt' && S.list.length ? C[S.list[0].id] : null;
      if (c) {
        ST.sido = c.sido;
        ST.q = c.gu.split(' ')[0].replace(/시$|구$/, '');
      }
    }
    renderSaleTab();
    if (!ST.rows && !ST.loading) loadSaleTab();
  } else renderList();
}
// 실거래 탭: 반경 안의 분양권·입주권 거래(목록에 없는 입주 전 단지)를 지번으로 찍는다.
async function loadExtras(tok) {
  if (!KEY || !S.center) return;
  X.err = [];
  const codes = new Set(S.list.map(i => C[i.id].code)),
    gus = new Map();
  for (const i of S.list) {
    const c = C[i.id];
    gus.set(c.code, c.gu);
  }
  const reg = await centerRegion();
  if (reg && reg.code) {
    const c5 = String(reg.code).slice(0, 5);
    if (SIDO_OF[c5.slice(0, 2)]) {
      codes.add(c5);
      if (!gus.has(c5)) gus.set(c5, reg.region_2depth_name || '');
    }
  }
  if (tok !== S.token || !codes.size) return;
  await ensureSilv(codes);
  if (tok !== S.token) return;
  const cut = cutoff(),
    silv = [],
    allCodes = withLegacy(codes);
  await Promise.all(
    [...SILVG.values()]
      .filter(g => allCodes.has(g.code))
      .map(async g => {
        const tr = g.trades.filter(t => t[0] >= cut);
        if (!tr.length) return;
        const gu = gus.get(g.code) || g.sgg || '',
          sd = OSIDO[g.code.slice(0, 2)] || '';
        const p = await geocodeAddr(`${sd} ${gu} ${g.umd} ${g.jibun}`.replace(/\s+/g, ' ').trim());
        if (!p) return;
        const d = hav(S.center.lat, S.center.lon, p[0], p[1]);
        if (d > S.rad) return;
        silv.push({ key: g.key, name: g.name, addr: `${gu} ${g.umd} ${g.jibun}`, lat: p[0], lon: p[1], d, trades: tr });
      }),
  );
  if (tok !== S.token) return;
  X.silv = silv.sort((a, b) => a.d - b.d);
  renderExtraPins();
  renderList();
  if (S.sel != null) renderDetail();
  if (X.err.length && !S.liveErr) status(X.err.join(' / ') + ' — 이 문구를 그대로 알려 주세요.', true);
}
function silvBest(tr) {
  const b = dominant(tr, true);
  const latest = b.v.reduce((x, y) => (y[0] > x[0] ? y : x));
  return { py: pyeong(b.k), val: latest[3], n: tr.length };
}
function renderExtraPins() {
  clearPins(XOV);
  if (!map) return;
  const add = (lat, lon, cls, html, title, onClick, z) => addPin(XOV, { lat, lon, cls: 'pin ' + cls, html, title, z, onClick });
  if (salePin)
    add(
      salePin.lat,
      salePin.lon,
      'spin sel',
      `<small>분양 ${esc(salePin.date)}</small><b>${esc(salePin.name.length > 12 ? salePin.name.slice(0, 12) + '…' : salePin.name)}</b>`,
      salePin.name,
      () => openSale(salePin.id),
      25,
    );
  if (S.asset !== 'apt') return;
  for (const g of X.silv) {
    const b = silvBest(g.trades);
    add(
      g.lat,
      g.lon,
      'vpin' + (xsel === 'v' + g.key ? ' sel' : ''),
      `<small>분양권 ${b.py}평</small><b>${eok(b.val)}</b>`,
      g.name,
      () => openSilv(g.key),
      22,
    );
  }
}
function silvTable(tr) {
  return (
    '<table><tr><th>계약일</th><th>구분</th><th>전용</th><th>층</th><th>거래가</th></tr>' +
    tr
      .slice()
      .sort((a, b) => b[0] - a[0])
      .slice(0, 20)
      .map(
        t =>
          `<tr><td>${ds(t[0])}</td><td>${esc(t[4] || '-')}</td><td>${t[1]}㎡ (${pyeong(t[1])}평)</td><td>${t[2]}</td><td><b>${eokFull(t[3])}</b></td></tr>`,
      )
      .join('') +
    '</table>' +
    (tr.length > 20 ? `<div class="note">최근 20건만 표시 (전체 ${tr.length}건)</div>` : '')
  );
}
function rawTable(rows) {
  if (!rows.length) return '';
  const ks = Object.keys(rows[0]);
  return (
    '<div class="note">항목 이름이 예상과 달라 원자료 그대로 표시해요. 이 표를 알려 주세요.</div><div style="overflow:auto"><table><tr>' +
    ks.map(k => `<th>${esc(k)}</th>`).join('') +
    '</tr>' +
    rows
      .slice(0, 30)
      .map(r => '<tr>' + ks.map(k => `<td>${esc(r[k] == null ? '' : r[k])}</td>`).join('') + '</tr>')
      .join('') +
    '</table></div>'
  );
}
// 주택형별 공급·최고 분양가와 경쟁률 원자료 [주택형, 경쟁률]. 실패한 쪽은 { err }이고, 실패가 있으면 다음에 다시 받는다
function saleData(id, offi) {
  if (!SALEX.has(id)) {
    const cond = { 'HOUSE_MANAGE_NO::EQ': String(id).replace(/^o/, '') },
      get = path => odGet(path, cond).catch(e => ({ err: e }));
    SALEX.set(
      id,
      Promise.all([
        get(offi ? OFFI_SALE.mdl : 'ApplyhomeInfoDetailSvc/v1/getAPTLttotPblancMdl'),
        get(offi ? OFFI_SALE.cmp : 'ApplyhomeInfoCmpetRtSvc/v1/getAPTLttotPblancCmpet'),
      ]).then(r => {
        if (r.some(x => x.err)) SALEX.delete(id);
        return r;
      }),
    );
  }
  return SALEX.get(id);
}
async function saleExtra(id, offi) {
  if (!KEY) return '<div class="note">국토부 인증키를 입력하면 청약 경쟁률이 표시돼요.</div>';
  const [mdl, cmp] = await saleData(id, offi);
  const num = v =>
    v == null || v === '' ? '-' : isNaN(+String(v).replace(/,/g, '')) ? esc(v) : Number(String(v).replace(/,/g, '')).toLocaleString('ko-KR');
  const er = e =>
    `<div class="note">조회 실패 (${esc(e.kind || '')} ${esc(e.msg || '')}). 활용신청 승인 반영 전이거나 브라우저 접속이 막혔을 수 있어요.</div>`;
  let h = '<div class="sec">주택형별 공급 (청약홈)</div>';
  if (mdl.err) h += er(mdl.err);
  else if (!mdl.length) h += '<div class="note">자료 없음</div>';
  else if (mdl[0].HOUSE_TY === undefined && mdl[0].EXCLUSE_AR !== undefined) {
    // 오피스텔·도시형 자료: 전용면적(EXCLUSE_AR) 기준 주택형
    const L = { EXCLUSE_AR: '전용㎡', TP: '타입', GP: '공급규모', SUPLY_HSHLDCO: '공급(실)', SPSPLY_HSHLDCO: '특별' },
      ak = Object.keys(mdl[0]).filter(k => /AMOUNT/.test(k) && !/SUBSCRPT|REQST/.test(k));
    const cols = Object.keys(L)
        .filter(k => mdl[0][k] !== undefined)
        .concat(ak),
      lab = k => L[k] || '분양가(만원) [' + k + ']';
    h +=
      '<table><tr>' +
      cols.map(k => `<th>${esc(lab(k))}</th>`).join('') +
      '</tr>' +
      mdl
        .slice()
        .sort((a, b) => parseFloat(a.EXCLUSE_AR) - parseFloat(b.EXCLUSE_AR))
        .map(
          m =>
            '<tr>' +
            cols
              .map(
                k =>
                  `<td>${k === 'EXCLUSE_AR' ? esc(Math.round(parseFloat(m[k]) * 100) / 100) : k.includes('AMOUNT') ? '<b>' + num(m[k]) + '</b>' : esc(m[k] == null || m[k] === '' ? '-' : m[k])}</td>`,
              )
              .join('') +
            '</tr>',
        )
        .join('') +
      '</table><div class="note">오피스텔은 전용면적 기준 주택형이에요. 분양가는 주택형별 최고가 기준(층별 가격은 모집공고문)이에요.</div>';
  } else if (mdl[0].HOUSE_TY === undefined) h += rawTable(mdl);
  else
    h +=
      '<table><tr><th>주택형</th><th>공급면적㎡</th><th>일반</th><th>특별</th><th>최고 분양가(만원)</th></tr>' +
      mdl
        .map(
          m =>
            `<tr><td>${esc(m.HOUSE_TY)}</td><td>${esc(m.SUPLY_AR == null ? '-' : m.SUPLY_AR)}</td><td>${num(m.SUPLY_HSHLDCO)}</td><td>${num(m.SPSPLY_HSHLDCO)}</td><td><b>${num(m.LTTOT_TOP_AMOUNT)}</b></td></tr>`,
        )
        .join('') +
      '</table><div class="note">분양가는 주택형별 최고가 기준이에요. 층별 가격은 모집공고문에 있어요.</div>';
  h += '<div class="sec">청약 경쟁률 (청약홈' + (offi ? '' : ', 일반공급') + ')</div>';
  if (cmp.err) h += er(cmp.err);
  else if (!cmp.length) h += '<div class="note">아직 경쟁률 자료가 없어요 (청약 전이거나 미집계).</div>';
  else if (cmp[0].HOUSE_TY === undefined || cmp[0].CMPET_RATE === undefined) h += rawTable(cmp);
  else {
    const hasRank = cmp.some(c => c.SUBSCRPT_RANK_CODE !== undefined),
      hasRes = cmp.some(c => c.RESIDE_SENM !== undefined || c.RESIDE_SECD !== undefined); // 오피스텔 자료에는 순위·거주 구분이 없다
    h +=
      '<table><tr><th>주택형</th>' +
      (hasRank ? '<th>순위</th>' : '') +
      (hasRes ? '<th>거주</th>' : '') +
      '<th>공급</th><th>접수</th><th>경쟁률</th></tr>' +
      cmp
        .slice()
        .sort((a, b) => String(a.HOUSE_TY).localeCompare(String(b.HOUSE_TY)) || a.SUBSCRPT_RANK_CODE - b.SUBSCRPT_RANK_CODE)
        .map(
          c =>
            `<tr><td>${esc(c.HOUSE_TY)}</td>${hasRank ? `<td>${esc(c.SUBSCRPT_RANK_CODE)}순위</td>` : ''}${hasRes ? `<td>${esc(c.RESIDE_SENM || c.RESIDE_SECD || '')}</td>` : ''}<td>${num(c.SUPLY_HSHLDCO)}</td><td>${num(c.REQ_CNT)}</td><td><b>${esc(c.CMPET_RATE == null ? '-' : c.CMPET_RATE)}</b></td></tr>`,
        )
        .join('') +
      '</table>';
  }
  return h;
}
async function openSale(id) {
  const r = SALEROW.get(id);
  if (!r) return;
  xsel = 's' + id;
  S.sel = null;
  salePin = null;
  renderPins();
  renderExtraPins();
  renderSaleList();
  const name = r.HOUSE_NM || '',
    addr = r.HSSPLY_ADRES || '',
    el = $('#detail');
  el.hidden = false;
  el.scrollIntoView({ block: 'nearest' });
  const row = (k, v) => (v || v === 0 ? `<tr><td>${k}</td><td>${esc(v)}</td></tr>` : '');
  let h = `<button class="x" id="dx">닫기</button><h2>${esc(name)}</h2><div class="ad">${esc(addr)}</div>`;
  if (r.PBLANC_URL) h += `<a class="dl" href="${esc(r.PBLANC_URL)}" target="_blank" rel="noopener">청약홈 모집공고 보기</a>`;
  h +=
    '<table class="kvt">' +
    row('모집공고일', r.RCRIT_PBLANC_DE) +
    row('공급세대', r.TOT_SUPLY_HSHLDCO) +
    row('청약접수', (r.RCEPT_BGNDE || '') + (r.RCEPT_ENDDE ? ' ~ ' + r.RCEPT_ENDDE : '')) +
    row('당첨자 발표', r.PRZWNER_PRESNATN_DE) +
    row('계약', (r.CNTRCT_CNCLS_BGNDE || '') + (r.CNTRCT_CNCLS_ENDDE ? ' ~ ' + r.CNTRCT_CNCLS_ENDDE : '')) +
    row('입주예정', r.MVN_PREARNGE_YM) +
    row('시공사', r.CNSTRCT_ENTRPS_NM) +
    row('사업주체', r.BSNS_MBY_NM) +
    row('주택구분', r.HOUSE_DTL_SECD_NM || r.HOUSE_SECD_NM) +
    '</table>';
  h += '<div id="sx"><div class="note">주택형·경쟁률 불러오는 중…</div></div><div id="sv"></div>';
  h +=
    '<div class="reqbox"><button id="rq" class="pri">모집공고 요약 요청하기</button><div id="rqo" class="note">층별 분양가·발코니 확장비 등을 정리한 PPT와 엑셀 2종을 Claude에게 요청할 때 눌러 주세요.</div></div>';
  el.innerHTML = h;
  $('#dx').onclick = () => {
    xsel = null;
    salePin = null;
    el.hidden = true;
    renderExtraPins();
    renderSaleList();
  };
  $('#rq').onclick = () => {
    const txt = `${name} 공고문 분석해줘\n- 주택관리번호: ${id}`;
    const done = ok => {
      $('#rqo').innerHTML =
        (ok ? '<b>요청 문구를 복사했어요.</b> ' : '<b>아래 문구를 복사하세요.</b> ') +
        'Claude 대화창에 붙여넣고, 청약홈에서 받은 공고문 PDF를 함께 첨부해 보내면 PPT·분양가 엑셀·청약경쟁률 엑셀 3종이 나와요.' +
        ` <a href="https://claude.ai" target="_blank" rel="noopener">Claude 열기</a><textarea readonly style="width:100%;height:110px;margin-top:6px;font:12px/1.4 inherit">${esc(txt)}</textarea>`;
    };
    try {
      navigator.clipboard.writeText(txt).then(
        () => done(true),
        () => done(false),
      );
    } catch (e) {
      done(false);
    }
  };
  saleExtra(id, !!r._o).then(ex => {
    const sx = document.getElementById('sx');
    if (sx && xsel === 's' + id) sx.innerHTML = ex;
  });
  // 위치를 찾아 지도 이동, 그 시군구의 분양권·입주권 거래 중 이름이 맞는 것을 붙인다
  const g = await geocodeSale(addr, name);
  if (xsel !== 's' + id) return;
  const sv = document.getElementById('sv');
  if (!g) {
    if (sv) sv.innerHTML = '<div class="note">주소로 위치를 찾지 못해 지도에는 표시하지 못했어요.</div>';
    return;
  }
  salePin = { id, name, lat: g[0], lon: g[1], date: String(r.RCRIT_PBLANC_DE || '').slice(2, 7) };
  renderExtraPins();
  map.setLevel(5);
  map.panTo(new kakao.maps.LatLng(g[0], g[1]));
  if (r._o) {
    if (sv) sv.innerHTML = '<div class="note">오피스텔은 분양권 전매 실거래 공개 자료가 없어요. 분양가는 청약홈 주택형별 최고가 기준이에요.</div>';
    return;
  }
  const b = await regionB(g[0], g[1]);
  if (!b || !b.code || xsel !== 's' + id) return;
  const c5 = String(b.code).slice(0, 5);
  X.err = [];
  await ensureSilv(new Set([c5]));
  if (xsel !== 's' + id) return;
  const key = nn(name),
    cutd = cutoff(),
    tr = [];
  for (const gp of SILVG.values()) {
    if (gp.code !== c5 && !(LEGACY[c5] || []).includes(gp.code)) continue;
    const k2 = nn(gp.name);
    if (k2 && key && (k2.includes(key) || key.includes(k2))) tr.push(...gp.trades.filter(t => t[0] >= cutd));
  }
  if (sv)
    sv.innerHTML =
      `<div class="sec">분양권·입주권 실거래 (최근 ${S.months}개월, ${tr.length}건)</div>` +
      (tr.length
        ? silvTable(tr)
        : `<div class="note">${X.err.length ? esc(X.err.join(' / ')) : '단지명이 일치하는 분양권·입주권 거래가 없어요. 신고 단지명이 다르면 실거래 탭의 보라색 핀에서 찾을 수 있어요.'}</div>`);
}
function openSilv(key) {
  const g = X.silv.find(s => s.key === key);
  if (!g) return;
  xsel = 'v' + key;
  S.sel = null;
  renderPins();
  renderExtraPins();
  const el = $('#detail');
  el.hidden = false;
  el.scrollIntoView({ block: 'nearest' });
  const am = g.trades.map(t => t[3]);
  el.innerHTML =
    `<button class="x" id="dx">닫기</button><h2>${esc(g.name)}</h2><div class="ad">${esc(g.addr)} · 분양권·입주권 거래 단지</div>` +
    `<div class="kv"><div><small>거래 ${g.trades.length}건 중위</small><b>${eokFull(med(am))}</b></div><div><small>최고</small><b>${eokFull(Math.max(...am))}</b></div><div><small>최저</small><b>${eokFull(Math.min(...am))}</b></div></div>` +
    `<div class="sec">분양권·입주권 실거래 (최근 ${S.months}개월)</div>` +
    silvTable(g.trades) +
    '<div class="note">아직 단지 목록에 없는(입주 전) 단지예요. 위치는 신고 지번을 좌표로 바꾼 값이라 실제와 조금 다를 수 있어요.</div>';
  $('#dx').onclick = () => {
    xsel = null;
    el.hidden = true;
    renderExtraPins();
  };
}

/* ===== src/45-sitemap.js ===== */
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

/* ===== src/46-areamap.js ===== */
// 단지 분포 지도(기초·상세자료 3쪽): 입지현황 지도와 같은 색·글씨로 넓은 범위를 그린다.
// 지도 자료(Overpass)를 못 받으면 예전 방식(mapImage, 지도 타일)으로 대신한다.
const AM_W = 1200,
  AM_H = 805; // 3쪽 그림 칸 8.05 x 5.4in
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
function amDraw(D, view, center, marks, sido) {
  const { W, H, mpp } = view,
    K = 2,
    kx = (111320 * Math.cos((view.lat * Math.PI) / 180)) / mpp,
    ky = 110950 / mpp,
    px = p => [W / 2 + (p.lon - view.lon) * kx, H / 2 - (p.lat - view.lat) * ky],
    [SX, SY] = px(center),
    T = e => e.tags || {};
  const { g, rings, path, fill, strokeAll, done } = smBoard(W, H, K, px);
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
    path(rings(e)[0]);
    g.lineWidth = w * k;
    g.strokeStyle = w > 5 ? '#DDDEE1' : '#FFFFFF';
    g.stroke();
  }
  for (const e of solid) if (T(e).building) fill(e, '#EBECED');
  // 대상지에서 500m·1km
  const kit = smKit(g, W, H, SM_FONT),
    { used, label, font, pill } = kit;
  const dists = [500, 1000];
  for (const m of dists) {
    g.beginPath();
    g.arc(SX, SY, m / mpp, 0, 6.2832);
    g.setLineDash([1, 5]);
    g.lineWidth = 1.6;
    g.strokeStyle = 'rgba(42,47,56,.6)';
    g.stroke();
    g.setLineDash([]);
  }
  const lines = smRails(solid, px, sido, mpp);
  lines.filter(l => !l.l).forEach(l => strokeAll(l.w, 2, '#B4B9C1'));
  lines.filter(l => l.l).forEach(l => strokeAll(l.w, 7.5, '#FFFFFF'));
  lines.filter(l => l.l).forEach(l => strokeAll(l.w, 4.2, l.l[1]));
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
    rings(e)[0].filter(inBox).forEach(p => (rl[n] = rl[n] || []).push(p));
  }
  Object.entries(rl)
    .sort((a, b) => smSpan(b[1]) - smSpan(a[1]))
    .slice(0, 6)
    .forEach(([n, a]) => {
      const want = W * 0.3,
        c2 = a.slice().sort((p, q) => Math.abs(Math.hypot(p[0] - W / 2, p[1] - H / 2) - want) - Math.abs(Math.hypot(q[0] - W / 2, q[1] - H / 2) - want));
      c2.slice(0, 25).some(p => label(n, p, 14, '#7C848F', false, [[0, 14], [0, -14], [34, 0], [-34, 0]]));
    });
  for (const m of dists) {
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
  return done();
}
// 3쪽 지도를 만든다. 돌려주는 값: { data, tiles }
async function reportMaps(center, pts, pts2, sido) {
  const all = [center].concat(pts, pts2),
    la = all.map(p => p.lat),
    lo = all.map(p => p.lon),
    lat = (Math.max(...la) + Math.min(...la)) / 2,
    lon = (Math.max(...lo) + Math.min(...lo)) / 2,
    cos = 111320 * Math.cos((lat * Math.PI) / 180),
    mpp = Math.max(2, ((Math.max(...lo) - Math.min(...lo)) * cos) / (AM_W - 160), ((Math.max(...la) - Math.min(...la)) * 110950) / (AM_H - 170)),
    main = { W: AM_W, H: AM_H, mpp, lat, lon },
    box = v => [v.lat - ((v.H / 2) * v.mpp) / 110950, v.lon - ((v.W / 2) * v.mpp) / cos, v.lat + ((v.H / 2) * v.mpp) / 110950, v.lon + ((v.W / 2) * v.mpp) / cos],
    a = box(main);
  try {
    const D = await amFetch(a, mpp),
      marks = pts.map((p, i) => ({ lat: p.lat, lon: p.lon, t: String(i + 1) })).concat(pts2.map((p, i) => ({ lat: p.lat, lon: p.lon, t: String.fromCharCode(65 + i), sale: true })));
    return { data: amDraw(D, main, center, marks, sido), tiles: true };
  } catch (e) {
    return mapImage(center, pts, 1640, 1100, pts2);
  }
}

/* ===== src/50-report-kit.js ===== */
// 시장조사 PPT 공통: 위치도 이미지, 글꼴·색·표·KPI(reportKit), 표지, 상세자료 공통 쪽
/* ---------- 시장조사 기초자료 PPT (브라우저에서 바로 생성) ---------- */
// 범위: 대상지 반경(화면에서 고른 반경에서 시작, 준공 5년 이내 단지가 3개 미만이면 최대 3km까지 자동 확대). 준공 5년 이내 → 10년 이내 → 전체.
// 분양: 청약홈 공고 중 최근 2년·반경 3km 이내(없으면 같은 시·군 가까운 순 3건)를 단지 요약과 함께 위치도·분양 슬라이드에 넣는다.
// 실거래: 단지별 최근 1년, 1년 내 거래가 없으면 최근 2년. 단지별 면적타입 요약(최고·최저·중위·평균)과 최근 5건.
const loadPptLib = () => loadLib('https://cdn.jsdelivr.net/npm/pptxgenjs@4.0.1/dist/pptxgen.bundle.js', 'PptxGenJS', 'PPT 라이브러리를 불러오지 못했어요.');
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
      const cols = Math.floor((ox + W) / 256) - Math.floor(ox / 256) + 1,
        lines = Math.floor((oy + H) / 256) - Math.floor(oy / 256) + 1;
      if (cols * lines > 60) return null; // 너무 많으면 받기 전에 그만둔다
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
    sl.addText(today, { x: LX + LW - 5, y: 0.2, w: 5, h: 0.24, fontFace: F, fontSize: 9, color: MUTE, align: 'right', margin: 0, isTextBox: true });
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
    sl.addText(`출처: ${src}, 지도 © OpenStreetMap · 기준일 ${today} · 해제·직거래 제외 · 참고용`, {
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
      const v = await fetchOne(x);
      BLDC.put(keyOf(x), v, v && v.temp);
    } catch (e) {
      bldFail(e);
    }
    reportStep(`${label} ${++dn}/${list.length}`);
  });
}
// 주변 분양(청약홈): cut2(최근 2년) 이후 공고 중 같은 시·군 → 반경 R(최소 3km) 안 가까운 순 9건, 없으면 가까운 순 3건(far)
// cutOld(아파트만): 최근 2년·반경 R 안에 민간 분양이 하나도 없으면 이 날짜 이후 공고까지 넓혀 반경 R 안 민간 분양을 더한다 (yr=3)
async function nearbySales(sido, city, cut2, radUsed, cutOld) {
  const R = Math.max(radUsed, 3000),
    o = { sales: [], note: '', far: false, noGeo: [], R, RTxt: R / 1000 + 'km', yr: 2 };
  try {
    const iso = c => String(c).replace(/(\d{4})(\d{2})(\d{2})/, '$1-$2-$3'),
      from = iso(cut2),
      cityRows = (await salesOf(sido)).filter(r0 => String(r0.HSSPLY_ADRES || '').includes(city)),
      rows = cityRows.filter(r0 => String(r0.RCRIT_PBLANC_DE || '') >= from),
      geo = [],
      locate = (list, out, miss) =>
        pool(list, 4, async r0 => {
          const p = await geocodeSale(r0.HSSPLY_ADRES, r0.HOUSE_NM);
          if (p) out.push({ r0, lat: p[0], lon: p[1], approx: p[2], d: hav(S.center.lat, S.center.lon, p[0], p[1]) });
          else miss.push(r0);
        });
    await locate(rows, geo, o.noGeo);
    geo.sort((a, b) => a.d - b.d);
    o.sales = geo.filter(x => x.d <= R);
    if (cutOld && !o.sales.some(x => !isPublicSale(x.r0))) {
      const old = [];
      await locate(
        cityRows.filter(r0 => String(r0.RCRIT_PBLANC_DE || '') >= iso(cutOld) && String(r0.RCRIT_PBLANC_DE || '') < from && !isPublicSale(r0)),
        old,
        [],
      );
      const add = old.filter(x => x.d <= R);
      if (add.length) {
        o.sales = o.sales.concat(add).sort((a, b) => a.d - b.d);
        o.yr = 3;
      }
    }
    if (!o.sales.length && geo.length) {
      o.sales = geo.slice(0, 3);
      o.far = true;
    }
    if (!rows.length && !o.sales.length)
      o.note =
        ST.log && !SALES.has(saleKey(sido)) ? '청약홈 서버 무응답으로 분양 사례 미반영' : '최근 2년 내 청약홈 공고 없음';
    else if (!geo.length && !o.sales.length) o.note = '분양 단지 위치 확인 불가';
  } catch (e) {
    o.note = '청약홈 분양정보 조회 실패';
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
// PPT 만들기 공통: 버튼 잠금/풀기, 시작 때의 대상지 기억, 대상지 행정구역
let REP = null; // 만드는 중인 보고서의 조건 { center, asset, rad }
function reportBtns(on) {
  REP = on ? null : { center: S.center, asset: S.asset, rad: S.rad };
  if (REP) {
    staleReset();
    bldReset();
  }
  for (const id of ['rpt', 'rpt2']) {
    const b = document.getElementById(id);
    if (b) b.disabled = !on;
  }
}
// 진행 표시. 만드는 도중 위치·유형·반경을 바꾸면 두 대상지 자료가 한 파일에 섞이므로 여기서 멈춘다
function reportStep(msg) {
  if (REP && (REP.center !== S.center || REP.asset !== S.asset || REP.rad !== S.rad)) {
    sticky('위치·유형·반경이 바뀌어 PPT 만들기를 멈췄어요. 다시 눌러 주세요.');
    throw new Error('만드는 도중 위치·유형·반경이 바뀌었어요.');
  }
  status(msg);
}
// 아파트 분양의 대표 주택형: 84㎡(없으면 공급세대가 가장 많은 것) { type: '084.9543A', k: 84, amt: 최고 분양가(만원), su: 공급면적㎡ } + 경쟁률 원자료 cmp
async function aptSaleMain(r0) {
  const [mdl, cmp] = await saleData(String(r0.HOUSE_MANAGE_NO)),
    o = { type: '', k: NaN, amt: 0, su: 0, cmp };
  if (Array.isArray(mdl) && mdl.length && mdl[0].LTTOT_TOP_AMOUNT !== undefined) {
    const kOf = z => Math.floor(parseFloat(z.HOUSE_TY) + 1e-6),
      byS = (a, b) => (+b.SUPLY_HSHLDCO || 0) - (+a.SUPLY_HSHLDCO || 0),
      m0 = mdl.filter(z => kOf(z) === 84).sort(byS)[0] || mdl.slice().sort(byS)[0];
    o.type = String(m0.HOUSE_TY || '');
    o.k = kOf(m0);
    o.amt = +String(m0.LTTOT_TOP_AMOUNT).replace(/,/g, '') || 0;
    o.su = parseFloat(m0.SUPLY_AR) || 0;
  }
  return o;
}
// ---- 분양가 밴드: 비교 분양단지 고르기와 청약 미달 보정 (2026-12-24) ----
const BAND_ADJ = 0.985, // 기준안 보수 보정
  BAND_STEP = 1.05, // 상단·하단 폭
  BAND_AVG = 0.965, // 최고 분양가 → 평균 분양가 환산율(임시). 공고문 층별 분양가로 계산한 2개 단지(-4.2%, -3.0%)의 중간값. 사례가 쌓이면 고친다
  BAND_SHORT = 0.1, // 청약 미달률이 이 이상이면 '미달 단지' (표시용)
  LOC_R = 1000, // 이 거리 안의 분양단지는 같은 생활권으로 보고 입지 할인을 하지 않는다
  LOC_PASS = 0.5, // 시세 차이 중 분양가에 반영하는 비율 (공사비는 입지와 무관하므로 절반만)
  LOC_MIN = 0.85; // 할인 하한 (최대 15%)
// 두 곳의 준신축 시세(전용㎡당)로 입지 보정 계수. 대상지가 더 비싸면 할증하지 않고 1
const locFactor = (here, there) => (here && there ? Math.max(LOC_MIN, 1 - Math.max(0, 1 - here / there) * LOC_PASS) : 1);
// 시차 보정 (2026-12-25): 비교 분양단지 공고 뒤로 그 시군구 시세가 움직인 비율. 공고 직전 3개월과 대상 시점 직전 3개월에 모두 거래된
// 같은 단지·같은 전용면적(50~90㎡)의 전용㎡당 중위가 비율을 구해 그 중위값을 쓴다. 짝이 10개 미만이면 null (보정 안 함).
// 수도권 35개 분양단지 과거 시험: 84㎡ 평균 오차 -13.3% → -7.9%, 새 단지 26곳만 봐도 -14.1% → -9.8%
const TIME_MIN = 10,
  TIME_MONTHS = { 2: 28, 3: 40 }; // 2년·3년 전 공고의 직전 3개월까지 필요한 실거래 개월 수
const monthsBefore = (d, m) => ymdOf(new Date(d.getFullYear(), d.getMonth() - m, d.getDate()));
function timeFactor(groups, from) {
  const a0 = monthsBefore(from, 3),
    a1 = ymdOf(from),
    b0 = monthsBefore(S.asOf, 3),
    rs = [];
  for (const trades of groups) {
    const by = new Map();
    for (const t of trades) {
      if (t[1] < 50 || t[1] > 90) continue;
      const w = [t[0] >= a0 && t[0] < a1, t[0] >= b0];
      if (!w[0] && !w[1]) continue;
      const k = Math.floor(t[1]);
      if (!by.has(k)) by.set(k, [[], []]);
      w.forEach((on, i) => on && by.get(k)[i].push(t[3] / t[1]));
    }
    for (const [a, b] of by.values()) if (a.length && b.length) rs.push(med(b) / med(a));
  }
  return rs.length >= TIME_MIN ? med(rs) : null;
}
// 공공분양(분양가상한제 가격)은 민간 분양가 비교에서 뺀다
const isPublicSale = r0 =>
  /국민/.test(r0.HOUSE_DTL_SECD_NM || '') ||
  /한국토지주택공사|도시공사|도시개발공사/.test(r0.BSNS_MBY_NM || '') ||
  /공공분양|신혼희망타운/.test(r0.HOUSE_NM || '');
// 한 공고에서 전용 k㎡(84·59) 대표 타입의 최고 분양가·공급면적과 k㎡ 전체 청약 미달률. 해당 타입이 없으면 null
// 미달률 = 타입별 (공급 − 1·2순위 접수 합계)의 합 ÷ 공급 합계. 경쟁률 자료가 없으면 short = null
async function saleBandOf(r0, k) {
  const [mdl, cmp] = await saleData(String(r0.HOUSE_MANAGE_NO)),
    num = v => +String(v == null ? '' : v).replace(/,/g, '') || 0,
    is = z => Math.floor(parseFloat(z.HOUSE_TY) + 1e-6) === k;
  if (!Array.isArray(mdl)) return null;
  const m = mdl.filter(is).sort((a, b) => num(b.SUPLY_HSHLDCO) - num(a.SUPLY_HSHLDCO))[0];
  if (!m || !num(m.LTTOT_TOP_AMOUNT) || !(parseFloat(m.SUPLY_AR) > 0)) return null;
  const by = new Map();
  if (Array.isArray(cmp))
    for (const z of cmp) {
      if (z.REQ_CNT === undefined || !is(z)) continue;
      const o = by.get(z.HOUSE_TY) || { sup: 0, req: 0 };
      o.sup = Math.max(o.sup, num(z.SUPLY_HSHLDCO));
      o.req += num(z.REQ_CNT);
      by.set(z.HOUSE_TY, o);
    }
  const v = [...by.values()],
    sup = v.reduce((a, o) => a + o.sup, 0),
    lack = v.reduce((a, o) => a + Math.max(0, o.sup - o.req), 0);
  return { amt: num(m.LTTOT_TOP_AMOUNT), su: parseFloat(m.SUPLY_AR), sup, lack, short: sup > 0 ? lack / sup : null };
}
// 전매가 반영 (2026-12-25, v26): 청약 미달만으로는 낮추지 않는다(완판 여부를 하나하나 확인할 수 없어 분양가를 그대로 기준으로 본다).
// 전매가는 여러 층이 섞인 중위가라 평균 분양가와 견준다. 같은 타입 전매가 3건 이상이고 확장비를 뺀 중위가가
// 시차 보정한 평균 분양가(최고가 × BAND_AVG)보다 낮으면 전매가를 쓴다. 전매가가 높아도 올리지는 않는다.
const BAND_RESALE_N = 3;
const resaleNet = (prices, ext) => (prices.length < BAND_RESALE_N ? null : med(prices) - ext);
const isShortSale = z => z.short != null && z.short >= BAND_SHORT; // 청약 미달 단지
const saleTimed = z => z.amt * (z.tm || 1); // 시차 보정한 최고 분양가
const isResaleCut = z => z.resale != null && z.resale / BAND_AVG < saleTimed(z);
const saleBase = z => (isResaleCut(z) ? z.resale / BAND_AVG : saleTimed(z));
// 비교 분양단지들 → 기준안 평당가(최고 분양가 기준)
const bandMid = list => (list.length ? med(list.map(z => (saleBase(z) / (z.su / PY)) * BAND_ADJ * (z.loc || 1))) : null);
// 1km 안에 분양단지가 없으면 주변 신축 시세를 절반 섞는다(v26). NEW_PREM: 시험 단지들의 최고 분양가 ÷ 주변 신축 중위 평당가(확장비 차감)의 중위값.
// 과거 단지 시험(수도권 73개 공고, 공고 이전 자료만): 84㎡ 58곳 빗나간 폭 11.8% → 10.0%, 59㎡ 36곳 12.9% → 10.9% (v25 대비)
// v27 (2026-12-27): 84㎡만 신축 시세를 단지별 한 표(단지별 중위가의 중위값)로 계산하고, 신축 단지 주변이 대상지보다 비싸면 그만큼 낮춘다(지역 보정).
// 같은 73개 공고 시험: 84㎡ 10.0% → 9.3%(1km 밖 26곳 11.7% → 10.2%). 59㎡는 10.8% → 11.0%로 나아지지 않아 v26 방식 그대로 둔다.
const NEW_PREM = { 84: 1.318, 59: 1.222 };
const NEW_FIX = { 84: true, 59: false };
// 지역 시세: 준공 16~31년 단지(전용 50~85㎡, 최근 1년 5건 이상)의 단지별 전용㎡당 중위가의 중위값. 3곳 미만이면 null
// list: [{ year, trades }], 새 아파트끼리는 상품 차이가 섞여서 연식이 비슷한 기존 단지로 견준다
function oldLevel(list, Y, from) {
  const v = [];
  for (const { year, trades } of list) {
    if (!year || Y - year < 16 || Y - year > 31) continue;
    const t = trades.filter(t => t[0] >= from && t[1] > 50 && t[1] <= 85.5);
    if (t.length >= 5) v.push(med(t.map(x => x[3] / x[1])));
  }
  return v.length >= 3 ? med(v) : null;
}
// 대상지가 더 비싸면 올리지 않고 1, 자료가 모자라면 1
const areaFactor = (here, there) => (here && there ? Math.min(1, here / there) : 1);
// list: [{ v: [공급평당가…], f: 지역 보정 계수 }] → 단지마다 한 표
const newRefByComplex = list => med(list.map(c => med(c.v) * c.f));
const blendNew = (mid, refAdj, k) => Math.sqrt(mid * refAdj * NEW_PREM[k]);
async function reportRegion(label) {
  reportStep(label + ' 준비 중… 대상지 확인');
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
  for (const z of c1) ty.set(z.HOUSE_TY, +String(z.SUPLY_HSHLDCO == null ? '' : z.SUPLY_HSHLDCO).replace(/,/g, '') || 0);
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
      ? `원형 번호: ${noun}(${listRef}와 동일), 주황 사각형 알파벳: 분양 단지. 점선은 대상지 반경 500m·1km, 번호가 겹치면 옆으로 옮겨 선으로 표시`
      : `배경지도 미수신으로 위치 관계만 표시. 원형 번호: ${noun}, 주황 사각형 알파벳: 분양 단지`,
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
  else sl.addText('월별 추이를 그릴 만큼 거래 없음', { x: LX, y: 1.8, w: 6, h: 0.3, fontFace: F, fontSize: 10, color: MUTE, margin: 0, isTextBox: true });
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
  else sl.addText('추이를 그릴 만큼 거래 없음', { x: 7.9, y: 2.15, w: 4.8, h: 0.3, fontFace: F, fontSize: 10, color: MUTE, margin: 0, isTextBox: true });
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
// 상세자료에만 들어가는 쪽: 입지현황 지도(45-sitemap.js)·입지환경·인구·연령·입주예정. 아파트·오피스텔 PPT가 같이 쓴다.
// K: reportKit 결과 + { reg(법정동 코드 정보), d2(시군구), d3(읍면동), sido }
async function addDetailSlides(K) {
  const { pres, page, kpi, tbl, cell, TH, chartBase, F, LX, LW, NAVY, sub, MUTE, GOLD, GOLDBG, n, reg, d3 } = K;
  let sl;
  // 입지환경 (카카오 지도 검색)
  reportStep('기초자료 준비 중… 입지환경 조회');
  {
    const env = await locEnv(S.center),
      er = envRows(env);
    await addSiteMapSlide(K, env);
    sl = page(er.head, 'LOCATION ENVIRONMENT');
    const mk = rows =>
      [['구분', '시설', '이름', '거리', '도보'].map(TH)].concat(
        rows.map(r => r.map((t, i) => cell(t, i === 0 ? { bold: true, color: NAVY } : i === 2 ? { align: 'left' } : {}))),
      );
    tbl(sl, mk(er.L), LX, 1.45, 6.0, [0.75, 1.55, 2.25, 0.8, 0.65], 9, 0.34);
    tbl(sl, mk(er.R), LX + 6.25, 1.45, 5.9, [0.75, 1.5, 2.2, 0.8, 0.65], 9, 0.34);
    sl.addText(
      [
        '거리는 대상지 기준 직선거리, 도보 시간은 80m/분 환산 추정(실제 경로·고저차와 상이)',
        '카카오맵 장소 검색 결과 기준, 개수는 최대 45곳까지 집계. 학교 배정(학구도)은 별도 확인 필요',
        '버스·광역교통(GTX 등)과 개발계획은 미포함',
      ].map((t, i, a) => ({ text: t, options: { bullet: true, breakLine: i < a.length - 1 } })),
      { x: LX + 6.25, y: 4.7, w: 5.9, h: 1.6, fontFace: F, fontSize: 9, color: MUTE, margin: 0, valign: 'top', paraSpaceAfter: 4, isTextBox: true },
    );
  }
  // 인구·세대 (행정안전부 주민등록)
  let popRes = null;
  reportStep('기초자료 준비 중… 인구·세대 조회');
  {
    let pd = null,
      perr = '';
    try {
      pd = await popData(reg);
      popRes = pd;
    } catch (e) {
      perr = e.message || '조회 실패';
    }
    const lab = ym => `'${String(ym).slice(2, 4)}.${String(ym).slice(4)}`,
      pct = (a, b) => (b ? (a / b - 1) * 100 : null),
      pt = v => (v == null ? '-' : (v >= 0 ? '+' : '') + v.toFixed(1) + '%');
    if (!pd || pd.ser.length < 2 || !pd.ser[pd.ser.length - 1].s) {
      sl = page('인구·세대 자료 조회 실패', 'DEMAND · POPULATION');
      sl.addText(perr || '조회 결과 없음', {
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
          `행정안전부 주민등록 인구 및 세대현황(법정동 기준, 매년 ${String(pd.ym0).slice(4).replace(/^0/, '')}월 말 기준, 2022.10 이후만 조회 가능), 거주자·거주불명자·재외국민 포함`,
          '주민등록 기준으로 실거주 인구와 상이할 수 있으며 전입전출(인구 이동)은 미포함, 연령 구성은 다음 쪽 참조',
        ].map((t, i, a) => ({ text: t, options: { bullet: true, breakLine: i < a.length - 1 } })),
        { x: LX, y: 6.3, w: LW, h: 0.62, fontFace: F, fontSize: 8.5, color: MUTE, margin: 0, valign: 'top', paraSpaceAfter: 3, isTextBox: true },
      );
    }
  }
  reportStep('기초자료 준비 중… 연령 구성 조회');
  await addAgeSlide(K, popRes);
  reportStep('기초자료 준비 중… 입주예정 조회');
  await addSupplySlide(K, popRes);
}
// 표지: 지도 없이 흰 바탕에 제목, 아래쪽에 조사 개요. info = [[항목, 내용, 칸 너비(in)], …]
function coverSlide(K, title, area, info) {
  const { pres, F, FH, HB, NAVY, INK, MUTE, LINE, today } = K,
    sl = pres.addSlide(),
    X = 0.9,
    W = 11.53,
    txt = (t, x, y, w, h, o) => sl.addText(t, Object.assign({ x, y, w, h, fontFace: F, fontSize: 12, color: MUTE, margin: 0, isTextBox: true, valign: 'top' }, o));
  sl.background = { color: 'FFFFFF' };
  txt('시장조사 보고서', X, 0.8, 6, 0.3);
  txt(today, X + W - 3, 0.8, 3, 0.3, { align: 'right' });
  txt(title, X, 2.15, W, 1.75, { fontFace: FH, bold: HB, fontSize: 40, color: NAVY });
  txt(area, X, 4.1, W, 0.45, { fontSize: 18, color: INK });
  sl.addShape(pres.ShapeType.line, { x: X, y: 5.75, w: W, h: 0, line: { color: LINE, width: 0.75 } });
  let x = X;
  info.forEach(([k, v, w]) => {
    txt(k, x, 5.98, w - 0.3, 0.25, { fontSize: 10.5 });
    txt(v, x, 6.28, w - 0.3, 0.55, { fontSize: 12, color: INK });
    x += w;
  });
}

/* ===== src/51-report-apt.js ===== */
// 아파트 시장조사 PPT (기초자료·상세자료)
async function makeReport(detail) {
  if (!S.center) return status('먼저 주소를 검색해 대상지를 정해 주세요.', true);
  if (!KEY) return status('국토부 인증키를 입력한 뒤 눌러 주세요.', true);
  reportBtns(false);
  try {
    const { reg, code5, d1, d2, d3 } = await reportRegion('기초자료');
    const Y = S.asOf.getFullYear(),
      cut1 = ymdAgo(12),
      cut2 = ymdAgo(24),
      MAXR = 3000;
    const steps = [500, 1000, 2000, 3000].filter(v => v >= S.rad);
    if (!steps.length) steps.push(S.rad);
    const near = nearby(S.center.lat, S.center.lon, Math.max(MAXR, S.rad));
    if (!near.length) throw new Error('대상지 주변에 단지 목록에 등록된 아파트가 없어요.');
    const fetchInfo = (list, label) => fillBld(list, bkey, fetchBld, `기초자료 준비 중… ${label}`);
    const yearOf = c => BY.get(c.id) || (BLD[bkey(c)] && BLD[bkey(c)][1]) || 0;
    const mk = c => {
      const all = tradesOf(c.id),
        t1 = all.filter(t => t[0] >= cut1),
        tr = t1.length ? t1 : all.filter(t => t[0] >= cut2),
        b = BLD[bkey(c)];
      return {
        c,
        tr,
        all: all.filter(t => t[0] >= cut2),
        span: t1.length ? 1 : 2,
        year: yearOf(c),
        hh: (b && b[0]) || 0,
        lot: sameLot(c), // 같은 지번 단지 수 (2 이상이면 세대수는 합계)
        up: (b && b[2]) || 0,
        dn: (b && b[3]) || 0,
        ratio: (b && b[6]) || 0,
        d: hav(S.center.lat, S.center.lon, c.lat, c.lon),
      };
    };
    // 반경을 넓혀 가며 준공 5년 이내 단지가 3개 이상 잡히는 첫 반경을 쓴다 (최대 3km)
    // 세대수 100 미만 소형 단지는 비교 의미가 작아 뺀다 (세대수를 못 구한 단지는 남긴다)
    const MINHH = 100,
      bigEnough = c => {
        const b = BLD[bkey(c)];
        return !b || !b[0] || b[0] >= MINHH;
      };
    let exSmall = 0,
      radUsed = steps[0],
      cand = [],
      t5 = [];
    for (const R of steps) {
      cand = near.filter(i => i.d <= R).map(i => C[i.id]);
      radUsed = R;
      const cs = new Set(cand.map(c => c.code));
      reportStep(`기초자료 준비 중… 반경 ${radiusTxt(R)} 실거래 조회 (단지 ${cand.length}개)`);
      await ensureTrades(cs, 24);
      if (S.liveErr) throw new Error(liveErrText(S.liveErr));
      await fetchInfo(cand.filter(c => BLD[bkey(c)] === undefined).slice(0, 120), '단지 세대수·준공연도 확인');
      const n0 = cand.length;
      cand = cand.filter(bigEnough);
      exSmall = n0 - cand.length;
      const rr = cand.map(mk);
      t5 = rr.filter(r => r.year && Y - r.year <= 5);
      if (t5.length >= 3) break;
    }
    if (!cand.length) throw new Error(`반경 ${radiusTxt(radUsed)} 안에 ${MINHH}세대 이상 아파트 단지가 없어 비교할 대상이 없어요.`);
    const codes = new Set(cand.map(c => c.code));
    codes.add(code5);
    const allCodes = withLegacy(codes); // 옛 시군구 코드 포함
    X.err = [];
    await ensureSilv(codes, 24);
    const rows = cand.map(mk),
      radTxt = radiusTxt(radUsed),
      radAsk = radiusTxt(S.rad);
    const umdSet = new Set(cand.map(c => c.umd.split(' ').pop())),
      ym1 = String(cut1).slice(0, 6),
      unmG = new Map();
    for (const u of UNM) {
      if (u.ym < ym1 || !allCodes.has(u.f)) continue;
      if (!umdSet.has(String(u.umd).split(' ').pop())) continue;
      const k = u.name + ' ' + u.jibun;
      unmG.set(k, (unmG.get(k) || 0) + 1);
    }
    const unmN = [...unmG.values()].reduce((a, x) => a + x, 0),
      unmEx = [...unmG.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([k, c]) => `${k}(${c}건)`)
        .join(', ');
    const noYear = rows.filter(r => !r.year).length;
    const tiers = [
      [rows.filter(r => r.year && Y - r.year <= 5), '준공 5년 이내'],
      [rows.filter(r => r.year && Y - r.year <= 10), '준공 10년 이내'],
      [rows, '전체 연차'],
    ];
    const hit = tiers.find(t => t[0].length >= 3) || tiers.find(t => t[0].length) || tiers[2];
    let pick = hit[0].slice(),
      tier = hit[1];
    const tierNote =
      pick.length < 3 ? ` (반경 ${radTxt} 안 비교 단지 ${pick.length}개)` : tier === '준공 5년 이내' ? '' : ' (5년 이내 단지 3개 미만)';
    // 세대수·층수·공급면적 비율: 대상 단지만 추가 조회
    await fetchInfo(
      pick.map(r => r.c).filter(c => BLD[bkey(c)] === undefined),
      '단지 세대수·면적 확인',
    );
    pick = pick.map(r => mk(r.c));
    pick.sort((a, b) => a.d - b.d);
    const cutN = pick.length > 30 ? pick.length - 30 : 0;
    if (cutN) pick = pick.slice(0, 30);
    // 주변 분양 (청약홈): 최근 2년, 반경 3km 이내 → 없으면 같은 시·군 가까운 순 3건
    reportStep('기초자료 준비 중… 주변 분양 단지 확인');
    const {
      sales,
      note: saleNote,
      far: saleFar,
      noGeo,
      RTxt: saleRTxt,
      yr: saleYr,
    } = await nearbySales(OSIDO[code5.slice(0, 2)], d2.split(' ')[0], cut2, radUsed, ymdAgo(36));
    reportStep('기초자료 준비 중… PPT 작성');
    await loadPptLib();
    const pres = new PptxGenJS();
    pres.layout = 'LAYOUT_WIDE';
    pres.title = detail ? '공동주택 시장조사 상세자료' : '공동주택 시장조사 기초자료'; // 13.33 x 7.5 in
    const K0 = reportKit(pres, '국토교통부 실거래가 공개시스템, K-apt, 청약홈');
    const { F, NAVY, INK, MUTE, GOLD, GOLDBG, WARN, LX, LW, today, n, TH, cell, tbl, page, kpi, sub } = K0;
    const rOf = r => r.ratio || SUPPLY,
      ppy = (r, t) => t[3] / ((t[1] * rOf(r)) / PY),
      pyR = (r, a) => ((a * rOf(r)) / PY).toFixed(1); // 공급평수는 소수 첫째자리까지
    const area = `${d1} ${d2} ${d3}`.trim();
    // 집계
    const pairs1 = pick.flatMap(r => r.all.filter(t => t[0] >= cut1).map(t => [r, t])),
      pairs0 = pick.flatMap(r => r.all.filter(t => t[0] < cut1).map(t => [r, t]));
    const mp1 = pairs1.length ? med(pairs1.map(([r, t]) => ppy(r, t))) : null,
      mp0 = pairs0.length ? med(pairs0.map(([r, t]) => ppy(r, t))) : null,
      chg = mp1 && mp0 ? (mp1 / mp0 - 1) * 100 : null;
    const chgTxt = chg == null ? '비교 불가' : (chg >= 0 ? '+' : '') + chg.toFixed(1) + '%';
    const bk = t => Math.floor(t[1] + 1e-6); // 전용면적은 소수점 버림 (84.97㎡→84, 59.98㎡→59)
    const stOf = (r, k) => {
      const v = r.tr.filter(t => bk(t) === k);
      if (!v.length) return null;
      const am = v.map(t => t[3]);
      return { cnt: v.length, med: med(am), max: Math.max(...am), min: Math.min(...am), ppy: med(v.map(t => ppy(r, t))) };
    };
    const sumOf = r => {
      if (!r.tr.length) return null;
      const b = dominant(r.tr, true),
        am = b.v.map(t => t[3]);
      return { type: b.k, cnt: r.tr.length, med: med(am), max: Math.max(...am), min: Math.min(...am), ppy: med(b.v.map(t => ppy(r, t))) };
    };
    const det = pick.filter(r => r.tr.length),
      noTr = pick.filter(r => !r.tr.length);
    const estN = det.filter(r => !r.ratio).length;

    // 표지
    reportStep('기초자료 준비 중… 위치도 작성');
    const mapPts = pick.slice(0, 30),
      salePts = sales.slice(0, 8),
      mi = await reportMaps(
        S.center,
        mapPts.map(r => ({ lat: r.c.lat, lon: r.c.lon })),
        salePts.map(x => ({ lat: x.lat, lon: x.lon })),
        OSIDO[code5.slice(0, 2)],
      );
    coverSlide(
      K0,
      `공동주택\n시장조사 ${detail ? '상세자료' : '기초자료'}`,
      area,
      [
        ['대상지', S.center.label || area, 4.6],
        ['조사 범위', `반경 ${radTxt} 아파트 ${cand.length}개 단지 중 ${pick.length}개\n(${tier}${tierNote})`, 4.9],
        ['주변 분양', `${sales.length}건`, 2],
      ],
    );
    let sl;

    // 요약
    const p84 = pairs1.filter(([r, t]) => bk(t) === 84),
      p59 = pairs1.filter(([r, t]) => bk(t) === 59),
      mA = a => (a.length ? n(med(a.map(([r, t]) => t[3]))) : null),
      pA = a => (a.length ? n(med(a.map(([r, t]) => ppy(r, t)))) : null);
    const hp = [p84.length ? `84㎡ 중위 ${mA(p84)}만원(${p84.length}건)` : '', p59.length ? `59㎡ 중위 ${mA(p59)}만원(${p59.length}건)` : '']
      .filter(Boolean)
      .join(', ');
    sl = page(
      hp
        ? `반경 ${radTxt} ${tier} ${pick.length}개 단지, 최근 1년 ${hp}`
        : mp1
          ? `반경 ${radTxt} ${tier} ${pick.length}개 단지, 최근 1년 중위 평당가 ${n(mp1)}만원 (직전 1년 대비 ${chgTxt})`
          : `반경 ${radTxt} ${tier} ${pick.length}개 단지, 최근 1년 실거래 없음`,
      'EXECUTIVE SUMMARY',
    );
    const kw = 2.9,
      kg = 0.21;
    kpi(sl, LX, 1.4, kw, '대상 단지', `${pick.length}개`, `반경 ${radTxt} 내 ${cand.length}개 중 · ${tier}`);
    kpi(sl, LX + (kw + kg), 1.4, kw, '최근 1년 거래', `${n(pairs1.length)}건`, `직전 1년 ${n(pairs0.length)}건 · 평당가 ${chgTxt}`);
    kpi(
      sl,
      LX + (kw + kg) * 2,
      1.4,
      kw,
      '84㎡ 중위 실거래가',
      p84.length ? `${mA(p84)}만원` : '-',
      p84.length ? `최근 1년 ${p84.length}건 · 평당 ${pA(p84)}만원` : '최근 1년 84㎡ 거래 없음',
    );
    kpi(
      sl,
      LX + (kw + kg) * 3,
      1.4,
      kw,
      '59㎡ 중위 실거래가',
      p59.length ? `${mA(p59)}만원` : '-',
      p59.length ? `최근 1년 ${p59.length}건 · 평당 ${pA(p59)}만원` : '최근 1년 59㎡ 거래 없음',
    );
    const kBar = det.some(r => stOf(r, 84)) ? 84 : det.some(r => stOf(r, 59)) ? 59 : 0;
    const bars = (
      kBar
        ? det
            .filter(r => stOf(r, kBar))
            .map(r => ({ name: r.c.name.length > 14 ? r.c.name.slice(0, 14) + '…' : r.c.name, v: Math.round(stOf(r, kBar).med) }))
        : det.map(r => ({ name: r.c.name.length > 14 ? r.c.name.slice(0, 14) + '…' : r.c.name, v: Math.round(sumOf(r).ppy) }))
    )
      .sort((a, b) => b.v - a.v)
      .slice(0, 10)
      .reverse();
    const nBarAll = kBar ? det.filter(r => stOf(r, kBar)).length : det.length,
      noK = kBar ? det.filter(r => !stOf(r, kBar)) : [];
    const barNote =
      (kBar === 84
        ? '84㎡(국민평형) 실거래가 있는 ' +
          nBarAll +
          '개 단지만 표시. 같은 면적끼리 비교하는 기준이라 해당 면적 거래가 없는 단지는 제외'
        : kBar === 59
          ? '대상 단지에 84㎡ 거래가 없어 59㎡ 기준으로 표시(거래 있는 ' + nBarAll + '개 단지). 같은 면적끼리 비교하는 기준'
          : '84㎡·59㎡ 거래가 모두 없어 단지별 주력 면적 중위 평당가로 비교') +
      (noK.length
        ? ` ${kBar}㎡ 거래 없음 ${noK.length}개: ${noK
            .slice(0, 4)
            .map(r => r.c.name)
            .join(', ')}${noK.length > 4 ? ' 외 ' + (noK.length - 4) + '개' : ''}.`
        : '') +
      (nBarAll > 10 ? ` 상위 10개만 표시(전체 ${nBarAll}개).` : '');
    barBlock(K0, sl, {
      title: kBar ? `단지별 ${kBar}㎡ 중위 실거래가 (만원)` : '단지별 평당가 (주력 면적타입 중위, 만원)',
      name: kBar ? '중위 실거래가' : '평당가',
      bars,
      note: barNote,
      emptyTxt: '기간 내 거래 없음, 차트 미표시',
    });
    criteriaBox(K0, sl, [
      `범위: 대상지 반경 ${radTxt} 안 아파트 (선택 반경 ${radAsk}${radUsed > S.rad ? ', 비교 단지가 3개 미만이라 확대' : ''})`,
      `연차: 준공 5년 이내 우선(3개 이상), 아니면 10년 이내, 아니면 전체 → 이번 자료는 ${tier}${tierNote}`,
      `규모: ${MINHH}세대 이상 단지만 (미만 ${exSmall}개 제외, 세대수를 확인하지 못한 단지는 포함)`,
      '실거래: 단지별 최근 1년, 1년 내 거래가 없는 단지는 최근 2년',
      `평당가: 공급면적 기준. 단지별 전용률(전용/공급)은 K-apt 값 사용, 없는 ${estN}개 단지는 전용률 ${exTxt(SUPPLY)}로 추정`,
      noTr.length ? `최근 2년 거래가 없는 단지 ${noTr.length}개는 요약표에만 표시` : '대상 단지 모두 최근 2년 내 거래 있음',
      `차트: ${kBar ? kBar + '㎡ 거래가 있는 단지만 (같은 면적끼리 비교)' : '주력 면적 평당가 (84·59㎡ 거래 없음)'}${noK.length ? ', 거래 없는 ' + noK.length + '개 제외' : ''}`,
      `분양: 청약홈 최근 ${saleYr}년 공고, 반경 ${saleRTxt} 이내 ${saleFar ? '없음 → 같은 시·군 가까운 순 ' : ''}${sales.length}건`,
    ]);

    // 위치도
    locationSlide(K0, {
      mi,
      pts: mapPts.map(r => ({ name: r.c.name, year: r.year, d: r.d })),
      salePts,
      noun: '비교 단지',
      unit: '개',
      josa: '가',
      colName: '단지명',
      listRef: '단지 요약표',
      restTxt: (k, m) => `${k}번 이후 ${m}개 단지는 단지 요약표 참조`,
    });

    if (detail) await addDetailSlides(Object.assign({ reg, d2, d3, sido: OSIDO[code5.slice(0, 2)] }, K0));
    // 추이
    const ms = recentMonths(24);
    trendSlide(K0, {
      ms,
      vals: pick.flatMap(r => r.all.map(t => [t[0], ppy(r, t)])),
      pLabel: '평당가',
      title: mp1
        ? `최근 12개월 중위 평당가 ${n(mp1)}만원, 직전 12개월 대비 ${chgTxt} · 월평균 거래 ${(pairs1.length / 12).toFixed(1)}건`
        : '최근 2년 거래 추이',
    });

    // 단지 요약표
    const sumHead = [
        '단지명',
        '거리',
        '준공',
        '세대수',
        '층수',
        '84㎡ 건수',
        '84㎡ 중위가',
        '84㎡ 평당가',
        '59㎡ 건수',
        '59㎡ 중위가',
        '59㎡ 평당가',
        '전용률',
        '기간',
      ].map(t => TH(t, /^(84|59)㎡/.test(t) ? GOLD : NAVY)),
      sumW = [2.4, 0.7, 0.6, 0.75, 0.9, 0.7, 0.95, 0.95, 0.7, 0.95, 0.95, 0.9, 0.78];
    const sumRows = pick.map(r => {
      const a84 = stOf(r, 84),
        a59 = stOf(r, 59);
      return [
        cell(`${pick.indexOf(r) + 1}. ${r.c.name}`, { align: 'left', bold: true }),
        cell(distTxt(r.d)),
        cell(r.year || '-'),
        cell(r.hh ? (r.lot > 1 ? '합 ' : '') + n(r.hh) : '-', r.lot > 1 ? { color: WARN } : {}),
        cell(r.up ? (r.dn ? `B${r.dn}/` : '') + r.up + 'F' : '-'),
        cell(a84 ? a84.cnt : '-', { fill: { color: GOLDBG } }),
        cell(a84 ? n(a84.med) : '-', { bold: true, color: NAVY, fill: { color: GOLDBG } }),
        cell(a84 ? n(a84.ppy) : '-', { fill: { color: GOLDBG } }),
        cell(a59 ? a59.cnt : '-'),
        cell(a59 ? n(a59.med) : '-', { bold: true, color: NAVY }),
        cell(a59 ? n(a59.ppy) : '-'),
        cell(r.ratio ? exTxt(r.ratio) : exTxt(SUPPLY) + '*', r.ratio ? {} : { color: WARN }),
        cell(r.tr.length ? r.span + '년' : '-'),
      ];
    });
    const m84 = det
      .map(r => stOf(r, 84))
      .filter(Boolean)
      .map(x => x.med);
    comparablePages(K0, {
      head: sumHead,
      rows: sumRows,
      colW: sumW,
      title: i =>
        `대상 ${pick.length}개 단지 요약: ${m84.length ? '84㎡ 중위 실거래가 ' + rangeTxt(n, m84) + '만원' : det.length ? '평당가 ' + rangeTxt(n, det.map(r => sumOf(r).ppy)) + '만원' : '거래 없음'}${i ? ' (계속)' : ''}`,
      note: '단위: 만원 · 전용면적은 소수점 버림(84.97㎡→84㎡, 59.98㎡→59㎡) · 평당가는 공급면적 기준(전용률은 K-apt 단지 평균, *는 75.8% 추정) · 세대수·층수는 K-apt 또는 건축물대장("합"은 같은 지번 여러 단지의 합계)',
    });

    // 단지별: 한 쪽에 한 단지 (왼쪽 표, 오른쪽 월별 추이)
    for (const r of det.slice(0, 20)) {
      const c = r.c,
        m = sumOf(r);
      const d84 = stOf(r, 84),
        d59 = stOf(r, 59);
      sl = page(
        d84 || d59
          ? `${c.name}: ${[d84 ? `84㎡ 중위 ${n(d84.med)}만원(평당 ${n(d84.ppy)})` : '', d59 ? `59㎡ 중위 ${n(d59.med)}만원(평당 ${n(d59.ppy)})` : ''].filter(Boolean).join(', ')}`
          : `${c.name}: 전용 ${m.type}㎡ 중위 ${n(m.med)}만원, 평당 ${n(m.ppy)}만원`,
        'COMPLEX PROFILE',
      );
      profileLine(K0, sl, [
        r.year ? `${r.year}년 준공` : '준공연도 미확인',
        r.hh ? (r.lot > 1 ? `같은 지번 ${r.lot}개 단지 합계 ` : '') + n(r.hh) + '세대' : '',
        r.up ? (r.dn ? `지하${r.dn}/` : '') + `지상${r.up}층` : '',
        `${c.umd} ${c.jibun}`,
        `대상지에서 ${distTxt(r.d)}`,
        `최근 ${r.span}년 거래 ${r.tr.length}건`,
        r.ratio ? `전용률 ${exTxt(r.ratio)} (K-apt)` : `전용률 ${exTxt(SUPPLY)} (추정)`,
      ]);
      const pri = kk => (kk === 84 ? 0 : kk === 59 ? 1 : 2);
      const types = [...groupByArea(r.tr).entries()]
        .sort((a, b) => b[1].length - a[1].length)
        .slice(0, 5)
        .sort((a, b) => pri(a[0]) - pri(b[0]) || a[0] - b[0]);
      const ga = groupByArea(r.all); // 최근 2년 전체 (최근 5건은 거래가 드문 타입도 채우려고 2년치에서 뽑는다)
      const tA = ga.has(84) ? 84 : types[0] ? types[0][0] : null,
        tB = ga.has(59) && tA !== 59 ? 59 : (types.find(x => x[0] !== tA) || [null])[0];
      profileBody(
        K0,
        sl,
        r,
        { types, ga, tA, tB, ms, ppy: t => ppy(r, t) },
        {
          typeTitle: `면적타입별 요약 (최근 ${r.span}년, 만원 · 84㎡ → 59㎡ 순)`,
          pyHead: '공급(평)',
          pyOf: kk => pyR(r, kk) + '평',
          recentHead: '전용 (공급 평)',
          recentArea: t => `${t[1]}㎡ (${pyR(r, t[1])}평)`,
          aPrefix: '',
          pLabel: '평당가',
        },
      );
    }

    // 주변 분양 + 분양권·입주권 실거래
    const sv = [],
      gus = new Map();
    for (const c of cand) gus.set(c.code, c.gu);
    gus.set(code5, d2);
    await Promise.all(
      [...SILVG.values()]
        .filter(g => allCodes.has(g.code))
        .map(async g => {
          const tr = g.trades.filter(t => t[0] >= cut2);
          if (!tr.length) return;
          const p = await geocodeAddr(
            `${OSIDO[g.code.slice(0, 2)] || ''} ${gus.get(g.code) || g.sgg || ''} ${g.umd} ${g.jibun}`.replace(/\s+/g, ' ').trim(),
          );
          if (!p) return;
          const dd = hav(S.center.lat, S.center.lon, p[0], p[1]);
          if (dd <= radUsed) sv.push({ name: g.name, addr: g.umd + ' ' + g.jibun, d: dd, tr });
        }),
    );
    for (const r of rows) {
      const tr = (SILVC.get(r.c.id) || []).filter(t => t[0] >= cut2);
      if (tr.length) sv.push({ name: r.c.name, addr: r.c.umd + ' ' + r.c.jibun, d: r.d, tr });
    }
    // 분양 사례의 대표 주택형 분양가(청약홈 공급면적 기준 평당가)와 1순위 경쟁률
    const ymNow = S.asOf.getFullYear() * 100 + S.asOf.getMonth() + 1,
      saleRows = [];
    for (const x of sales) {
      const r0 = x.r0;
      let top = '-',
        pp = '-',
        cr = '-';
      try {
        const m0 = await aptSaleMain(r0);
        if (m0.amt) {
          top = `${isNaN(m0.k) ? m0.type : m0.k + m0.type.replace(/^[\d.]+/, '') + '㎡'} · ${n(m0.amt)}`;
          if (m0.su > 0) pp = n(m0.amt / (m0.su / PY));
        }
        cr = compRatio(m0.cmp, false);
      } catch (e) {}
      saleRows.push(saleCells(K0, saleRows.length, x, ymNow, top, pp, cr));
    }
    sl = page(
      `반경 ${saleFar ? '밖 ' : saleRTxt + ' 내 '}최근 ${saleYr}년 분양 ${sales.length}건${
        sales.some(x => saleMoveYm(x.r0) >= ymNow) ? ` (입주 전 ${sales.filter(x => saleMoveYm(x.r0) >= ymNow).length}건)`
          : ''
      } · 반경 ${radTxt} 분양권·입주권 거래 ${sv.reduce((a, g) => a + g.tr.length, 0)}건`,
      'NEW SUPPLY & PRE-SALE RIGHTS',
    );
    sl.addText(
      `주변 분양 사례 (청약홈 · 위치도의 알파벳 · ${saleFar ? '반경 ' + saleRTxt + ' 안에는 없어 같은 시·군 가까운 순 ' + sales.length + '건' : '반경 ' + saleRTxt + ' 이내 가까운 순'} · 분양가·평당가는 84㎡ 주택형 최고가(없으면 공급세대가 가장 많은 주택형), 청약홈 공급면적 기준, 만원)`,
      { x: LX, y: 1.4, w: LW, h: 0.26, fontFace: F, fontSize: 10.5, bold: true, color: INK, margin: 0, isTextBox: true },
    );
    let y = 1.7;
    if (saleRows.length) {
      tbl(
        sl,
        [
          ['', '모집공고일', '단지명', '공급위치', '거리', '세대', '입주예정', '상태', '분양가 (84㎡ 우선)', '평당가', '1순위 경쟁률'].map(TH),
        ].concat(saleRows),
        LX,
        y,
        LW,
        [0.4, 0.95, 2.1, 2.3, 0.65, 0.6, 0.8, 0.7, 1.6, 0.85, 1.28],
        8.5,
        0.28,
      );
      y += 0.28 * (saleRows.length + 1) + 0.3;
      const nt = [
        sales.some(x => x.approx) ? '~ 표시는 지구·동 중심 기준의 개략 거리' : '',
        noGeo.length ? `위치를 찾지 못해 제외한 분양 공고 ${noGeo.length}건` : '',
      ]
        .filter(Boolean)
        .join(' · ');
      if (nt) sl.addText(nt, { x: LX, y: y - 0.3, w: LW, h: 0.2, fontFace: F, fontSize: 8, color: WARN, margin: 0, isTextBox: true });
    } else {
      sl.addText(saleNote || '조건에 맞는 분양 단지 없음', {
        x: LX,
        y,
        w: LW,
        h: 0.28,
        fontFace: F,
        fontSize: 10,
        color: MUTE,
        margin: 0,
        isTextBox: true,
      });
      y += 0.55;
    }
    sl.addText('분양권·입주권 실거래 (최근 2년, 만원)', {
      x: LX,
      y,
      w: LW,
      h: 0.26,
      fontFace: F,
      fontSize: 11,
      bold: true,
      color: INK,
      margin: 0,
      isTextBox: true,
    });
    y += 0.3;
    if (sv.length) {
      const maxR = Math.max(1, Math.min(8, Math.floor((6.6 - y) / 0.28) - 1));
      tbl(
        sl,
        [['단지명', '소재지', '거리', '건수', '주력 전용', '중위가', '최고가', '최저가', '최근 거래'].map(TH)].concat(
          sv
            .sort((a, b) => b.tr.length - a.tr.length)
            .slice(0, maxR)
            .map(g => {
              const b = dominant(g.tr, true),
                am = b.v.map(t => t[3]);
              return [
                cell(g.name, { align: 'left', bold: true }),
                cell(g.addr, { align: 'left' }),
                cell(distTxt(g.d)),
                cell(g.tr.length),
                cell(b.k + '㎡'),
                cell(n(med(am)), { bold: true, color: NAVY }),
                cell(n(Math.max(...am))),
                cell(n(Math.min(...am))),
                cell(ds(Math.max(...g.tr.map(t => t[0])))),
              ];
            }),
        ),
        LX,
        y,
        LW,
        [3.0, 2.4, 0.7, 0.7, 1.0, 1.1, 1.1, 1.1, 1.13],
        8.5,
        0.28,
      );
    } else
      sl.addText(
        X.err.length ? '분양권 자료 조회 실패: ' + X.err.join(' / ') : `반경 ${radTxt} 안 최근 2년 분양권·입주권 거래 없음`,
        { x: LX, y, w: LW, h: 0.28, fontFace: F, fontSize: 10, color: MUTE, margin: 0, isTextBox: true },
      );

    let premOut = [];
    // 분양가 vs 분양권 전매가, 신축·구축 가격 격차
    {
      const lcs = (a, b) => {
        let best = 0;
        const dp = Array(b.length + 1).fill(0);
        for (let i = 1; i <= a.length; i++) {
          let prev = 0;
          for (let j = 1; j <= b.length; j++) {
            const tmp = dp[j];
            dp[j] = a[i - 1] === b[j - 1] ? prev + 1 : 0;
            if (dp[j] > best) best = dp[j];
            prev = tmp;
          }
        }
        return best;
      };
      const pool = [];
      for (const g of SILVG.values()) {
        if (allCodes.has(g.code))
          pool.push({ name: g.name, umd: g.umd, tr: g.trades.filter(t => t[0] >= cut2) });
      }
      for (const r of rows) {
        const tr = (SILVC.get(r.c.id) || []).filter(t => t[0] >= cut2);
        if (tr.length) pool.push({ name: r.c.name, umd: String(r.c.umd).split(' ').pop(), tr });
      }
      // 청약홈 단지명 ↔ 국토부 신고 단지명. 시·동 이름과 그 역 이름(예: 의정부역)은 여러 단지가 함께 쓰므로 빼고 비교한다.
      // 모집공고 이전부터 분양권이 거래된 단지는 다른 단지로 본다
      const coreName = (nm, adr) => {
        let v = nn(nm);
        for (const w of String(adr).match(/[가-힣]{2,}(?=시|군|구|동|읍|면)(?=[가-힣](?:\s|$|[\d,(]))/g) || []) v = v.split(w + '역').join('').split(w).join('');
        return v;
      };
      const matchSv = r0 => {
        const adr = r0.HSSPLY_ADRES,
          from = +String(r0.RCRIT_PBLANC_DE || '').replace(/\D/g, '') || 0,
          a = coreName(r0.HOUSE_NM, adr);
        let best = null,
          bs = 0;
        for (const g of pool) {
          if (!g.tr.length || g.tr.some(t => t[0] < from && !/입주권/.test(t[4] || ''))) continue;
          const b = coreName(g.name, adr),
            sameDong = g.umd && String(adr).includes(g.umd),
            m = Math.min(a.length, b.length),
            L = a && b ? (a.includes(b) || b.includes(a) ? m : lcs(a, b)) : 0;
          if (L >= 4 && L >= m * 0.5 && (sameDong || L >= 6) && (L > bs || (L === bs && g.tr.length > (best ? best.tr.length : 0)))) {
            best = g;
            bs = L;
          }
        }
        return best;
      };
      const prem = [];
      for (const x of sales) {
        const r0 = x.r0;
        let ty = '',
          amt = 0,
          su = 0;
        try {
          ({ k: ty, amt, su } = await aptSaleMain(r0));
        } catch (e) {}
        const g = matchSv(r0),
          v = g && ty ? g.tr.filter(t => bk(t) === ty && !/입주권/.test(t[4] || '')) : []; // 입주권(조합원 권리) 가격은 일반분양가와 견줄 수 없어 뺀다
        const m = v.length ? med(v.map(t => t[3])) : 0;
        prem.push({
          r0,
          d: x.d,
          approx: x.approx,
          ty,
          amt,
          su,
          g,
          v,
          m,
          pr: m && amt ? m - amt : null,
          pct: m && amt ? (m / amt - 1) * 100 : null,
          last: v.length ? Math.max(...v.map(t => t[0])) : 0,
        });
      }
      // 신축·구축 가격 격차 (반경 내 전체 단지, 같은 전용 84㎡·59㎡, 최근 1년)
      const grp = (test, k) => {
        const ps = rows.filter(r => r.year && test(Y - r.year)).flatMap(r => r.tr.filter(t => t[0] >= cut1 && bk(t) === k).map(t => [r, t]));
        return {
          n: ps.length,
          cx: new Set(ps.map(([r]) => r.c.id)).size,
          m: ps.length ? med(ps.map(([r, t]) => t[3])) : 0,
          pp: ps.length ? med(ps.map(([r, t]) => ppy(r, t))) : 0,
        };
      };
      const isNew = a => a <= 5,
        isOld = a => a > 10,
        K = [84, 59];
      const gap = K.map(k => {
        const a = grp(isNew, k),
          b = grp(isOld, k);
        return { k, a, b, ok: a.n >= 3 && b.n >= 3, x: a.m && b.m ? a.m / b.m : 0, xp: a.pp && b.pp ? a.pp / b.pp : 0 };
      });
      premOut = prem;
      const g0 = gap.find(z => z.ok) || null,
        withTr = prem.filter(z => z.v.length),
        pv = withTr.filter(z => z.pr != null);
      sl = page(
        g0
          ? `반경 ${radTxt} 신축(5년 이내)은 구축(10년 초과)의 ${g0.x.toFixed(2)}배 · ${g0.k}㎡ 중위 실거래가 기준`
          : '신축·구축 가격 격차는 표본 부족으로 산출 불가',
        'NEW VS OLD · PRESALE PREMIUM',
      );
      const kg2 = 0.21,
        kw2 = (LW - kg2 * 2) / 3;
      gap.forEach((z, i) => {
        kpi(
          sl,
          LX + (kw2 + kg2) * i,
          1.4,
          kw2,
          `${z.k}㎡ 신축 / 구축 중위 실거래가`,
          z.ok ? `${n(z.a.m)} / ${n(z.b.m)}만원` : '표본 부족',
          z.ok
            ? `신축 ${z.a.n}건·${z.a.cx}개 단지 / 구축 ${z.b.n}건·${z.b.cx}개 단지 · 평당가 ${z.xp.toFixed(2)}배${z.a.cx < 3 ? ' · 신축 단지 적음(참고용)' : ''}`
            : `신축 ${z.a.n}건 / 구축 ${z.b.n}건 (각 3건 이상 필요)`,
        );
      });
      {
        const pm = pv.length ? med(pv.map(z => z.pr)) : null;
        kpi(
          sl,
          LX + (kw2 + kg2) * 2,
          1.4,
          kw2,
          '분양권 전매 프리미엄 중위',
          pm == null ? '-' : `${pm >= 0 ? '+' : ''}${n(pm)}만원`,
          pv.length ? `분양 ${prem.length}건 중 ${pv.length}건에서 전매 확인` : '전매 거래가 확인된 분양 단지 없음',
        );
      }
      sub(sl, `분양가 대비 분양권 전매가 (분양 사례의 ${prem[0] && prem[0].ty ? '대표 주택형' : '주택형'} 최고 분양가 대비 · 만원)`, LX, 2.75, LW);
      if (prem.length) {
        const rr = prem.map((z, i) => [
          cell(String.fromCharCode(65 + i), { bold: true, color: 'E8710A' }),
          cell(z.r0.HOUSE_NM || '', { align: 'left', bold: true }),
          cell(z.r0.RCRIT_PBLANC_DE || '-'),
          cell(z.r0.MVN_PREARNGE_YM || '-'),
          cell(z.ty ? z.ty + '㎡' : '-'),
          cell(z.amt ? n(z.amt) : '-'),
          cell(z.v.length ? z.v.length : z.g ? '0' : '-'),
          cell(z.m ? n(z.m) : '-', z.m ? { bold: true, color: NAVY } : {}),
          cell(z.pr != null ? (z.pr >= 0 ? '+' : '') + n(z.pr) : '-', z.pr != null ? { bold: true, fill: { color: GOLDBG } } : {}),
          cell(z.pct != null ? (z.pct >= 0 ? '+' : '') + z.pct.toFixed(1) + '%' : '-'),
          cell(z.last ? ds(z.last) : '-'),
          cell(z.v.length ? '' : z.g ? '같은 타입 거래 없음' : '전매 거래 없음/미확인', { align: 'left' }),
        ]);
        tbl(
          sl,
          [
            ['', '단지명', '모집공고일', '입주예정', '타입', '최고 분양가', '전매 건수', '전매 중위가', '프리미엄', '%', '최근 전매', '비고'].map(
              TH,
            ),
          ].concat(rr.slice(0, 9)),
          LX,
          3.05,
          LW,
          [0.4, 2.45, 0.95, 0.85, 0.65, 1.05, 0.75, 1.05, 0.95, 0.7, 0.85, 1.12],
          8.5,
          0.3,
        );
      } else
        sl.addText(saleNote || '비교할 분양 사례 없음', {
          x: LX,
          y: 3.1,
          w: LW,
          h: 0.28,
          fontFace: F,
          fontSize: 10,
          color: MUTE,
          margin: 0,
          isTextBox: true,
        });
      sl.addText(
        [
          '프리미엄 = 같은 전용면적대 분양권 전매 중위가 − 청약홈 최고 분양가. 최고가는 고층 기준이라 실제 분양가보다 높아 프리미엄이 실제보다 작게 산출될 수 있음. 발코니 확장·옵션 비용은 분양가에 미포함이라 전매가와 섞일 수 있음. 전매 제한 지역·단지는 전매 거래가 없을 수 있음',
          '분양권 단지는 국토부 신고명과 청약홈 단지명이 달라 시·동·역 이름을 뺀 단지명이 4자 이상 겹치고 모집공고 이후 거래만 있으면 같은 단지로 판단. 매칭 단지가 없거나 시군구 자료가 없으면 "전매 거래 없음/미확인"으로 표시',
          `신축·구축 격차: 반경 ${radTxt} 안 전체 단지 중 준공연도 확인 단지만 사용, 대상지와 생활권(학군·역·경계)이 다른 단지가 섞일 수 있어 지도 확인 필요.${pv.length ? '' : ' 이번 자료는 프리미엄 산출용 전매 거래 없음.'}`,
        ].map((t, i, a) => ({ text: t, options: { bullet: true, breakLine: i < a.length - 1 } })),
        {
          x: LX,
          y: 5.95,
          w: LW,
          h: 1.0,
          fontFace: F,
          fontSize: 8.5,
          color: MUTE,
          margin: 0,
          valign: 'top',
          paraSpaceAfter: 3,
          isTextBox: true,
          fit: 'shrink',
        },
      );
    }

    if (detail) {
      // 분양가 포지션 (상세자료 마지막 쪽): 주변 시세·분양가·전매가로 잡은 참고 밴드
      const r10 = v => Math.round(v / 10) * 10,
        eok = v => (v / 10000).toFixed(2) + '억'; // 500만원 단위 금액이 반올림돼 보이지 않게 둘째 자리까지
      const EXT = { 84: 2500, 59: 1800 }; // 발코니 확장비 기본 가정(만원, 2026-12-07 개정). 실거래·전매가는 확장 포함 금액이라 이만큼 빼서 비교
      // 비교 분양단지: 공공분양 제외, 84㎡·59㎡ 각각 그 타입의 실제 분양가와 청약 미달률
      const bandSales = { 84: [], 59: [] },
        nPublic = sales.filter(x => isPublicSale(x.r0)).length;
      // 입지 비교용 시세: 반경 1km, 준공 10년 이내·100세대 이상 단지의 최근 1년 전용㎡당 중위가를 단지별로 구해 그 중위값 (2개 단지 이상일 때만)
      const areaLevel = async (lat, lon, k) => {
        const cs = nearby(lat, lon, LOC_R).map(i => C[i.id]);
        await ensureTrades(new Set(cs.map(c => c.code)), 12);
        if (S.liveErr) return null;
        const inK = t => t[0] >= cut1 && (k === 84 ? t[1] > 60.5 && t[1] <= 85.5 : t[1] > 58 && t[1] <= 60.5),
          use = cs.filter(c => yearOf(c) && Y - yearOf(c) <= 10 && tradesOf(c.id).some(inK));
        await fetchInfo(use.filter(c => BLD[bkey(c)] === undefined), '입지 비교 단지 확인');
        const v = use.filter(bigEnough).map(c => med(tradesOf(c.id).filter(inK).map(t => t[3] / t[1])));
        return v.length >= 2 ? med(v) : null;
      };
      const locOf = async x => {
        if (x.d <= LOC_R) return 1;
        for (const kk of [84, 59]) {
          // 입지 차이는 타입이 아니라 위치의 문제라 84㎡로 먼저 비교하고(59㎡는 도시형·소형 주상복합이 섞여 왜곡됨), 84㎡ 단지가 모자랄 때만 59㎡로
          const a = await areaLevel(S.center.lat, S.center.lon, kk),
            b = await areaLevel(x.lat, x.lon, kk);
          if (a && b) return locFactor(a, b);
        }
        return null; // 비교 단지가 모자라 보정하지 못함
      };
      reportStep('기초자료 준비 중… 분양단지와 입지 시세 비교');
      // 시차 보정에 쓸 대상지 시군구 단지별 실거래 (공고 직전 3개월까지 거슬러 받는다)
      await ensureTrades(new Set([code5]), TIME_MONTHS[saleYr]);
      const tmCodes = withLegacy([code5]),
        tmGroups = S.liveErr ? [] : C.filter(c => tmCodes.has(c.code)).map(c => tradesOf(c.id));
      for (const x of sales.filter(x => !isPublicSale(x.r0))) {
        const pd = new Date(String(x.r0.RCRIT_PBLANC_DE || '') + 'T00:00:00'),
          tm = isNaN(pd) ? null : timeFactor(tmGroups, pd);
        for (const k of [84, 59]) {
          let b = null;
          try {
            b = await saleBandOf(x.r0, k);
          } catch (e) {}
          if (!b) continue;
          let loc = null;
          try {
            loc = await locOf(x);
          } catch (e) {}
          const pm = premOut.find(z => z.r0 === x.r0),
            rv = pm && pm.g ? pm.g.tr.filter(t => bk(t) === k && !/입주권/.test(t[4] || '')).map(t => t[3]) : [];
          bandSales[k].push({ ...b, d: x.d, loc, tm, name: x.r0.HOUSE_NM || '', resale: resaleNet(rv, EXT[k]) });
        }
      }
      const STD = { 84: 34, 59: 24.4 }; // 표준 공급평수. 비교 단지가 전용률 낮은 주상복합이면 그 평수(예: 37평)로는 금액이 부풀어 쓰지 않는다
      const bandOf = k => {
        const ps = pairs1.filter(([r, t]) => bk(t) === k);
        if (ps.length < 3) return null;
        const ref = med(ps.map(([r, t]) => ppy(r, t)));
        const inR = bandSales[k],
          near = inR.filter(z => z.d <= radUsed),
          n1 = inR.filter(z => z.d <= LOC_R), // 1km 안 분양단지가 있으면 그 단지만 쓴다
          use = n1.length ? n1 : near.length ? near : inR;
        const pyN = STD[k]; // 세대당 금액은 비교 단지 공급면적이 아니라 일반 아파트 표준 평형으로 계산
        const rs = premOut.filter(z => z.ty === k && z.su > 0 && z.v.length >= 3 && z.d <= radUsed).map(z => z.m / (z.su / PY));
        return {
          k,
          n: ps.length,
          ref,
          pyN,
          sale: bandMid(use), // 시차·전매가·0.985·입지 보정까지 반영된 기준안 평당가(최고 분양가 기준)
          saleN: use.length,
          blend: !n1.length && use.length > 0,
          use,
          noCmp: use.filter(z => z.short == null).length,
          resale: rs.length ? med(rs) : null,
          resaleN: rs.length,
        };
      };
      const B84 = bandOf(84),
        B59 = bandOf(59);
      // 섞을 신축 시세: 단지별 한 표 + 지역 보정 (v27, 84㎡만)
      const areaOld = async (lat, lon) => {
        const cs = nearby(lat, lon, 1000).map(i => C[i.id]);
        await ensureTrades(new Set(cs.map(c => c.code)), 12);
        return S.liveErr ? null : oldLevel(cs.map(c => ({ year: yearOf(c), trades: tradesOf(c.id) })), Y, cut1);
      };
      for (const B of [B84, B59]) {
        if (!B || !B.blend || !NEW_FIX[B.k]) continue;
        reportStep('기초자료 준비 중… 신축 단지 주변 시세 비교');
        const by = new Map();
        for (const [r, t] of pairs1) if (bk(t) === B.k) by.set(r, (by.get(r) || []).concat(ppy(r, t)));
        const here = await areaOld(S.center.lat, S.center.lon),
          list = [];
        for (const [r, v] of by) {
          const there = here ? await areaOld(r.c.lat, r.c.lon) : null;
          list.push({ v, f: areaFactor(here, there), ok: !!(here && there) });
        }
        B.refNew = newRefByComplex(list);
        B.fixN = list.filter(c => c.f < 0.995).length;
        B.fixNo = list.filter(c => !c.ok).length;
        B.newN = list.length;
      }
      // 확정 기준(2026-12, 12-07 개정): 기준안 = 반경 안 최근 분양단지 최고 분양가 평당가 × 0.985.
      // 비교 분양가에는 공고 뒤 시군구 시세 변동률을 곱한다(시차 보정, 2026-12-25).
      // 1km 밖 분양단지는 두 곳 준신축 시세 차이의 절반만큼 입지 할인(최대 15%, 2026-12-24. 앞의 '입지 할인 없음'을 대체).
      // 청약 미달만으로는 낮추지 않고, 전매 3건 이상의 중위가(확장비 차감)가 분양가보다 낮을 때만 전매가까지 낮춘다(v25). 공공분양은 제외.
      // 밴드는 최고 분양가 기준으로 잡고, 수지에 쓸 평균 분양가는 × BAND_AVG로 환산해 함께 보여 준다(v25).
      // 상단 = 기준안 +5%, 하단 = 기준안 −5%. 분양권 전매가·신축 실거래는 확장비를 뺀 값으로 검증·참고만 한다.
      // 1km 안에 분양단지가 없으면 신축 시세(확장비 차감 × NEW_PREM)를 절반 섞는다(v26). 84㎡는 단지별 한 표와 지역 보정을 거친 신축 시세를 쓴다(v27).
      const pick3 = (B, B84x, mid84) => {
        if (!B) return null;
        const extPy = EXT[B.k] / B.pyN; // 확장비를 공급평당으로 환산
        const resaleAdj = B.resale != null ? B.resale - extPy : null,
          refAdj = B.ref - extPy;
        let mid = B.sale,
          via = [];
        if (mid != null && B.blend) {
          mid = blendNew(mid, (B.refNew != null ? B.refNew : B.ref) - extPy, B.k);
          via.push('신축');
        }
        if (mid == null && B84x && B84x !== B && mid84 && B84x.ref) {
          mid = mid84 * (B.ref / B84x.ref);
          via.push('기준');
        }
        if (mid == null && resaleAdj != null) {
          mid = (resaleAdj / BAND_AVG) * BAND_ADJ;
          via.push('전매');
        }
        if (mid == null) return { mid: null, refAdj, resaleAdj, via };
        return { hi: mid * BAND_STEP, mid, lo: mid * 0.95, refAdj, resaleAdj, via };
      };
      const P84 = pick3(B84),
        P59 = B59 ? pick3(B59, B84, P84 && P84.mid) : null;
      const r500 = v => Math.round(v / 500) * 500; // 세대당 금액은 500만원 단위
      const amt = (v, B) => r500(r10(v) * B.pyN);
      sl = page(
        P84 && P84.mid
          ? `84㎡ 분양가 기준안 평균 ${eok(amt(P84.mid * BAND_AVG, B84))} (평당 ${n(r10(P84.mid * BAND_AVG))}만원), 최고가 ${eok(amt(P84.mid, B84))} (평당 ${n(r10(P84.mid))}만원)`
          : P84
            ? `84㎡ 입주 단지 실거래 평당 ${n(r10(B84.ref))}만원, 주변 분양가·전매 자료 없어 밴드 산출 불가`
            : '분양가 밴드는 비교 표본 부족으로 산출 불가',
        'PRICING BAND',
      );
      // 최고가 두 칸 + 평균 두 칸. 실거래·전매가는 여러 층이 섞인 중위가라 평균 칸에만 넣는다
      const row = (nm, top, avg, B, note, hl) => [
        cell(nm, { bold: true, color: NAVY }),
        cell(top ? n(r10(top)) : '-'),
        cell(top ? n(amt(top, B)) : '-'),
        cell(avg ? n(r10(avg)) : '-', avg && hl ? { bold: true } : {}),
        cell(avg ? n(amt(avg, B)) : '-', avg && hl ? { bold: true, fill: { color: GOLDBG } } : {}),
        cell(note, { align: 'left', fontSize: 9 }),
      ];
      const short = nm => (nm.length > 13 ? nm.slice(0, 13) + '…' : nm);
      const locTxt = B => {
        const v = B.use.filter(z => z.loc == null || z.loc < 0.995);
        return v.length ? `. 입지 할인: ${v.slice(0, 2).map(z => `${short(z.name)} ${z.loc == null ? '자료 부족' : Math.round((1 - z.loc) * 100) + '%'}`).join(', ')}${v.length > 2 ? ` 외 ${v.length - 2}곳` : ''}` : '';
      };
      const pct = v => `${v >= 1 ? '+' : ''}${((v - 1) * 100).toFixed(1)}%`;
      const tmTxt = B => {
        const v = B.use.filter(z => z.tm != null).map(z => z.tm);
        if (!v.length) return ', 시차 보정 자료 부족';
        const lo = pct(Math.min(...v)),
          hi = pct(Math.max(...v)),
          no = B.use.length - v.length;
        return `, 시차 보정 ${lo === hi ? lo : lo + '~' + hi}${no ? ` (자료 부족 ${no}곳 미적용)` : ''}`;
      };
      const cutTxt = B => {
        const v = B.use.filter(isResaleCut);
        return v.length ? `, ${v.length}곳은 더 낮은 전매가 적용` : '';
      };
      const newTxt = B => (B.refNew == null ? '' : `. 신축은 단지별 중위가, ${B.fixN ? `${B.newN}곳 중 ${B.fixN}곳 지역 보정` : '지역 보정 없음'}${B.fixNo ? `(자료 부족 ${B.fixNo}곳)` : ''}`);
      const mk = (P, B, ttl) => {
        const midNote = P.via.includes('기준')
          ? `${B.k}㎡ 분양가 자료가 없어 84㎡ 기준안에 두 타입 시세 비율을 적용`
          : P.via.includes('전매')
            ? `주변 분양가 자료가 없어 분양권 전매가(확장비 차감)로 대체`
            : `${B.blend ? '' : '1km 안 '}민간 분양 ${B.saleN}개 단지(최근 ${saleYr}년) 분양가${B.saleN > 1 ? ' 중위값' : ''} × 0.985` + tmTxt(B) + cutTxt(B) + (B.blend ? `, 1km 안 분양이 없어 신축 시세(+${Math.round((NEW_PREM[B.k] - 1) * 100)}%) 절반 반영${newTxt(B)}` : '');
        const rows = [[`${ttl} (${B.pyN.toFixed(1)}평)`, '최고가 평당', '최고가 세대당', '평균 평당', '평균 세대당', '산정 근거'].map(TH)];
        if (P.mid) {
          const shorts = B.use.filter(isShortSale);
          rows.push(row('상단', P.hi, P.hi * BAND_AVG, B, '기준안 +5%' + (shorts.length ? `. 청약 미달률: ${shorts.slice(0, 2).map(z => `${short(z.name)} ${Math.round(z.short * 100)}%`).join(', ')}${shorts.length > 2 ? ` 외 ${shorts.length - 2}곳` : ''}` : ''), false));
          rows.push(row('기준안', P.mid, P.mid * BAND_AVG, B, midNote, true));
          rows.push(row('하단', P.lo, P.lo * BAND_AVG, B, '기준안 −5%' + locTxt(B), false));
        }
        rows.push(row('참고: 분양권', null, P.resaleAdj, B, P.resaleAdj != null ? `전매 중위가에서 확장비 ${n(EXT[B.k])}만원 차감 (${B.resaleN}개 단지)` : '반경 안에 전매 3건 이상인 분양 단지 없음', false));
        const gapN = P.mid ? Math.round(((P.mid * BAND_AVG) / P.refAdj - 1) * 100) : 0;
        rows.push(row('참고: 신축', null, P.refAdj, B, `반경 ${radTxt} 최근 1년 중위가에서 확장비 차감 (${B.n}건)${P.mid ? `, 평균 기준안이 ${Math.abs(gapN)}% ${gapN >= 0 ? '높음' : '낮음'}` : ''}`, false));
        return rows;
      };
      let yy = 1.4;
      if (P84) {
        sub(sl, '84㎡ (국민평형, 확장 전, 만원)', LX, yy, LW);
        tbl(sl, mk(P84, B84, '84㎡'), LX, yy + 0.3, LW, [1.35, 1.1, 1.25, 1.1, 1.25, 6.13], 10, 0.28);
        yy += 2.18;
      }
      if (P59) {
        sub(sl, '59㎡ (확장 전, 만원)', LX, yy, LW);
        tbl(sl, mk(P59, B59, '59㎡'), LX, yy + 0.3, LW, [1.35, 1.1, 1.25, 1.1, 1.25, 6.13], 10, 0.28);
        yy += 2.1;
      }
      sl.addText(
        [
          '분양가 기준안은 1km 안 최근 분양단지 분양가(없으면 3km 안 분양단지와 주변 신축 시세를 절반씩 반영, 84㎡는 신축 단지 주변의 기존 아파트 시세가 대상지보다 높으면 그 차이만큼 하향). 공고 이후 같은 시군구 동일 단지 실거래가 변동률(시차 보정)과 1.5% 보수 보정 반영. 전매 3건 이상의 중위가(확장비 차감)가 평균 분양가보다 낮으면 전매가 적용, 청약 미달만으로는 하향하지 않음',
          `1km 밖 분양단지는 대상지와 그 단지 주변 1km의 준공 10년 이내·100세대 이상 시세 차이의 절반을 할인(최대 15%).${nPublic ? ` 분양가상한제 공공분양 ${nPublic}건은 비교에서 제외` : ''}`,
          '분양가는 확장 전 금액. 실거래·전매가는 확장 포함 금액이라 확장비 기본 가정(84㎡ 2,500만원, 59㎡ 1,800만원)을 차감해 비교. 세대당 금액은 84㎡ 34.0평·59㎡ 24.4평 기준, 500만원 단위 반올림',
          `평균은 최고 분양가 × ${BAND_AVG} 추정값으로, 수지에는 평균 적용. 정확한 평균은 모집공고문 층별 분양가로 계산 필요. 대상지 상품·브랜드·세대수·분양 시기 미반영, 대출 한도 경계(15억·25억)와 비교 단지 잔여 물량은 별도 확인`,
        ].map((t, i, a) => ({ text: t, options: { bullet: true, breakLine: i < a.length - 1 } })),
        {
          x: LX,
          y: Math.min(yy + 0.12, 5.8),
          w: LW,
          h: 1.15,
          fontFace: F,
          fontSize: 9,
          color: MUTE,
          margin: 0,
          valign: 'top',
          paraSpaceAfter: 4,
          isTextBox: true,
          fit: 'shrink',
        },
      );
    }

    // 기준과 한계
    methodSlide(K0, [
      `조사 범위: 대상지 반경 ${radTxt} 안의 아파트 ${cand.length}개 단지. 선택 반경 ${radAsk}에서 시작해 준공 5년 이내 단지가 3개 이상 잡힐 때까지 최대 3km로 확대, 준공 5년 이내 → 10년 이내 → 전체 순으로 3개 이상인 첫 구간만 반영 (이번 자료: ${tier}, ${pick.length}개${cutN ? `, 가까운 30개만 사용` : ''})`,
      `주변 분양: 청약홈 최근 ${saleYr}년 공고 중 반경 ${saleRTxt} 이내(없으면 같은 시·군 가까운 순 3건) 반영${saleYr > 2 ? '(최근 2년 안에 반경 내 민간 분양이 없어 3년으로 확대)' : ''}. 분양 단지 위치는 공급위치 주소(없으면 단지명·지구명·동)를 지도 좌표로 변환한 값이라 실제와 다소 다를 수 있고(~ 표시는 개략 위치),${noGeo.length ? ` 위치 미확인 ${noGeo.length}건 제외,` : ''} '입주 전'은 입주예정월이 기준월 이후인 단지`,
      unmN
        ? `단지 목록(K-apt 기준) 매칭 불가로 빠진 최근 1년 거래 ${unmN}건 (반경 내 동 기준, 소규모·도시형·최근 입주 단지 등): ${unmEx}`
        : '',
      noYear && tier !== '전체 연차' ? `준공연도 미확인 ${noYear}개 단지는 연차 구간 선정에서 제외` : '',
      '실거래는 국토교통부 신고 자료, 해제 거래와 직거래(가족 간·공공기관 일괄 매입 등) 제외. 최근 두 달은 신고 기한(계약 후 30일)으로 건수가 늘 수 있음',
      `평당가는 공급면적 기준. 실거래 자료에는 전용면적만 있어 기존 단지는 전용면적을 K-apt 단지 평균 전용률로 나눠 공급면적 산출(같은 단지 안에서도 타입별 2~3% 차이 가능), 전용률이 없는 ${estN}개 단지는 ${exTxt(SUPPLY)}로 추정. 분양 사례는 청약홈 주택형별 공급면적 사용`,
      noTr.length
        ? `최근 2년 거래가 없어 상세에서 제외한 단지: ${noTr
            .slice(0, 15)
            .map(r => r.c.name)
            .join(', ')}${noTr.length > 15 ? ' 외' : ''}`
        : '',
      det.length > 20 ? `단지별 상세는 20개까지만 반영 (전체 ${det.length}개는 요약표 참조)` : '',
      '분양 자료는 청약홈 아파트 분양공고 기준, 오피스텔·도시형생활주택과 무순위·임의공급 별도 공고는 미포함. 분양권 거래는 국토부 신고 자료',
      '분양 사례의 분양가는 84㎡ 주택형(없으면 공급세대가 가장 많은 주택형) 최고 분양가. 층별 분양가, 발코니 확장비, 중도금 조건은 모집공고문 분석 필요',
      '신축/구축 격차: 신축은 준공 5년 이내, 구축은 준공 10년 초과로 구분해 같은 전용면적(84㎡·59㎡) 최근 1년 중위가 비교. 분양가 대비 전매 프리미엄은 같은 전용면적대 전매 중위가에서 청약홈 최고 분양가를 뺀 추정값',
      detail
        ? '미분양·인허가·착공 통계는 미포함. 분양가 밴드는 분양단지 분양가 1순위 기준(공공분양 제외, 공고 이후 시세 변동 반영, 1.5% 보수 보정, 1km 밖 단지 입지 할인, 1km 안 분양이 없으면 신축 시세 절반 반영(84㎡는 지역 시세 차이 보정), 전매가가 평균 분양가보다 낮은 단지는 전매가 적용, 상·하단 ±5%)으로 산정했고 대상지 상품·브랜드·세대수는 미반영'
        : '인구·세대, 미분양, 인허가 등 통계와 적정 분양가 검토는 미포함',
    ]);

    reportStep('기초자료 준비 중… 파일 저장');
    await pres.writeFile({ fileName: `시장조사 ${detail ? '상세' : '기초'}자료_${d2.replace(/\s/g, '')}_${d3}_${today.replace(/\./g, '')}.pptx` });
    status(
      `${detail ? '상세' : '기초'}자료 PPT를 만들었어요. (반경 ${radTxt} ${pick.length}개 단지, ${tier}${tierNote}, 주변 분양 ${sales.length}건)${detail && SM_MISS ? ' 지도 자료 서버가 응답하지 않아 입지현황 지도 쪽은 빠졌어요.' : ''}`,
    );
  } catch (e) {
    status((detail ? '상세' : '기초') + '자료 PPT를 만들지 못했어요: ' + (e.message || e.msg || e), true);
  }
  reportBtns(true);
  recompute();
}

/* ===== src/52-report-offi.js ===== */
// 오피스텔 시장조사 PPT (기초자료·상세자료)
// 오피스텔 시장조사 기초자료 PPT: 대상지 반경 오피스텔(최근 1년, 없으면 2년 실거래) + 주변 오피스텔 분양(청약홈).
// 아파트와 달리 평당가는 '전용면적' 기준이다(오피스텔은 전용률이 낮아 공급면적 환산을 하지 않음). 면적은 전용 소수점 버림.
async function makeOffiReport(detail) {
  if (!S.center) return status('먼저 주소를 검색해 대상지를 정해 주세요.', true);
  if (!KEY) return status('국토부 인증키를 입력한 뒤 눌러 주세요.', true);
  reportBtns(false);
  try {
    const { reg, code5, d1, d2, d3 } = await reportRegion('오피스텔 기초자료');
    const cut1 = ymdAgo(12),
      cut2 = ymdAgo(24),
      tok = ++S.token;
    const steps = [500, 1000, 2000, 3000].filter(v => v >= S.rad);
    if (!steps.length) steps.push(S.rad);
    let radUsed = steps[0],
      found = [];
    for (const R of steps) {
      // 비교 오피스텔이 3곳 미만이면 반경을 넓힌다 (최대 3km)
      radUsed = R;
      reportStep(`오피스텔 기초자료 준비 중… 반경 ${radiusTxt(R)} 실거래 조회`);
      const codes = await regionsAround(S.center, R),
        err = await ensureOffi(codes, 24);
      if (err) throw new Error(offiErrText(err));
      reportStep(`오피스텔 기초자료 준비 중… 반경 ${radiusTxt(R)} 위치 확인`);
      found = (await locateOffi(codes, tok, cut2, R)).out.filter(i => passYear(i.g));
      if (tok !== S.token) throw new Error('다른 검색이 시작돼 만들기를 멈췄어요. 다시 눌러 주세요.');
      if (found.length >= 3) break;
    }
    if (!found.length)
      throw new Error(`반경 ${radiusTxt(radUsed)} 안에 ${S.oyear ? '준공 ' + S.oyear + '년 이내 ' : ''}최근 2년 거래된 오피스텔이 없어요.`);
    let pick = found.slice().sort((a, b) => a.d - b.d);
    const cutN = pick.length > 30 ? pick.length - 30 : 0;
    pick = pick.slice(0, 30);
    await fillBld(
      pick.map(r => r.g).filter(g => BLD[obkey(g)] === undefined),
      obkey,
      fetchOffiBld,
      '오피스텔 기초자료 준비 중… 건물 정보(호수·층수)',
    );
    const rows = pick.map(it => {
      const g = it.g,
        all = g.trades.filter(t => t[0] >= cut2),
        t1 = all.filter(t => t[0] >= cut1),
        b = BLD[obkey(g)];
      return {
        g,
        d: it.d,
        all,
        tr: t1.length ? t1 : all,
        span: t1.length ? 1 : 2,
        year: (b && b[1]) || g.by || 0,
        hh: (b && b[0]) || 0,
        up: (b && b[2]) || 0,
        dn: (b && b[3]) || 0,
      };
    });
    // 주변 분양 (청약홈 오피스텔·도시형·생활숙박): 최근 2년, 반경 3km 이내 → 없으면 같은 시·군 가까운 순 3건
    reportStep('오피스텔 기초자료 준비 중… 주변 분양 단지 확인');
    const {
      sales,
      note: saleNote,
      far: saleFar,
      noGeo,
      RTxt: saleRTxt,
    } = await nearbySales(OSIDO[code5.slice(0, 2)] || d1.slice(0, 2), d2.split(' ')[0], cut2, radUsed);
    reportStep('오피스텔 기초자료 준비 중… PPT 작성');
    await loadPptLib();
    const pres = new PptxGenJS();
    pres.layout = 'LAYOUT_WIDE';
    pres.title = detail ? '오피스텔 시장조사 상세자료' : '오피스텔 시장조사 기초자료';
    const K0 = reportKit(pres, '국토교통부 실거래가 공개시스템, 건축물대장, 청약홈');
    const { F, NAVY, INK, MUTE, GOLDBG, WARN, LX, LW, today, n, TH, cell, tbl, page, kpi } = K0;
    const ppy = t => t[3] / (t[1] / PY),
      radTxt = radiusTxt(radUsed),
      radAsk = radiusTxt(S.rad),
      area = `${d1} ${d2} ${d3}`.trim();
    const shortN = s => (s.length > 14 ? s.slice(0, 14) + '…' : s);
    const pairs1 = rows.flatMap(r => r.all.filter(t => t[0] >= cut1).map(t => [r, t])),
      pairs0 = rows.flatMap(r => r.all.filter(t => t[0] < cut1).map(t => [r, t]));
    const mp1 = pairs1.length ? med(pairs1.map(([r, t]) => ppy(t))) : null,
      mp0 = pairs0.length ? med(pairs0.map(([r, t]) => ppy(t))) : null,
      chg = mp1 && mp0 ? (mp1 / mp0 - 1) * 100 : null;
    const chgTxt = chg == null ? '비교 불가' : (chg >= 0 ? '+' : '') + chg.toFixed(1) + '%';
    const bandSt = b => {
      const v = pairs1.filter(([r, t]) => t[1] >= b.a && t[1] < b.b);
      return v.length ? { b, cnt: v.length, med: med(v.map(([r, t]) => t[3])), ppy: med(v.map(([r, t]) => ppy(t))) } : null;
    };
    const top2 = OBANDS.slice(1)
      .map(bandSt)
      .filter(Boolean)
      .sort((a, b) => b.cnt - a.cnt)
      .slice(0, 2);
    const sumOf = r => {
      const b = dominant(r.tr, true),
        am = b.v.map(t => t[3]);
      return { type: b.k, cnt: b.v.length, med: med(am), max: Math.max(...am), min: Math.min(...am), ppy: med(b.v.map(ppy)) };
    };
    // 표지
    reportStep('오피스텔 기초자료 준비 중… 위치도 작성');
    const mapPts = rows.slice(0, 30),
      salePts = sales.slice(0, 8),
      mi = await reportMaps(
        S.center,
        mapPts.map(r => ({ lat: r.g.p[0], lon: r.g.p[1] })),
        salePts.map(x => ({ lat: x.lat, lon: x.lon })),
        OSIDO[code5.slice(0, 2)],
      );
    coverSlide(
      K0,
      `오피스텔\n시장조사 ${detail ? '상세자료' : '기초자료'}`,
      area,
      [
        ['대상지', S.center.label || area, 4.6],
        ['조사 범위', `반경 ${radTxt} 오피스텔 ${found.length}곳 중 ${rows.length}곳`, 4.9],
        ['주변 분양', `${sales.length}건`, 2],
      ],
    );
    let sl;
    // 요약
    const bLab = x => x.b.t.replace(/\s*\(.*\)/, '');
    sl = page(
      mp1
        ? `반경 ${radTxt} 오피스텔 ${rows.length}곳, 최근 1년 ${n(pairs1.length)}건 · 전용 평당가 중위 ${n(mp1)}만원 (직전 1년 대비 ${chgTxt})`
        : `반경 ${radTxt} 오피스텔 ${rows.length}곳, 최근 1년 실거래 없음`,
      'EXECUTIVE SUMMARY',
    );
    const kw = 2.9,
      kg = 0.21;
    kpi(sl, LX, 1.4, kw, '대상 오피스텔', `${rows.length}곳`, `반경 ${radTxt} 내 ${found.length}곳 중`);
    kpi(sl, LX + (kw + kg), 1.4, kw, '최근 1년 거래', `${n(pairs1.length)}건`, `직전 1년 ${n(pairs0.length)}건 · 평당가 ${chgTxt}`);
    for (let i = 0; i < 2; i++) {
      const x = top2[i];
      kpi(
        sl,
        LX + (kw + kg) * (2 + i),
        1.4,
        kw,
        x ? `${bLab(x)} ${x.b.t.replace(/^[^(]*/, '')} 중위가` : '다음 면적대',
        x ? `${n(x.med)}만원` : '-',
        x ? `최근 1년 ${x.cnt}건 · 전용 평당 ${n(x.ppy)}만원` : '거래 없음',
      );
    }
    const bars = rows
      .filter(r => r.tr.length)
      .map(r => ({ name: shortN(r.g.name), v: Math.round(sumOf(r).ppy) }))
      .sort((a, b) => b.v - a.v)
      .slice(0, 10)
      .reverse();
    const nAllB = rows.filter(r => r.tr.length).length,
      noT = rows.filter(r => !r.tr.length);
    const barNote =
      '건물별 주력 전용면적(거래가 가장 많은 면적)의 중위 전용 평당가. 면적이 다른 건물끼리 같은 단위로 비교하기 위한 기준' +
      (noT.length
        ? ` 최근 2년 거래가 없는 ${noT.length}개 건물은 제외: ${noT
            .slice(0, 4)
            .map(r => shortN(r.g.name))
            .join(', ')}${noT.length > 4 ? ' 외 ' + (noT.length - 4) + '개' : ''}.`
        : '') +
      (nAllB > 10 ? ` 상위 10개만 표시(전체 ${nAllB}개).` : '');
    barBlock(K0, sl, { title: '오피스텔별 전용 평당가 (주력 면적 중위, 만원)', name: '전용 평당가', bars, note: barNote });
    criteriaBox(K0, sl, [
      `범위: 대상지 반경 ${radTxt} 안 오피스텔 (선택 반경 ${radAsk}${radUsed > S.rad ? ', 비교 대상이 3곳 미만이라 확대' : ''})`,
      '실거래: 건물별 최근 1년, 없으면 최근 2년 (국토부 오피스텔 매매 신고 자료)',
      '면적·평당가: 전용면적 기준 (소수점 버림). 오피스텔은 전용률이 낮아 공급면적으로 환산하지 않음',
      `연차: ${S.oyear ? '준공 ' + S.oyear + '년 이내만 포함' : '준공연도 제한 없음'}`,
      `면적대: ${OBANDS.slice(1)
        .map(b => b.t)
        .join(' / ')}`,
      `차트: 주력 면적 중위 평당가${noT.length ? ', 거래 없는 ' + noT.length + '개 제외' : ''}${nAllB > 10 ? ', 상위 10개만' : ''}`,
      `분양: 청약홈 최근 2년 공고, 반경 ${saleRTxt} 이내 ${saleFar ? '없음 → 같은 시·군 가까운 순 ' : ''}${sales.length}건`,
    ]);
    // 위치도
    locationSlide(K0, {
      mi,
      pts: mapPts.map(r => ({ name: r.g.name, year: r.year, d: r.d })),
      salePts,
      noun: '오피스텔',
      unit: '곳',
      josa: '이',
      colName: '오피스텔',
      listRef: '요약표',
      restTxt: (k, m) => `${k}번 이후 ${m}곳은 요약표 참조`,
    });
    if (detail) await addDetailSlides(Object.assign({ reg, d2, d3, sido: OSIDO[code5.slice(0, 2)] }, K0));
    // 추이
    const ms = recentMonths(24);
    trendSlide(K0, {
      ms,
      vals: rows.flatMap(r => r.all.map(t => [t[0], ppy(t)])),
      pLabel: '전용 평당가',
      title: mp1
        ? `최근 12개월 중위 전용 평당가 ${n(mp1)}만원, 직전 12개월 대비 ${chgTxt} · 월평균 거래 ${(pairs1.length / 12).toFixed(1)}건`
        : '최근 2년 거래 추이',
    });
    // 오피스텔 요약표
    const sumHead = ['오피스텔', '거리', '준공', '호(실)수', '층수', '주력 전용', '건수', '중위가', '최고가', '최저가', '전용 평당가', '기간'].map(
        t => TH(t),
      ),
      sumW = [2.7, 0.7, 0.6, 0.85, 1.0, 0.9, 0.65, 1.0, 1.0, 1.0, 1.1, 0.73];
    const sumRows = rows.map((r, i) => {
      const m = sumOf(r);
      return [
        cell(`${i + 1}. ${r.g.name}`, { align: 'left', bold: true }),
        cell(distTxt(r.d)),
        cell(r.year || '-'),
        cell(r.hh ? n(r.hh) : '-'),
        cell(r.up ? (r.dn ? `B${r.dn}/` : '') + r.up + 'F' : '-'),
        cell(m.type + '㎡'),
        cell(m.cnt),
        cell(n(m.med), { bold: true, color: NAVY, fill: { color: GOLDBG } }),
        cell(n(m.max)),
        cell(n(m.min)),
        cell(n(m.ppy), { bold: true }),
        cell(r.span + '년'),
      ];
    });
    comparablePages(K0, {
      head: sumHead,
      rows: sumRows,
      colW: sumW,
      title: i => `대상 ${rows.length}곳 요약: 전용 평당가 ${rangeTxt(n, rows.map(r => sumOf(r).ppy))}만원${i ? ' (계속)' : ''}`,
      note: '단위: 만원 · 전용면적은 소수점 버림 · 주력 전용은 거래가 가장 많은 면적 · 평당가는 전용면적 기준 · 호(실)수·층수는 건축물대장(업무시설 동 합산)',
    });
    // 오피스텔별: 한 쪽에 한 곳
    for (const r of rows.slice(0, 20)) {
      const g = r.g,
        m = sumOf(r);
      sl = page(`${g.name}: 전용 ${m.type}㎡ 중위 ${n(m.med)}만원, 전용 평당 ${n(m.ppy)}만원`, 'BUILDING PROFILE');
      profileLine(K0, sl, [
        r.year ? `${r.year}년 준공` : '준공연도 미확인',
        r.hh ? n(r.hh) + '호(실)' : '',
        r.up ? (r.dn ? `지하${r.dn}/` : '') + `지상${r.up}층` : '',
        `${g.umd} ${g.jibun}`,
        `대상지에서 ${distTxt(r.d)}`,
        `최근 ${r.span}년 거래 ${r.tr.length}건`,
      ]);
      const types = [...groupByArea(r.tr).entries()]
        .sort((a, b) => b[1].length - a[1].length)
        .slice(0, 5)
        .sort((a, b) => a[0] - b[0]);
      const tA = types.slice().sort((a, b) => b[1].length - a[1].length)[0][0],
        tB = (types.filter(x => x[0] !== tA).sort((a, b) => b[1].length - a[1].length)[0] || [null])[0];
      profileBody(
        K0,
        sl,
        r,
        { types, ga: groupByArea(r.all), tA, tB, ms, ppy },
        {
          typeTitle: `전용면적별 요약 (최근 ${r.span}년, 만원)`,
          pyHead: '전용(평)',
          pyOf: kk => (kk / PY).toFixed(1) + '평',
          recentHead: '전용',
          recentArea: t => `${t[1]}㎡ (${(t[1] / PY).toFixed(1)}평)`,
          aPrefix: '전용 ',
          pLabel: '전용 평당가',
        },
      );
    }
    // 주변 분양
    const ymNow = S.asOf.getFullYear() * 100 + S.asOf.getMonth() + 1,
      saleRows = [],
      saleMods = []; // 상세자료 분양가 밴드용: 오피스텔 분양 단지의 주택형별 (전용㎡, 최고 분양가)
    for (const x of sales) {
      const r0 = x.r0,
        rid = rowId(r0);
      let top = '-',
        pp = '-',
        cr = '-';
      try {
        const [mdl, cmp] = await saleData(rid, true);
        if (Array.isArray(mdl) && mdl.length && mdl[0].LTTOT_TOP_AMOUNT !== undefined) {
          const m0 = mdl.slice().sort((a, b) => (+b.SUPLY_HSHLDCO || 0) - (+a.SUPLY_HSHLDCO || 0))[0],
            amt = +String(m0.LTTOT_TOP_AMOUNT).replace(/,/g, ''),
            su = parseFloat(m0.SUPLY_AR);
          if (amt) {
            top = `${m0.HOUSE_TY || ''} · ${n(amt)}`;
            if (su > 0) pp = n(amt / (su / PY));
          }
        } else if (Array.isArray(mdl) && mdl.length && mdl[0].EXCLUSE_AR !== undefined) {
          const ak = Object.keys(mdl[0]).find(k => /AMOUNT/.test(k) && !/SUBSCRPT|REQST/.test(k)),
            m0 = mdl.slice().sort((a, b) => (+b.SUPLY_HSHLDCO || 0) - (+a.SUPLY_HSHLDCO || 0))[0],
            amt = ak ? +String(m0[ak]).replace(/,/g, '') : 0,
            ex = parseFloat(m0.EXCLUSE_AR);
          if (amt && ex > 0) {
            top = `전용 ${fl2(ex)}㎡ · ${n(amt)}`;
            pp = n(amt / (ex / PY));
          }
          if (/오피스텔/.test(typeOf(r0)) && ak)
            for (const m of mdl) {
              const a1 = +String(m[ak]).replace(/,/g, ''),
                e1 = parseFloat(m.EXCLUSE_AR);
              if (a1 > 0 && e1 > 0) saleMods.push({ x, ex: e1, amt: a1 });
            }
        }
        cr = compRatio(cmp, true);
      } catch (e) {}
      saleRows.push(saleCells(K0, saleRows.length, x, ymNow, top, pp, cr, [cell(typeOf(r0) || '-')]));
    }
    sl = page(`반경 ${saleFar ? '밖 ' : saleRTxt + ' 내 '}최근 2년 오피스텔·도시형·생활숙박 분양 ${sales.length}건`, 'NEW SUPPLY');
    sl.addText(
      `주변 분양 사례 (청약홈 · 위치도의 알파벳 · ${saleFar ? '반경 ' + saleRTxt + ' 안에는 없어 같은 시·군 가까운 순 ' + sales.length + '건' : '반경 ' + saleRTxt + ' 이내 가까운 순'} · 분양가는 공급세대가 가장 많은 주택형의 최고가, 평당가는 분양가÷전용면적, 만원)`,
      { x: LX, y: 1.4, w: LW, h: 0.26, fontFace: F, fontSize: 10.5, bold: true, color: INK, margin: 0, isTextBox: true },
    );
    if (saleRows.length) {
      tbl(
        sl,
        [
          [
            '',
            '모집공고일',
            '단지명',
            '유형',
            '공급위치',
            '거리',
            '실수',
            '입주예정',
            '상태',
            '분양가 (주택형·최고가)',
            '전용 평당가',
            '경쟁률',
          ].map(TH),
        ].concat(saleRows),
        LX,
        1.7,
        LW,
        [0.4, 0.9, 1.9, 0.9, 1.9, 0.6, 0.55, 0.75, 0.65, 1.5, 0.9, 1.28],
        8.5,
        0.28,
      );
      const nt = [
        sales.some(x => x.approx) ? '~ 표시는 지구·동 중심 기준의 개략 거리' : '',
        noGeo.length ? `위치를 찾지 못해 제외한 분양 공고 ${noGeo.length}건` : '',
        '오피스텔은 분양권 전매 실거래 공개 자료가 없어 미반영',
      ]
        .filter(Boolean)
        .join(' · ');
      sl.addText(nt, {
        x: LX,
        y: 1.7 + 0.28 * (saleRows.length + 1) + 0.12,
        w: LW,
        h: 0.2,
        fontFace: F,
        fontSize: 8,
        color: WARN,
        margin: 0,
        isTextBox: true,
      });
    } else
      sl.addText(saleNote || '조건에 맞는 분양 단지 없음', {
        x: LX,
        y: 1.7,
        w: LW,
        h: 0.28,
        fontFace: F,
        fontSize: 10,
        color: MUTE,
        margin: 0,
        isTextBox: true,
      });
    if (detail) {
      // 분양가 포지션 (상세자료): 오피스텔 분양가 밴드 확정 기준(2026-12-02, officetel-sale-price-band 스킬과 동일)
      // 1순위 같은 생활권 최근 분양 오피스텔 분양가(같은 타입대끼리, 전용평당가 기준) → 기준안(입지 할인 없음)
      // 상단 +5%, 하단 −7%(하락장 위험 반영). 59는 같은 단지 84보다 전용평당가 약 5% 높게 연동.
      // 분양권 웃돈이 확인된 지역만 3~4% 상향하는데, 오피스텔 분양권 전매는 공개 자료가 없어 사이트에서는 상향하지 않는다.
      const isSeoul = code5.slice(0, 2) === '11';
      const STEPS = isSeoul ? [500, 700, 3000] : [3000]; // 서울: 같은 역 500m → 700m → 인접 역(보정 필요)
      const GR = [
        { k: 84, t: '84 (아파텔)', a: 75, b: 86, r5: 500 },
        { k: 59, t: '59', a: 50, b: 66, r5: 500 },
        { k: 'S', t: '수익형 (전용 20~40㎡)', a: 18, b: 40, r5: 100 },
      ];
      const r10 = v => Math.round(v / 10) * 10;
      const bandG = G => {
        const inG = saleMods.filter(m => m.ex >= G.a && m.ex < G.b);
        let use = [],
          R = STEPS[0];
        for (const st of STEPS) {
          R = st;
          const ids = new Map();
          for (const m of inG.filter(m => m.x.d <= st)) {
            const id = rowId(m.x.r0),
              o = ids.get(id);
            if (!o || m.amt > o.amt) ids.set(id, m); // 단지별 그 타입대 최고 분양가
          }
          use = [...ids.values()];
          if (use.length >= 3) break;
        }
        const tr = rows
          .filter(r => r.year && S.asOf.getFullYear() - r.year <= 5)
          .flatMap(r => r.all.filter(t => t[0] >= cut1 && t[1] >= G.a && t[1] < G.b));
        const exAll = use.length ? use.map(m => m.ex) : tr.map(t => t[1]);
        return {
          G,
          R,
          n: use.length,
          mid: use.length ? med(use.map(m => m.amt / (m.ex / PY))) : null,
          ex: exAll.length ? med(exAll) : (G.a + G.b) / 2,
          ref: tr.length ? med(tr.map(ppy)) : null,
          refN: tr.length,
          via: '',
        };
      };
      const BB = GR.map(bandG),
        b84 = BB[0],
        b59 = BB[1];
      if (b59.mid == null && b84.mid != null) {
        b59.mid = b84.mid * 1.05;
        b59.via = '84연동';
      }
      if (b84.mid == null && b59.mid != null) {
        b84.mid = b59.mid / 1.05;
        b84.via = '59연동';
      }
      const amtOf = (v, B) => Math.round((r10(v) * (B.ex / PY)) / B.G.r5) * B.G.r5;
      const eok = v => (v >= 10000 ? (v / 10000).toFixed(2) + '억' : n(v) + '만');
      const ok = BB.filter(B => B.mid != null);
      const lead = ok[0];
      sl = page(
        lead
          ? `${lead.G.k === 'S' ? '수익형' : lead.G.k + '타입'} 분양가 기준안 ${eok(amtOf(lead.mid, lead))}원 (전용 평당 ${n(r10(lead.mid))}만원), 범위 ${eok(amtOf(lead.mid * 0.93, lead))}~${eok(amtOf(lead.mid * 1.05, lead))}원`
          : '오피스텔 분양가 밴드는 주변 분양 사례 부족으로 산출 불가',
        'PRICING BAND',
      );
      const rTxt = B => (isSeoul ? (B.R <= 700 ? `반경 ${radiusTxt(B.R)}` : `반경 3km(인접 역, 역 차이 보정 필요)`) : `반경 ${radiusTxt(B.R)}`);
      const head = ['타입', '구분', '전용 평당가', '호실당 금액', '산정 근거'].map(TH);
      const body = [];
      for (const B of BB) {
        if (B.mid == null && B.ref == null) continue;
        const pyTxt = `전용 ${(B.ex / PY).toFixed(2)}평`;
        const midNote =
          B.via === '84연동'
            ? '59 분양 사례 없음 → 84 기준안 전용평당가 +5% 연동'
            : B.via === '59연동'
              ? '84 분양 사례 없음 → 59 기준안 전용평당가 ÷1.05 연동'
              : `${rTxt(B)} 최근 2년 오피스텔 분양 ${B.n}개 단지 최고 분양가(전용평당)${B.n > 1 ? ' 중위값' : ''}, 입지 할인 없음${B.n < 3 ? ' · 사례 3개 미만(참고용)' : ''}`;
        const line = (lab, v, note, hl, first) => [
          cell(first ? B.G.t : '', { bold: true, color: NAVY }),
          cell(lab, hl ? { bold: true } : {}),
          cell(v ? n(r10(v)) : '-', hl && v ? { bold: true } : {}),
          cell(v ? n(amtOf(v, B)) : '-', hl && v ? { bold: true, fill: { color: GOLDBG } } : {}),
          cell(note, { align: 'left' }),
        ];
        if (B.mid != null) {
          body.push(line('상단', B.mid * 1.05, `기준안 +5% · ${pyTxt}`, false, true));
          body.push(line('기준안', B.mid, midNote, true, false));
          body.push(line('하단', B.mid * 0.93, '기준안 −7% (오피스텔 하락장 위험 반영)', false, false));
        }
        body.push(
          line(
            '참고: 신축',
            B.ref,
            B.ref != null ? `반경 ${radTxt} 준공 5년 이내 오피스텔 최근 1년 실거래 중위 전용평당가 (${B.refN}건) · 하단 참고선` : '반경 안 준공 5년 이내 같은 타입대 실거래 없음',
            false,
            B.mid == null,
          ),
        );
      }
      if (body.length)
        tbl(sl, [head].concat(body), LX, 1.45, LW, [1.75, 1.0, 1.15, 1.25, 7.03], 9.5, 0.27);
      else
        sl.addText('주변 분양 사례와 신축 실거래가 모두 없어 밴드를 잡지 못함', {
          x: LX,
          y: 1.5,
          w: LW,
          h: 0.28,
          fontFace: F,
          fontSize: 10,
          color: MUTE,
          margin: 0,
          isTextBox: true,
        });
      sl.addText(
        [
          `기준: 같은 생활권 최근 2년 분양 오피스텔 분양가(1순위, 같은 타입대끼리, 입지 할인 없음) → 상단 +5%, 하단 −7%. 비교 반경 ${isSeoul ? '서울은 같은 역 500m → 700m → 인접 역 순' : '같은 지구·생활권 3km'}, 사례 3개 이상인 첫 단계 사용`,
          '평당가는 전용면적 기준(전용평 소수 둘째자리). 청약홈 오피스텔 자료에는 계약면적이 없어 계약평당가·전용률은 모집공고 확인 필요. 금액은 59·84 500만원, 수익형 100만원 단위 반올림',
          '오피스텔 분양권 전매는 공개 자료가 없어 2순위 검증과 웃돈 지역 3~4% 상향은 미적용. 상향 여부는 현장 웃돈·마이너스 프리미엄 확인 후 판단',
          '교차 검증은 별도 확인: 84는 같은 역 500m권 아파트 59 총액의 85~100%, 59는 아파트 59의 70~85%, 수익형은 같은 역 300~500m 월세 수익률(사이트 전월세 미수집)',
          '보정 미반영: 역 직결·도보 거리, 주차(호실당 1대 이상 여부), 발코니·평면, 주상복합·브랜드, 분양가 포함 옵션, 계약금·중도금 조건, 층구간 차등(저층부 제외 여부는 별도 확인)',
        ].map((t, i, a) => ({ text: t, options: { bullet: true, breakLine: i < a.length - 1 } })),
        {
          x: LX,
          y: Math.min(1.45 + 0.27 * (body.length + 1) + 0.2, 5.3),
          w: LW,
          h: 1.6,
          fontFace: F,
          fontSize: 9,
          color: MUTE,
          margin: 0,
          valign: 'top',
          paraSpaceAfter: 4,
          isTextBox: true,
          fit: 'shrink',
        },
      );
    }
    // 기준과 한계
    methodSlide(K0, [
      `조사 범위: 대상지 반경 ${radTxt} 안에서 최근 2년 거래가 있는 오피스텔 ${found.length}곳${radUsed > S.rad ? ` (선택 반경 ${radAsk}에서 3곳 미만이라 확대)` : ''}${cutN ? `, 가까운 30곳만 사용` : ''}`,
      '오피스텔은 단지 목록이 없어 실거래 신고의 (읍면동·지번·건물명)으로 건물을 묶고, 신고 지번을 지도 좌표로 변환해 반경 판정. 좌표 변환 불가 건물은 누락될 수 있고, 신고 명칭 차이로 같은 건물이 둘로 나뉘거나 한 지번의 다른 건물과 합쳐질 수 있음',
      '실거래는 국토교통부 신고 자료, 해제 거래와 직거래 제외. 최근 두 달은 신고 기한(계약 후 30일)으로 건수가 늘 수 있음. 주거용·업무용 구분 없음',
      '면적·평당가는 전용면적 기준. 오피스텔은 전용률이 낮아(대개 50~60%대) 계약·공급면적 기준 평당가와 차이가 크고, 아파트 평당가와 직접 비교 불가',
      '호(실)수·층수·준공연도는 건축물대장(표제부) 업무시설 동 기준, 미확인 항목은 공란(준공연도는 실거래 신고값으로 보충)',
      '분양은 청약홈 오피스텔·도시형생활주택·민간임대·생활숙박시설 공고 기준, 위치는 공급위치 주소를 좌표로 변환한 값이라 실제와 다를 수 있음. 오피스텔 분양권 전매 실거래는 공개 자료가 없어 미포함',
      detail
        ? '전월세·임대수익률, 공급(착공·준공) 물량은 미포함. 분양가 밴드는 오피스텔 확정 기준(분양 사례 1순위, 상단 +5%·하단 −7%)으로 산정했고 대상지 상품·주차·옵션·층구간은 미반영'
        : '전월세·임대수익률, 인구·세대, 공급(착공·준공) 물량, 적정 분양가 검토는 미포함',
    ]);
    reportStep('오피스텔 기초자료 준비 중… 파일 저장');
    await pres.writeFile({
      fileName: `오피스텔 시장조사 ${detail ? '상세' : '기초'}자료_${d2.replace(/\s/g, '')}_${d3}_${today.replace(/\./g, '')}.pptx`,
    });
    status(`오피스텔 ${detail ? '상세' : '기초'}자료 PPT를 만들었어요. (반경 ${radTxt} ${rows.length}곳, 주변 분양 ${sales.length}건)${detail && SM_MISS ? ' 지도 자료 서버가 응답하지 않아 입지현황 지도 쪽은 빠졌어요.' : ''}`);
  } catch (e) {
    status('오피스텔 ' + (detail ? '상세' : '기초') + '자료 PPT를 만들지 못했어요: ' + (e.message || e.msg || e), true);
  }
  reportBtns(true);
  // 만드는 동안 유형을 바꿨으면 그 유형 화면을, 목록 조회가 끊겼으면 다시 조회한다
  if (S.asset === 'offi' && OF.loading) refresh(false);
  else recompute();
}

/* ===== src/70-apt-view.js ===== */
// 아파트 모드: 반경 안 단지 목록 갱신·정렬
/* ---------- 주변 단지 ---------- */
// 반경 안 전체 단지(S.base)에서 세대수·준공 필터를 통과한 단지만 S.list로 둔다.
// 세대수·준공연도를 아직 못 불러온 단지는 확인될 때까지 보여 주고, 조회가 끝났는데도 값이 없으면 필터가 켜진 동안 뺀다.
function passFilter(c) {
  if (!S.hhMax && !S.ageMax) return true;
  const b = BLD[bkey(c)],
    y = (b && b[1]) || BY.get(c.id) || 0,
    hh = (b && b[0]) || 0;
  if (S.hhMax && (b !== undefined || hh) && (!hh || hh > S.hhMax)) return false;
  if (S.ageMax && (b !== undefined || y) && (!y || S.asOf.getFullYear() - y > S.ageMax)) return false;
  return true;
}
function setList(arr) {
  S.base = arr;
  S.list = arr.filter(i => passFilter(C[i.id]));
}
function nearby(lat, lon, rad) {
  const dl = (rad / 111320) * 1.05,
    dn = dl / Math.cos((lat * Math.PI) / 180),
    out = [];
  for (const c of C) {
    if (Math.abs(c.lat - lat) > dl || Math.abs(c.lon - lon) > dn) continue;
    const d = hav(lat, lon, c.lat, c.lon);
    if (d <= rad) out.push({ id: c.id, d });
  }
  return out.sort((a, b) => a.d - b.d);
}
async function refresh(fit) {
  if (!S.center) return;
  staleReset();
  bldReset();
  trimRegions();
  if (S.asset === 'offi') return refreshOffi(fit);
  if (isLC()) return refreshLC(fit);
  const tok = ++S.token;
  setList(nearby(S.center.lat, S.center.lon, S.rad));
  renderList();
  if (S.hasData) {
    S.liveErr = null;
    status('주변 시군구 확인 중…');
    const around = await regionsAround(S.center, S.rad + 500);
    if (tok !== S.token) return;
    if (!around.size) {
      status('이 위치의 시군구를 확인하지 못했어요. (지원 지역: 수도권·광역시·충북·충남·경남)', true);
      return;
    }
    if (await ensureDynComplexes(around, tok)) {
      if (tok !== S.token) return;
      setList(nearby(S.center.lat, S.center.lon, S.rad));
      renderList();
    }
    if (S.liveErr) {
      status(liveErrText(S.liveErr), true);
      return;
    }
    status('실거래 조회 중…');
    // 반경 안에 목록에 있는 단지가 하나도 없으면(신도시 등) 주변 시군구 거래로 찾아본다
    const codes = S.base.length ? new Set(S.base.map(i => C[i.id].code)) : around;
    await ensureTrades(codes);
    if (tok !== S.token) return;
    if (await addUnmatched(codes, tok)) {
      if (tok !== S.token) return;
      setList(nearby(S.center.lat, S.center.lon, S.rad));
    }
    if (S.liveErr) status(liveErrText(S.liveErr), true);
    else status('');
  } else status('아래에 국토부 인증키를 입력하면 시세가 표시돼요.');
  recompute();
  if (fit && circle) map.setBounds(circle.getBounds());
  loadBld(tok);
  loadExtras(tok);
}
function recompute() {
  if (S.asset === 'offi') return recomputeOffi();
  if (isLC()) return recomputeLC();
  S.list = S.base.filter(i => passFilter(C[i.id]));
  S.sum = new Map(S.list.map(i => [i.id, summarize(i.id)]));
  const key = i => {
    const s = S.sum.get(i.id);
    return s ? s : null;
  };
  if (S.sort === 'price') S.list.sort((a, b) => (key(b) || { val: -1 }).val - (key(a) || { val: -1 }).val);
  else if (S.sort === 'cnt') S.list.sort((a, b) => (key(b) || { n: -1 }).n - (key(a) || { n: -1 }).n);
  else S.list.sort((a, b) => a.d - b.d);
  renderList();
  renderPins();
  if (S.sel != null) renderDetail();
}

/* ===== src/72-apt-dyn.js ===== */
// 아파트 모드를 광역시·지방(충북·충남·경남 등)으로: 정적 단지 목록(수도권)에 없는 시군구는 최근 1년 실거래에서 단지를 모아
// '시도 시군구 동 지번'을 좌표로 바꿔 단지 목록에 더한다. 월별 실거래·좌표는 이미 저장하는 것을 재사용한다.
async function ensureDynComplexes(codes, tok) {
  const todo = [...codes].filter(c => !STATIC.has(c) && !DYN.has(c) && OSIDO[c.slice(0, 2)]);
  if (!todo.length) return false;
  for (const code of todo) {
    if (tok !== S.token) return false;
    const label = OREGN.get(code) || code,
      uniq = new Map();
    let err = null,
      k = 0;
    const jobs = [];
    for (const f of [code].concat(LEGACY[code] || [])) for (const ym of monthList(12)) jobs.push([f, ym]);
    await pool(jobs, 3, async ([f, ym]) => {
      if (err) return;
      try {
        for (const r of await cachedMonth('apt', f, ym, () => aptRows(f, ym))) {
          const key = f + '|' + r[0] + '|' + r[1] + '|' + r[2];
          if (r[1] && r[2] && !uniq.has(key)) uniq.set(key, { f, umd: r[0], jibun: r[1], name: r[2], by: r[7] });
        }
      } catch (e) {
        err = e;
      }
      status(`${label} 단지 목록을 만드는 중… 실거래 ${++k}/${jobs.length}개월 (처음 한 번만 오래 걸려요)`);
    });
    if (err) {
      S.liveErr = err;
      return false;
    }
    const list = [...uniq.values()],
      base = OREGN.get(code) || '';
    let n = 0;
    await pool(list, 4, async u => {
      if (tok !== S.token) return;
      u.p = await geocodeAddr((base + ' ' + u.umd + ' ' + u.jibun).replace(/\s+/g, ' ').trim());
      if (list.length > 20) status(`${label} 단지 위치 확인 중… ${++n}/${list.length} (처음 한 번만 오래 걸려요)`);
    });
    if (tok !== S.token) return false;
    const gu = base.split(' ').slice(1).join(' ');
    for (const u of list) {
      if (!u.p) continue;
      const c = { id: C.length, sido: OSIDO[code.slice(0, 2)] || '', gu, umd: u.umd, code: u.f, name: u.name, jibun: u.jibun, lat: u.p[0], lon: u.p[1], dyn: true };
      C.push(c);
      addIndex(c);
      if (u.by) BY.set(c.id, u.by);
    }
    DYN.add(code);
  }
  return true;
}

/* ===== src/73-apt-unmatched.js ===== */
// 단지 목록(complexes.json)에 없어 매칭되지 않은 실거래로 단지를 새로 만든다.
// 수도권은 정적 목록만 쓰기 때문에, 신축·소규모 단지(예: 상일동 고덕아르테스미소지움)가 목록에 없으면 지도에 뜨지 않았다.
// 미매칭 거래의 '시도 시군구 동 지번'을 좌표로 바꿔 단지로 더하고, 받아 둔 미매칭 거래를 그 단지로 옮긴다.
const UADDED = new Set(),
  UGEO_MAX = 150; // 한 번에 좌표를 찾는 최대 단지 수
async function addUnmatched(codes, tok) {
  if (!geocoder || !UNM.length) return false;
  const here = withLegacy(codes);
  const region = new Map();
  for (const c of C) if (!region.has(c.code)) region.set(c.code, [c.sido, c.gu]);
  const uniq = new Map();
  for (const u of UNM) {
    if (!here.has(u.f) || !u.jibun || !u.name || !STATIC.has(u.f) || !region.has(u.f)) continue;
    const key = u.f + '|' + u.umd + '|' + u.jibun + '|' + u.name;
    if (UADDED.has(key) || uniq.has(key)) continue;
    if (matchRow(u.f, u.umd, u.jibun, u.name) != null) continue;
    uniq.set(key, u);
  }
  const todo = [...uniq.entries()].slice(0, UGEO_MAX);
  if (!todo.length) return false;
  const pos = new Map();
  let n = 0;
  await pool(todo, 4, async ([key, u]) => {
    if (tok !== S.token) return;
    const [sido, gu] = region.get(u.f);
    pos.set(key, await geocodeAddr((sido + ' ' + gu + ' ' + u.umd + ' ' + u.jibun).replace(/\s+/g, ' ').trim()));
    if (todo.length > 20) status(`목록에 없는 단지 위치 확인 중… ${++n}/${todo.length}`);
  });
  if (tok !== S.token) return false;
  let added = 0;
  for (const [key, u] of todo) {
    const p = pos.get(key);
    if (p === undefined) continue; // 카카오 응답 실패는 다음 조회 때 다시 찾는다
    UADDED.add(key);
    if (!p) continue;
    const [sido, gu] = region.get(u.f);
    const c = { id: C.length, sido, gu, umd: u.umd, code: u.f, name: u.name, jibun: u.jibun, lat: p[0], lon: p[1], dyn: true, added: true };
    C.push(c);
    addIndex(c);
    if (u.by) BY.set(c.id, u.by);
    added++;
  }
  if (!added) return false;
  // 갖고 있던 미매칭 거래를 새 단지로 옮긴다 (월별 자료를 다시 받지 않는다)
  keepOnly(UNM, u => {
    const id = matchRow(u.f, u.umd, u.jibun, u.name);
    if (id == null) return true;
    push(LIVE, id, u.t);
    return false;
  });
  return true;
}

/* ===== src/80-offi.js ===== */
// 오피스텔 모드: 실거래 조회, 건물 위치 찾기, 목록·지도·상세
/* ---------- 오피스텔 (아파트와 별도 모드: 상단 [아파트|오피스텔] 버튼) ---------- */
// 오피스텔은 단지 목록이 없어서, 실거래 신고의 (시군구·읍면동·지번·건물명)으로 건물을 묶고 신고 지번을 좌표로 바꿔 지도에 올린다.
// 위치 변환은 느리므로 ① 읍면동 중심이 반경 근처인 동만 고르고 ② 그 동의 건물 지번만 변환하며 ③ 결과는 브라우저에 저장해 두 번째부터는 빠르다.
const OFFI_API = 'https://apis.data.go.kr/1613000/RTMSDataSvcOffiTrade/getRTMSDataSvcOffiTrade';
const OBANDS = [
  { k: 'all', t: '전체', a: 0, b: 1e9 },
  { k: 's', t: '~30㎡ (원룸형)', a: 0, b: 30 },
  { k: 'm', t: '30~60㎡ (투룸형)', a: 30, b: 60 },
  { k: 'l', t: '60~85㎡ (주거형)', a: 60, b: 85 },
  { k: 'xl', t: '85㎡~ (아파트형)', a: 85, b: 1e9 },
];
// 지원 시도: 수도권(SIDO_OF) + 광역시 + 지방 1차(충북·충남·경남). 실거래 단지 목록은 72-apt-dyn.js가 만든다.
const OSIDO = Object.assign({ 26: '부산', 27: '대구', 29: '광주', 30: '대전', 31: '울산', 36: '세종', 43: '충북', 44: '충남', 48: '경남' }, SIDO_OF);
const OFFI = new Map(),
  ODONE = new Set(),
  OPEND = new Map(),
  OREG = new Map(),
  OREGN = new Map();
const OF = { all: [], list: [], sum: new Map(), sel: null, dtype: null, ov: [], loading: false };
const yearOfG = g => {
  const b = BLD[obkey(g)];
  return (b && b[1]) || g.by || 0;
};
const passYear = g => !S.oyear || (yearOfG(g) > 0 && S.asOf.getFullYear() - yearOfG(g) <= S.oyear); // 준공연도 필터: N년 이내 (연도 모르면 제외)
const obandOf = () => OBANDS.find(b => b.k === S.band) || OBANDS[0];
const fl2 = a => Math.floor(a + 1e-6); // 전용면적은 소수점 버림으로 묶는다 (59.97→59, 84.97→84)
// 오피스텔 한 달치 → [읍면동, 지번, 건물명, 시군구명, 건축년도, 계약일, 전용㎡, 층, 만원, 직거래(1/0)] (해제 거래 제외)
const offiRow = o => {
  const amt = dealAmt(o),
    area = dealArea(o),
    ymd = dealYmd(o);
  if (!amt || !area || !ymd) return null;
  return [o.umdNm || '', o.jibun || '', o.offiNm || '', o.sggNm || '', +o.buildYear || 0, ymd, area, parseInt(o.floor, 10) || 0, amt, dealDirect(o)];
};
const offiRows = (f, ym) => rtMonth(OFFI_API, f, ym, offiRow);
async function offiMonth(f, ym) {
  // 한 달치를 끝까지 받은 뒤에만 반영 (중간 실패 시 중복 방지). 다 받았다는 표시는 ensureMonths가 한다.
  for (const [umd, jibun, nm, sgg, by, ymd, area, floor, amt, dir] of await cachedMonth('offi', f, ym, () => offiRows(f, ym))) {
    if (dir) continue; // 직거래는 시세 계산에서 뺀다
    const k = f + '|' + umd + '|' + jibun + '|' + nn(nm);
    let g = OFFI.get(k);
    if (!g) OFFI.set(k, (g = { key: k, code: f, umd, jibun, name: nm, sgg, by: 0, trades: [], p: undefined }));
    if (by) g.by = by;
    g.trades.push([ymd, area, floor, amt]);
  }
}
const ensureOffi = (codes, months) =>
  ensureMonths({
    codes,
    months: months || S.months,
    done: ODONE,
    pend: OPEND,
    run: offiMonth,
    progress: (n, tot) => status(`오피스텔 실거래 조회 중… ${n}/${tot}`),
  });
async function regionAt(lat, lon) {
  const k = lat.toFixed(3) + ',' + lon.toFixed(3);
  if (OREG.has(k)) return OREG.get(k);
  const b = await regionB(lat, lon);
  if (b === undefined) return null; // 조회 실패는 기억하지 않는다 (다음에 다시 조회)
  const v = b && b.code ? String(b.code).slice(0, 5) : null;
  if (v && !OREGN.has(v)) OREGN.set(v, (b.region_1depth_name + ' ' + b.region_2depth_name).trim());
  OREG.set(k, v);
  return v;
}
async function regionsAround(c, rad) {
  // 중심과 반경 둘레 8방향의 시군구 코드
  const pts = [[c.lat, c.lon]],
    dl = rad / 111320,
    dn = dl / Math.cos((c.lat * Math.PI) / 180);
  for (let a = 0; a < 8; a++) {
    const t = (a * Math.PI) / 4;
    pts.push([c.lat + dl * Math.sin(t), c.lon + dn * Math.cos(t)]);
  }
  const codes = await Promise.all(pts.map(p => regionAt(p[0], p[1])));
  return new Set(codes.filter(x => x && OSIDO[x.slice(0, 2)]));
}
const offiBase = g => OREGN.get(g.code) || ((OSIDO[g.code.slice(0, 2)] || '') + ' ' + g.sgg).trim();
async function locateOffi(codes, tok, cutY, rad) {
  rad = rad || S.rad;
  const all = withLegacy(codes);
  const cut = cutY || cutoff(),
    umds = groupBy(
      [...OFFI.values()].filter(g => all.has(g.code) && g.trades.some(t => t[0] >= cut)),
      g => g.code + '|' + g.umd,
    );
  const near = [];
  await pool([...umds.keys()], 4, async k => {
    if (tok !== S.token) return;
    const gs = umds.get(k),
      p = await geocodeAddr((offiBase(gs[0]) + ' ' + gs[0].umd).trim());
    if (!p || hav(S.center.lat, S.center.lon, p[0], p[1]) <= rad + 3000) near.push(...gs);
  }); // 동 위치를 못 찾으면 버리지 않고 포함
  let n = 0,
    miss = 0;
  const todo = near.filter(g => g.p === undefined);
  await pool(near, 4, async g => {
    if (tok !== S.token) return;
    if (g.p === undefined) {
      g.p = await geocodeAddr((offiBase(g) + ' ' + g.umd + ' ' + g.jibun).replace(/\s+/g, ' ').trim());
      n++;
      if (todo.length > 20) status(`오피스텔 위치 확인 중… ${Math.min(n, todo.length)}/${todo.length} (처음 한 번만 오래 걸려요)`);
    }
  });
  const out = [];
  for (const g of near) {
    if (!g.p) {
      miss++;
      continue;
    }
    const d = hav(S.center.lat, S.center.lon, g.p[0], g.p[1]);
    if (d <= rad) out.push({ g, d });
  }
  return { out, miss };
}
const obkey = g => 'o|' + bkey(g);
function offiInfo(g) {
  const b = BLD[obkey(g)],
    parts = [],
    y = (b && b[1]) || g.by;
  if (b && b[0]) parts.push(b[0].toLocaleString('ko-KR') + '호(실)');
  if (y) parts.push(y + '년');
  if (b && b[2]) parts.push((b[3] ? `지하${b[3]}/` : '') + `지상${b[2]}층`);
  return parts.join(' · ');
}
async function fetchOffiBld(g) {
  const rc = await regionCode({ lat: g.p[0], lon: g.p[1] });
  return rc && rc.length >= 10 ? fetchLedger(g, rc, '업무') : 0;
}
async function loadOffiBld(tok) {
  // 건축물대장 표제부로 호(실)수·층수를 채운다 (가까운 80곳)
  if (!KEY || bldErr || !geocoder) return;
  const todo = OF.list
    .slice(0, 80)
    .map(i => i.g)
    .filter(g => BLD[obkey(g)] === undefined);
  if (!todo.length) return;
  await fillBldLive(todo, obkey, fetchOffiBld, tok, renderOffiList);
  if (tok !== S.token) return;
  if (OF.sel) renderOffiDetail();
  if (bldErr) status(bldErrText('호(실)수·층수'), true);
}
const offiErrText = e => rtErrText('오피스텔 매매', '국토교통부_오피스텔 매매 실거래가 자료', e);
async function refreshOffi(fit) {
  if (!S.center) return;
  const tok = ++S.token;
  OF.all = [];
  OF.list = [];
  OF.sum = new Map();
  OF.sel = null;
  $('#detail').hidden = true;
  OF.loading = !!KEY;
  renderOffiList();
  renderOffiPins();
  if (!S.hasData) {
    status('아래에 국토부 인증키를 입력하면 시세가 표시돼요.');
    return;
  }
  status('주변 시군구 확인 중…');
  const codes = await regionsAround(S.center, S.rad);
  if (tok !== S.token) return;
  if (!codes.size) {
    OF.loading = false;
    status('이 위치의 시군구를 확인하지 못했어요. (지원 지역: 수도권·광역시·충북·충남·경남)', true);
    renderOffiList();
    return;
  }
  const err = await ensureOffi(codes);
  if (tok !== S.token) return;
  if (err) {
    OF.loading = false;
    status(offiErrText(err), true);
    renderOffiList();
    return;
  }
  status('오피스텔 위치 확인 중…');
  const { out, miss } = await locateOffi(codes, tok);
  if (tok !== S.token) return;
  OF.loading = false;
  OF.all = out;
  OF.list = out;
  status(miss ? `지번으로 위치를 찾지 못한 ${miss}곳은 제외했어요.` : '');
  recomputeOffi();
  if (fit && circle) map.setBounds(circle.getBounds());
  loadOffiBld(tok);
}
function offiSum(g) {
  const cut = cutoff(),
    b = obandOf(),
    arr = g.trades.filter(t => t[0] >= cut && t[1] >= b.a && t[1] < b.b);
  if (!arr.length) return null;
  const best = dominant(arr, true),
    latest = best.v.reduce((x, y) => (y[0] > x[0] ? y : x)),
    m = med(best.v.map(t => t[3]));
  return { n: arr.length, type: best.k, cnt: best.v.length, latest, med: m, val: S.metric === 'latest' ? latest[3] : m };
}
function recomputeOffi() {
  OF.sum = new Map(OF.list.map(i => [i.g.key, offiSum(i.g)]));
  const v = i => OF.sum.get(i.g.key);
  if (S.sort === 'price') OF.list.sort((a, b) => (v(b) || { val: -1 }).val - (v(a) || { val: -1 }).val);
  else if (S.sort === 'cnt') OF.list.sort((a, b) => (v(b) || { n: -1 }).n - (v(a) || { n: -1 }).n);
  else OF.list.sort((a, b) => a.d - b.d);
  renderOffiList();
  renderOffiPins();
  if (OF.sel) renderOffiDetail();
}
function renderOffiPins() {
  clearPins(OF.ov);
  if (!map) return;
  const lvl = map.getLevel(),
    items = OF.list.slice(0, 300),
    dots = lvl >= 6 && items.length > 120;
  for (const it of items) {
    const g = it.g,
      s = OF.sum.get(g.key),
      sel = OF.sel === g.key;
    addPin(OF.ov, {
      lat: g.p[0],
      lon: g.p[1],
      dot: dots,
      cls: (dots ? 'dot odot' : 'pin opin') + (s ? '' : ' none') + (sel ? ' sel' : ''),
      html: (s ? `<small>전용 ${s.type}㎡</small><b>${eok(s.val)}</b>` : '<small>거래없음</small><b>-</b>') + (lvl <= 4 || sel ? `<i class="nm">${esc(g.name)}</i>` : ''),
      title: g.name,
      z: sel ? 20 : 1,
      onClick: () => openOffi(g.key, false),
    });
  }
}
function renderOffiList() {
  const el = $('#list');
  if (!S.center) {
    el.innerHTML = '<div class="empty">주소를 검색하거나 지도를 클릭하면<br>반경 안의 오피스텔과 매매 시세가 여기에 나와요.</div>';
    return;
  }
  const n = OF.list.length;
  let h = `<div class="lh"><b>${esc(S.center.label || '선택한 위치')}</b> 반경 ${radiusTxt(S.rad)} · 오피스텔 ${n.toLocaleString('ko-KR')}곳${n > 300 ? ' (가까운 300곳 표시)' : ''}</div>`;
  if (!n)
    h += `<div class="empty">${OF.loading ? '오피스텔을 찾는 중이에요…' : '이 반경에서 최근 거래된 오피스텔이 없어요.<br>반경이나 기간을 늘려 보세요.'}</div>`;
  h += OF.list
    .slice(0, 300)
    .map(it => {
      const g = it.g,
        s = OF.sum.get(g.key);
      const px = s
        ? `<div class="px"><b>${eok(s.val)}</b><small>전용 ${s.type}㎡ · ${s.cnt}건</small></div>`
        : '<div class="px"><small>거래 없음</small></div>';
      return `<div class="item${OF.sel === g.key ? ' sel' : ''}" data-oid="${esc(g.key)}"><div class="n"><div class="nm">${esc(g.name)}</div><div class="ad">${esc(g.umd)} ${esc(g.jibun)} · ${distTxt2(it.d)}</div>${offiInfo(g) ? `<div class="inf">${offiInfo(g)}</div>` : ''}</div>${px}</div>`;
    })
    .join('');
  el.innerHTML = h;
}
function openOffi(key, pan) {
  const g = OFFI.get(key);
  if (!g || !g.p) return;
  OF.sel = key;
  OF.dtype = null;
  renderOffiDetail();
  renderOffiPins();
  renderOffiList();
  if (pan) map.panTo(new kakao.maps.LatLng(g.p[0], g.p[1]));
  const it = document.querySelector(`.item[data-oid="${CSS.escape(key)}"]`);
  if (it) it.scrollIntoView({ block: 'nearest' });
}
function renderOffiDetail() {
  const el = $('#detail'),
    g = OFFI.get(OF.sel);
  if (!g) {
    el.hidden = true;
    return;
  }
  el.hidden = false;
  const cut = cutoff(),
    all = g.trades.filter(t => t[0] >= cut),
    b = obandOf();
  if (OF.dtype == null) {
    const dom =
      dominant(
        all.filter(t => t[1] >= b.a && t[1] < b.b),
        true,
      ) || dominant(all, true);
    OF.dtype = dom ? dom.k : 'all';
  }
  let h = `<button class="x" id="dx">닫기</button><h2>${esc(g.name)}</h2><div class="ad">${esc(g.umd)} ${esc(g.jibun)} · 오피스텔${offiInfo(g) ? '<br>' + offiInfo(g) : ''}</div>`;
  if (!all.length) h += `<div class="note">최근 ${S.months}개월 거래가 없어요. 기간을 늘려 보세요.</div>`;
  else
    h += tradeBlock(all, OF.dtype, {
      typeOf: t => fl2(t[1]),
      chip: k => `전용 ${k}㎡`,
      area: a => `${a}㎡ (${(a / PY).toFixed(1)}평)`,
      note: '면적은 전용면적 기준이에요. 오피스텔은 전용률이 낮아(대개 50~60%대) 계약·공급면적과 차이가 커서, 아파트처럼 공급평형으로 환산하지 않았어요. 연한 막대는 신고 기한 때문에 아직 집계 중일 수 있는 최근 두 달이에요.',
    });
  el.innerHTML = h;
  $('#dx').onclick = () => {
    OF.sel = null;
    el.hidden = true;
    renderOffiPins();
    renderOffiList();
  };
  el.querySelectorAll('.chips button').forEach(
    bt =>
      (bt.onclick = () => {
        OF.dtype = bt.dataset.t === 'all' ? 'all' : +bt.dataset.t;
        renderOffiDetail();
      }),
  );
}
let FOOT0 = '';
function setAsset(a) {
  if (S.asset === a) return;
  S.asset = a;
  if (S.radBy[a] && S.radBy[a] !== S.rad) {
    // 유형마다 고른 반경을 따로 기억한다 (토지는 500m로 시작)
    S.rad = S.radBy[a];
    $('#rad').value = String(S.rad);
    if (circle) circle.setRadius(S.rad);
  }
  const offi = a === 'offi',
    lc = a === 'land' || a === 'nrg';
  $('#ylab').style.display = offi ? '' : 'none';
  document.querySelectorAll('[data-asset]').forEach(b => b.classList.toggle('on', b.dataset.asset === a));
  if (!FOOT0) FOOT0 = $('#foot').textContent;
  $('#foot').textContent = offi
    ? '국토교통부 오피스텔 매매 실거래가를 실시간 조회 · 해제·직거래 제외 · 신고 지번을 좌표로 바꿔 표시(위치 약간 오차 가능) · 참고용'
    : lc
      ? `국토교통부 ${LC_KIND[a].name} 매매 실거래가를 실시간 조회 · 해제 거래 제외 · 지번이 공개된 거래는 필지 위치에, 가려진 거래는 법정동 단위로 표시 · 참고용`
      : FOOT0;
  $('#band').innerHTML = (offi ? OBANDS : lc ? LC_KIND[a].bands : BANDS).map(b => `<option value="${b.k}">${b.t}</option>`).join('');
  S.band = 'all';
  $('#band').value = 'all';
  const tb = document.querySelectorAll('.tabs button');
  tb[0].textContent = offi ? '실거래 (매매)' : '실거래 (매매·분양권·입주권)';
  tb[1].textContent = offi ? '분양정보 (청약홈)' : '분양정보 (청약홈·분석)';
  ST.seq++; // 앞 유형에서 받던 분양정보는 버린다
  ST.loading = false;
  ST.rows = null;
  ST.err = null;
  ST.init = false;
  salePin = null;
  {
    const rb = document.getElementById('rpt');
    if (rb)
      rb.textContent = offi ? '이 위치의 반경 기준 오피스텔 시장조사 기초자료 PPT 만들기' : '이 위치의 반경 기준 시장조사 기초자료 PPT 만들기';
  }
  if (lc && S.tab === 'sale') setTab('trade');
  setupLCControls(a);
  S.sel = null;
  OF.sel = null;
  LC.sel = null;
  xsel = null;
  $('#detail').hidden = true;
  renderPins();
  renderExtraPins();
  if (S.tab === 'sale') {
    renderSaleTab();
    loadSaleTab();
  } else if (S.center) refresh(false);
  else renderList();
}

/* ===== src/85-landcom.js ===== */
// 토지·상업업무용(상가) 실거래 — 지번이 온전히 공개된 거래는 필지(지번) 단위로 정확한 위치에 찍고,
// 지번이 가려진 거래(예: 1**)는 법정동 단위로 모아 동 중심에 찍는다.
/* ---------- 토지 · 상업업무용 ---------- */
const LC_KIND = {
  land: {
    name: '토지',
    api: 'https://apis.data.go.kr/1613000/RTMSDataSvcLandTrade/getRTMSDataSvcLandTrade',
    apiName: '국토교통부_토지 매매 실거래가 자료',
    months: 60,
    mopts: [12, 24, 36, 48, 60],
    bands: [
      { k: 'all', t: '전체 지목', m: () => true },
      { k: 'dae', t: '대', m: j => j === '대' },
      { k: 'jeon', t: '전', m: j => j === '전' },
      { k: 'dap', t: '답', m: j => j === '답' },
      { k: 'orch', t: '과수원', m: j => j === '과수원' },
      { k: 'forest', t: '임야', m: j => j === '임야' },
      { k: 'misc', t: '잡종지', m: j => j === '잡종지' },
      { k: 'ind', t: '공장·창고용지', m: j => /공장|창고/.test(j) },
      { k: 'etc', t: '기타 지목', m: j => !/^(대|전|답|과수원|임야|잡종지)$/.test(j) && !/공장|창고/.test(j) },
    ],
    opts: [
      { k: 'excl', t: '지분거래 제외' },
      { k: 'incl', t: '지분거래 포함' },
    ],
  },
  nrg: {
    name: '상업업무용',
    api: 'https://apis.data.go.kr/1613000/RTMSDataSvcNrgTrade/getRTMSDataSvcNrgTrade',
    apiName: '국토교통부_상업업무용 부동산 매매 실거래가 자료',
    months: 60,
    mopts: [12, 24, 36, 48, 60],
    bands: [
      { k: 'all', t: '전체 용도', m: () => true },
      { k: 'near', t: '근린생활시설', m: u => /근린/.test(u) },
      { k: 'office', t: '업무시설', m: u => /업무/.test(u) },
      { k: 'sale', t: '판매시설', m: u => /판매/.test(u) },
      { k: 'stay', t: '숙박시설', m: u => /숙박/.test(u) },
      { k: 'etc', t: '기타 용도', m: u => !/근린|업무|판매|숙박/.test(u) },
    ],
    opts: [
      { k: 'col', t: '집합(구분상가) · 전용 평당가' },
      { k: 'gen', t: '일반(통건물) · 대지 평당가' },
    ],
  },
};
const isLC = () => S.asset === 'land' || S.asset === 'nrg';
const LCD = { land: new Map(), nrg: new Map() }, // 필지 키(시군구코드|읍면동|지번) -> { key, code, umd, sgg, jibun, masked, trades, pe, p }
  LCDONG = new Map(), // 법정동 중심 좌표 캐시 (시군구코드|읍면동)
  LCDONE = new Set(),
  LCPEND = new Map();
const LC = { list: [], zt: [], sum: new Map(), sel: null, ov: [], loading: false, opt: { land: 'excl', nrg: 'col' }, zone: '', tz: '', zoneOpen: false, vw: null, cull: false };
// 용도지역 필터 값: '' 전체 / '주거' 등 대분류(포함 여부) / 'z:제2종일반주거' 세부(일치) / 'tz' 대상지와 같은 용도지역
const LC_ZONES = [['', '전체 용도지역'], ['주거', '주거지역'], ['상업', '상업지역'], ['공업', '공업지역'], ['녹지', '녹지지역'], ['관리', '관리지역'], ['농림', '농림지역'], ['자연환경', '자연환경보전지역']];
const zn = z => String(z || '').replace(/\s+/g, '').replace(/지역$/, ''); // '제2종일반주거지역' → '제2종일반주거'
const znLab = z => (z ? (/(지역|구역)$/.test(z) ? z : z + '지역') : '용도지역 미상');
function lcZoneOk(z) {
  const v = LC.zone;
  if (!v) return true;
  const n = zn(z);
  if (v === 'tz') return !!LC.tz && n === zn(LC.tz);
  if (v.startsWith('z:')) return n === v.slice(2);
  return n.includes(v);
}
function lcZoneTxt() {
  const v = LC.zone;
  if (!v) return '';
  if (v === 'tz') return '대상지와 같은 용도지역(' + znLab(zn(LC.tz)) + ')';
  if (v.startsWith('z:')) return znLab(v.slice(2));
  return (LC_ZONES.find(x => x[0] === v) || ['', v])[1];
}
const lcKind = () => LC_KIND[S.asset];
const lcBand = () => lcKind().bands.find(b => b.k === S.band) || lcKind().bands[0];
const pick = (o, ...ks) => {
  for (const k of ks) if (o[k] !== undefined && o[k] !== '') return String(o[k]).trim();
  return '';
};
const num = v => parseFloat(String(v || '').replace(/,/g, '')) || 0;

// 한 달치 원자료. 토지: [읍면동, 지번, 지목, 용도지역, 계약일, 면적㎡, 만원, 지분여부, 시군구명]
//               상가: [읍면동, 지번, 일반/집합, 건물주용도, 용도지역, 계약일, 건물면적㎡, 대지면적㎡, 층, 만원, 지분여부, 건축년도, 시군구명]
// 응답 항목 이름이 API 판마다 조금씩 달라 pick()으로 여러 이름을 받아 준다.
function lcRow(kind, o) {
  const amt = num(o.dealAmount),
    ymd = dealYmd(o),
    share = /지분/.test(pick(o, 'shareDealingType', 'shrDealingType', 'dealingType')) ? 1 : 0;
  if (!amt || !ymd) return null;
  if (kind === 'land') {
    const area = num(pick(o, 'dealArea', 'area', 'lndpclAr'));
    if (!area) return null;
    return [pick(o, 'umdNm'), pick(o, 'jibun'), pick(o, 'jimok', 'lndcgr'), pick(o, 'landUse', 'prposArea'), ymd, area, amt, share, pick(o, 'sggNm')];
  }
  const bAr = num(pick(o, 'buildingAr', 'bldgArea')),
    pAr = num(pick(o, 'plottageAr', 'plottageArea'));
  if (!bAr && !pAr) return null;
  return [
    pick(o, 'umdNm'),
    pick(o, 'jibun'),
    pick(o, 'buildingType'),
    pick(o, 'buildingUse'),
    pick(o, 'landUse'),
    ymd,
    bAr,
    pAr,
    parseInt(pick(o, 'floor'), 10) || 0,
    amt,
    share,
    +pick(o, 'buildYear') || 0,
    pick(o, 'sggNm'),
  ];
}
const lcRows = (kind, f, ym) => rtMonth(LC_KIND[kind].api, f, ym, o => lcRow(kind, o));
async function lcMonth(kind, f, ym) {
  const m = LCD[kind];
  for (const r of await cachedMonth(kind, f, ym, () => lcRows(kind, f, ym))) {
    const t =
      kind === 'land'
        ? { jibun: r[1], kind: intern(r[2]), zone: intern(r[3]), ymd: r[4], area: r[5], amt: r[6], share: r[7] }
        : { jibun: r[1], btype: intern(r[2]), kind: intern(r[3]), zone: intern(r[4]), ymd: r[5], bArea: r[6], pArea: r[7], floor: r[8], amt: r[9], share: r[10], by: r[11] };
    const umd = r[0],
      sgg = kind === 'land' ? r[8] : r[12],
      masked = !t.jibun || /\*/.test(t.jibun),
      k = f + '|' + umd + '|' + (masked ? '' : t.jibun);
    let g = m.get(k);
    if (!g) m.set(k, (g = { key: k, code: f, umd, sgg, jibun: masked ? '' : t.jibun, masked, trades: [], pe: undefined, p: undefined }));
    g.trades.push(t);
  }
}
const ensureLC = (kind, codes, months) =>
  ensureMonths({
    codes,
    months,
    done: LCDONE,
    pend: LCPEND,
    prefix: kind + '|',
    run: (f, ym) => lcMonth(kind, f, ym),
    progress: (n, tot) => status(`${LC_KIND[kind].name} 실거래 조회 중… ${n}/${tot}${tot > 60 ? ' (처음 한 번만 오래 걸려요)' : ''}`),
  });
const lcErrText = e => rtErrText(lcKind().name, lcKind().apiName, e);

// 평당가 기준: 토지는 거래면적, 상가 집합은 건물(전용)면적, 상가 일반은 대지면적
function lcBasis(t) {
  if (S.asset === 'land') return t.area;
  return LC.opt.nrg === 'gen' ? t.pArea : t.bArea;
}
const lcUnit = t => {
  const a = lcBasis(t);
  return a > 0 ? t.amt / (a / PY) : null;
};
function lcPass(t, cut, noZone) {
  if (t.ymd < cut || !lcBand().m(t.kind)) return false;
  if (!noZone && !lcZoneOk(t.zone)) return false;
  if (S.asset === 'land') return LC.opt.land === 'incl' || !t.share;
  if (t.share) return false; // 상가 지분거래는 단가를 왜곡해 항상 제외
  return LC.opt.nrg === 'gen' ? t.btype.includes('일반') : !t.btype.includes('일반');
}
// 거래 단가(원/㎡) ÷ 개별공시지가 — 토지는 거래면적, 상가 통건물은 대지면적 기준(건물가 포함)
function lcRatio(t, g) {
  if (!g || !g.jiga) return null;
  const a = S.asset === 'land' ? t.area : t.pArea;
  return a > 0 ? (t.amt * 10000) / a / g.jiga.v : null;
}
function lcSum(g, cut = cutoff()) {
  const arr = g.trades.filter(t => lcPass(t, cut) && lcUnit(t) != null);
  if (!arr.length) return null;
  const u = arr.map(lcUnit);
  return { n: arr.length, med: med(u), amt: med(arr.map(t => t.amt)), latest: Math.max(...arr.map(t => t.ymd)), arr, u };
}
// 용도지역 필터만 빼고 조건에 맞는 반경 안 거래 (용도지역 선택지·용도지역별 요약에 같이 쓴다)
function lcZoneTrades(cut = cutoff()) {
  return LC.list.flatMap(it => it.g.trades.filter(t => lcPass(t, cut, true) && lcUnit(t) != null));
}

// 위치: 지번이 온전한 필지는 '시도 시군구 읍면동 지번'을 좌표로 바꿔 정확한 위치에 찍는다.
// 지번이 가려진 거래 묶음은 동 중심에 찍는다 (동 중심이 반경 안일 때만 포함).
const lcBase = g => OREGN.get(g.code) || ((OSIDO[g.code.slice(0, 2)] || '') + ' ' + g.sgg).trim();
async function locateLC(kind, codes, tok) {
  const all = withLegacy(codes);
  const cut = cutoff(),
    umds = groupBy(
      [...LCD[kind].values()].filter(g => all.has(g.code) && g.trades.some(t => t.ymd >= cut)),
      g => g.code + '|' + g.umd,
    );
  // 1) 동 중심 — 반경에서 3km 넘게 떨어진 동은 필지 위치를 찾지 않는다 (동 위치를 못 찾으면 버리지 않고 포함)
  const near = [];
  await pool([...umds.keys()], 4, async k => {
    if (tok !== S.token) return;
    const list = umds.get(k);
    if (!LCDONG.has(k)) {
      const v = await geocodeAddr((lcBase(list[0]) + ' ' + list[0].umd).replace(/\s+/g, ' ').trim());
      if (v !== undefined) LCDONG.set(k, v); // 조회 실패는 기억하지 않는다
    }
    const p = LCDONG.get(k);
    if (!p || hav(S.center.lat, S.center.lon, p[0], p[1]) <= S.rad + 3000) near.push(...list);
  });
  await vwEstimate(kind, near, tok); // 토지: 가려진 지번을 필지 면적과 대조해 추정 (브이월드 키가 있을 때)
  await nrgEstimate(kind, near, tok); // 상가 통건물: 건축물대장 면적·연도와 대조해 추정
  // 2) 필지 위치
  const todo = near.filter(g => !g.masked && g.pe === undefined);
  let n = 0;
  await pool(todo, 4, async g => {
    if (tok !== S.token) return;
    g.pe = await geocodeAddr((lcBase(g) + ' ' + g.umd + ' ' + g.jibun).replace(/\s+/g, ' ').trim());
    if (todo.length > 20) status(`필지 위치 확인 중… ${++n}/${todo.length}${todo.length > 100 ? ' (처음 한 번만 오래 걸려요)' : ''}`);
  });
  const out = [];
  let miss = 0;
  for (const g of near) {
    const dc = LCDONG.get(g.code + '|' + g.umd);
    g.p = g.masked ? dc : g.pe;
    if (!g.p) {
      miss++;
      continue;
    }
    const d = hav(S.center.lat, S.center.lon, g.p[0], g.p[1]);
    if (d <= S.rad) out.push({ g, d });
  }
  await vwEnrich(kind, out.map(o => o.g), tok); // 개별공시지가 (브이월드 키가 있을 때)
  return { out, miss };
}
async function refreshLC(fit) {
  if (!S.center) return;
  const tok = ++S.token,
    kind = S.asset;
  LC.list = [];
  LC.zt = [];
  LC.sum = new Map();
  LC.sel = null;
  $('#detail').hidden = true;
  LC.loading = !!KEY;
  renderLCList();
  renderLCPins();
  if (!S.hasData) {
    status('아래에 국토부 인증키를 입력하면 시세가 표시돼요.');
    return;
  }
  status('주변 시군구 확인 중…');
  const codes = await regionsAround(S.center, S.rad + 500);
  if (tok !== S.token) return;
  if (!codes.size) {
    LC.loading = false;
    status('이 위치의 시군구를 확인하지 못했어요. (지원 지역: 수도권·광역시·충북·충남·경남)', true);
    renderLCList();
    return;
  }
  const err = await ensureLC(kind, codes, S.months);
  if (tok !== S.token) return;
  if (err) {
    LC.loading = false;
    status(lcErrText(err), true);
    renderLCList();
    return;
  }
  status('법정동 위치 확인 중…');
  lcTargetZone(tok);
  const { out, miss } = await locateLC(kind, codes, tok);
  if (tok !== S.token) return;
  LC.loading = false;
  LC.list = out;
  const m = vwStatusLines(LC.vw || {});
  if (miss) m.push(`주소로 위치를 찾지 못한 ${miss}곳은 제외했어요.`);
  status(m.join(' '), !!VWERR.msg);
  recomputeLC();
  if (fit && circle) map.setBounds(circle.getBounds());
}
// 대상지 용도지역은 기다리지 않고 따로 조회해, 찾으면 필터 선택지·목록 머리에 붙인다
function lcTargetZone(tok) {
  const c = S.center;
  LC.tz = '';
  if (!c || !VWKEY) return;
  vwZoneAt(c.lat, c.lon).then(z => {
    if (S.center !== c) return; // 그새 위치를 바꿨으면 버린다
    LC.tz = z;
    if (isLC()) {
      lcZoneOptions();
      renderLCList();
    }
  });
}
// 용도지역 선택지: 대분류 + 이 반경 거래에 실제 나오는 세부 용도지역(건수 순) + 대상지와 같은 용도지역
function lcZoneOptions() {
  const sel = document.getElementById('lczone');
  if (!sel) return;
  const cnt = new Map(lcZoneGroups(LC.zt).map(([z, v]) => [z, v.length]));
  const det = [...cnt].filter(([z]) => z);
  if (LC.zone.startsWith('z:') && !cnt.has(LC.zone.slice(2))) det.push([LC.zone.slice(2), 0]);
  let h = '<option value="">전체 용도지역</option>';
  if (LC.tz) h += `<option value="tz">대상지와 같은 용도지역 (${esc(znLab(zn(LC.tz)))})</option>`;
  h += '<optgroup label="대분류">' + LC_ZONES.slice(1).map(x => `<option value="${x[0]}">${x[1]}</option>`).join('') + '</optgroup>';
  if (det.length) h += '<optgroup label="세부 용도지역 (이 반경 거래 건수)">' + det.map(([z, n]) => `<option value="z:${esc(z)}">${esc(znLab(z))} · ${n}건</option>`).join('') + '</optgroup>';
  sel.innerHTML = h;
  if (LC.zone === 'tz' && !LC.tz) LC.zone = '';
  sel.value = LC.zone;
}
// 용도지역별 요약 (용도지역 필터만 빼고 나머지 조건 적용): [[세부 용도지역, 거래 배열], ...] 건수 순
const lcZoneGroups = trades => [...groupBy(trades, t => zn(t.zone))].sort((a, b) => b[1].length - a[1].length);
// 평당가 요약 표 (중위·최고·최저, 만원)
const lcUnitCells = u => `<td>${nf(med(u))}만</td><td>${nf(Math.max(...u))}만</td><td>${nf(Math.min(...u))}만</td>`;
function lcZoneTable(groups, click) {
  return (
    `<table><tr><th>용도지역</th><th>건수</th><th>중위 평당가</th><th>최고</th><th>최저</th></tr>` +
    groups
      .map(([z, v]) => {
        const u = v.map(lcUnit);
        return `<tr${click && z ? ` class="zrow" data-z="${esc(z)}" style="cursor:pointer" title="이 용도지역만 보기"` : ''}><td>${esc(znLab(z))}${LC.tz && z && z === zn(LC.tz) ? ' <small>(대상지)</small>' : ''}</td><td>${v.length}</td>${lcUnitCells(u)}</tr>`;
      })
      .join('') +
    '</table>'
  );
}
function recomputeLC() {
  const cut = cutoff();
  LC.zt = lcZoneTrades(cut);
  lcZoneOptions();
  LC.sum = new Map(LC.list.map(i => [i.g.key, lcSum(i.g, cut)]));
  const v = i => LC.sum.get(i.g.key);
  if (S.sort === 'price') LC.list.sort((a, b) => (v(b) || { med: -1 }).med - (v(a) || { med: -1 }).med);
  else if (S.sort === 'cnt') LC.list.sort((a, b) => (v(b) || { n: -1 }).n - (v(a) || { n: -1 }).n);
  else LC.list.sort((a, b) => a.d - b.d);
  renderLCList();
  renderLCPins();
  if (LC.sel) renderLCDetail();
}
// 핀이 많으면(LC_PIN_MAX 초과) 화면에 보이는 곳만, 그래도 많으면 대상지에서 가까운 순으로 찍는다 (지도를 옮기면 다시 찍음: 99-init.js idle)
const LC_PIN_MAX = 300,
  LC_LIST_MAX = 300;
function renderLCPins() {
  clearPins(LC.ov);
  LC.cull = false;
  if (!map || !isLC()) return;
  // 지금 조건(지목·용도·지분 등)에 맞는 거래가 없는 곳은 표시하지 않는다
  let items = LC.list.filter(it => LC.sum.get(it.g.key) || LC.sel === it.g.key);
  if (items.length > LC_PIN_MAX) {
    LC.cull = true;
    const b = map.getBounds();
    items = items
      .filter(it => LC.sel === it.g.key || b.contain(new kakao.maps.LatLng(it.g.p[0], it.g.p[1])))
      .sort((x, y) => (LC.sel === y.g.key) - (LC.sel === x.g.key) || x.d - y.d)
      .slice(0, LC_PIN_MAX);
  }
  for (const it of items) {
    const g = it.g,
      s = LC.sum.get(g.key),
      sel = LC.sel === g.key;
    addPin(LC.ov, {
      lat: g.p[0],
      lon: g.p[1],
      cls: 'pin lpin ' + S.asset + (s ? '' : ' none') + (sel ? ' sel' : '') + (g.masked ? ' approx' : '') + (g.est ? ' est' : ''),
      html: (s ? `<small>${s.n}건 · 평당</small><b>${eok(s.med)}</b>` : '<small>조건 거래없음</small><b>-</b>') + `<i class="nm">${esc(lcName(g))} · ${distTxt2(it.d)}</i>`,
      title: lcName(g) + ' · 대상지에서 ' + distTxt2(it.d),
      z: sel ? 20 : 2,
      onClick: () => openLC(g.key, false),
    });
  }
}
const lcName = g => (g.masked ? g.umd + ' (지번 비공개)' : g.umd + ' ' + g.jibun + (g.est ? ' (추정)' : ''));
const yrsTxt = () => (S.months % 12 ? S.months + '개월' : S.months / 12 + '년');
function lcFilterTxt() {
  const k = lcKind();
  const z = LC.zone ? ' · ' + lcZoneTxt() : '';
  return `${lcBand().t}${z} · ${(k.opts.find(o => o.k === LC.opt[S.asset]) || k.opts[0]).t} · 최근 ${yrsTxt()}`;
}
function renderLCList() {
  const el = $('#list'),
    k = lcKind();
  if (!S.center) {
    el.innerHTML = `<div class="empty">주소를 검색하거나 지도를 클릭하면<br>반경 안 지번별 ${k.name} 거래가 여기에 나와요.</div>`;
    return;
  }
  const shown = LC.list.filter(it => LC.sum.get(it.g.key) || LC.sel === it.g.key),
    n = shown.length;
  let h = `<div class="lh"><b>${esc(S.center.label || '선택한 위치')}</b> 반경 ${radiusTxt(S.rad)} · ${n}곳<br><small>${esc(lcFilterTxt())}</small>${n ? '<button id="lcxl" class="pri" style="float:right;margin-top:-30px;padding:5px 10px;font-size:12px">엑셀 내려받기</button>' : ''}</div>`;
  if (n > LC_LIST_MAX)
    h += `<div class="note" style="margin:8px 14px">목록은 앞의 ${LC_LIST_MAX}곳, 지도는 화면에 보이는 곳 중 가까운 ${LC_PIN_MAX}곳까지 표시해요. 엑셀에는 ${n.toLocaleString('ko-KR')}곳이 모두 들어가요.</div>`;
  const v = LC.vw || {};
  if (!LC.loading && !VWERR.msg && (v.fail || v.jfail))
    h += `<div class="note" style="margin:8px 14px">${vwFailTxt(v)} <button id="vwretry">브이월드 다시 시도</button></div>`;
  if (LC.tz) h += `<div class="note" style="margin:8px 14px">대상지 용도지역: <b>${esc(znLab(zn(LC.tz)))}</b> <small>(브이월드 용도지역 도면 기준)</small></div>`;
  if (!LC.loading && LC.list.length) {
    const zt = LC.zt || [];
    if (zt.length) {
      const zg = lcZoneGroups(zt);
      h += `<details class="zsum" style="margin:8px 14px"${LC.zoneOpen ? ' open' : ''}><summary style="cursor:pointer"><b>용도지역별 평당가</b> <small>(${zg.length}개 용도지역 · ${zt.length}건 · 줄을 누르면 그 용도지역만 봐요)</small></summary>${lcZoneTable(zg, true)}</details>`;
    }
  }
  if (!n) h += `<div class="empty">${LC.loading ? '거래를 모으는 중이에요…' : '이 반경에서 조건에 맞는 거래가 없어요.<br>반경·기간·필터를 바꿔 보세요.'}</div>`;
  h += shown
    .slice(0, LC_LIST_MAX)
    .map(it => {
      const g = it.g,
        s = LC.sum.get(g.key);
      const px = s ? `<div class="px"><b>${eok(s.med)}</b><small>평당 · ${s.n}건</small></div>` : '<div class="px"><small>조건 거래 없음</small></div>';
      return `<div class="item${LC.sel === g.key ? ' sel' : ''}" data-lid="${esc(g.key)}"><div class="n"><div class="nm">${esc(lcName(g))}</div><div class="ad">${esc(g.sgg)} · 대상지에서 ${g.masked ? '동 중심까지 ' : ''}${distTxt2(it.d)}</div></div>${px}</div>`;
    })
    .join('');
  h += `<div class="note" style="margin:10px 14px">지번이 공개된 거래는 해당 지번의 위치에, 지번이 가려진 거래(예: 1**)는 법정동 단위로 묶어 동 중심에 표시해요. 토지는 브이월드 키가 있으면, 상가 통건물은 건축물대장과 면적을 대조해 가려진 지번을 (추정)으로 찍어요. 반경 안에 있는 곳만 보여요. 위치는 지번 주소를 지도 검색으로 변환한 값이라 실제 필지와 조금 다를 수 있어요.</div>`;
  el.innerHTML = h;
  if ($('#lcxl')) $('#lcxl').onclick = exportLC;
  if ($('#vwretry')) $('#vwretry').onclick = () => refreshLC(false);
  const zs = el.querySelector('.zsum');
  if (zs) zs.ontoggle = () => (LC.zoneOpen = zs.open);
  el.querySelectorAll('.zrow').forEach(r => {
    r.onclick = () => {
      LC.zone = 'z:' + r.dataset.z;
      recomputeLC();
    };
  });
}
function openLC(key, pan) {
  const g = LCD[S.asset].get(key);
  if (!g || !g.p) return;
  LC.sel = key;
  renderLCDetail();
  renderLCPins();
  renderLCList();
  if (pan) map.panTo(new kakao.maps.LatLng(g.p[0], g.p[1]));
  const it = document.querySelector(`.item[data-lid="${CSS.escape(key)}"]`);
  if (it) it.scrollIntoView({ block: 'nearest' });
}
function barSvg(rows) {
  // rows: [{ lab, v, n }] — 연도별 중위 평당가 막대
  const W = 360,
    H = 130,
    pl = 44,
    pb = 18,
    pt = 14,
    ih = H - pt - pb,
    vs = rows.filter(r => r.v != null).map(r => r.v);
  if (!vs.length) return '';
  const mx = Math.max(...vs) * 1.12,
    bw = (W - pl - 4) / rows.length;
  let s = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="연도별 중위 평당가">`;
  for (let k = 0; k <= 3; k++) {
    const y = pt + ih - (ih * k) / 3;
    s += `<line x1="${pl}" x2="${W - 4}" y1="${y}" y2="${y}" stroke="var(--line)"/><text x="${pl - 4}" y="${y + 3.5}" font-size="10" text-anchor="end" fill="var(--mute)">${eok((mx * k) / 3)}</text>`;
  }
  rows.forEach((r, i) => {
    const x = pl + i * bw + bw * 0.2,
      w = bw * 0.6;
    if (r.v != null) {
      const h = (ih * r.v) / mx;
      s += `<rect x="${x}" y="${pt + ih - h}" width="${w}" height="${h}" rx="2" fill="var(--accent)"><title>${r.lab} 중위 ${nf(r.v)}만원/평 (${r.n}건)</title></rect><text x="${x + w / 2}" y="${pt + ih - h - 3}" font-size="9.5" text-anchor="middle" fill="var(--ink)">${r.n}건</text>`;
    }
    s += `<text x="${x + w / 2}" y="${H - 5}" font-size="10" text-anchor="middle" fill="var(--mute)">${r.lab}</text>`;
  });
  return s + '</svg>';
}
function renderLCDetail() {
  const el = $('#detail'),
    g = LCD[S.asset] && LCD[S.asset].get(LC.sel);
  if (!g || !isLC()) {
    el.hidden = true;
    return;
  }
  el.hidden = false;
  const land = S.asset === 'land',
    s = lcSum(g),
    allN = g.trades.filter(t => t.ymd >= cutoff()).length,
    it = LC.list.find(i => i.g === g);
  let h = `<button class="x" id="dx">닫기</button><h2>${esc(lcName(g))}</h2><div class="ad">${esc(g.sgg)} · ${esc(lcKind().name)} · <b>대상지에서 ${g.masked ? '동 중심까지 ' : ''}${it ? distTxt2(it.d) : '-'}</b><br>${esc(lcFilterTxt())}<br>${g.masked ? '지번이 가려진 거래를 동 단위로 묶은 값 · ' : ''}최근 ${yrsTxt()} 전체 거래 ${allN}건 중 조건에 맞는 거래 ${s ? s.n : 0}건</div>`;
  if (!s) h += '<div class="note">조건에 맞는 거래가 없어요. 위쪽 지목·용도·유형 필터나 기간을 바꿔 보세요.</div>';
  else {
    h += `<div class="kv"><div><small>중위 평당가</small><b>${nf(s.med)}만</b></div><div><small>최고</small><b>${nf(Math.max(...s.u))}만</b></div><div><small>최저</small><b>${nf(Math.min(...s.u))}만</b></div></div>`;
    const y1 = S.asOf.getFullYear(),
      years = [];
    for (let y = y1 - Math.ceil(S.months / 12); y <= y1; y++) {
      const v = s.arr.filter(t => Math.floor(t.ymd / 10000) === y);
      if (y < y1 - Math.ceil(S.months / 12) + 1 && !v.length) continue;
      years.push({ lab: "'" + String(y).slice(2), v: v.length ? med(v.map(lcUnit)) : null, n: v.length });
    }
    if (g.jiga) {
      const rs = s.arr.map(t => lcRatio(t, g)).filter(x => x != null);
      h += `<div class="note" style="margin:8px 0">개별공시지가(${g.jiga.y || '-'}년) <b>${g.jiga.v.toLocaleString('ko-KR')}원/㎡</b> (평당 ${nf((g.jiga.v * PY) / 1e4)}만원)${rs.length ? ` · 거래 단가 ÷ 공시지가 중위 <b>${med(rs).toFixed(1)}배</b>${land ? '' : ' (건물가 포함)'}` : ''}</div>`;
    }
    const ch = barSvg(years);
    if (ch) h += `<div class="sec">연도별 중위 평당가 (만원)</div>${ch}`;
    // 지목·용도별 요약
    const by = groupBy(s.arr, t => t.kind || '미상');
    h +=
      `<div class="sec">${land ? '지목' : '건물주용도'}별</div><table><tr><th>${land ? '지목' : '용도'}</th><th>건수</th><th>중위 평당가</th><th>중위 거래가</th></tr>` +
      [...by]
        .sort((a, b) => b[1].length - a[1].length)
        .map(
          ([k, v]) =>
            `<tr><td>${esc(k)}</td><td>${v.length}</td><td>${nf(med(v.map(lcUnit)))}만</td><td>${eokFull(med(v.map(t => t.amt)))}</td></tr>`,
        )
        .join('') +
      '</table>';
    const zg = lcZoneGroups(s.arr);
    if (zg.length > 1 || (zg[0] && zg[0][0])) h += `<div class="sec">용도지역별</div>${lcZoneTable(zg, false)}`;
    const head = land
      ? '<tr><th>계약일</th><th>지번</th><th>지목</th><th>용도지역</th><th>면적</th><th>거래가</th><th>평당</th>' + (g.jiga ? '<th>공시배율</th>' : '') + '</tr>'
      : '<tr><th>계약일</th><th>지번</th><th>용도</th><th>건물/대지</th><th>층</th><th>거래가</th><th>평당</th></tr>';
    h +=
      `<div class="sec">최근 거래 (${Math.min(30, s.arr.length)}/${s.arr.length}건)</div><div style="overflow:auto"><table>${head}` +
      s.arr
        .slice()
        .sort((a, b) => b.ymd - a.ymd)
        .slice(0, 30)
        .map(t =>
          land
            ? `<tr><td>${ds(t.ymd)}</td><td>${esc(t.jibun)}${t.est ? `<br><small>추정${t.ned ? '(공부면적)' : ''}</small>` : t.cand ? `<br><small>후보 ${t.cand}필지${t.ned ? '(공부면적)' : ''}<br>${esc(t.candTxt)}</small>` : ''}</td><td>${esc(t.kind)}</td><td>${esc(t.zone)}</td><td>${nf(t.area)}㎡<br><small>${(t.area / PY).toFixed(0)}평${t.share ? ' · 지분' : ''}</small></td><td><b>${eokFull(t.amt)}</b></td><td>${nf(lcUnit(t))}만</td>${g.jiga ? `<td>${(lcRatio(t, g) || 0).toFixed(1)}배</td>` : ''}</tr>`
            : `<tr><td>${ds(t.ymd)}</td><td>${esc(t.jibun)}${t.est ? '<br><small>추정</small>' : t.cand ? `<br><small title="${esc(t.candTxt)}">후보 ${t.cand}필지</small>` : ''}</td><td>${esc(t.kind)}<br><small>${esc(t.zone)}${t.by ? ' · ' + t.by + '년' : ''}</small></td><td>${nf(t.bArea)} / ${t.pArea ? nf(t.pArea) : '-'}㎡</td><td>${t.floor || '-'}</td><td><b>${eokFull(t.amt)}</b></td><td>${nf(lcUnit(t))}만</td></tr>`,
        )
        .join('') +
      '</table></div>';
    h += land
      ? '<div class="note">평당가 = 거래금액 ÷ 거래면적(평). 지분거래는 면적 대비 금액이 왜곡될 수 있어 기본으로 뺍니다. 지번이 가려진(1** 등) 거래는 정확한 필지를 알 수 없어요.</div>'
      : `<div class="note">평당가 = 거래금액 ÷ ${LC.opt.nrg === 'gen' ? '대지면적(평) — 통건물은 대지 기준으로 비교하는 게 일반적이에요' : '건물(전용)면적(평)'}. 지분거래는 뺍니다. 층은 집합건물만 공개돼요.</div>`;
  }
  el.innerHTML = h;
  $('#dx').onclick = () => {
    LC.sel = null;
    el.hidden = true;
    renderLCPins();
    renderLCList();
  };
}
// 모드 전환 때 필터·기간 선택지를 바꾼다 (아파트·오피스텔로 돌아가면 원래대로)
const MON0 = [3, 6, 12];
function setupLCControls(a) {
  const lc = a === 'land' || a === 'nrg',
    k = LC_KIND[a];
  const ms = lc ? k.mopts : MON0;
  S.months = lc ? k.months : 12;
  $('#mon').innerHTML = ms.map(m => `<option value="${m}"${m === S.months ? ' selected' : ''}>${lc ? m / 12 + '년' : m + '개월'}</option>`).join('');
  let o = document.getElementById('lclab');
  if (!o) {
    o = document.createElement('label');
    o.id = 'lclab';
    o.style.gridColumn = '1/-1';
    o.innerHTML = '조건<select id="lcopt"></select>';
    $('.ctrl').appendChild(o);
    $('#lcopt').onchange = () => {
      LC.opt[S.asset] = $('#lcopt').value;
      recomputeLC();
    };
  }
  let z = document.getElementById('lzlab');
  if (!z) {
    z = document.createElement('label');
    z.id = 'lzlab';
    z.style.gridColumn = '1/-1';
    z.innerHTML = '용도지역<select id="lczone"></select>';
    o.after(z);
    $('#lczone').onchange = () => {
      LC.zone = $('#lczone').value;
      recomputeLC();
    };
  }
  z.style.display = lc ? '' : 'none';
  if (lc) lcZoneOptions();
  o.style.display = lc ? '' : 'none';
  if (lc) {
    $('#lcopt').innerHTML = k.opts.map(x => `<option value="${x.k}">${x.t}</option>`).join('');
    $('#lcopt').value = LC.opt[a];
  }
  for (const id of ['rpt', 'rpt2', 'rfl', 'smbox']) {
    const e = document.getElementById(id);
    if (e) e.style.display = lc ? 'none' : id === 'smbox' ? 'flex' : '';
  }
  const fs = document.querySelector('#rptfold > summary');
  if (fs) fs.textContent = lc ? '인증키 설정' : '보고서 PPT · 인증키';
  const tabs = document.querySelector('.tabs');
  if (tabs) tabs.style.display = lc ? 'none' : '';
  // 세대수·준공 필터는 아파트 목록에만 쓰이므로 다른 유형에서는 숨긴다
  for (const id of ['hh', 'age']) $('#' + id).closest('label').style.display = a === 'apt' ? '' : 'none';
  const mt = $('#metric');
  if (mt) mt.closest('label').style.display = lc ? 'none' : '';
}

/* ===== src/86-vworld.js ===== */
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
const NOOP = () => {};
function jsonp(url, ms, label) {
  return new Promise((res, rej) => {
    const cb = 'vwcb' + ++VWN,
      s = document.createElement('script');
    const done = late => {
      clearTimeout(t);
      s.remove();
      if (!late) return void delete window[cb];
      window[cb] = NOOP; // 시간 초과 뒤 늦게 도착한 응답은 버리고, 2분 뒤 이름도 지운다
      setTimeout(() => delete window[cb], 120000);
    };
    const t = setTimeout(() => {
      done(true);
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
async function vwDongCode(g) {
  const k = g.code + '|' + g.umd;
  if (VWCODE.has(k)) return VWCODE.get(k);
  const p = LCDONG.get(k),
    b = p && (await regionB(p[0], p[1])),
    c = b ? b.code : '';
  if (b !== undefined && p) VWCODE.set(k, c); // 조회 실패는 기억하지 않는다
  return c;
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

/* ===== src/87-bldmatch.js ===== */
// 상가·업무 일반(통건물): 가려진 지번을 건축물대장(표제부)의 대지면적·연면적·사용승인연도와 대조해 추정한다.
// 같은 동에서 대지면적과 연면적이 모두 맞는 필지가 하나뿐이면 그 필지로 보고(추정), 여러 개면 후보 개수만 표시한다.
// 건축물대장은 동 전체를 지번 없이도 받을 수 있고(한 쪽 100건), 일반건축물만 쓴다.
const BR_PAGES = 60; // 한 동 최대 6,000건 — 넘으면 그 동은 건너뜀
async function brRows(code10) {
  return cachedMonth('brt', code10, '200001', async () => {
    const out = [];
    for (let page = 1; page <= BR_PAGES; page++) {
      let d;
      try {
        d = await apiPage(BLD_API, { sigunguCd: code10.slice(0, 5), bjdongCd: code10.slice(5), numOfRows: 100, pageNo: page, _type: 'json' });
      } catch (e) {
        if (e.kind === 'net') throw { msg: '건축물대장 조회에 접속하지 못했어요' };
        if (e.kind === 'key' && /^HTTP/.test(e.msg || '')) throw { msg: '건축물대장 조회 권한 오류 (' + e.msg + ')' };
        if (/^HTTP/.test(e.msg || '')) throw { msg: '건축물대장 조회 오류 (' + e.msg + ')' };
        throw { msg: '건축물대장 조회 오류: ' + (e.msg || '응답을 읽지 못했어요') };
      }
      for (const o of d.items) {
        if (o.regstrKindCdNm && !/일반/.test(o.regstrKindCdNm)) continue;
        const bun = parseInt(o.bun, 10) || 0,
          ji = parseInt(o.ji, 10) || 0,
          tot = num(o.totArea),
          plat = num(o.platArea);
        if (!bun || !tot || !plat) continue;
        out.push([(o.platGbCd === '1' ? '산' : '') + bun + (ji ? '-' + ji : ''), o.mainPurpsCdNm || '', tot, plat, parseInt(String(o.useAprDay || '').slice(0, 4), 10) || 0]);
      }
      if (page * 100 >= d.total || !d.items.length) return out;
      if (page === BR_PAGES) throw { msg: '이 동은 건물이 너무 많아(6천 건 초과) 통건물 위치 추정을 건너뛰었어요' };
    }
    return out;
  });
}
async function nrgEstimate(kind, near, tok) {
  if (kind !== 'nrg' || !KEY) return;
  VWERR.msg = '';
  const st = { est: 0, cand: 0, none: 0 };
  LC.vw = st;
  const ok = t => !t.bm && !t.share && t.btype.includes('일반') && t.pArea > 0 && t.bArea > 0;
  const ms = near.filter(g => g.masked && g.trades.some(ok));
  let n = 0;
  await pool(ms, 2, async g => {
    if (tok !== S.token || VWERR.msg) return;
    try {
      const code = await vwDongCode(g);
      if (!code) return;
      const rows = await brRows(code),
        par = new Map(); // 필지 -> { jb, plat, tot(합), b: [[연면적, 연도, 용도]] }
      for (const r of rows) {
        let p = par.get(r[0]);
        if (!p) par.set(r[0], (p = { jb: r[0], plat: r[3], tot: 0, b: [] }));
        p.tot += r[2];
        p.b.push([r[2], r[4], r[1]]);
      }
      const all = [...par.values()];
      for (const t of g.trades.slice()) {
        if (!ok(t)) continue;
        t.bm = true;
        const pt = Math.max(0.5, t.pArea * 0.005),
          bt = Math.max(0.5, t.bArea * 0.005),
          re = vwMaskRe(t.jibun);
        let hit = all.filter(p => Math.abs(p.plat - t.pArea) <= pt && (Math.abs(p.tot - t.bArea) <= bt || p.b.some(x => Math.abs(x[0] - t.bArea) <= bt)));
        if (!hit.length) {
          st.none++;
          continue;
        }
        if (re && hit.some(p => re.test(p.jb))) hit = hit.filter(p => re.test(p.jb));
        if (hit.length > 1 && t.by) {
          const y = hit.filter(p => p.b.some(x => x[1] && Math.abs(x[1] - t.by) <= 1));
          if (y.length) hit = y;
        }
        if (hit.length > 1) {
          const u = hit.filter(p => p.b.some(x => x[2] && t.kind && (x[2].startsWith(t.kind) || t.kind.startsWith(x[2].replace(/시설$/, '')))));
          if (u.length) hit = u;
        }
        if (hit.length === 1) {
          const jb = hit[0].jb,
            key = g.code + '|' + g.umd + '|' + jb;
          let pg = LCD.nrg.get(key);
          if (!pg) LCD.nrg.set(key, (pg = { key, code: g.code, umd: g.umd, sgg: g.sgg, jibun: jb, masked: false, est: true, trades: [], pe: undefined, p: undefined }));
          g.trades.splice(g.trades.indexOf(t), 1);
          t.mj = t.jibun;
          t.jibun = jb;
          t.est = true;
          pg.trades.push(t);
          if (!near.includes(pg)) near.push(pg);
          st.est++;
        } else {
          t.cand = hit.length;
          t.candTxt = hit.slice(0, 6).map(p => p.jb).join(', ') + (hit.length > 6 ? ' …' : '');
          st.cand++;
        }
      }
    } catch (e) {
      VWERR.msg = e.msg || '건축물대장 조회 실패';
    }
    status(`건축물대장 면적 대조 중… ${++n}/${ms.length}${ms.length > 3 ? ' (처음 한 번만 오래 걸려요)' : ''}`);
  });
}

/* ===== src/88-export.js ===== */
// 토지·상가 거래 엑셀 내보내기 — 지금 화면의 반경·기간·필터에 맞는 거래를 ExcelJS로 만든다.
// 평(면적)·평당가·공시지가 배율·요약 통계는 값이 아니라 수식이라, 엑셀에서 고쳐 쓰면 같이 바뀐다.
const loadExcelLib = () => loadLib('https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js', 'ExcelJS', '엑셀 라이브러리를 불러오지 못했어요.');
const XL_FONT = { name: '맑은 고딕', size: 10 },
  XL_NAVY = 'FF1F3A5F',
  XL_LINE = { style: 'thin', color: { argb: 'FFBFC5CE' } };
const XL_MID = { vertical: 'middle' };
const xlBorder = { top: XL_LINE, left: XL_LINE, bottom: XL_LINE, right: XL_LINE };
function xlHead(row) {
  row.eachCell(c => {
    c.font = Object.assign({}, XL_FONT, { bold: true, color: { argb: 'FFFFFFFF' } });
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: XL_NAVY } };
    c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    c.border = xlBorder;
  });
  row.height = 28;
}
const xlDate = ymd => new Date(Date.UTC(Math.floor(ymd / 10000), Math.floor((ymd % 10000) / 100) - 1, ymd % 100)); // 엑셀은 UTC 자정이어야 날짜가 하루 밀리지 않는다
async function exportLC() {
  const btn = $('#lcxl'),
    land = S.asset === 'land',
    kd = lcKind();
  const items = LC.list.filter(it => LC.sum.get(it.g.key));
  if (!items.length) return;
  try {
    if (btn) {
      btn.disabled = true;
      btn.textContent = '만드는 중…';
    }
    await loadExcelLib();
    if ((S.asset === 'land') !== land || !isLC() || items.some(it => !LC.sum.get(it.g.key))) throw new Error('만드는 도중 조건이 바뀌었어요. 다시 눌러 주세요.');
    const wb = new ExcelJS.Workbook();
    wb.creator = '부동산 실거래 지도';
    const ws = wb.addWorksheet('거래내역', { views: [{ state: 'frozen', ySplit: 1 }] });
    const cols = land
      ? [['No', 6], ['계약일', 11], ['시군구', 11], ['읍면동', 14], ['지번', 11], ['지번 구분', 14], ['지목', 9], ['용도지역', 14], ['거래면적(㎡)', 11], ['거래면적(평)', 11], ['거래금액(원)', 16], ['평당가(원/평)', 15], ['지분거래', 8], ['대상지 거리(m)', 11], ['개별공시지가(원/㎡)', 14], ['공시지가 배율', 10]]
      : [['No', 6], ['계약일', 11], ['시군구', 11], ['읍면동', 14], ['지번', 11], ['지번 구분', 14], ['유형', 7], ['건물주용도', 14], ['용도지역', 14], ['건물면적(㎡)', 11], ['대지면적(㎡)', 11], ['기준면적(평)', 11], ['층', 6], ['사용승인연도', 9], ['거래금액(원)', 16], ['평당가(원/평)', 15], ['대상지 거리(m)', 11], ['개별공시지가(원/㎡)', 14], ['공시지가 배율', 10]];
    ws.columns = cols.map(c => ({ width: c[1] }));
    xlHead(ws.addRow(cols.map(c => c[0])));
    const rows = [];
    for (const it of items)
      for (const t of LC.sum.get(it.g.key).arr) rows.push({ g: it.g, d: it.d, t });
    rows.sort((a, b) => b.t.ymd - a.t.ymd || a.d - b.d);
    const gb = r => (r.g.masked ? (r.t.cand ? `비공개(후보 ${r.t.cand}필지: ${r.t.candTxt || ''})` : '비공개(동 단위)') : r.g.est ? (r.t.ned ? '추정(공부면적)' : '추정') : '공개');
    // 열 번호 → 숫자 서식
    const F1 = '#,##0.0',
      F0 = '#,##0',
      FX = '0.0"배"',
      fmts = land ? { 9: F1, 10: F1, 11: F0, 12: F0, 14: F0, 15: F0, 16: FX } : { 10: F1, 11: F1, 12: F1, 15: F0, 16: F0, 17: F0, 18: F0, 19: FX };
    rows.forEach((r, i) => {
      const n = i + 2,
        t = r.t,
        jg = r.g.jiga ? r.g.jiga.v : null;
      const vals = land
        ? [i + 1, xlDate(t.ymd), r.g.sgg, r.g.umd, r.g.masked ? t.jibun : r.g.jibun, gb(r), t.kind, t.zone, t.area, { formula: `I${n}/${PY}`, result: t.area / PY }, t.amt * 10000, { formula: `K${n}/J${n}`, result: lcUnit(t) * 10000 }, t.share ? '지분' : '', Math.round(r.d), jg, jg ? { formula: `K${n}/I${n}/O${n}`, result: lcRatio(t, r.g) } : null]
        : [i + 1, xlDate(t.ymd), r.g.sgg, r.g.umd, r.g.masked ? t.jibun : r.g.jibun, gb(r), t.btype.includes('일반') ? '일반' : '집합', t.kind, t.zone, t.bArea, t.pArea || null, { formula: `${LC.opt.nrg === 'gen' ? 'K' : 'J'}${n}/${PY}`, result: lcBasis(t) / PY }, t.floor || null, t.by || null, t.amt * 10000, { formula: `O${n}/L${n}`, result: lcUnit(t) * 10000 }, Math.round(r.d), jg, jg && LC.opt.nrg === 'gen' ? { formula: `O${n}/K${n}/R${n}`, result: lcRatio(t, r.g) } : null];
      const row = ws.addRow(vals);
      row.eachCell({ includeEmpty: true }, c => {
        c.font = XL_FONT;
        c.border = xlBorder;
        c.alignment = XL_MID;
      });
      row.getCell(2).numFmt = 'yyyy-mm-dd';
      for (const [c, f] of Object.entries(fmts)) row.getCell(+c).numFmt = f;
    });
    const last = rows.length + 1,
      pc = land ? 'L' : 'P', // 평당가 열
      gc = 'F'; // 지번 구분 열
    ws.autoFilter = { from: 'A1', to: ws.getRow(1).getCell(cols.length).address };
    // 요약 시트 — 거래내역을 수식으로 집계
    const sm = wb.addWorksheet('요약', { views: [{ showGridLines: false }] });
    sm.columns = [{ width: 24 }, { width: 22 }, { width: 50 }];
    const title = sm.addRow([`${kd.name} 실거래 조회 요약`]);
    title.font = Object.assign({}, XL_FONT, { bold: true, size: 14 });
    sm.addRow([]);
    const meta = [
      ['대상지', (S.center && S.center.label) || '선택한 위치'],
      ['반경', radiusTxt(S.rad)],
      ['기간', '최근 ' + yrsTxt()],
      ['조건', lcFilterTxt()],
      ['기준일', isoDate(new Date())],
    ];
    for (const m of meta) {
      const r = sm.addRow(m);
      r.getCell(1).font = Object.assign({}, XL_FONT, { bold: true });
      r.getCell(2).font = XL_FONT;
    }
    sm.addRow([]);
    xlHead(sm.addRow(['항목', '값', '비고']));
    const rng = c => `거래내역!${c}2:${c}${last}`;
    const stat = [
      ['거래 건수', { formula: `COUNT(${rng(pc)})` }, '필터에 맞는 거래'],
      ['중위 평당가(원/평)', { formula: `MEDIAN(${rng(pc)})` }, land ? '거래금액 ÷ 거래면적(평)' : LC.opt.nrg === 'gen' ? '거래금액 ÷ 대지면적(평)' : '거래금액 ÷ 전용면적(평)'],
      ['평균 평당가(원/평)', { formula: `AVERAGE(${rng(pc)})` }, ''],
      ['최고 평당가(원/평)', { formula: `MAX(${rng(pc)})` }, ''],
      ['최저 평당가(원/평)', { formula: `MIN(${rng(pc)})` }, ''],
      ['지번 추정 거래 건수', { formula: `COUNTIF(${rng(gc)},"추정*")` }, '면적 대조로 지번을 추정한 거래'],
      ['지번 비공개 거래 건수', { formula: `COUNTIF(${rng(gc)},"비공개*")` }, '동 단위로만 알 수 있는 거래'],
    ];
    for (const s of stat) {
      const r = sm.addRow(s);
      r.eachCell(c => {
        c.font = XL_FONT;
        c.border = xlBorder;
      });
      r.getCell(2).numFmt = '#,##0';
    }
    sm.addRow([]);
    const notes = [
      '출처: 국토교통부 실거래가 공개자료' + (land ? ', 브이월드 연속지적도(개별공시지가)' : '') + (land ? '' : ', 건축물대장(추정 지번)'),
      '지번이 가려진 거래는 지목·면적 등을 대조해 필지를 추정한 값이며 실제와 다를 수 있습니다 (지번 구분 열 참고).',
      '지분거래는 ' + (land && LC.opt.land === 'incl' ? '포함' : '제외') + '했습니다. 해제된 거래는 제외했습니다.',
      '평·평당가·공시지가 배율·요약 값은 수식입니다.',
    ];
    for (const n of notes) {
      const r = sm.addRow([n]);
      r.getCell(1).font = Object.assign({}, XL_FONT, { color: { argb: 'FF555B66' } });
    }
    // 용도지역별 시트 — 건수·평균은 거래내역을 참조하는 수식, 중위·최고·최저는 값
    const zc = land ? 'H' : 'I', // 용도지역 열
      zs = wb.addWorksheet('용도지역별', { views: [{ state: 'frozen', ySplit: 1 }] });
    zs.columns = [{ width: 22 }, { width: 8 }, { width: 18 }, { width: 18 }, { width: 18 }, { width: 18 }];
    xlHead(zs.addRow(['용도지역', '건수', '중위 평당가(원/평)', '평균 평당가(원/평)', '최고 평당가(원/평)', '최저 평당가(원/평)']));
    lcZoneGroups(rows.map(r => r.t)).forEach(([z, v]) => {
      const u = v.map(t => lcUnit(t) * 10000),
        raw = v[0].zone || '',
        crit = raw ? `"${raw.replace(/"/g, '""')}"` : '""';
      const row = zs.addRow([
        znLab(z) + (LC.tz && z && z === zn(LC.tz) ? ' (대상지)' : ''),
        raw && v.every(t => t.zone === raw) ? { formula: `COUNTIF(${rng(zc)},${crit})`, result: v.length } : v.length,
        Math.round(med(u)),
        raw && v.every(t => t.zone === raw) ? { formula: `AVERAGEIF(${rng(zc)},${crit},${rng(pc)})`, result: u.reduce((x, y) => x + y, 0) / u.length } : Math.round(u.reduce((x, y) => x + y, 0) / u.length),
        Math.round(Math.max(...u)),
        Math.round(Math.min(...u)),
      ]);
      row.eachCell({ includeEmpty: true }, c => {
        c.font = XL_FONT;
        c.border = xlBorder;
        c.alignment = { vertical: 'middle', horizontal: c.col === 1 ? 'left' : 'right' };
      });
      for (let i = 3; i <= 6; i++) row.getCell(i).numFmt = '#,##0';
    });
    // 필지별 시트
    const pj = wb.addWorksheet('필지별', { views: [{ state: 'frozen', ySplit: 1 }] });
    pj.columns = [{ width: 14 }, { width: 14 }, { width: 14 }, { width: 8 }, { width: 18 }, { width: 12 }, { width: 14 }];
    xlHead(pj.addRow(['읍면동', '지번', '지번 구분', '건수', '중위 평당가(원/평)', '최근 거래일', '대상지 거리(m)']));
    items
      .slice()
      .sort((a, b) => a.d - b.d)
      .forEach(it => {
        const s = LC.sum.get(it.g.key),
          row = pj.addRow([it.g.umd, it.g.masked ? '(비공개)' : it.g.jibun, it.g.masked ? '비공개(동 단위)' : it.g.est ? '추정' : '공개', s.n, Math.round(s.med * 10000), xlDate(s.latest), Math.round(it.d)]);
        row.eachCell(c => {
          c.font = XL_FONT;
          c.border = xlBorder;
        });
        row.getCell(5).numFmt = '#,##0';
        row.getCell(6).numFmt = 'yyyy-mm-dd';
        row.getCell(7).numFmt = '#,##0';
      });
    // 모든 시트·모든 셀 세로 가운데 맞춤 (가로 맞춤·줄바꿈은 그대로 둔다)
    wb.eachSheet(sh =>
      sh.eachRow({ includeEmpty: true }, r =>
        r.eachCell({ includeEmpty: true }, c => {
          if (!c.alignment) c.alignment = XL_MID;
          else if (c.alignment.vertical !== 'middle') c.alignment = Object.assign({}, c.alignment, XL_MID);
        }),
      ),
    );
    const buf = await wb.xlsx.writeBuffer(),
      a = document.createElement('a'),
      lab = ((S.center && S.center.label) || '대상지').replace(/[\\/:*?"<>|]/g, '').slice(0, 24);
    a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    a.download = `${kd.name}_실거래_${lab}_${isoDate(new Date()).replace(/-/g, '')}.xlsx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  } catch (e) {
    status('엑셀을 만들지 못했어요: ' + (e.message || e), true);
  } finally {
    const b = $('#lcxl');
    if (b) {
      b.disabled = false;
      b.textContent = '엑셀 내려받기';
    }
  }
}

/* ===== src/90-map-ui.js ===== */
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

/* ===== src/99-init.js ===== */
// 화면 구성·이벤트 연결·카카오 지도 불러오기·시작
/* ---------- 초기화 ---------- */
function bind() {
  const tabs = document.createElement('div');
  tabs.className = 'tabs';
  tabs.innerHTML =
    '<button data-tab="trade" class="on">실거래 (매매·분양권·입주권)</button><button data-tab="sale">분양정보 (청약홈·분석)</button>';
  const mkAssets = cls => {
    const d = document.createElement('div');
    d.className = cls;
    d.innerHTML = '<button data-asset="apt" class="on">아파트</button><button data-asset="offi">오피스텔</button><button data-asset="land">토지</button><button data-asset="nrg">상가·업무</button>';
    d.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (b) setAsset(b.dataset.asset);
    });
    return d;
  };
  $('.sbox').before(tabs);
  tabs.before(mkAssets('assets')); // 유형 버튼은 왼쪽 패널 한 곳에만 둔다 (예전에는 지도 위에도 같은 버튼이 있었다)
  tabs.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (b) setTab(b.dataset.tab);
  });
  $('#band').innerHTML = BANDS.map(b => `<option value="${b.k}">${b.t}</option>`).join('');
  $('#rad').onchange = () => {
    S.rad = S.radBy[S.asset] = +$('#rad').value;
    if (circle) circle.setRadius(S.rad);
    refresh(true);
  };
  const onFilter = () => {
    S.hhMax = +$('#hh').value;
    S.ageMax = +$('#age').value;
    recompute();
    if (S.center) loadBld(S.token); // 아파트 모드에서만 조회한다
  };
  $('#hh').onchange = onFilter;
  $('#age').onchange = onFilter;
  $('#mon').onchange = () => {
    S.months = +$('#mon').value;
    if (S.center) refresh(false);
  };
  $('#band').onchange = () => {
    S.band = $('#band').value;
    S.dtype = null;
    recompute();
  };
  $('#metric').onchange = () => {
    S.metric = $('#metric').value;
    recompute();
  };
  $('#sort').onchange = () => {
    S.sort = $('#sort').value;
    recompute();
  };
  {
    const yl = document.createElement('label');
    yl.id = 'ylab';
    yl.style.display = 'none';
    yl.innerHTML =
      'PPT 준공연도<select id="oyear"><option value="0">제한 없음</option><option value="3">3년 이내</option><option value="5">5년 이내</option><option value="10">10년 이내</option></select>';
    yl.style.gridColumn = '1/-1';
    yl.dataset.pending = '1';
    $('.ctrl').appendChild(yl);
    $('#oyear').onchange = () => {
      S.oyear = +$('#oyear').value;
    };
  }
  $('#go').onclick = () => doSearch(true);
  const rb = document.createElement('button');
  rb.id = 'rpt';
  rb.textContent = '이 위치의 반경 기준 시장조사 기초자료 PPT 만들기';
  rb.style.cssText = 'grid-column:1/-1;padding:7px';
  $('.ctrl').appendChild(rb);
  rb.onclick = () => (S.asset === 'offi' ? makeOffiReport(false) : makeReport(false));
  const rb2 = document.createElement('button');
  rb2.id = 'rpt2';
  rb2.textContent = '상세자료 PPT 만들기 (입지현황 지도·입지환경·인구·연령·입주예정 포함, 1~2분 더 걸려요)';
  rb2.style.cssText = 'grid-column:1/-1;padding:7px';
  $('.ctrl').appendChild(rb2);
  rb2.onclick = () => (S.asset === 'offi' ? makeOffiReport(true) : makeReport(true));
  smSetup();
  {
    const fl = document.createElement('label');
    fl.id = 'rfl';
    fl.style.cssText = 'grid-column:1/-1';
    fl.innerHTML =
      'PPT 글꼴 <select id="rfont"><option value="ns">나눔스퀘어</option><option value="kp">KoPubWorld돋움</option><option value="mg">맑은 고딕</option></select> <small style="color:#6b7785">보는 PC에 설치된 글꼴만 적용돼요</small>';
    $('.ctrl').appendChild(fl);
    try {
      $('#rfont').value = localStorage.getItem('rfont') || 'mg';
    } catch (e) {}
    $('#rfont').onchange = () => {
      try {
        localStorage.setItem('rfont', $('#rfont').value);
      } catch (e) {}
    };
  }
  // PPT 버튼·위치도·글꼴·인증키는 자주 쓰지 않으므로 접는 상자 하나에 모아 목록이 위로 올라오게 한다 (열림 여부는 브라우저에 기억)
  {
    const fold = document.createElement('details');
    fold.id = 'rptfold';
    fold.className = 'fold';
    fold.innerHTML = '<summary>보고서 PPT · 인증키</summary><div class="fbody"></div>';
    $('.ctrl').after(fold);
    const fb = fold.querySelector('.fbody');
    for (const id of ['rpt', 'rpt2', 'ylab', 'smbox', 'rfl']) {
      const e = document.getElementById(id);
      if (e) {
        e.style.gridColumn = '';
        fb.appendChild(e);
      }
    }
    try {
      fold.open = localStorage.getItem('rptfold') === '1';
    } catch (e) {}
    fold.addEventListener('toggle', () => {
      try {
        localStorage.setItem('rptfold', fold.open ? '1' : '0');
      } catch (e) {}
    });
  }
  $('#q').addEventListener('input', () => {
    clearTimeout(deb);
    const q = $('#q').value.trim();
    if (q.length < 2) {
      sugSeq++;
      $('#sug').style.display = 'none';
      return;
    }
    deb = setTimeout(() => doSearch(false), 300);
  });
  $('#q').addEventListener('keydown', e => {
    const n = sugItems.length;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      sugOn = Math.min(n - 1, sugOn + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      sugOn = Math.max(0, sugOn - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (sugOn >= 0 && n) choose(sugOn);
      else doSearch(true);
      return;
    } else if (e.key === 'Escape') {
      $('#sug').style.display = 'none';
      return;
    } else return;
    [...$('#sug').children].forEach((d, k) => d.classList.toggle('on', k === sugOn));
  });
  $('#sug').addEventListener('mousedown', e => {
    const d = e.target.closest('[data-k]');
    if (d) {
      e.preventDefault();
      choose(+d.dataset.k);
    }
  });
  $('#q').addEventListener('blur', () =>
    setTimeout(() => {
      $('#sug').style.display = 'none';
    }, 150),
  );
  $('#list').addEventListener('click', e => {
    const d = e.target.closest('.item');
    if (!d) return;
    if (d.dataset.lid) openLC(d.dataset.lid, true);
    else if (d.dataset.oid) openOffi(d.dataset.oid, true);
    else if (d.dataset.sid) openSale(d.dataset.sid);
    else if (d.dataset.vid) openSilv(d.dataset.vid);
    else select(+d.dataset.id, true);
  });
}
function loadKakao() {
  return new Promise((res, rej) => {
    const url =
      cfg.SDK_URL || `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(cfg.KAKAO_JS_KEY)}&libraries=services&autoload=false`;
    const s = document.createElement('script');
    s.src = url;
    s.onload = () => kakao.maps.load(res);
    s.onerror = () => rej(new Error('카카오 지도 스크립트를 불러오지 못했어요.'));
    document.head.appendChild(s);
  });
}
// 인증키 칸 3개(국토부·브이월드·국가중점)를 접히는 '인증키 설정' 상자 하나에 모은다. 키가 다 있으면 접어 두고, 빠진 키가 있으면 펼친다.
const KEYSPEC = [
  {
    id: 'molit', ls: 'molit_key', name: '국토부', label: '국토부 인증키', ph: '국토부(공공데이터포털) 인증키 붙여넣기',
    get: () => KEY,
    set: v => {
      KEY = v;
      S.hasData = !!v;
      if (!v) return;
      apiIdx = 0;
      apiLocked = false;
      bldErr = null;
      kaptErr = null;
      if (S.tab === 'sale') loadSaleTab();
      if (S.center) refresh(false);
      else status('주소를 검색하면 시세가 표시돼요.');
    },
  },
  {
    id: 'vworld', ls: 'vworld_key', name: '브이월드', label: '브이월드 인증키', ph: '브이월드 2D데이터 API 키 (토지 지번 추정·용도지역)',
    get: () => VWKEY,
    set: v => {
      VWKEY = v;
      if (v && isLC() && S.center) refresh(false);
    },
  },
  {
    id: 'ned', ls: 'vworld_ned_key', name: '국가중점', label: '브이월드 국가중점 키', ph: '브이월드 국가중점 API 키 (후보 필지 공부상 면적 대조)',
    get: () => NEDKEY,
    set: v => {
      NEDKEY = v;
      NEDERR.msg = '';
      if (v && isLC() && S.center) refresh(false);
    },
  },
];
function renderKeys() {
  let f = $('#keyfold');
  if (!f) {
    f = document.createElement('details');
    f.id = 'keyfold';
    f.className = 'keyfold';
    const fb = document.querySelector('#rptfold .fbody');
    if (fb) fb.appendChild(f);
    else $('.ctrl').after(f);
    f.addEventListener('toggle', () => (f.dataset.touched = '1'));
  }
  const miss = KEYSPEC.filter(k => !k.get()).map(k => k.name);
  f.innerHTML =
    `<summary>${miss.length ? `인증키 설정 · ${miss.join('·')} 키 없음` : `인증키 설정 · ${KEYSPEC.length}개 사용 중`}</summary>` +
    KEYSPEC.map(k =>
      k.get()
        ? `<div class="keybox"><span>${k.label} ${k.get() === DEFKEY[k.id] ? '사이트 기본 키 사용 중' : '저장됨 (이 브라우저에만)'}</span> <button data-kchg="${k.id}">변경</button></div>`
        : `<div class="keybox"><input data-kin="${k.id}" type="password" autocomplete="off" placeholder="${k.ph}"><button data-ksave="${k.id}" class="pri">저장</button></div>`,
    ).join('');
  if (miss.length && !f.dataset.touched) {
    f.open = true;
    const rf = $('#rptfold');
    if (rf) rf.open = true; // 빠진 키가 있으면 바깥 상자도 펼쳐 바로 보이게
  }
  f.onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    const k = KEYSPEC.find(x => x.id === (b.dataset.kchg || b.dataset.ksave));
    if (b.dataset.kchg) {
      saveKey(k.ls, '');
      k.set('');
    } else {
      const v = f.querySelector(`[data-kin="${k.id}"]`).value.trim();
      if (!v) return;
      saveKey(k.ls, v);
      k.set(v);
    }
    f.dataset.touched = '1';
    renderKeys();
  };
}
async function init() {
  bind();
  renderKeys();
  renderList();
  await loadCaches();
  try {
    await loadComplexes();
  } catch (e) {
    status('단지 데이터를 불러오지 못했어요: ' + e.message, true);
    return;
  }
  if (!cfg.KAKAO_JS_KEY && !cfg.SDK_URL) {
    status('카카오 JavaScript 키가 설정되지 않았어요. (저장소 Settings > Variables 에 KAKAO_JS_KEY 등록 후 다시 배포)', true);
    return;
  }
  try {
    await loadKakao();
  } catch (e) {
    status(e.message + ' 카카오 개발자 콘솔에 이 사이트 주소가 등록돼 있는지 확인하세요.', true);
    return;
  }
  map = new kakao.maps.Map($('#map'), { center: new kakao.maps.LatLng(37.5665, 126.978), level: 8 });
  map.addControl(new kakao.maps.ZoomControl(), kakao.maps.ControlPosition.RIGHT);
  // 창 크기·패널 폭이 바뀌면 지도 타일을 다시 맞춘다 (안 하면 오른쪽·아래가 회색으로 비어 보인다)
  if (window.ResizeObserver) new ResizeObserver(() => map.relayout()).observe($('#map'));
  map.addControl(new kakao.maps.MapTypeControl(), kakao.maps.ControlPosition.TOPRIGHT);
  // 지적편집도(용도지역 색 구분) 겹쳐 보기 — 카카오 기본 레이어, 켜짐 여부는 브라우저에 기억
  const distBtn = document.createElement('button');
  distBtn.className = 'distbtn';
  distBtn.type = 'button';
  distBtn.textContent = '지적편집도';
  distBtn.title = '용도지역(주거·상업·공업·녹지)을 색으로 겹쳐 보기';
  const setDistrict = on => {
    if (on) map.addOverlayMapTypeId(kakao.maps.MapTypeId.USE_DISTRICT);
    else map.removeOverlayMapTypeId(kakao.maps.MapTypeId.USE_DISTRICT);
    distBtn.classList.toggle('on', on);
    try { localStorage.setItem('use_district', on ? '1' : '0'); } catch (e) {}
  };
  distBtn.addEventListener('click', () => setDistrict(!distBtn.classList.contains('on')));
  $('#map').appendChild(distBtn);
  let distOn = false;
  try { distOn = localStorage.getItem('use_district') === '1'; } catch (e) {}
  if (distOn) setDistrict(true);
  geocoder = new kakao.maps.services.Geocoder();
  places = new kakao.maps.services.Places();
  kakao.maps.event.addListener(map, 'zoom_changed', onZoom);
  kakao.maps.event.addListener(map, 'idle', () => {
    if (LC.cull && isLC()) renderLCPins(); // 토지·상가 핀이 많을 때: 지도를 옮기면 보이는 곳만 다시 찍는다
  });
  kakao.maps.event.addListener(map, 'click', ev => {
    const ll = ev.latLng,
      lat = ll.getLat(),
      lon = ll.getLng();
    setCenter(lat, lon, '지도에서 선택한 위치', { keepView: true });
    geocoder.coord2Address(lon, lat, (r, st) => {
      if (st === kakao.maps.services.Status.OK && r[0]) {
        const a = (r[0].address && r[0].address.address_name) || '';
        if (a && S.center && S.center.lat === lat) {
          S.center.label = a;
          renderList();
        }
      }
    });
  });
  if (!S.hasData) status('아래에 국토부 인증키를 입력하면 시세가 표시돼요.');
}
init();
})();
