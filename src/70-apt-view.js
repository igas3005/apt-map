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
