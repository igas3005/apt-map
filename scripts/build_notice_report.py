#!/usr/bin/env python3
"""입주자모집공고 합본 요약 PPT (사보이 개발사업부 양식 기반, A4 세로)
사용: python3 build_notice_report.py <양식.pptx> <출력.pptx> [--only 키]
 - 1쪽 비교 요약, 이후 단지별 3쪽(개요·분양가·납부/옵션/일정)
 - 공고문 값은 DATA에 모으고, 분양가 행은 /tmp/price1.json, /tmp/price2.json(공고문 표 파싱 결과)을 읽는다.
"""
import sys, os, json, copy
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import build_notice_ppt as B
from build_notice_ppt import add_table, merge, add_text, heading, n, r10, PY, NAVY, RED, YEL, GRAY, LBLUE, BLUE, WHITE, BLACK
from pptx import Presentation
from pptx.oxml.ns import qn

HDR = dict(fill=NAVY, color=WHITE)
X, W = 300000, 6258000
MADE = '2026/11/30 작성'


def load(path, order, tot_units, ext, area):
    rows = json.load(open(path, encoding='utf-8'))
    if isinstance(rows, dict):          # 연희: {타입: [행]}
        flat = []
        for t in order:
            for r in rows[t]: flat.append(dict(r, type=t, grp=r.get('grp', '')))
        rows = flat
    import re as _re
    for r in rows:
        r.setdefault('vat', 0)
        m = _re.fullmatch(r'(\d+)층', r['f'])
        r['band'] = '20층 이상' if (m and int(m.group(1)) >= 20) else r['f']
    return rows


# ------------------------------------------------------------------ 서대문
SDM = dict(
    key='2026000372', short='서대문', name='쌍용 더 플래티넘 서대문', title='쌍용 더 플래티넘 서대문 입주자모집공고 분석',
    addr='서울 서대문구 홍은동 355번지 일원', noticeDate='2026-08-14', moveIn='2030-01', pubno='2026-000372, 52쪽',
    order=['59A', '84A', '84B'],
    ext={'59A': 18_700_000, '84A': 24_200_000, '84B': 24_200_000},
    # 타입: (전용, 공급(주거공용 포함), 총공급, 특별, 일반)  [p.5]
    supply=[('59A', 59.9883, 78.4853, 3, 1, 2), ('84A', 84.9458, 110.2769, 53, 30, 23), ('84B', 84.9722, 110.0644, 6, 3, 3)],
    total_units=62, dwellings=177,
    overview=[
        ('위  치', '서울특별시 서대문구 홍은동 355번지 일원  [p.5]'),
        ('사업방식', '가로주택정비사업 (「빈집 및 소규모주택정비에 관한 특례법」)  [p.5]'),
        ('사업주체', '홍은동355번지일대 가로주택정비사업조합  [p.40]'),
        ('시 공 사', '쌍용건설(주)  [p.40]'),
        ('공급규모', '지하 4층 / 지상 14~20층, 3개동, 총 177세대 (조합 114, 보류지 1, 일반분양 62)  [p.5]'),
        ('주차대수', '세대당 약 1.63대  [p.5]'),
        ('입주예정', '2030년 01월 예정  [p.5]'),
        ('분양보증', '주택도시보증공사(HUG), 보증금액 57,091,930천원  [p.39]'),
        ('부대시설', '실내 골프연습장, 피트니스, 어린이 놀이터, 북카페, 경로당 외  [p.38]'),
        ('대지·연면적', '공고문에 기재 없음 (사업시행계획 자료로 별도 확인 필요)'),
    ],
    rules=[
        ('주택유형', '민영주택 / 민간택지  [p.1]'),
        ('규제지역', '투기과열지구·청약과열지역 (서울 서대문구)  [p.1]'),
        ('분양가상한제', '미적용  [p.1]'),
        ('전매제한', '소유권이전등기일까지, 최대 3년 (최초 당첨자 발표일부터)  [p.4~5]'),
        ('재당첨제한', '10년  [p.1, p.4]'),
        ('거주의무', '없음  [p.1]'),
        ('토지거래허가', '서대문구 토지거래허가구역, 전 주택형 대상 (대지지분 6㎡ 초과)  [p.4]'),
        ('해당지역', '서울특별시 2년 이상 계속 거주자 (2024.08.14. 이전부터)  [p.1]'),
        ('가점/추첨', '전용 60㎡ 이하 40% / 60%, 60㎡ 초과 85㎡ 이하 70% / 30%  [p.18]'),
    ],
    special='특별공급 34세대: 기관추천 6, 다자녀 6, 신혼부부 10, 노부모부양 2, 생애최초 4, 신생아 6  [p.5]',
    pay=[
        ('계약금', '10%', '계약 시 2,000만원(정액), 계약 후 30일 이내 잔여분  [p.6]'),
        ('중도금', '60%', '10% × 6회 : 27.04.13 / 27.10.13 / 28.04.13 / 29.01.13 / 29.04.13 / 29.07.13  [p.6]'),
        ('잔  금', '30%', '입주지정일  [p.6]'),
        ('중도금 대출', '이자후불제', '분양대금의 40% 범위 내 사업주체 알선 금융기관. 입주개시일 전일까지 이자는 사업주체가 대납, 이후 계약자 납부. 대출기관명은 공고문에 없음  [p.31]'),
        ('발코니 확장', '별도 계약', '59A 1,870만원 / 84A·84B 2,420만원 (VAT 포함), 계약금 10% / 잔금 90%  [p.33]'),
    ],
    options=[
        ('시스템 에어컨', '59A', '4대 7,150 (삼성전자, 확장 시 선택)'),
        ('시스템 에어컨', '84A·84B', '4대 7,590 (삼성전자, 확장 시 선택)'),
        ('주방 가전', '전 타입', 'BI냉장고 6,600~7,150 / 인덕션 825 / 전기오븐 737'),
        ('마감·가구', '전 타입', '바닥 강마루 2,420~3,300 / 욕실 5,500 / 주방 4,180~6,820 / 조명 4,950~5,500 / 중문 1,980'),
    ],
    sched=[
        ('특별공급 접수', '2026.08.24(월)', '청약홈 09:00~17:30 / 견본주택 10:00~14:00 (정보취약계층)'),
        ('일반공급 1순위', '08.25(화) 해당지역 / 08.26(수) 기타지역', '청약홈 09:00~17:30'),
        ('일반공급 2순위', '2026.08.27(목)', '청약홈 09:00~17:30'),
        ('당첨자 발표', '2026.09.02(수)', '청약홈'),
        ('서류접수', '2026.09.04(금) ~ 09.08(화)', '주말 포함 5일간'),
        ('계약체결', '2026.09.14(월) ~ 09.16(수)', '10:00~16:00, 견본주택(서울 은평구 수색로 235)  [p.28]'),
        ('입주', '2030년 01월 예정', ''),
    ],
    todo=['대지면적·연면적·용적률은 공고문에 없어 별도 자료로 확인 필요',
          '가로주택정비사업으로 사업시행계획인가 변경 시 공급내용이 변경될 수 있음  [p.5]',
          '공급금액에는 발코니 확장비·유상옵션·취득세 등이 포함되지 않음, 단지 내 상가 별도  [p.7]',
          '청약경쟁률·계약률은 청약 종료 후 청약홈 및 현장 확인'],
    price_layout='detail',
)

# ------------------------------------------------------------------ 연희
DHP = dict(
    key='2025000660', short='연희', name='드파인 연희', title='드파인 연희 입주자모집공고 분석',
    addr='서울 서대문구 연희동 533-5번지 일원', noticeDate='2026-01-09', moveIn='2029-01', pubno='2025-000660, 66쪽',
    order=['59A', '59B', '74A', '74B', '74C', '75A', '75B', '75C', '84A', '84B', '84C', '84D', '84E', '84F', '84G', '84H', '84I', '115PB'],
    ext={**{t: 23_000_000 for t in ('59A', '59B')}, **{t: 24_000_000 for t in ('74A', '74B', '74C', '75A', '75B', '75C')},
         **{t: 25_000_000 for t in ('84A', '84B', '84C', '84D', '84E', '84F', '84G', '84H', '84I')}, '115PB': 35_000_000},
    supply=[('59A', 59.8557, 82.4869, 97, 52, 45), ('59B', 59.9967, 81.8896, 75, 41, 34), ('74A', 74.8333, 97.3039, 12, 7, 5),
            ('74B', 74.8428, 97.2437, 10, 5, 5), ('74C', 74.6908, 97.0617, 2, 1, 1), ('75A', 75.5884, 99.4195, 10, 5, 5),
            ('75B', 75.5884, 99.3479, 11, 6, 5), ('75C', 75.4474, 99.1769, 2, 1, 1), ('84A', 84.9774, 110.4144, 22, 12, 10),
            ('84B', 84.9767, 110.3406, 22, 12, 10), ('84C', 84.9767, 110.3406, 14, 8, 6), ('84D', 84.9736, 110.1414, 18, 10, 8),
            ('84E', 84.9729, 110.0899, 17, 10, 7), ('84F', 84.9729, 110.0899, 7, 5, 2), ('84G', 84.9139, 111.9504, 6, 4, 2),
            ('84H', 84.9139, 111.9504, 3, 1, 2), ('84I', 84.9139, 111.9504, 3, 1, 2), ('115PB', 115.9277, 152.9798, 1, 0, 1)],
    total_units=332, dwellings=959,
    overview=[
        ('위  치', '서울특별시 서대문구 연희동 533-5번지 일원  [p.7]'),
        ('사업방식', '주택재개발정비사업 (연희제1구역)  [p.33]'),
        ('사업주체', '연희제1구역주택재개발정비사업조합  [p.66]'),
        ('시 공 사', '에스케이에코플랜트 주식회사  [p.66]'),
        ('공급규모', '지하 4층 / 지상 29층, 13개동, 총 959세대 (조합 485 [보류지 7 포함], 임대 142, 일반분양 332)  [p.7]'),
        ('입주예정', '2029년 01월 예정  [p.7]'),
        ('분양보증', '주택도시보증공사(HUG), 보증금액 302,367,100천원  [p.64]'),
        ('견본주택', '서울특별시 용산구 갈월동 5-8 (59A·84B 타입 설치)  [p.26, p.10]'),
        ('대지·연면적', '대지면적·연면적·주차대수는 공고문 본문에서 확인하지 못함 (별도 확인 필요)'),
    ],
    rules=[
        ('주택유형', '민영주택 / 민간택지  [p.1]'),
        ('규제지역', '투기과열지구·청약과열지역 (서울 서대문구)  [p.1]'),
        ('분양가상한제', '미적용  [p.1]'),
        ('전매제한', '최초 당첨자 발표일(2026.01.28.)부터 3년  [p.5, p.35]'),
        ('재당첨제한', '10년  [p.1]'),
        ('거주의무', '없음  [p.1]'),
        ('토지거래허가', '서대문구 토지거래허가구역, 전 주택형 대상 (대지지분 6㎡ 초과)  [p.1]'),
        ('해당지역', '서울특별시 2년 이상 계속 거주자 (2024.01.09. 이전부터)  [p.1]'),
        ('가점/추첨', '60㎡ 이하 40/60, 60~85㎡ 70/30, 85㎡ 초과 80/20  [p.21]'),
    ],
    special='특별공급 181세대: 기관추천 33, 다자녀 33, 신혼부부 76, 생애최초 29, 노부모부양 10  [p.7]',
    pay=[
        ('계약금', '10%', '1차(최초 계약 시) 1,000만원 정액, 2차 계약 후 30일 이내 잔여분  [p.8]'),
        ('중도금', '60%', '10% × 6회 : 26.07.15 / 26.12.15 / 27.05.14 / 27.10.15 / 28.03.15 / 28.08.15  [p.8]'),
        ('잔  금', '30%', '입주지정일  [p.8]'),
        ('중도금 대출', '이자후불제', '공급대금의 40% 범위 내 사업주체 지정 대출취급기관, 금융기관 확정 후 별도 공지  [p.35]'),
        ('발코니 확장', '별도 계약', '59 2,300 / 74·75 2,400 / 84 2,500 / 115PB 3,500만원 (VAT 포함), 계약금 10% / 잔금 90%  [p.38]'),
    ],
    options=[
        ('시스템 에어컨', '59', '2대 3,800 / 3대 5,600 / 4대 7,200 (LG전자)'),
        ('시스템 에어컨', '74·75·84', '2대 3,900 / 3대 5,700 / 4대 7,700 (LG전자)'),
        ('시스템 에어컨', '115PB', '3대 6,000 / 4대 7,700 / 5대 9,300 / 6대 10,900'),
        ('가전 고급화', '전 타입', '냉장고장 SET 6,500 / 식기세척기 1,150 / 인덕션 400 / 월패드 350'),
    ],
    sched=[
        ('특별공급 접수', '2026.01.19(월)', '청약홈 09:00~17:30 / 견본주택 10:00~14:00 (정보취약계층)'),
        ('일반공급 1순위', '01.20(화) 해당지역 / 01.21(수) 기타지역', '청약홈 09:00~17:30'),
        ('일반공급 2순위', '2026.01.22(목)', '청약홈 09:00~17:30'),
        ('당첨자 발표', '2026.01.28(수)', '청약홈'),
        ('서류제출', '2026.01.29(목) ~ 02.05(목)', '10:00~17:00, 견본주택(서울 용산구 갈월동 5-8)  [p.26]'),
        ('계약체결', '2026.02.08(일) ~ 02.10(화)', '견본주택  [p.32]'),
        ('입주', '2029년 01월 예정', ''),
    ],
    todo=['임대 142세대 포함, 308동은 임대·분양 세대가 1층 로비 등 공용공간을 공동 사용  [p.10]',
          '마감 고급화·욕실환풍기·The Curated Home 상품 등 유상옵션은 본 자료에 미수록 (공고문 p.41~48 참조)',
          '대지면적·연면적·주차대수는 공고문 본문에서 확인하지 못해 별도 자료로 확인 필요',
          '청약경쟁률·계약률은 청약 종료 후 청약홈 및 현장 확인 (공고일 2026.01.09 이후 결과 확인 필요)'],
    price_layout='matrix',
)

ALL = [SDM, DHP]
from notice_data_comp import COMP   # 청약홈 접수결과(일반 1순위 해당지역 접수, 특공 신청 합, 당첨가점 min/max/avg)


def prep(D):
    rows = load(os.path.join(HERE, 'notice_data', D['key'] + '_price.json'), D['order'], D['total_units'], D['ext'], D['supply'])
    su = {t: s for t, _, s, *_ in D['supply']}
    for r in rows:
        r['py'] = su[r['type']] * PY
    D['rows'] = rows
    D['su'] = su
    assert sum(r['n'] for r in rows) == D['total_units']
    assert sum(s[3] for s in D['supply']) == D['total_units']
    for t in D['order']:
        assert sum(r['n'] for r in rows if r['type'] == t) == [s[3] for s in D['supply'] if s[0] == t][0], t
    # 집계
    S = {}
    for t in D['order']:
        rs = [r for r in rows if r['type'] == t]
        u = sum(r['n'] for r in rs); amt = sum(r['n'] * r['tot'] for r in rs)
        S[t] = dict(u=u, amt=amt, avg=amt / u, mn=min(r['tot'] for r in rs), mx=max(r['tot'] for r in rs), py=su[t] * PY, ext=D['ext'][t])
    D['S'] = S
    D['tu'] = sum(s['u'] for s in S.values())
    D['tamt'] = sum(s['amt'] for s in S.values())
    D['tarea'] = sum(s['u'] * s['py'] for s in S.values())
    D['text'] = sum(s['u'] * s['ext'] for s in S.values())
    D['avg'] = D['tamt'] / D['tu']
    D['avgpy'] = D['tamt'] / 1000 / D['tarea']
    D['avgpy_ext'] = (D['tamt'] + D['text']) / 1000 / D['tarea']
    D['mn'] = min(s['mn'] for s in S.values()); D['mx'] = max(s['mx'] for s in S.values())

    def grp(pref):
        ts = [t for t in D['order'] if t.startswith(pref)]
        u = sum(S[t]['u'] for t in ts); amt = sum(S[t]['amt'] for t in ts); area = sum(S[t]['u'] * S[t]['py'] for t in ts)
        ex = sum(S[t]['u'] * S[t]['ext'] for t in ts)
        return dict(u=u, avg=amt / u if u else 0, py=amt / 1000 / area if area else 0, pyx=(amt + ex) / 1000 / area if area else 0,
                    mn=min(S[t]['mn'] for t in ts) if ts else 0, mx=max(S[t]['mx'] for t in ts) if ts else 0)
    D['g59'] = grp('59'); D['g84'] = grp('84')
    cp = COMP[D['key']]; CR = []
    for t, ex, su, tot, spc, gen in D['supply']:
        rq, spn, lo, hi, av = cp[t]
        CR.append(dict(type=t, py=su * PY, gen=gen, req=rq, rate=rq / gen, spc=spc, spn=spn, srate=(spn / spc if spc else 0), lo=lo, hi=hi, avg=av))
    D['CR'] = CR
    D['c_gen'] = sum(x['gen'] for x in CR); D['c_req'] = sum(x['req'] for x in CR)
    D['c_spc'] = sum(x['spc'] for x in CR); D['c_spn'] = sum(x['spn'] for x in CR)


def pxd(v): return n(r10(v))


# ------------------------------------------------------------------ 슬라이드 공장
class Deck:
    def __init__(self, tpl):
        self.prs = Presentation(tpl)
        base = self.prs.slides[0]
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
        return s

    @staticmethod
    def _set(sh, text):
        p = sh.text_frame.paragraphs[0]
        p.runs[0].text = text
        for r in p.runs[1:]: r._r.getparent().remove(r._r)

    def finish(self, out):
        lst = self.prs.slides._sldIdLst
        for sid in list(lst)[:self.orig]:
            self.prs.part.drop_rel(sid.get(qn('r:id'))); lst.remove(sid)
        self.prs.save(out)


def tstyle(extra=None, col0=True):
    st = {('row', 0): HDR}
    if col0: st[('col', 0)] = dict(fill=GRAY)
    if extra: st.update(extra)
    return st


def eok(v): return f'{v / 1e8:,.1f}'


# ------------------------------------------------------------------ 1쪽: 비교 요약
def page_compare(deck):
    s = deck.new('입주자모집공고 비교 요약 (서대문 2개 단지)')
    a, b = SDM, DHP
    heading(s, 600000, f'비교 요약 : {a["name"]} / {b["name"]}')

    def pr(D, k): return f'{D[k]["u"]}세대'
    rows = [['구  분', a['name'], b['name']],
            ['주택관리번호 / 공고일', f'{a["key"]} / {a["noticeDate"]}', f'{b["key"]} / {b["noticeDate"]}'],
            ['위치·사업방식', '홍은동 355 일원 / 가로주택정비', '연희동 533-5 일원 / 재개발(연희제1구역)'],
            ['시공사', '쌍용건설(주)', '에스케이에코플랜트(주)'],
            ['총 세대 / 일반분양', f'{a["dwellings"]}세대 / {a["total_units"]}세대', f'{b["dwellings"]}세대 / {b["total_units"]}세대'],
            ['특별공급 / 일반공급', '34 / 28', '181 / 151'],
            ['주택형', '59A, 84A, 84B (3개)', '59A·B, 74A~C, 75A~C, 84A~I, 115PB (18개)'],
            ['입주예정', '2030년 01월', '2029년 01월'],
            ['분양가 범위 (확장 전)', f'{eok(a["mn"])} ~ {eok(a["mx"])}억원', f'{eok(b["mn"])} ~ {eok(b["mx"])}억원'],
            ['평균 분양가 (확장 전)', f'{n(a["avg"] / 1000)}천원 ({eok(a["avg"])}억)', f'{n(b["avg"] / 1000)}천원 ({eok(b["avg"])}억)'],
            ['평균 평당가 (확장 전 / 포함)', f'{pxd(a["avgpy"])} / {pxd(a["avgpy_ext"])}천원', f'{pxd(b["avgpy"])} / {pxd(b["avgpy_ext"])}천원'],
            ['84타입 평균 분양가 / 평당가', f'{n(a["g84"]["avg"] / 1000)}천원 / {pxd(a["g84"]["py"])}천원 ({a["g84"]["u"]}세대)', f'{n(b["g84"]["avg"] / 1000)}천원 / {pxd(b["g84"]["py"])}천원 ({b["g84"]["u"]}세대)'],
            ['59타입 평균 분양가 / 평당가', f'{n(a["g59"]["avg"] / 1000)}천원 / {pxd(a["g59"]["py"])}천원 ({a["g59"]["u"]}세대)', f'{n(b["g59"]["avg"] / 1000)}천원 / {pxd(b["g59"]["py"])}천원 ({b["g59"]["u"]}세대)'],
            ['발코니 확장비', '59A 1,870 / 84 2,420만원', '59 2,300 / 74·75 2,400 / 84 2,500 / 115PB 3,500만원'],
            ['계약금', '10% (계약 시 2,000만원 정액)', '10% (1차 1,000만원 정액)'],
            ['중도금 / 잔금', '60% (6회, 27.04~29.07) / 30%', '60% (6회, 26.07~28.08) / 30%'],
            ['중도금 대출', '이자후불제 (분양대금 40% 범위)', '이자후불제 (공급대금 40% 범위)'],
            ['전매·재당첨·거주의무', '3년(등기 시까지) / 10년 / 없음', '3년 / 10년 / 없음'],
            ['규제', '투기과열·청약과열, 토지거래허가구역', '투기과열·청약과열, 토지거래허가구역'],
            ['청약 (특공 / 1순위 해당)', '08.24 / 08.25', '01.19 / 01.20'],
            ['일반 1순위 경쟁률 (해당지역)', f'{a["c_req"] / a["c_gen"]:.2f} : 1 ({n(a["c_req"])}건 / {a["c_gen"]}세대)', f'{b["c_req"] / b["c_gen"]:.2f} : 1 ({n(b["c_req"])}건 / {b["c_gen"]}세대)'],
            ['당첨발표 / 계약', '09.02 / 09.14~09.16', '01.28 / 02.08~02.10'],
            ['분양보증 (HUG)', '57,092백만원', '302,367백만원']]
    st = tstyle({('col', 1): dict(align='l'), ('col', 2): dict(align='l'), (0, 0): HDR, (0, 1): dict(fill=NAVY, color=WHITE, align='c'), (0, 2): dict(fill=NAVY, color=WHITE, align='c')})
    add_table(s, X, 860000, W, [1.55, 2.2, 2.5], rows, 232000, st, size=7.5)

    y = 860000 + 232000 * len(rows) + 120000
    heading(s, y, '비교 시 참고 사항')
    p84 = (b['g84']['py'] - a['g84']['py'])
    items = [
        f'84타입 평당가(공급면적 기준, 확장 전)는 서대문 {pxd(a["g84"]["py"])}천원, 연희 {pxd(b["g84"]["py"])}천원으로 연희가 {abs(r10(p84)):,.0f}천원({abs(p84) / a["g84"]["py"] * 100:.1f}%) {"높음" if p84 > 0 else "낮음"}.',
        f'일반분양 규모는 서대문 {a["total_units"]}세대, 연희 {b["total_units"]}세대로 연희가 {b["total_units"] / a["total_units"]:.1f}배. 연희는 59타입 비중이 {b["g59"]["u"] / b["total_units"] * 100:.0f}%, 서대문은 84타입 비중이 {(a["total_units"] - a["g59"]["u"]) / a["total_units"] * 100:.0f}%.',
        '두 단지 모두 투기과열지구·토지거래허가구역, 전매제한 3년, 재당첨제한 10년, 분양가상한제 미적용으로 규제 조건은 동일.',
        '납부 조건은 계약금 10%·중도금 60%(6회)·잔금 30%로 같고, 서대문은 입주예정(2030.01)까지 중도금 일정이 2029.07로 길고 계약금 1차 정액이 2,000만원, 연희는 1,000만원.',
        '입지·준공 시점·브랜드 차이는 반영하지 않은 공고문 기준 비교이며, 청약 결과(경쟁률)는 다음 쪽 참조.',
    ]
    add_text(s, X, y + 250000, W, 1500000, '\n'.join(' - ' + t for t in items), size=8)
    add_text(s, X, 8330000, W, 400000, '※ 평당가는 공급면적(전용+주거공용) × 0.3025 기준, 천원 단위 만원 반올림. 가중평균은 세대수 기준. 각 단지 상세는 이후 쪽 참조.', size=7.5, color='595959')


# ------------------------------------------------------------------ 청약 결과(경쟁률)
def page_comp(deck, ds):
    s = deck.new('청약 결과 (경쟁률) 요약' if len(ds) == 2 else ds[0]['title'])
    heading(s, 600000, '청약 경쟁률 (일반공급 1순위 해당지역, 청약홈 접수현황)')
    head = ['단지', '타입', '공급면적\n(평)', '일반\n공급', '1순위\n접수(건)', '일반\n경쟁률', '특별\n공급', '특공\n신청(건)', '특공\n경쟁률', '당첨가점\n최저~최고 (평균)']
    rows = [head]; st = {('row', 0): dict(fill=NAVY, color=WHITE, size=7.5)}
    for D in ds:
        for x in D['CR']:
            rows.append([D['short'], x['type'], f"{x['py']:.1f}", n(x['gen']), n(x['req']), f"{x['rate']:.2f}", n(x['spc']), n(x['spn']),
                         f"{x['srate']:.2f}" if x['spc'] else '-', f"{x['lo']}~{x['hi']} ({x['avg']:.1f})"])
        rows.append([D['short'], '소계', '', n(D['c_gen']), n(D['c_req']), f"{D['c_req'] / D['c_gen']:.2f}", n(D['c_spc']), n(D['c_spn']), f"{D['c_spn'] / D['c_spc']:.2f}",
                     f"{min(x['lo'] for x in D['CR'])}~{max(x['hi'] for x in D['CR'])}"])
        for c in range(10): st[(len(rows) - 1, c)] = dict(fill=GRAY, bold=True)
    if len(ds) == 2:
        g = sum(D['c_gen'] for D in ds); q = sum(D['c_req'] for D in ds); sp = sum(D['c_spc'] for D in ds); sn = sum(D['c_spn'] for D in ds)
        rows.append(['합계', '', '', n(g), n(q), f'{q / g:.2f}', n(sp), n(sn), f'{sn / sp:.2f}', ''])
        for c in range(10): st[(len(rows) - 1, c)] = dict(fill=GRAY, bold=True)
    rh = 215000
    add_table(s, X, 860000, W, [0.8, 0.8, 0.9, 0.8, 1.0, 0.9, 0.8, 1.0, 0.9, 1.7], rows, rh, st, size=7.5)
    y = 860000 + 232000 * len(rows) + 200000
    heading(s, y, '청약 결과 참고 사항')
    items = []
    for D in ds:
        top = max(D['CR'], key=lambda x: x['rate']); low = min(D['CR'], key=lambda x: x['rate'])
        big = [x for x in D['CR'] if x['gen'] >= 5]
        tb = max(big, key=lambda x: x['rate']) if big else top
        items.append(f"{D['name']}: 일반공급 {D['c_gen']}세대에 1순위 해당지역 {n(D['c_req'])}건이 접수되어 평균 {D['c_req'] / D['c_gen']:.2f} : 1. "
                     f"최고 {top['type']} {top['rate']:.2f} : 1({top['gen']}세대), 최저 {low['type']} {low['rate']:.2f} : 1. 5세대 이상 타입 중에서는 {tb['type']}이 {tb['rate']:.2f} : 1로 가장 높음.")
    items.append('경쟁률 = 1순위 해당지역 접수건수 ÷ 일반공급 세대수(세대수가 적은 타입은 변동이 큼). 청약홈 접수현황에는 기타지역·2순위가 0건으로 표시되며, 특공 경쟁률은 신청건수(유형 합산) ÷ 특별공급 세대수로 미달 이관분 미반영.')
    items[-1] += ' (출처 : 청약홈 분양정보·경쟁률 조회, 당첨가점은 해당지역 기준)'
    add_text(s, X, y + 250000, W, 1400000, '\n'.join(' - ' + t for t in items), size=8)


# ------------------------------------------------------------------ 단지별 3쪽
def page_overview(deck, D):
    s = deck.new(D['title'])
    heading(s, 620000, '사업개요')
    nrow = len(D['overview']) + 1
    add_table(s, X, 880000, W, [1.1, 6], [['구  분', '내   용']] + [list(r) for r in D['overview']], 235000,
              {('row', 0): HDR, ('col', 0): dict(fill=GRAY), ('col', 1): dict(align='l'), (0, 1): dict(fill=NAVY, color=WHITE, align='c'), (0, 0): HDR}, size=8)
    y = 880000 + 235000 * nrow + 140000
    sp = sum(x[4] for x in D['supply']); ge = sum(x[5] for x in D['supply'])
    heading(s, y, f'공급 세대 (특별공급 {sp / D["total_units"] * 100:.0f}% / 일반공급 {ge / D["total_units"] * 100:.0f}%)  [p.{5 if D is SDM else 7}]')
    rows = [['타 입', '전용면적(㎡)', '공급면적(㎡)', '공급면적(평)', '총 세대', '특별공급', '일반공급', '세대 비중']]
    rh = 235000
    if len(D['supply']) > 6:
        rows[0][0] = '타 입'
        for pre in ('59', '74', '75', '84', '115'):
            g = [x for x in D['supply'] if x[0].startswith(pre)]
            tot = sum(x[3] for x in g); spc = sum(x[4] for x in g); gen = sum(x[5] for x in g)
            exr = f'{min(x[1] for x in g):.4f}' + (f' ~ {max(x[1] for x in g):.4f}' if len(g) > 1 else '')
            sur = f'{min(x[2] for x in g):.2f}' + (f' ~ {max(x[2] for x in g):.2f}' if len(g) > 1 else '')
            pyr = f'{min(x[2] for x in g) * PY:.2f}' + (f' ~ {max(x[2] for x in g) * PY:.2f}' if len(g) > 1 else '')
            names = g[0][0] if len(g) == 1 else f'{pre}타입 ({len(g)}개)'
            rows.append([names, exr, sur, pyr, n(tot), n(spc), n(gen), f'{tot / D["total_units"] * 100:.1f}%'])
    else:
      for t, ex, su, tot, spc, gen in D['supply']:
        rows.append([t, f'{ex:.4f}', f'{su:.4f}', f'{su * PY:.2f}', n(tot), n(spc), n(gen), f'{tot / D["total_units"] * 100:.1f}%'])
    rows.append(['합 계', '', '', '', n(D['total_units']), n(sp), n(ge), '100.0%'])
    tb = add_table(s, X, y + 260000, W, [1.3, 1.5, 1.4, 1.4, 0.9, 0.9, 0.9, 0.9], rows, rh,
                   {('row', 0): HDR, ('col', 0): dict(fill=GRAY), ('row', len(rows) - 1): dict(fill=YEL, color=RED), (0, 0): HDR}, size=8)
    merge(tb, len(rows) - 1, 0, len(rows) - 1, 3)
    y2 = y + 260000 + rh * len(rows) + 60000
    add_text(s, X, y2, W, 240000, '· ' + D['special'], size=7.5, color='595959')
    y3 = y2 + 300000
    heading(s, y3, '청약·규제 조건')
    rows = [['구  분', '내   용']] + [list(r) for r in D['rules']]
    add_table(s, X, y3 + 260000, W, [1.1, 6], rows, 225000,
              {('row', 0): HDR, ('col', 0): dict(fill=GRAY), ('col', 1): dict(align='l'), (0, 1): dict(fill=NAVY, color=WHITE, align='c'), (0, 0): HDR}, size=8)
    yb = y3 + 260000 + 225000 * len(rows) + 50000
    add_text(s, X, yb, W, 380000, f'※ 입주자모집공고문(주택관리번호 {D["pubno"]})에서 발췌·계산. [p.N]은 공고문 쪽수. 공고문에 없는 항목(대지·연면적, 위치도 등)은 넣지 않음.', size=7.5, color='595959')


def page_price(deck, D):
    s = deck.new(D['title'])
    S = D['S']; rows_d = D['rows']
    summ_head = ['타입', '세대수', '공급면적\n(평)', '최저\n공급금액', '최고\n공급금액', '평균 공급금액\n(확장 전)', '평당가\n(확장 전)', '발코니\n확장비', '평당가\n(확장 포함)']
    y = 600000
    if D['price_layout'] == 'detail':
        heading(s, y, '분양가 테이블 (단위 : 천원, 평당가는 공급면적 기준)  [p.6]')
        head = ['타입', '동/호', '층', '세대수', '공급면적\n(평)', '공급금액\n(확장 전)', '평당가\n(확장 전)', '발코니\n확장비', '공급금액\n(확장 포함)', '평당가\n(확장 포함)']
        rows = [head]; styles = {('row', 0): dict(fill=NAVY, color=WHITE, size=7.5)}; merges = []
        for t in D['order']:
            rs = [r for r in rows_d if r['type'] == t]; start = len(rows); py = S[t]['py']; ext = S[t]['ext']
            gstart = start; last = None
            for r in rs:
                rows.append([t, r['grp'], r['f'], n(r['n']), f'{py:.2f}', n(r['tot'] / 1000), n(r10(r['tot'] / 1000 / py)), n(ext / 1000), n((r['tot'] + ext) / 1000), n(r10((r['tot'] + ext) / 1000 / py))])
            merges += [(start, 0, len(rows) - 1, 0), (start, 4, len(rows) - 1, 4), (start, 7, len(rows) - 1, 7)]
            # 동/호 병합
            i = start
            while i < len(rows):
                j = i
                while j + 1 < len(rows) and rows[j + 1][1] == rows[i][1]: j += 1
                merges.append((i, 1, j, 1)); i = j + 1
            sm = S[t]
            rows.append([f'{t} 소계', '', '', n(sm['u']), f'{py:.2f}', n(sm['avg'] / 1000), n(r10(sm['avg'] / 1000 / py)), n(ext / 1000), n((sm['avg'] + ext) / 1000), n(r10((sm['avg'] + ext) / 1000 / py))])
            styles[('row', len(rows) - 1)] = dict(fill=YEL, color=RED); merges.append((len(rows) - 1, 0, len(rows) - 1, 2))
        styles[('col', 0)] = dict(fill=GRAY)
        rh = 140000
        tb = add_table(s, X, y + 250000, W, [0.85, 1.25, 0.8, 0.7, 0.8, 1.2, 1.0, 0.9, 1.2, 1.05], rows, rh, styles, size=7)
        tb.rows[0].height = Emu_(290000)
        for m in merges: merge(tb, *m)
        yy = y + 250000 + 290000 + rh * (len(rows) - 1) + 120000
    else:
        heading(s, y, '타입별 분양가 요약 (단위 : 천원, 세대수 가중평균, 평당가는 공급면적 기준)  [p.8~9]')
        rows = [summ_head]
        for t in D['order']:
            sm = S[t]; py = sm['py']
            rows.append([t, n(sm['u']), f'{py:.2f}', n(sm['mn'] / 1000), n(sm['mx'] / 1000), n(sm['avg'] / 1000), n(r10(sm['avg'] / 1000 / py)), n(sm['ext'] / 1000), n(r10((sm['avg'] + sm['ext']) / 1000 / py))])
        rows.append(['전체', n(D['tu']), '', n(D['mn'] / 1000), n(D['mx'] / 1000), n(D['avg'] / 1000), n(r10(D['avgpy'])), n(D['text'] / D['tu'] / 1000), n(r10(D['avgpy_ext']))])
        rh = 150000
        tb = add_table(s, X, y + 250000, W, [0.8, 0.7, 0.9, 1.15, 1.15, 1.3, 1.0, 0.9, 1.1], rows, rh,
                       {('row', 0): dict(fill=NAVY, color=WHITE, size=7), ('col', 0): dict(fill=GRAY), ('row', len(rows) - 1): dict(fill=YEL, color=RED)}, size=7.5)
        tb.rows[0].height = Emu_(290000)
        yy = y + 250000 + 290000 + rh * (len(rows) - 1) + 230000
        # 층 구간별 평균 매트릭스
        bands = ['1층', '2층', '3층', '4층', '5~9층', '10~19층', '20층 이상']
        heading(s, yy, '타입·층 구간별 평균 공급금액 (단위 : 천원, 확장 전 / 해당 구간 세대수 가중평균)  [p.8~9]')
        mrows = [['타입'] + bands]
        for t in D['order']:
            row = [t]
            for bnd in bands:
                rs = [r for r in rows_d if r['type'] == t and r['band'] == bnd]
                u = sum(r['n'] for r in rs)
                row.append(n(sum(r['n'] * r['tot'] for r in rs) / u / 1000) if u else '-')
            mrows.append(row)
        tb2 = add_table(s, X, yy + 250000, W, [0.8] + [1] * 7, mrows, rh, {('row', 0): HDR, ('col', 0): dict(fill=GRAY)}, size=7.5)
        yy = yy + 250000 + rh * len(mrows) + 90000
    if D['price_layout'] == 'detail':
        heading(s, yy, '분양가 요약 (세대수 가중평균, 단위 : 천원)')
        rows = [summ_head]
        for t in D['order']:
            sm = S[t]; py = sm['py']
            rows.append([t, n(sm['u']), f'{py:.2f}', n(sm['mn'] / 1000), n(sm['mx'] / 1000), n(sm['avg'] / 1000), n(r10(sm['avg'] / 1000 / py)), n(sm['ext'] / 1000), n(r10((sm['avg'] + sm['ext']) / 1000 / py))])
        rows.append(['전체', n(D['tu']), '', n(D['mn'] / 1000), n(D['mx'] / 1000), n(D['avg'] / 1000), n(r10(D['avgpy'])), n(D['text'] / D['tu'] / 1000), n(r10(D['avgpy_ext']))])
        tb = add_table(s, X, yy + 250000, W, [0.8, 0.7, 0.9, 1.15, 1.15, 1.3, 1.0, 0.9, 1.1], rows, 205000,
                       {('row', 0): dict(fill=NAVY, color=WHITE, size=7), ('col', 0): dict(fill=GRAY), ('row', len(rows) - 1): dict(fill=YEL, color=RED)}, size=7.5)
        tb.rows[0].height = Emu_(290000)
        yy = yy + 250000 + 290000 + 205000 * (len(rows) - 1) + 70000
    note = f'※ 총 분양가(확장 전) {D["tamt"] / 1e8:,.0f}억원, 전 세대 발코니 확장 시 {(D["tamt"] + D["text"]) / 1e8:,.0f}억원. 전체 평당가는 총액 ÷ 총 공급면적(평).'
    if D is DHP:
        note += '\n※ 115PB는 공급금액에 부가가치세 포함(전용 85㎡ 초과). 동·호 구분별 상세 가격은 공고문 p.8~9 참조. 평 환산은 공급면적 × 0.3025.'
    else:
        note += '\n※ 84A·84B는 동·호 라인별로 가격이 달라 동/호별 행으로 표기. 평 환산은 공급면적 × 0.3025.'
    add_text(s, X, yy, W, 420000, note, size=7.5, color='595959')


def Emu_(v):
    from pptx.util import Emu
    return Emu(v)


def page_terms(deck, D):
    s = deck.new(D['title'])
    heading(s, 600000, '분양대금 납부 조건')
    rows = [['구 분', '비율·방식', '내   용']] + [list(r) for r in D['pay']]
    tb = add_table(s, X, 850000, W, [1.1, 1, 5.2], rows, 245000,
                   {('row', 0): HDR, ('col', 0): dict(fill=GRAY), ('col', 2): dict(align='l'), (0, 2): dict(fill=NAVY, color=WHITE, align='c'), (0, 0): HDR, (4, 1): dict(color=RED, bold=True)}, size=7.5)
    tb.rows[4].height = Emu_(430000); tb.rows[5].height = Emu_(340000)
    y = 850000 + 245000 * 4 + 430000 + 340000 + 110000
    g = D['g84']; a = g['avg']; ext = sum(D['S'][t]['ext'] * D['S'][t]['u'] for t in D['order'] if t.startswith('84')) / g['u']
    first = 20_000_000 if D is SDM else 10_000_000
    heading(s, y, f'자금 계획 예시 (84타입 평균 {a / 1e8:,.2f}억원, 발코니 확장 선택 시 / 단위 : 천원)')
    rows = [['구 분', '분양대금', '발코니 확장', '합 계', '비 고'],
            ['계약 시', n(first / 1000), n(ext * 0.1 / 1000), n((first + ext * 0.1) / 1000), f'계약금 1차(정액) + 확장 계약금'],
            ['계약 후 30일', n((a * 0.1 - first) / 1000), '-', n((a * 0.1 - first) / 1000), '계약금 2차 (10% 잔여분)'],
            ['중도금 (6회)', n(a * 0.6 / 1000), '-', n(a * 0.6 / 1000), f'회당 {n(a * 0.1 / 1000)}, 대출 시 이자후불'],
            ['입주 시 잔금', n(a * 0.3 / 1000), n(ext * 0.9 / 1000), n((a * 0.3 + ext * 0.9) / 1000), '중도금 대출 이자 일시 납부 별도'],
            ['합 계', n(a / 1000), n(ext / 1000), n((a + ext) / 1000), '유상옵션·취득세 등 제외']]
    add_table(s, X, y + 250000, W, [1.2, 1.1, 1.1, 1.1, 2.8], rows, 205000,
              {('row', 0): HDR, ('col', 0): dict(fill=GRAY), ('col', 4): dict(align='l'), (0, 4): dict(fill=NAVY, color=WHITE, align='c'), (0, 0): HDR, ('row', 5): dict(fill=YEL, color=RED), (5, 4): dict(fill=YEL, color=RED, align='l')}, size=7.5)
    y += 250000 + 205000 * 6 + 110000
    heading(s, y, '유상 옵션 (단위 : 천원, 부가세 포함 / 계약금 10%, 잔금 90%)')
    rows = [['품 목', '적용 타입', '선택안별 금액']] + [list(r) for r in D['options']]
    tb = add_table(s, X, y + 250000, W, [1.2, 1.1, 4.9], rows, 200000,
                   {('row', 0): HDR, ('col', 0): dict(fill=GRAY), ('col', 2): dict(align='l'), (0, 2): dict(fill=NAVY, color=WHITE, align='c'), (0, 0): HDR}, size=7.5)
    if D is DHP: merge(tb, 1, 0, 3, 0)
    y += 250000 + 200000 * len(rows) + 110000
    heading(s, y, '청약·계약 일정')
    rows = [['구 분', '일 시', '방법·장소']] + [list(r) for r in D['sched']]
    add_table(s, X, y + 250000, W, [1.2, 2.5, 3.5], rows, 190000,
              {('row', 0): HDR, ('col', 0): dict(fill=GRAY), ('col', 1): dict(align='l'), ('col', 2): dict(align='l'), (0, 1): HDR, (0, 2): HDR, (0, 0): HDR, ('row', 4): dict(fill=YEL, color=RED), (4, 0): dict(fill=YEL, color=RED)}, size=7.5)
    y += 250000 + 190000 * len(rows) + 130000
    add_text(s, X, y, W, 800000, '■ 확인 필요 사항\n' + '\n'.join(' - ' + t for t in D['todo']), size=7.5)


def build(tpl, out, only=None):
    for D in ALL: prep(D)
    deck = Deck(tpl)
    ds = [D for D in ALL if only in (None, D['key'])]
    if len(ds) == 2: page_compare(deck)
    page_comp(deck, ds)
    for D in ds:
        page_overview(deck, D); page_price(deck, D); page_terms(deck, D)
    deck.finish(out)
    return {D['key']: dict(units=D['tu'], total=D['tamt'], avgpy=r10(D['avgpy']), avgpy_ext=r10(D['avgpy_ext'])) for D in ds}


def export_json(D, path, file, combo=None):
    """사이트 표시용 요약 JSON (build() 뒤에 호출)"""
    S = D['S']; price = []
    bands = ['1층', '2층', '3층', '4층', '5~9층', '10~19층', '20층 이상']
    for t in D['order']:
        sm = S[t]; py = sm['py']; ext = sm['ext']; fl = []
        rs = [r for r in D['rows'] if r['type'] == t]
        if D['price_layout'] == 'detail':
            for r in rs:
                fl.append(dict(f=(r['grp'] + ' ' + r['f']).strip(), n=r['n'], amt=r['tot'] // 1000, py=r10(r['tot'] / 1000 / py), amtExt=(r['tot'] + ext) // 1000, pyExt=r10((r['tot'] + ext) / 1000 / py)))
        else:
            for b in bands:
                g = [r for r in rs if r['band'] == b]; u = sum(r['n'] for r in g)
                if not u: continue
                a = sum(r['n'] * r['tot'] for r in g) / u
                fl.append(dict(f=b + ' (평균)', n=u, amt=round(a / 1000), py=r10(a / 1000 / py), amtExt=round((a + ext) / 1000), pyExt=r10((a + ext) / 1000 / py)))
        price.append(dict(type=t, py=round(py, 2), ext=ext // 1000, units=sm['u'], avg=round(sm['avg'] / 1000), avgPy=r10(sm['avg'] / 1000 / py),
                          avgExt=round((sm['avg'] + ext) / 1000), avgExtPy=r10((sm['avg'] + ext) / 1000 / py), floors=fl))
    sched = '\n'.join('○ ' + a + ' ' + b for a, b, c in D['sched'])
    out = dict(id=D['key'], name=D['name'], addr=D['addr'], noticeDate=D['noticeDate'], units=D['dwellings'], moveIn=D['moveIn'], file=file,
               title=D['title'], made=MADE, overview=D['overview'], rules=D['rules'],
               supply=[dict(type=t, ex=ex, su=su, py=round(su * PY, 2), total=tot, special=sp, general=ge) for t, ex, su, tot, sp, ge in D['supply']],
               price=price, all=dict(units=D['tu'], avg=round(D['avg'] / 1000), avgPy=r10(D['avgpy']), avgExt=round((D['tamt'] + D['text']) / D['tu'] / 1000), avgExtPy=r10(D['avgpy_ext'])),
               comp=dict(rows=[dict(type=x['type'], gen=x['gen'], req=x['req'], rate=round(x['rate'], 2), spc=x['spc'], spn=x['spn'], srate=round(x['srate'], 2), lo=x['lo'], hi=x['hi'], avg=x['avg']) for x in D['CR']],
                         gen=D['c_gen'], req=D['c_req'], rate=round(D['c_req'] / D['c_gen'], 2), spc=D['c_spc'], spn=D['c_spn'], srate=round(D['c_spn'] / D['c_spc'], 2)),
               pay=D['pay'], options=D['options'], sched=sched, todo=D['todo'])
    if combo: out['combo'] = combo
    json.dump(out, open(path, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))


if __name__ == '__main__':
    a = [x for x in sys.argv[1:] if not x.startswith('--')]
    only = sys.argv[sys.argv.index('--only') + 1] if '--only' in sys.argv else None
    if only: a = [x for x in a if x != only]
    print(build(a[0], a[1], only))
