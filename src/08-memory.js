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
