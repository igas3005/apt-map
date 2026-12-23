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
