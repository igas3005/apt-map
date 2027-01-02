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
