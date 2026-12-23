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
