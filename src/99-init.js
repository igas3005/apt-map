// 화면 구성·이벤트 연결·카카오 지도 불러오기·시작
/* ---------- 초기화 ---------- */
function bind() {
  const tabs = document.createElement('div');
  tabs.className = 'tabs';
  tabs.innerHTML =
    '<button data-tab="trade" class="on" title="매매·분양권·입주권 실거래">실거래</button><button data-tab="sale" title="청약홈 분양정보·경쟁률">분양정보</button>';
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
  rb.textContent = '시장조사 기초자료 PPT (반경 기준 실거래)';
  rb.style.cssText = 'grid-column:1/-1;padding:7px';
  $('.ctrl').appendChild(rb);
  rb.onclick = () => (S.asset === 'offi' ? makeOffiReport(false) : makeReport(false));
  const rb2 = document.createElement('button');
  rb2.id = 'rpt2';
  rb2.textContent = '시장조사 상세자료 PPT (입지·인구·입주예정·분양가 밴드, 1~2분 더)';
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
