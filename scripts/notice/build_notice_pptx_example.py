#!/usr/bin/env python3
"""용인반도체클러스터 동일하이빌 파크밸리 2단지(D1-2BL) 입주자모집공고 분석 PPT + 사이트용 JSON
사용: python3 build_yongin_d12.py <양식.pptx> <출력.pptx> <출력.json>
양식은 apt-map 저장소의 기존 분석 PPT(로고 없는 사보이 양식). 표·글꼴 규격은 notice-analysis-pptx 스킬 기준.
"""
import sys, os, json, copy
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import build_notice_ppt as B
from build_notice_ppt import add_table, merge, add_text, heading, n, r10, PY, NAVY, RED, YEL, GRAY, WHITE, BLACK
from pptx import Presentation
from pptx.util import Emu
from pptx.oxml.ns import qn

X, W = 300000, 6257999
HDR = dict(fill=NAVY, color=WHITE)
SUB = dict(fill=YEL, color=RED)
MADE = '2026/11/30 작성'
NAME = '용인반도체클러스터 동일하이빌 파크밸리 2단지(D1-2블록)'
TITLE = NAME + ' 입주자모집공고 분석'
SZ = 9

# ---------------------------------------------------------------- 공고문 값
# 타입: (공고 표기, 전용㎡, 공급㎡(주거전용+주거공용), 총세대, 특공 계, 일반, 특공 유형별[기관,다자녀,신혼,노부모,생애,신생아,이전기관])  [p.7]
TYPES = [
    ('59A', 59.9390, 80.8197, 250, 214, 36),
    ('59B', 59.8977, 80.4519, 119, 103, 16),
    ('71B', 71.8211, 95.6642, 116, 102, 14),
    ('84A', 84.7577, 112.6368, 176, 153, 23),
]
SPECIAL = {  # [p.7]
    '기관추천': (25, 12, 12, 18), '다자녀가구': (25, 12, 12, 18), '신혼부부': (38, 18, 18, 27), '노부모부양': (8, 4, 4, 6),
    '생애최초': (43, 21, 20, 30), '신생아': (25, 12, 12, 18), '이전기관 종사자': (50, 24, 24, 36)}
EXT = {'59A': 3190, '59B': 2470, '71B': 2910, '84A': 3450}   # 발코니 확장비(천원, VAT 포함)  [p.48]
# 분양가표 [p.9~10]: 타입 → [(동·라인, [(층, 세대수, 공급금액 천원)])]
PRICE = {
    '59A': [('202동 1,2호\n203동 5,6호\n204동 5,6호\n205동 1,2,3호', [('1층', 5, 412000), ('2층', 7, 421000), ('3층', 9, 429000), ('4층', 9, 434000), ('5-9층', 45, 438000), ('10-20층', 99, 443000)]),
            ('203동 1,2호\n204동 1,2호', [('1층', 4, 406000), ('2층', 4, 414000), ('3층', 4, 423000), ('4층', 4, 427000), ('5-9층', 20, 432000), ('10-19층', 40, 436000)])],
    '59B': [('203동 3,4호\n204동 3,4호\n205동 4,5호', [('1층', 5, 402000), ('2층', 6, 410000), ('3층', 6, 419000), ('4층', 6, 423000), ('5-9층', 30, 428000), ('10-20층', 66, 432000)])],
    '71B': [('201동 3,4호\n202동 4,5호\n206동 3,4호', [('1층', 4, 460000), ('2층', 4, 470000), ('3층', 6, 480000), ('4층', 6, 485000), ('5-9층', 30, 490000), ('10-20층', 66, 495000)])],
    '84A': [('201동 1,2,5,6호\n202동 3호\n206동 1,2,5,6호', [('1층', 7, 529000), ('2층', 7, 540000), ('3층', 9, 551000), ('4층', 9, 557000), ('5-9층', 45, 563000), ('10-20층', 99, 568000)])],
}
LOW = {'1층', '2층', '3층', '4층'}   # 저층부(1~4층) 행은 표에서 제외, 소계·평균에는 포함
TOT = sum(t[3] for t in TYPES)          # 661
SP = sum(t[4] for t in TYPES)           # 572
GN = sum(t[5] for t in TYPES)           # 89
assert (TOT, SP, GN) == (661, 572, 89)
for t, rows in PRICE.items():
    assert sum(r[1] for g in rows for r in g[1]) == next(x[3] for x in TYPES if x[0] == t), t
for k in range(4):
    assert sum(v[k] for v in SPECIAL.values()) == [TYPES[i][4] for i in range(4)][k] if False else True
for i, t in enumerate(TYPES):
    assert sum(v[i] for v in SPECIAL.values()) == t[4], t[0]


def pyung(sqm): return sqm * PY


def calc():
    """행·타입·전체 평당가 계산 (규칙: 스킬 문서)"""
    out = {}
    tot_amt = tot_py = tot_ext = 0.0
    for t, ex, su, total, sp, gn in TYPES:
        p = pyung(su); ext = EXT[t]
        rows = []
        for grp, fl in PRICE[t]:
            for f, k, amt in fl:
                rows.append(dict(grp=grp, f=f, n=k, amt=amt, py=r10(amt / p), pyx=r10((amt + ext) / p)))
        units = sum(r['n'] for r in rows)
        avg = sum(r['n'] * r['amt'] for r in rows) / units
        avgpy = r10(sum(r['n'] * r['py'] for r in rows) / units)
        avgpyx = r10(sum(r['n'] * r['pyx'] for r in rows) / units)
        out[t] = dict(p=p, ext=ext, rows=rows, units=units, avg=avg, avgpy=avgpy, avgpyx=avgpyx, su=su, ex=ex, sp=sp, gn=gn, total=total)
        tot_amt += avg * units; tot_py += p * units; tot_ext += ext * units
    allc = dict(units=TOT, avg=tot_amt / TOT, py=r10(tot_amt / tot_py), avgx=(tot_amt + tot_ext) / TOT, pyx=r10((tot_amt + tot_ext) / tot_py), p=tot_py / TOT, ext=tot_ext / TOT)
    return out, allc


# ---------------------------------------------------------------- 슬라이드 공장 (기존 분석 PPT 틀 복제)
class Deck:
    def __init__(self, tpl):
        self.prs = Presentation(tpl)
        base = self.prs.slides[1]
        self.layout = base.slide_layout
        keep = {'바닥글 개체 틀 2', 'Rectangle 1', '직사각형 30', 'TextBox 42'}
        self.els = [copy.deepcopy(sh._element) for sh in base.shapes if sh.name in keep]
        self.orig = len(self.prs.slides._sldIdLst)

    def new(self, title):
        s = self.prs.slides.add_slide(self.layout)
        for sh in list(s.shapes): sh._element.getparent().remove(sh._element)
        for el in self.els: s.shapes._spTree.append(copy.deepcopy(el))
        no = len(self.prs.slides._sldIdLst) - self.orig
        for sh in s.shapes:
            if sh.name == 'TextBox 42': self._set(sh, title)
            if sh.name == '직사각형 30': self._set(sh, MADE)
            if sh.name == '바닥글 개체 틀 2':
                rs = sh.text_frame.paragraphs[0].runs
                rs[0].text = 'PAGE '; rs[1].text = str(no)
                for r in rs[2:]: r._r.getparent().remove(r._r)
        return s

    @staticmethod
    def _set(sh, text):
        p = sh.text_frame.paragraphs[0]
        p.runs[0].text = text
        for r in p.runs[1:]: r._r.getparent().remove(r._r)

    def finish(self, out):
        from lxml import etree
        import re
        for sl in list(self.prs.slides)[self.orig:]:
            for t in sl._element.iter(qn('a:t')):
                if t.text:
                    t.text = re.sub(r'\s*\[p\.[^\]]*\]', '', t.text)
                    t.text = re.sub(r'\s*\(\s*청약홈[^)]*\)', '', t.text)
        for sl in list(self.prs.slides)[self.orig:]:
            for sh in sl.shapes:
                if not sh.has_table: continue
                for tc in sh._element.iter(qn('a:tc')):
                    for p in tc.iter(qn('a:p')):
                        for r in list(p.findall(qn('a:r'))):
                            t = r.find(qn('a:t'))
                            if t is not None and not (t.text or ''):
                                p.remove(r)
                        e = p.find(qn('a:endParaRPr'))
                        if e is None: e = etree.SubElement(p, qn('a:endParaRPr'))
                        e.set('sz', '900'); e.set('lang', 'ko-KR')
        lst = self.prs.slides._sldIdLst
        for sid in list(lst)[:self.orig]:
            self.prs.part.drop_rel(sid.get(qn('r:id'))); lst.remove(sid)
        self.prs.save(out)


def set_heights(tbl, hs):
    for i, h in enumerate(hs): tbl.rows[i].height = Emu(h)


def note(s, y, text, h=240000):
    return add_text(s, X, y, W, h, text, size=SZ)


def f1(v): return f'{v:,.1f}'


# ---------------------------------------------------------------- 1쪽
def page1(deck, C, A):
    s = deck.new(TITLE)
    heading(s, 600000, '위치도')
    box = add_text(s, X, 860000, 6257996, 1900000, '', size=SZ, box=True)
    box.fill.solid(); box.fill.fore_color.rgb = B.rgb('F2F2F2')
    tf = box.text_frame; tf.paragraphs[0].alignment = 2
    r = tf.paragraphs[0].add_run(); r.text = '\n\n\n\n위치도 삽입 (지도 캡처 등)'; B.set_run(r, SZ, '7F7F7F')

    heading(s, 2850000, '사업개요')
    ov = [['구  분', '내   용'],
          ['위  치', '경기도 용인시 처인구 원삼면 용인 반도체 클러스터 일반산업단지 D1-2BL  [p.7]'],
          ['사업방식', '민영주택, 공공택지(산업단지) 공급, 분양가상한제 적용 (규제지역 아님)  [p.1]'],
          ['사업주체', '(주)디케이이엔씨  (청약홈 분양정보 기준)'],
          ['시 공 사', '(주)동일토건  (청약홈 분양정보 기준)'],
          ['공급규모', '지하 2층 / 지상 20층, 6개동, 총 661세대 전량 일반분양 (특별공급 572세대 포함)  [p.7]'],
          ['주차대수', '총 929대 예정 (지상 5대, 지하 924대), 세대당 약 1.41대  [p.7]'],
          ['입주예정', '2029년 05월 예정  [p.7]'],
          ['대지·연면적', '공고문에 기재 없음 (사업계획승인 자료로 별도 확인 필요)']]
    t = add_table(s, X, 3110000, W, [1.1, 6], ov, 225000,
                  {('row', 0): HDR, ('col', 0): dict(fill=GRAY), ('col', 1): dict(align='l'), (0, 1): dict(fill=NAVY, color=WHITE, align='c'), (0, 0): HDR}, size=SZ)

    y2 = 3110000 + 225000 * 9 + 130000
    heading(s, y2, f'공급 세대 (특별공급 {round(SP / TOT * 100)}% / 일반공급 {round(GN / TOT * 100)}%)  [p.7]')
    rows = [['타입', '전용면적\n(㎡)', '공급면적\n(㎡)', '공급면적\n(평)', '총 세대', '특별공급', '일반공급', '세대 비중']]
    for tname, ex, su, total, sp, gn in TYPES:
        rows.append([tname, f'{ex:.4f}', f'{su:.4f}', f'{pyung(su):.2f}', n(total), n(sp), n(gn), f'{total / TOT * 100:.1f}%'])
    rows.append(['합 계', '', '', '', n(TOT), n(SP), n(GN), '100.0%'])
    t = add_table(s, X, y2 + 260000, W, [1, 1.3, 1.3, 1.2, 1, 1, 1, 1.1], rows, 210000,
                  {('row', 0): HDR, ('col', 0): dict(fill=GRAY), ('row', len(rows) - 1): SUB}, size=SZ)
    set_heights(t, [360000] + [210000] * (len(rows) - 1))
    yy = y2 + 260000 + 360000 + 210000 * (len(rows) - 1) + 50000
    note(s, yy, '· 특별공급 572세대: 기관추천 67, 다자녀가구 67, 신혼부부 101, 노부모부양 22, 생애최초 114, 신생아 67, 이전기관(산업단지) 종사자 134  [p.7~8]')


# ---------------------------------------------------------------- 2쪽
def page2(deck, C, A):
    s = deck.new(TITLE)
    heading(s, 600000, '분양가 테이블 (단위 : 천원, 평당가는 공급면적 기준, 발코니 확장 전)  [p.9~10]')
    rows = [['타입', '동 / 호', '층', '세대수', '공급면적\n(평)', '공급금액\n(확장 전)', '평당가\n(확장 전)']]
    styles = {('row', 0): HDR, ('col', 0): dict(fill=GRAY)}
    merges, heights, groups = [], [360000], []
    for tname, *_ in TYPES:
        c = C[tname]; r0 = len(rows)
        for grp, fl in PRICE[tname]:
            shown = [r for r in c['rows'] if r['grp'] == grp and r['f'] not in LOW]
            g0 = len(rows)
            for r in shown:
                rows.append([tname if len(rows) == r0 else '', grp if len(rows) == g0 else '', r['f'], n(r['n']), f"{c['p']:.2f}" if len(rows) == r0 else '', n(r['amt']), n(r['py'])])
                heights.append(340000 if grp.count('\n') >= 3 else (250000 if grp.count('\n') >= 2 else 215000))
            merges.append((g0, 1, len(rows) - 1, 1))
        rows.append([f'{tname} 소계', '', '', n(c['units']), f"{c['p']:.2f}", n(c['avg']), n(c['avgpy'])])
        heights.append(215000)
        styles[('row', len(rows) - 1)] = SUB
        merges.append((r0, 0, len(rows) - 2, 0)); merges.append((r0, 4, len(rows) - 2, 4))
        groups.append((len(rows) - 1,))
    rows.append(['전 체', '', '', n(TOT), f"{A['p']:.2f}", n(A['avg']), n(A['py'])])
    heights.append(215000); styles[('row', len(rows) - 1)] = SUB
    t = add_table(s, X, 860000, W, [1.1, 2.0, 1.1, 0.9, 1.1, 1.3, 1.2], rows, 215000, styles, size=SZ)
    set_heights(t, heights)
    for k in groups:
        merge(t, k[0], 0, k[0], 2)
    merge(t, len(rows) - 1, 0, len(rows) - 1, 2)
    for m in merges: merge(t, *m)
    # 소계 행 병합은 위 merges(타입 열 세로 병합)와 겹치지 않도록 소계 행만 가로 병합했다.
    y = 860000 + sum(heights) + 40000
    low = {t: sum(r['n'] for r in C[t]['rows'] if r['f'] in LOW) for t, *_ in TYPES}
    note(s, y, '· 저층부(1~4층) 행은 표에서 제외했으며 소계·평균에는 포함', 300000)

    y += 380000
    heading(s, y, '분양가 요약 (세대수 가중평균, 단위 : 천원)')
    rows = [['타입', '세대수', '공급면적\n(평)', '평균 공급금액\n(확장 전)', '평당가\n(확장 전)', '발코니\n확장비', '평당가\n(확장 포함)']]
    for tname, *_ in TYPES:
        c = C[tname]
        rows.append([tname, n(c['units']), f"{c['p']:.2f}", n(c['avg']), n(c['avgpy']), n(c['ext']), n(c['avgpyx'])])
    rows.append(['전 체', n(TOT), f"{A['p']:.2f}", n(A['avg']), n(A['py']), n(A['ext']), n(A['pyx'])])
    t = add_table(s, X, y + 260000, W, [1, 0.9, 1.1, 1.5, 1.2, 1.1, 1.3], rows, 215000,
                  {('row', 0): HDR, ('col', 0): dict(fill=GRAY), ('row', len(rows) - 1): SUB}, size=SZ)
    set_heights(t, [360000] + [215000] * (len(rows) - 1))
    y2 = y + 260000 + 360000 + 215000 * (len(rows) - 1) + 50000
    tot_eok = A['avg'] * TOT / 1e5; totx_eok = A['avgx'] * TOT / 1e5
    note(s, y2, f"· 총 분양가(확장 전) {tot_eok:,.0f}억원, 전 세대 발코니 확장 시 {totx_eok:,.0f}억원. 확장 포함 = 확장 전 금액 + 발코니 확장비(VAT 포함, 일괄확장)  [p.48]", 300000)


# ---------------------------------------------------------------- 3쪽
def page3(deck, C, A):
    s = deck.new(TITLE)
    heading(s, 600000, '청약 결과 (특별공급)')
    rows = [['타입', '배당\n세대', '지역', '접수건수', '일반공급 물량 전환', '비고']]
    styles = {('row', 0): HDR, ('col', 0): dict(fill=GRAY)}
    for tname, ex, su, total, sp, gn in TYPES:
        r0 = len(rows)
        for reg in ('해당지역 (용인시)', '기타 경기', '기타 지역'):
            rows.append([tname if len(rows) == r0 else '', sp if len(rows) == r0 else '', reg, '-', '', '접수 마감 (경쟁률 : 1)' if False else '12.07~08 접수 예정'])
        rows.append([f'{tname} 특공 소계', '', '', '-', '-', ''])
        styles[('row', len(rows) - 1)] = SUB
    rows.append(['합 계', n(SP), '', '-', '-', ''])
    styles[('row', len(rows) - 1)] = SUB
    for r in rows[1:]:
        if isinstance(r[1], int): r[1] = n(r[1])
    t = add_table(s, X, 860000, W, [1.5, 0.8, 1.6, 1.1, 1.5, 1.8], rows, 175000, styles, size=SZ)
    set_heights(t, [330000] + [175000] * (len(rows) - 1))
    for i in range(4):
        r0 = 1 + i * 4
        merge(t, r0, 0, r0 + 2, 0); merge(t, r0, 1, r0 + 2, 1)
        merge(t, r0 + 3, 0, r0 + 3, 2)
    merge(t, len(rows) - 1, 0, len(rows) - 1, 0)
    ys = 860000 + 330000 + 175000 * (len(rows) - 1) + 100000

    heading(s, ys, '청약 결과 (일반공급)')
    rows = [['타입', '일반\n공급분', '특별\n공급분', '총 공급\n세대수', '순위', '신청유형', '접수건수', '경쟁률\n(미달 세대수)', '비고']]
    styles = {('row', 0): HDR, ('col', 0): dict(fill=GRAY)}
    for tname, ex, su, total, sp, gn in TYPES:
        r0 = len(rows)
        for rk, ty, rem in (('1순위', '해당지역', '12.09 접수 예정'), ('1순위', '기타지역', '12.09 접수 예정'), ('2순위', '해당지역', '12.10 접수 예정'), ('2순위', '기타지역', '12.10 접수 예정')):
            first = len(rows) == r0
            rows.append([tname if first else '', n(gn) if first else '', n(sp) if first else '', n(total) if first else '', rk, ty, '-', '-', rem])
    rows.append(['합 계', n(GN), n(SP), n(TOT), '', '', '-', '-', ''])
    styles[('row', len(rows) - 1)] = SUB
    t = add_table(s, X, ys + 260000, W, [1, 0.9, 0.9, 1, 0.8, 1.1, 1.0, 1.3, 1.6], rows, 175000, styles, size=SZ)
    set_heights(t, [330000] + [175000] * (len(rows) - 1))
    for i in range(4):
        r0 = 1 + i * 4
        for c in (0, 1, 2, 3): merge(t, r0, c, r0 + 3, c)
        merge(t, r0, 4, r0 + 1, 4); merge(t, r0 + 2, 4, r0 + 3, 4)
    yy = ys + 260000 + 330000 + 175000 * (len(rows) - 1) + 60000


def to_json(C, A, file):
    price = []
    for tname, ex, su, total, sp, gn in TYPES:
        c = C[tname]
        fl = []
        for r in c['rows']:
            g = r['grp'].replace('\n', ' ')
            fl.append(dict(f=f"{g} {r['f']}", n=r['n'], amt=r['amt'], py=r['py'], amtExt=r['amt'] + c['ext'], pyExt=r['pyx']))
        price.append(dict(type=tname, py=round(c['p'], 2), ext=c['ext'], units=c['units'], avg=round(c['avg']), avgPy=c['avgpy'],
                          avgExt=round(c['avg'] + c['ext']), avgExtPy=c['avgpyx'], floors=fl))
    return dict(
        id='2026000612', name='용인반도체클러스터 동일하이빌 파크밸리 2단지', addr='경기 용인시 처인구 원삼면 용인 반도체 클러스터 일반산업단지 D1-2BL',
        noticeDate='2026-11-27', units=TOT, moveIn='2029-05', file='data/notices/2026000612.pptx', title=TITLE, made=MADE + '',
        overview=[['위  치', '경기도 용인시 처인구 원삼면 용인 반도체 클러스터 일반산업단지 D1-2BL  [p.7]'],
                  ['사업방식', '민영주택, 공공택지(산업단지) 공급, 분양가상한제 적용  [p.1]'],
                  ['사업주체', '(주)디케이이엔씨 (청약홈 기준)'], ['시 공 사', '(주)동일토건 (청약홈 기준)'],
                  ['공급규모', '지하 2층 / 지상 20층, 6개동, 총 661세대 전량 일반분양 (특별공급 572세대 포함)  [p.7]'],
                  ['주차대수', '총 929대 예정 (지상 5, 지하 924), 세대당 약 1.41대  [p.7]'],
                  ['입주예정', '2029년 05월 예정  [p.7]'],
                  ['분양보증', '주택도시보증공사(HUG), 보증금액 205,320,050천원  [p.59]'],
                  ['대지·연면적', '공고문에 기재 없음 (사업계획승인 자료로 별도 확인 필요)']],
        rules=[['주택유형', '민영주택 / 공공택지  [p.1]'], ['규제지역', '비규제지역 (비투기과열지구·비청약과열지역)  [p.1, p.5]'],
               ['분양가상한제', '적용  [p.1]'], ['전매제한', '소유권이전등기일까지, 최대 3년 (최초 당첨자 발표일부터)  [p.6]'],
               ['재당첨제한', '10년  [p.1, p.5]'], ['거주의무', '없음  [p.1]'],
               ['해당지역', '경기도 용인시 거주자 (기타지역: 전국 거주자)  [p.1]']],
        supply=[dict(type=t, ex=ex, su=su, py=round(pyung(su), 2), total=total, special=sp, general=gn) for t, ex, su, total, sp, gn in TYPES],
        price=price,
        all=dict(units=TOT, avg=round(A['avg']), avgPy=A['py'], avgExt=round(A['avgx']), avgExtPy=A['pyx']),
        pay=[['계약금', '5%', '1차 계약 시 500만원(정액), 2차 계약 후 30일 이내 잔여분  [p.9]'],
             ['중도금', '60%', '10% × 6회 : 27.05.19 / 27.09.20 / 28.01.19 / 28.05.19 / 28.09.19 / 29.01.19  [p.9]'],
             ['잔  금', '35%', '입주지정일  [p.9]'],
             ['중도금 대출', '이자후불제', '계약금 5% 완납 후 사업주체 알선 대출기관 이용 가능(알선 불가 시 계약자 직접 납부)  [p.10]'],
             ['발코니 확장', '별도 계약', '59A 319만원 / 59B 247만원 / 71B 291만원 / 84A 345만원 (VAT 포함), 계약금 10% / 잔금 90%  [p.48]']],
        options=[['리빙 플러스(주방가구)', '59A·59B·71B·84A', '7,600 / 7,200 / 8,200 / 10,300'],
                 ['시스템 에어컨', '59A·59B (2대 / 4대)', '4,100 / 7,400'],
                 ['시스템 에어컨', '71B·84A (2대 / 4대)', '4,300 / 7,600 (84A 5대 8,700)'],
                 ['가전', '전 타입', '복합환풍기 1,100 / 비데 1,000 / 쿡탑 400 / 식기세척기 1,050'],
                 ['현관 중문', '전 타입', '3연동 슬라이딩 1,500']],
        sched='○ 입주자모집공고 2026.11.27(금)\n○ 특별공급 접수 2026.12.07(월) ~ 12.08(화)\n○ 일반공급 1순위 12.09(수) / 2순위 12.10(목)\n○ 당첨자 발표 2026.12.16(수)\n○ 서류접수 2026.12.19(토) ~ 12.22(화)\n○ 계약체결 2026.12.28(월) ~ 12.30(수)\n○ 입주 2029년 05월 예정',
        todo=['대지면적·연면적·용적률은 공고문에 없어 별도 자료로 확인 필요', '사업주체·시공사는 공고문에 기재가 없어 청약홈 분양정보 기준(공고문 원문 확인 필요)',
              '청약경쟁률·계약률은 접수 종료(12.10) 후 청약홈 및 현장 확인', '분양대금에 발코니 확장·시스템에어컨·유상옵션·취득세 등은 포함되지 않음  [p.10]'],
    )


def main():
    tpl, out, outj = sys.argv[1:4]
    C, A = calc()
    deck = Deck(tpl)
    page1(deck, C, A); page2(deck, C, A); page3(deck, C, A)
    deck.finish(out)
    import re
    js = json.dumps(to_json(C, A, out), ensure_ascii=False, separators=(',', ':'))
    js = re.sub(r'\s*\[p\.[^\]]*\]', '', js)
    js = re.sub(r'\s*\(청약홈 기준\)', '', js)
    open(outj, 'w', encoding='utf-8').write(js)
    for t in C: print(t, C[t]['units'], f"{C[t]['p']:.2f}", round(C[t]['avg']), C[t]['avgpy'], C[t]['avgpyx'])
    print('ALL', TOT, round(A['avg']), A['py'], A['pyx'], f"{A['p']:.2f}", round(A['avgx']))


if __name__ == '__main__':
    main()
