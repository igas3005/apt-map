// 단지 목록(complexes.json)에 없어 매칭되지 않은 실거래로 단지를 새로 만든다.
// 수도권은 정적 목록만 쓰기 때문에, 신축·소규모 단지(예: 상일동 고덕아르테스미소지움)가 목록에 없으면 지도에 뜨지 않았다.
// 미매칭 거래의 '시도 시군구 동 지번'을 좌표로 바꿔 단지로 더하고, 이미 받아 둔 달의 거래를 다시 맞춘다.
const UADDED = new Set(),
  UGEO_MAX = 150; // 한 번에 좌표를 찾는 최대 단지 수
async function addUnmatched(tok) {
  if (!geocoder || !UNM.length) return false;
  const region = new Map();
  for (const c of C) if (!region.has(c.code)) region.set(c.code, [c.sido, c.gu]);
  const uniq = new Map();
  for (const u of UNM) {
    if (!u.jibun || !u.name || !STATIC.has(u.f) || !region.has(u.f)) continue;
    const key = u.f + '|' + u.umd + '|' + u.jibun + '|' + u.name;
    if (UADDED.has(key) || uniq.has(key)) continue;
    if (matchRow(u.f, u.umd, u.jibun, u.name) != null) continue;
    uniq.set(key, u);
  }
  const todo = [...uniq.entries()].slice(0, UGEO_MAX);
  if (!todo.length) return false;
  let n = 0;
  await pool(todo, 4, async ([key, u]) => {
    if (tok !== S.token) return;
    const [sido, gu] = region.get(u.f);
    u.p = await geocodeAddr((sido + ' ' + gu + ' ' + u.umd + ' ' + u.jibun).replace(/\s+/g, ' ').trim());
    if (todo.length > 20) status(`목록에 없는 단지 위치 확인 중… ${++n}/${todo.length}`);
  });
  if (tok !== S.token) return false;
  const fresh = new Set(),
    pairs = new Set();
  for (const [key, u] of todo) {
    UADDED.add(key);
    if (!u.p) continue;
    const [sido, gu] = region.get(u.f);
    const c = { id: C.length, sido, gu, umd: u.umd, code: u.f, name: u.name, jibun: u.jibun, lat: u.p[0], lon: u.p[1], dyn: true, added: true };
    C.push(c);
    addIndex(c);
    if (u.by) BY.set(c.id, u.by);
    fresh.add(c.id);
  }
  if (!fresh.size) return false;
  for (const u of UNM) pairs.add(u.f + '|' + u.ym);
  for (const p of pairs) {
    const [f, ym] = p.split('|');
    for (const r of await cachedMonth('apt', f, ym, () => aptRows(f, ym))) {
      const id = matchRow(f, r[0], r[1], r[2]);
      if (id != null && fresh.has(id)) push(LIVE, id, [r[3], r[4], r[5], r[6]]);
    }
  }
  for (let i = UNM.length - 1; i >= 0; i--) if (matchRow(UNM[i].f, UNM[i].umd, UNM[i].jibun, UNM[i].name) != null) UNM.splice(i, 1);
  return true;
}
