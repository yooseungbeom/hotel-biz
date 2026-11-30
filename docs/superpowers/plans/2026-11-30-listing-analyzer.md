# 매물 분석기(판별기+실거래+공매) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 주소 입력만으로 호스텔·모텔·스테이 인허가 가능성을 판정하고 주변 실거래·공매 물건을 보여주는 '매물 분석' 탭 추가.

**Architecture:** 정적 PWA 유지. 주소별 실시간 조회(건축물대장·토지이용계획)만 Cloudflare Worker 프록시 경유(키 은닉), 실거래가·공매·학교는 기존 GitHub Actions collector에 수집기 추가 → 정적 JSON. 판정 로직은 순수 모듈(permit.mjs)로 분리해 테스트 집중.

**Tech Stack:** 기존 그대로(ESM .mjs, node --test, 의존성 proj4뿐). Worker는 바닐라 JS 단일 파일 + wrangler.

**Spec:** docs/superpowers/specs/2026-11-30-listing-analyzer-design.md

## Global Constraints

- data.go.kr 인증키는 Worker secret·GitHub Secret으로만. 코드·응답·로그에 노출 금지. 브이월드 키(web/js/vworld.mjs)는 공개 전제.
- Worker CORS 허용 Origin: `https://yooseungbeom.github.io` + `http://localhost:*`/`http://127.0.0.1:*`. 그 외 403.
- 판정 verdict는 'ok'|'cond'|'no'|'unknown' 4값. 모든 판정 카드 최상단 고지: "참고용 추정입니다 — 최종 확인은 관할 지자체 인허가 부서·교육청에 하세요."
- 생활숙박업 verdict 상한은 'cond'. 교육환경보호 근사(학교 반경)는 항상 "직선거리 근사" 라벨.
- 금액 표시는 fmtWon/fmtEokManwon 기존 규칙(입력가 echo는 fmtWon).
- 테스트는 `npm test`(node --test) 전체 통과 상태로만 커밋.

## Review Focus

1. 지오코더 결과 0건·도로명만 입력 → 수동 입력 폼 자동 전환 (Task 6 test: `listing-lib: geocode 실패 시 fallback 상태 반환`)
2. 건축물대장 0건(신축·미등재) 또는 한 지번 다동 레코드 → 'unknown'+동 선택 목록 (Task 3 test: `judgePermits: bldg null → 전 업종 unknown`, Task 6 test: `pickBldgRecord: 다동이면 선택 필요 플래그`)
3. 실거래 거래금액 "1,234" 만원 콤마 파싱·㎡당가 0면적 가드 (Task 4 test: `parseTrade: 콤마 금액, 면적 0이면 unitPrice null`)
4. Worker: 비허용 Origin 403, 업스트림 한도 초과(에러코드 22) 시 502+안내 메시지 전달 (Task 1 test)
5. LAWD_CD(시군구 5자리) 매핑에 세종(단층)·2026 '전남광주' 개편 코드 포함 (Task 4 test: `lawdCodes: 세종 1건, 전남광주 포함`)

---

### Task 1: Cloudflare Worker (proxy/)

**Files:**
- Create: `proxy/worker.mjs`, `proxy/wrangler.toml`, `proxy/README.md`
- Test: `tests/worker.test.mjs`

**Interfaces:**
- Produces: `handleRequest(request, env, fetchImpl=fetch) → Promise<Response>` (worker.mjs가 export; default export는 `{fetch:(req,env)=>handleRequest(req,env)}`)
  - `GET /bldg?sigunguCd=&bjdongCd=&bun=&ji=` → `{items:[{mgmBldrgstPk, bldNm, mainPurpsCdNm, totArea, grndFlrCnt, ugrndFlrCnt, useAprDay, regstrGbCdNm, regstrKindCdNm, hhldCnt, hoCnt, resViolBldYn? }]}` (건축HUB getBrTitleInfo 필드 추림, 전 레코드)
  - `GET /expos?sigunguCd=&bjdongCd=&bun=&ji=` → `{items:[{dongNm, hoNm, area, mainPurpsCdNm, exposPubuseGbCdNm}]}` (getBrExposInfo, 전유 레코드만)
  - `GET /landuse?pnu=` → `{items:[{name, law}]}` (Task 2 probe 결과에 따라 업스트림 결정; probe 전엔 501 반환 스텁)
- env: `DATA_GO_KR_KEY` (secret), 업스트림 base `https://apis.data.go.kr/1613000/BldRgstHubService`

**Steps:**
- [ ] **1. 실패 테스트 작성** — `tests/worker.test.mjs`: ① 허용 Origin에 ACAO 헤더+200 ② Origin `https://evil.example` → 403 ③ fetchImpl 목이 건축HUB JSON을 주면 /bldg 응답이 추린 필드만 포함 ④ 업스트림 resultCode '22'(한도초과) → 502 + `{error:'quota'}` ⑤ sigunguCd 누락 → 400. fetchImpl 주입으로 네트워크 없이.
- [ ] **2. 실행해 실패 확인** — `node --test tests/worker.test.mjs` → FAIL (모듈 없음)
- [ ] **3. `proxy/worker.mjs` 구현** — URL 라우팅, Origin 검사(prefix 매칭), 업스트림 호출(_type=json, numOfRows=50), 필드 추림, 에러 매핑. 레이트리밋은 생략(Workers 무료 기본 한도로 충분 — 내 결정).
- [ ] **4. 테스트 통과 확인** — `node --test tests/worker.test.mjs` → PASS
- [ ] **5. `proxy/wrangler.toml`+`README.md`** — name `hotelbiz-proxy`, 배포 절차(`wrangler secret put DATA_GO_KR_KEY`, `wrangler deploy`) 문서화. npm test 전체 확인 후 커밋 `feat: 건축물대장 프록시 Worker`

### Task 2: 토지이용계획 조회 경로 probe

**Files:**
- Create: `collector/probe-landuse.mjs` (일회성 스크립트, CI 미포함)
- Modify: `proxy/worker.mjs` (/landuse 스텁 → 실구현), `docs/superpowers/specs/2026-11-30-listing-analyzer-design.md` (결과 기록)

**Interfaces:**
- Produces: /landuse 응답 `{items:[{name, law}]}` — name 예 '제2종일반주거지역', '상대보호구역'. 클라이언트(Task 6)는 이 형태만 의존.

**Steps:**
- [ ] **1. probe 작성·실행** — `api.vworld.kr/ned/data/getLandUseAttr?key=<브이월드키>&pnu=<테스트 PNU(천안 모텔 지번 하나)>&format=json` 호출. 성공(지역지구 목록 반환)이면 경로 A(브이월드, Worker에서 브이월드 키로 호출 — 서버 호출이라 domain 파라미터에 등록 도메인 전달), 실패면 경로 B(data.go.kr 토지이용속성 API — 활용신청 1건 추가 필요, 사용자에게 보고 후 진행).
- [ ] **2. /landuse 실구현 + 테스트** — `tests/worker.test.mjs`에 fetchImpl 목 케이스 추가(업스트림 형태는 probe가 확인한 실제 응답 구조로). `node --test` PASS 확인.
- [ ] **3. 설계 문서에 probe 결과 1줄 기록, 커밋** — `feat: 토지이용계획 조회(/landuse)`

### Task 3: 판정 로직 permit.mjs

**Files:**
- Create: `web/js/permit.mjs`
- Test: `tests/permit.test.mjs`

**Interfaces:**
- Consumes: 없음(순수 모듈)
- Produces:
  - `judgePermits(input) → verdicts` / `input = {zones:string[], landuses:{name,law}[]|null, schoolDistM:number|null, bldg:{mainUse,totArea,floors,violation:boolean,isCollective:boolean}|null, unitArea:number|null, isEupMyeon:boolean}` / `verdicts = [{biz, label, verdict, reasons:string[]}]`, biz ∈ `motel|living|hostel|urbanstay|ruralstay` 순서 고정
  - `export const ZONE_RULES` — 용도지역명 패턴 → {motel:'ok'|'cond'|'no', ...} 매핑 테이블(시행령 별표 기준, 각 행에 출처 주석). 상업(중심·일반·유통) ok / 근린상업·준주거·계획관리 cond(조례) / 주거·녹지·농림·자연환경보전 no(단 urbanstay는 도시지역 주거 ok, ruralstay는 isEupMyeon일 때 주거·관리·농림 cond)
  - `export function protectionVerdict(landuses, schoolDistM)` → `{level:'abs'|'rel'|'none'|'unknown', official:boolean}` — landuses에 절대/상대보호구역 있으면 official, 없고 schoolDistM<=50 → abs 근사, <=200 → rel 근사
- [ ] **1. 실패 테스트 작성** — 최소 케이스: ① 일반상업+숙박시설+보호구역 밖 → motel ok ② 상대보호구역(official) → motel cond+심의 reason ③ schoolDistM 120(근사) → cond+근사 라벨 reason ④ living은 입지 ok여도 'cond' 상한+경고 reason ⑤ 아파트(isCollective)+unitArea 180+도시 주거지역 → urbanstay ok, motel no ⑥ unitArea 250 → urbanstay no(230㎡) ⑦ isEupMyeon+단독주택 180㎡ → ruralstay cond ⑧ bldg null → 전 업종 unknown ⑨ violation true → 전 업종 reasons에 위반건축물 경고
- [ ] **2. 실행해 실패 확인** — `node --test tests/permit.test.mjs` → FAIL
- [ ] **3. 구현** — 테이블 주도(ZONE_RULES, BIZ_META). reasons는 한국어 문장, 근거(법령명) 포함.
- [ ] **4. PASS 확인 후 커밋** — `feat: 인허가 판정 로직 permit.mjs`

### Task 4: 실거래가 수집 (trades)

**Files:**
- Create: `collector/trades-lib.mjs`, `collector/trades.mjs`
- Test: `tests/trades.test.mjs`
- Modify: `.github/workflows/collect.yml`(수집 스텝 추가), `package.json`(scripts.trades)

**Interfaces:**
- Consumes: `collector/config.mjs`의 시도·시군구 체계(기존 regions 집계 산출물 `web/data/regions.json`에서 시군구 코드 목록을 얻는 기존 방식 재사용 — mapfiles.mjs 참고)
- Produces:
  - `web/data/trades/<시도축약>.json` = `{updated, months:[...], items:[{sgg, dong, ym, amountManwon, buildingArea, landArea, use, floor, builtYear, unitPrice}]}` (use에 '숙박' 포함 건만)
  - `data/trades-state.json`(gitignore 아님 — repo 누적): `{backfillDoneUntil:'YYYYMM', lastRun}`
  - `trades-lib.mjs` export: `parseTrades(xmlText) → raw[]`, `normalizeTrade(raw) → item|null`(숙박 필터·콤마 금액 파싱·unitPrice=amountManwon/buildingArea, 면적 0이면 null), `lawdCodes(regions) → string[]`, `planMonths(state, now) → {lawdCd?, months:[...]}`
- [ ] **1. 실패 테스트 작성** — `parseTrades` 샘플 XML 고정문자열, `normalizeTrade` 콤마 금액·비숙박 제외·면적 0 가드, `lawdCodes` 세종 1건+전남광주 포함, `planMonths` 증분(최근 2개월)+백필 이어받기
- [ ] **2. FAIL 확인** — `node --test tests/trades.test.mjs`
- [ ] **3. 구현** — XML 파싱은 `<item>…</item>` 정규식 추출(의존성 추가 금지). API: `apis.data.go.kr/1613000/RTMSDataSvcNrgTrade/getRTMSDataSvcNrgTrade?LAWD_CD=&DEAL_YMD=`(404면 probe.mjs 패턴으로 엔드포인트 확인 후 수정). 실행당 호출 상한 500회(백필 분할), 재시도는 collect.mjs 패턴.
- [ ] **4. PASS 확인, 로컬 1회 실행**(.env 키) — `npm run trades` 산출물 눈 확인
- [ ] **5. workflow에 스텝 추가(기존 수집 뒤, continue-on-error: true), 커밋** — `feat: 숙박시설 실거래가 수집`

### Task 5: 공매·학교 수집 (onbid, schools)

**Files:**
- Create: `collector/onbid.mjs`, `collector/onbid-lib.mjs`, `collector/schools.mjs`
- Test: `tests/onbid.test.mjs`
- Modify: `.github/workflows/collect.yml`, `package.json`

**Interfaces:**
- Produces:
  - `web/data/onbid.json` = `{updated, items:[{no, name, addr, sido, sgg, cat, apprAmt, minBid, feeRate, bidBegin, bidEnd, status, url}]}` — cat 필터: 용도명에 숙박|호텔|모텔|여관|콘도|펜션 포함
  - `web/data/schools/<시도축약>.json` = `{updated, items:[{name, kind:'elem'|'mid'|'high'|'kinder', lat, lng}]}`
  - onbid-lib export: `isLodgingItem(raw) → boolean`, `normalizeOnbid(raw) → item`, 온비드 상세 URL 조립 `onbidUrl(cltrNo…)`
- [ ] **1. 실패 테스트 작성(onbid-lib)** — 숙박 필터 포함/제외, 금액 숫자화, URL 조립
- [ ] **2. FAIL → 구현 → PASS** — 온비드: `apis.data.go.kr/B190001/...`(차세대 온비드 부동산 물건목록, JSON) 전국 페이지네이션, 숙박 필터 후 저장. 학교: 전국 초중등 위치 표준데이터+유치원 표준데이터(둘 다 같은 키; probe로 엔드포인트 확정), 시도 분할 저장. 학교 수집은 산출물 없을 때/월 1회만 실행하는 가드.
- [ ] **3. 로컬 실행으로 산출물 확인, workflow 스텝 추가, 커밋** — `feat: 공매 피드·학교 좌표 수집`

### Task 6: 클라이언트 조회 파이프라인 listing-lib

**Files:**
- Create: `web/js/listing-lib.mjs`(순수 로직), `web/js/proxy.mjs`(`export const WORKER_URL`)
- Test: `tests/listing-lib.test.mjs`

**Interfaces:**
- Consumes: Task 1 Worker 응답 형태, Task 3 `judgePermits`
- Produces(모두 fetchImpl 주입으로 테스트):
  - `geocode(addr, key, fetchImpl) → {lat, lng, pnu, sigunguCd, bjdongCd, bun, ji, road, jibun}|null` — 브이월드 지오코더 `req/address?service=address&request=getcoord&type=PARCEL`(실패 시 ROAD 재시도). 법정동코드: 응답 `refined.structure.level4LC`(10자리)→앞5/뒤5, 번지: 지번 'X-Y' 4자리 0패딩, pnu=level4LC+필지구분1+bun+ji
  - `fetchBldg(geo, fetchImpl) → {records, needPick:boolean}` / `pickBldgRecord(records, idx)` / `toPermitBldg(record) → permit.mjs의 bldg 형태`
  - `nearestSchoolM(lat, lng, schools) → number|null`(하버사인, 기존 saturation-lib 거리 계산 있으면 재사용)
  - `tradesNear(items, sgg, n=10) → {list, medianUnitPrice}` / `onbidNear(items, sgg)`
  - `isEupMyeon(jibunAddr) → boolean`(/[가-힣]+(읍|면)\s/)
  - `zonesFrom(landuses) → string[]` — /landuse 결과에서 국계법 용도지역만 추출; 빈 배열이면 호출측(listing.mjs)이 기존 `vworld.mjs zoneAt(lng,lat,…)`으로 폴백(설계의 교차 검증 겸용)
- [ ] **1. 실패 테스트 작성** — geocode 정상/0건(null→폴백 신호), level4LC 분해, bun/ji 패딩, 다동 needPick, toPermitBldg 매핑(주용도·연면적·위반 Y/N), tradesNear 중앙값, isEupMyeon
- [ ] **2. FAIL → 구현 → PASS** — `node --test tests/listing-lib.test.mjs`
- [ ] **3. 커밋** — `feat: 매물 조회 파이프라인 listing-lib`

### Task 7: 매물 분석 탭 UI

**Files:**
- Create: `web/js/listing.mjs`(DOM·오케스트레이션), `web/css` 기존 app.css에 섹션 추가
- Modify: `web/index.html`(nav 탭 4번째 `data-view="listing"`+`<section id="view-listing">`), `web/js/app.js`(views에 listing, lazy import initListing), `web/sw.js`(SHELL에 js/permit.mjs·js/listing.mjs·js/listing-lib.mjs·js/proxy.mjs 추가, VERSION v22)
- Test: 로직은 Task 3·6에서 커버. listing.mjs는 DOM 글루만(기존 placelist.mjs 수준) — 추가 단위테스트 없음(내 결정, 기존 관례).

**UI 구성(설계 확정 사항):**
- 주소 검색창+검색 버튼 → ① 판정 카드(업종 5행: 신호등 배지(기존 .pill 스타일)+reasons 접기, 최상단 면책 고지, 체크리스트 아코디언: 소방·정화조(대장 오수정화시설 있으면 표시)·주차·실거주·주민동의) ② 건물 정보 요약(다동이면 선택 셀렉트) ③ 같은 시군구 숙박 실거래 최근 10건 표+㎡당가 중앙값(fmtWon) ④ 인근 공매 물건 카드(온비드 링크)
- 하위 섹션 "공매 물건 전체": 시도/시군구 필터 목록
- Worker 실패·대장 0건 시: 수동 입력 폼(주용도 select, 연면적·층수 입력) 표시 → judgePermits 재실행
- [ ] **1. index.html·app.js·listing.mjs 구현** — 탭 전환은 기존 show() 패턴, listing은 lazy import
- [ ] **2. 수동 확인** — `npx serve web`(또는 기존 로컬 서빙 방식)으로 열어 주소 1건 흐름 확인(Worker 미배포 상태 → 수동 폴백 폼 동작 확인이 이 단계의 합격선)
- [ ] **3. `npm test` 전체 PASS 확인, 커밋** — `feat: 매물 분석 탭 UI (SW v22)`

### Task 8: Worker 배포·통합 검증·배포

**Files:**
- Modify: `web/js/proxy.mjs`(실 Worker URL), `.env.example`(있으면 설명 추가)

- [ ] **1. Worker 배포** — 사용자에게 `npx wrangler login` 브라우저 승인 요청(또는 API 토큰). `npx wrangler secret put DATA_GO_KR_KEY`(값은 사용자 .env에서 — 채팅에 출력 금지), `npx wrangler deploy`. 배포 URL을 proxy.mjs에 기록.
- [ ] **2. 실주소 스모크 테스트** — localhost에서 실제 모텔 주소 1건: 지오코딩→대장→용도지역→판정 카드까지. 아파트 주소 1건으로 전유부·urbanstay 경로 확인.
- [ ] **3. `npm test` 전체 PASS, 커밋·푸시** — 배포 후 github.io에서 동일 스모크, 신호등·실거래·공매 섹션 확인. 메모리 갱신.
