# UI 리디자인 + 투자금 회수 그래프 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 승인된 v4 시안(금융 대시보드 골격 + 아이콘 신호등 + 히어로 숫자/KPI 그리드 계산기 + 투자금 회수 그래프)을 실제 앱에 적용한다.

**Architecture:** CSS 토큰·전역 스타일을 대시보드 톤으로 교체하고, analysis.mjs(신호등)와 calc.mjs(계산 결과)의 렌더 마크업만 바꾼다. 계산 로직은 손대지 않음 — 회수 그래프도 기존 `profit()`의 `paybackMonths`·`netAfterTax`·`capex`만 소비한다.

**Tech Stack:** 바닐라 JS(ESM)·CSS·인라인 SVG, Pretendard Variable(jsdelivr CDN), node:test.

**Spec:** docs/superpowers/specs/2026-11-29-ui-redesign-design.md

## Global Constraints

- 계산 로직(profit-model.mjs)·수집기·데이터 파일 변경 금지.
- 기존에 표시하던 정보는 하나도 빠지면 안 됨(신호등 6지표, 손익 모든 행, 민감도, 기록·시세 카드).
- 다크 모드 동급 지원: 새 색은 기존 토큰 또는 `color-mix(... , var(--surface-1))`로만 — 하드코딩 hex 추가 금지.
- 한글 파일 수정은 Edit/Write 도구만 (PowerShell -replace 금지).
- SW VERSION은 마지막에 v16으로 1회만 올린다.
- 커밋 메시지 끝: `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`

## Review Focus

- 월 순이익 ≤ 0: 회수 섹션이 "회수 불가"를 표시하고 그래프·5년 누적이 숨거나 '–'. → Task 3 테스트.
- capex = 0 (투자금 미입력): 회수 섹션 자체를 "시설·권리금을 입력하면 표시"로. → Task 3 테스트.
- 대실 0·대출 0·세금 0 기본 상태: 조건·손익 그리드에 해당 칸이 어색하게 비지 않는지(조건부 표시). → Task 4 수동 확인 단계.
- 신호등 level=null(자료 없음) 지표: 회색 아이콘+회색 알약으로 깨지지 않게. → Task 2 기존 테스트 + 수동 확인.
- 다크 모드에서 알약/아이콘 배경 대비: color-mix 비율을 라이트/다크 공용으로 쓰되 라이브에서 눈검사. → Task 6 검증 단계.

---

### Task 1: 전역 톤 — Pretendard + 대시보드 카드

**Files:**
- Modify: `web/index.html` (head에 폰트 link 2줄)
- Modify: `web/css/app.css` (body font, card, h2 라벨 스타일, 토큰 소폭 조정)

**Interfaces:**
- Produces: CSS 클래스 `.klabel`(섹션 소라벨), 기존 `.card`·`.tile` 톤 변경. 이후 태스크가 `.klabel` 사용.

- [ ] **Step 1: index.html `<head>`에 추가**

```html
<link rel="preconnect" href="https://cdn.jsdelivr.net" crossorigin />
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css" />
```

- [ ] **Step 2: app.css 수정**
  - body font-family 맨 앞에 `'Pretendard Variable', Pretendard,` 추가.
  - 라이트 `--page: #fbfcfd`, `--border: #e3e8ee`; 다크 `--border: #2a2f36` (rgba 대신 실선 토큰).
  - `.card`: border-radius 10px, padding 15px 16px.
  - `.card h2`: font-size 12px, color var(--text-2), letter-spacing .06em (이모지는 유지).
  - 새 클래스: `.klabel { font-size:11px; font-weight:700; color:var(--text-2); letter-spacing:.05em; margin:14px 0 7px; }`
  - `.tile .value`, `.kpi .v`, `.sens td`에 `font-variant-numeric: tabular-nums`.

- [ ] **Step 3: 테스트 전체 실행** — `node --test tests/*.test.mjs` → 56개 전부 PASS (CSS만 변경이므로 회귀 확인용).

- [ ] **Step 4: Commit** `style: Pretendard + 대시보드 카드 톤`

### Task 2: 상권 신호등 A형 (아이콘 타일 + 알약 배지)

**Files:**
- Modify: `web/js/analysis.mjs:200-232` (renderSignals 마크업)
- Modify: `web/css/app.css` (.sig/.ico/.pill)

**Interfaces:**
- Consumes: `judge()` 반환 `{signals:[{id,label,level,value,desc}], overall, label}` — signals.mjs 변경 없음.
- Produces: 없음 (렌더 전용).

- [ ] **Step 1: analysis.mjs에 아이콘 맵 추가**

```js
const SIG_ICON = { closure: '🏚️', survival: '🕐', supply: '📈', demand: '🧍', out: '🧳', sat: '🚦' };
```

- [ ] **Step 2: renderSignals 행 마크업 교체** — 각 지표를
  `<div class="sig"><div class="ico {level||'none'}">{icon}</div><div class="nm">{label}<small>{value? value+' — '+desc : desc}</small></div><span class="pill {level||'none'}">{LV_LABEL[level] || '자료 없음'}</span></div>`
  형태로. signal-head(종합 판정 줄)는 유지.

- [ ] **Step 3: CSS 추가** — `.sig`(flex, gap 11px, 행 구분선 var(--grid)), `.ico`(36px, radius 11px, 배경 `color-mix(in srgb, var(--status-good|warn|critical) 14%, var(--surface-1))`, none은 var(--grid) 혼합), `.nm small`(11.5px, var(--text-2), tabular-nums), `.pill`(radius 99px, 11.5px/700, 같은 color-mix 배경 + good/bad 텍스트는 var(--good-text)/var(--bad-text), warn은 var(--text-1)).

- [ ] **Step 4: 테스트 실행** — `node --test tests/*.test.mjs` 전부 PASS (judge 로직 불변 확인).

- [ ] **Step 5: Commit** `feat: 신호등 아이콘 타일+알약 배지`

### Task 3: 회수 요약 헬퍼 (TDD)

**Files:**
- Modify: `web/js/profit-model.mjs` (export 함수 1개 추가)
- Test: `tests/profit-advanced.test.mjs`

**Interfaces:**
- Produces: `paybackSummary(r, p) -> { state: 'ok'|'never'|'no-invest', years?: number, cum5y?: number, capex: number }`
  - `no-invest`: p.capex <= 0. `never`: capex > 0이고 r.netAfterTax <= 0. `ok`: years = r.paybackMonths/12, cum5y = r.netAfterTax*60.

- [ ] **Step 1: 실패 테스트 작성** (tests/profit-advanced.test.mjs에 추가)

```js
test('paybackSummary: 정상/회수불가/투자없음', () => {
  const base = { rooms: 20, adr: 80000, occ: 0.7, fee: 0.15, rent: 500, labor: 1000, fixed: 300, varCost: 10000, deposit: 0, capex: 180000000 };
  const r = profit(base);
  const s = paybackSummary(r, base);
  assert.equal(s.state, 'ok');
  assert.ok(Math.abs(s.years - r.paybackMonths / 12) < 1e-9);
  assert.equal(s.cum5y, r.netAfterTax * 60);
  const loss = { ...base, adr: 1000 };
  assert.equal(paybackSummary(profit(loss), loss).state, 'never');
  const noInv = { ...base, capex: 0 };
  assert.equal(paybackSummary(profit(noInv), noInv).state, 'no-invest');
});
```

(주의: 기존 테스트의 profit 인자 형태를 따를 것 — rent/labor/fixed는 원 단위인지 기존 테스트에서 확인 후 동일 단위 사용.)

- [ ] **Step 2: 실행해 실패 확인** — `node --test tests/profit-advanced.test.mjs` → FAIL (paybackSummary not exported)
- [ ] **Step 3: profit-model.mjs에 `paybackSummary(r, p)` 구현** (위 정의 그대로, 10줄 내외)
- [ ] **Step 4: 테스트 PASS 확인** — 전체 `node --test tests/*.test.mjs`
- [ ] **Step 5: Commit** `feat: 투자금 회수 요약 헬퍼`

### Task 4: 계산기 결과 재구성 (히어로 + KPI 그리드)

**Files:**
- Modify: `web/index.html:148-153` (#calc-tiles → #calc-hero + #calc-kpis 컨테이너, 💰 월간 손익 카드는 #calc-kpis 안으로 흡수)
- Modify: `web/js/calc.mjs` render() (타일/행 → 히어로+그리드)
- Modify: `web/css/app.css` (.hero-num, .kpis, .kpi)

**Interfaces:**
- Consumes: `profit(p)` 반환값 전 필드, `paybackSummary(r,p)` (Task 3).
- Produces: DOM id `calc-hero`, `calc-kpis`, `calc-payback` — Task 5가 `calc-payback`에 그래프를 그림.

- [ ] **Step 1: index.html 교체** — `<div class="tiles" id="calc-tiles">`와 "💰 월간 손익" 카드를 하나의 카드로:

```html
<div class="card">
  <h2>💰 수익 계산 결과</h2>
  <div id="calc-hero"></div>
  <div id="calc-kpis"></div>
  <div id="calc-payback"></div>
</div>
```

- [ ] **Step 2: calc.mjs render() 재작성** — 기존 정보 전부를 다음 구조로:
  - 히어로: `월 순이익(세후 표기 조건 기존과 동일)` 큰 숫자 + sub `연 수익률 X% · {자기자본|총투자} Y`.
  - `입력 조건` 그리드: 객실, 평균 요금, 가동률, 대실(ducount>0일 때 `N만×M건`), 고정비 합(rent+labor+fixed), OTA 수수료. 
  - `월간 손익` 그리드: 숙박 매출, 대실 매출(>0), OTA 수수료(–), 변동비(–), 고정비(–), 대출이자(>0, –), 세전 순이익, 세금(>0, –), 세후 순이익(세금 있을 때), 월 매출 합계.
  - `손익분기점` 그리드: BEP 가동률, BEP 1박 요금, 여유 폭 `(p.occ - r.bepOcc)` %p (bepOcc null이면 '–').
  - 마크업: `<div class="klabel">…</div><div class="kpis">…<div class="kpi"><div class="l">라벨</div><div class="v {pos|neg}">값</div></div>…</div>`.
  - 음수는 `-` 접두 + `.neg`, 순이익류는 `.pos/.neg` — 기존 sign() 재사용.
- [ ] **Step 3: CSS** — `.kpis { display:grid; grid-template-columns:repeat(3,1fr); gap:7px; }` (모바일 360px 미만 2열), `.kpi`(border var(--border), radius 8px, padding 8px 10px), `.kpi .v.pos { color: var(--accent) }`, `.kpi .v.neg { color: var(--bad-text) }`, `#calc-hero .hero-num`(27px/800, tabular-nums, 양수 var(--accent)·음수 var(--bad-text)).
- [ ] **Step 4: 테스트 전체 PASS + 로컬 서버(4173)에서 계산기 화면 눈검사** (모든 항목 표시, 대실·대출 0일 때 칸 없음).
- [ ] **Step 5: Commit** `feat: 계산기 히어로+KPI 그리드 재구성`

### Task 5: 투자금 회수 그래프

**Files:**
- Modify: `web/js/calc.mjs` (renderPayback 함수 추가, render()에서 호출)

**Interfaces:**
- Consumes: `paybackSummary(r,p)` (Task 3), DOM `#calc-payback` (Task 4).

- [ ] **Step 1: calc.mjs에 `renderPayback(r, p)` 구현**
  - state==='no-invest' → `<div class="klabel">투자금 회수 예상</div><div class="placeholder">시설·권리금(투자금)을 입력하면 회수 기간을 계산합니다</div>`
  - state==='never' → KPI 1칸 `회수 예상 기간: 회수 불가` (.neg) + 그래프 없음.
  - state==='ok' → KPI 2칸(`약 N.N년`, `5년 후 누적 순이익`) + 인라인 SVG:
    - viewBox `0 0 380 170`, x축 0 ~ `Math.max(15, Math.ceil(years*1.25))`년, y축 0 ~ max(capex, 누적 최댓값)×1.1.
    - 누적 선: `M(x0,y0) L(xmax, y(netAfterTax*months))` 직선 + 8% 불투명 영역, stroke `var(--accent)` 2px.
    - capex 수평 점선 `var(--axis)` + 라벨 `투자금 N억`.
    - 교차점 circle(r5, fill var(--accent), stroke var(--surface-1) 2px) + 텍스트 `{N.N}년에 회수`.
    - 축 라벨: y축 0/절반/capex, x축 0·1/3·2/3·끝 연도. 색 var(--text-2), 그리드 var(--grid).
  - 금액 포맷은 기존 `fmtEokManwon` 재사용.
- [ ] **Step 2: render() 끝에서 `renderPayback(r, p)` 호출.**
- [ ] **Step 3: 로컬 서버에서 확인** — 기본값(투자금 0)=안내 문구, capex 입력 시 그래프, adr 폭락 시 '회수 불가'. 다크 모드 토글 확인.
- [ ] **Step 4: 테스트 전체 PASS 후 Commit** `feat: 투자금 회수 그래프`

### Task 6: SW 버전 + 배포 + 라이브 검증

**Files:**
- Modify: `web/sw.js:2` (`v15` → `v16`)

- [ ] **Step 1: sw.js VERSION 'v16'.**
- [ ] **Step 2: `node --test tests/*.test.mjs` 전체 PASS 확인 후 커밋·push** — `style: UI 대시보드 리디자인 + 회수 그래프 (SW v16)`
- [ ] **Step 3: gh로 Pages 배포 워크플로 성공 확인** (`"C:\Program Files\GitHub CLI\gh.exe" run watch` — 전체 경로 필수).
- [ ] **Step 4: 라이브 검증** — https://yooseungbeom.github.io/hotel-biz/ 를 브라우저로 열어(reload 1회, 구 SW 캐시) ① 신호등 아이콘+알약 표시 ② 계산기 히어로+3그리드 ③ capex 입력 시 그래프 ④ 다크 모드. 폰트 적용(Pretendard) 확인.
