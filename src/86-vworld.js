// 토지: 지번이 가려진 거래를 브이월드 연속지적도의 필지 면적·지목과 대조해 지번을 추정한다.
// 같은 동에서 지목이 같고 면적이 맞는 필지가 딱 하나면 그 필지로 보고 지도에 찍고(추정), 여러 개면 후보 개수만 표시한다.
let VWKEY = '';
try {
  VWKEY = localStorage.getItem('vworld_key') || '';
} catch (e) {}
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
function renderVwKey() {
  let el = document.getElementById('vwbox');
  if (!el) {
    el = document.createElement('div');
    el.id = 'vwbox';
    el.className = 'keybox';
    $('#keybox').after(el);
  }
  if (VWKEY) {
    el.innerHTML = '<span>브이월드 인증키 저장됨 (토지 지번 추정용)</span> <button id="vwchg">변경</button>';
    $('#vwchg').onclick = () => {
      VWKEY = '';
      try {
        localStorage.removeItem('vworld_key');
      } catch (e) {}
      renderVwKey();
    };
    return;
  }
  el.innerHTML =
    '<input id="vwin" type="password" autocomplete="off" placeholder="브이월드 인증키 (선택 · 토지 가려진 지번 추정용)"><button id="vwsave" class="pri">저장</button><small>키는 이 브라우저에만 저장돼요. 발급 때 등록한 도메인과 이 사이트 주소가 같아야 해요.</small>';
  $('#vwsave').onclick = () => {
    const v = $('#vwin').value.trim();
    if (!v) return;
    VWKEY = v;
    try {
      localStorage.setItem('vworld_key', v);
    } catch (e) {}
    renderVwKey();
    if (isLC() && S.center) refresh(false);
  };
}
// 응답이 늦거나 끊기면 ms 뒤 실패로 본다 (to: 시간 초과, net: 접속 실패 — 둘 다 다시 시도 대상)
function vwJsonp(params, ms) {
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
      rej({ msg: '브이월드 응답 시간 초과', to: true });
    }, ms || 25000);
    window[cb] = d => {
      done();
      res(d);
    };
    s.onerror = () => {
      done();
      rej({ msg: '브이월드에 접속하지 못했어요 (인증키·도메인 등록 또는 네트워크 확인)', net: true });
    };
    s.src = 'https://api.vworld.kr/req/data?' + new URLSearchParams(Object.assign({ callback: cb }, params));
    document.head.appendChild(s);
  });
}
// 키에 등록된 도메인 표기(도메인만 / https:// / http://)가 무엇인지 몰라서, 인증키 오류면 표기를 바꿔 다시 시도한다
let VWDOM = '';
async function vwCall(params, ms) {
  const h = location.hostname,
    doms = VWDOM ? [VWDOM] : [h, 'https://' + h, 'http://' + h];
  let d;
  for (const dom of doms) {
    d = await vwJsonp(Object.assign({ domain: dom }, params), ms);
    const r = d && d.response;
    if (r && r.status === 'ERROR' && /인증키|도메인|key/i.test((r.error && (r.error.text || r.error.code)) || '')) continue;
    VWDOM = dom;
    return d;
  }
  return d;
}
// 시간 초과·접속 실패는 기다리는 시간을 늘려 두 번 더 시도한다 (20초 → 35초 → 35초)
const VW_TO = [20000, 35000, 35000],
  VW_WAIT = [0, 1500, 4000];
async function vwCallRetry(params) {
  let last;
  for (let i = 0; i < VW_TO.length; i++) {
    if (VW_WAIT[i]) await sleep(VW_WAIT[i]);
    try {
      return await vwCall(params, VW_TO[i]);
    } catch (e) {
      last = e;
      if (!e.to && !e.net) throw e;
    }
  }
  throw last;
}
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
  await pool([...new Set(todo.map(g => g.code + '|' + g.umd))], 4, async k => {
    if (tok === S.token) await vwDongCode(todo.find(g => g.code + '|' + g.umd === k));
  });
  const by = new Map();
  for (const g of todo) {
    const c = VWCODE.get(g.code + '|' + g.umd);
    if (!c) continue;
    const id = c + vwKeyOf(g.jibun);
    (by.get(id) || by.set(id, []).get(id)).push(g);
  }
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
// near: 반경 근처 필지 묶음들. 가려진 묶음의 거래를 필지로 옮기고 새 필지 묶음을 near에 더한다.
async function vwEstimate(kind, near, tok) {
  vwReset();
  const st = { est: 0, cand: 0, none: 0, fail: 0, skip: 0, jfail: 0 };
  LC.vw = st;
  if (!VWKEY || kind !== 'land') return;
  const ms = near.filter(g => g.masked && g.trades.some(t => !t.vw && !t.share && vwJm(t.kind)));
  if (!ms.length) return;
  // 1) 법정동 코드
  await pool(ms, 4, async g => {
    if (tok === S.token) await vwDongCode(g);
  });
  // 2) 거래마다 걸칠 수 있는 묶음을 모아 한 번씩만 받는다
  const jobs = [],
    need = new Set();
  for (const g of ms) {
    const code = VWCODE.get(g.code + '|' + g.umd);
    if (!code) continue;
    for (const t of g.trades) {
      if (t.vw || t.share || !vwJm(t.kind)) continue;
      const ks = vwMaskKeys(t.jibun, t.kind);
      if (!ks) {
        st.skip++;
        continue;
      }
      const ids = ks.map(k => code + k);
      ids.forEach(i => need.add(i));
      jobs.push({ g, t, ids });
    }
  }
  let n = 0;
  await pool([...need], 3, async id => {
    if (tok !== S.token) return;
    await vwGet(id.slice(0, 10), id.slice(10));
    status(`필지 면적 대조 중… ${++n}/${need.size}${need.size > 3 ? ' (처음 한 번만 오래 걸려요)' : ''}`);
  });
  if (tok !== S.token) return;
  // 3) 면적·지목·지번 패턴 대조
  for (const { g, t, ids } of jobs) {
    if (ids.some(i => !VWPARC.has(i))) {
      st.fail++; // 못 받은 묶음이 있으면 t.vw를 남기지 않아 다시 시도 때 이어서 대조한다
      continue;
    }
    t.vw = true;
    const jm = vwJm(t.kind),
      re = vwMaskRe(t.jibun),
      tol = Math.max(t.area * 0.03, 2),
      hit = ids.flatMap(i => VWPARC.get(i)).filter(p => p[1] === jm && Math.abs(p[2] - t.area) <= tol && (!re || re.test(p[0])));
    if (hit.length === 1) {
      const p = hit[0],
        key = g.code + '|' + g.umd + '|' + p[0];
      let pg = LCD.land.get(key);
      if (!pg) LCD.land.set(key, (pg = { key, code: g.code, umd: g.umd, sgg: g.sgg, jibun: p[0], masked: false, est: true, trades: [], pe: [p[3], p[4]], p: undefined }));
      g.trades.splice(g.trades.indexOf(t), 1);
      t.mj = t.jibun;
      t.jibun = p[0];
      t.est = true;
      pg.trades.push(t);
      if (!near.includes(pg)) near.push(pg);
      st.est++;
    } else if (hit.length > 1) {
      t.cand = hit.length;
      t.candTxt = hit.slice(0, 6).map(p => p[0]).join(', ') + (hit.length > 6 ? ' …' : '');
      st.cand++;
    } else st.none++;
  }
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
