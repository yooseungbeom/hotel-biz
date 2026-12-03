# hotel-biz — 숙박업 상권 분석 · 수익 계산 도구

전국 숙박업(호스텔·모텔·호텔·스테이) 인허가 데이터로 지역 상권을 판단하고,
조건을 입력해 예상 수익률과 손익분기점을 계산하는 개인용 도구.

- 데이터: 행정안전부 지방행정 인허가 API 6종 (매일 갱신, 2일 전 기준) + 한국관광공사 방문자 API(예정)
- 구조: 서버 없는 설치형 웹앱(PWA) + GitHub Actions 일일 수집 + GitHub Pages 배포

## 시작하기

1. [data.go.kr](https://www.data.go.kr) 로그인 → 마이페이지 → **개인 API인증키**에서 Decoding 키 복사
2. `.env.example`을 `.env`로 복사하고 키 붙여넣기
3. 첫 호출로 응답 필드 확인:

```
npm run probe
```

결과가 `data/probe/`에 저장된다. (응답 필드는 2026-11-28 확정 완료 — `collector/normalize.mjs` 참고)

4. 전국 데이터 수집 (약 1,250호출, 30분~1시간):

```
npm run collect
```

5. 로컬에서 앱 실행:

```
node scripts/serve.mjs 4173   # → http://localhost:4173
```

## 구성

- `collector/` — 인허가 API 수집·변환 (EPSG:5174 → WGS84, 업종 분류, 지역 집계, 중복 제거)
  - 오퍼레이션: `<slug>/info` 조회, `<slug>/history` 이력조회
  - 출력: `web/data/listings.json`(컴팩트 배열) · `regions.json`(시도/시군구 집계) · `meta.json`
- `web/` — 설치형 웹앱(PWA): ① 지역 분석(상권 신호) ② 지도(MapLibre+OSM) ③ 수익 계산기(손익분기·민감도)
- `tests/` — 분류·좌표·지역 파싱·수익 모델 테스트 (`npm test`)
- `.github/workflows/collect.yml` — 매일 03:17 KST 수집 → GitHub Pages 배포 (저장소 공개 전제)

## 배포 (GitHub Pages)

1. GitHub에 **공개** 저장소 생성 후 push
2. 저장소 Settings → Secrets and variables → Actions → `DATA_GO_KR_SERVICE_KEY` 등록
3. Settings → Pages → Source를 **GitHub Actions**로 설정
4. Actions 탭에서 "매일 수집 · 배포" 수동 실행(workflow_dispatch) 1회 → 이후 매일 자동

공개 주소에는 공공데이터만 올라간다. 요금 조사·시나리오는 기기(localStorage)에만 저장되고 파일 내보내기로 공유한다.

## 자료 갱신과 자동 감시

매일 03:17(KST) Actions가 아래를 돌린 뒤 배포한다. 화면 맨 아래 **자료 현황**에 자료별 기준 시점·마지막으로 받은 날·상태가 나온다(상태는 화면을 볼 때의 날짜로 계산 — 수집이 멈추면 '확인 필요'로 뜬다).

| 무엇 | 스크립트 | 주기 |
|---|---|---|
| 인허가·방문자(시군구 기초 + 시·도 광역 집계)·포화도·외래객·실거래·공매 | `collect` · `visitors` · `saturation` · `inbound` · `trades` · `onbid` | 매일 |
| 시군구 코드표(`collector/lawd-codes.json`) | `visitors`가 최신 달 자료로 다시 뽑아 바뀌면 커밋 | 매일 |
| 학교·유치원 좌표, KOSIS 숙박 통계 | `schools` · `kindergartens` · `kosis-ivs` · `kosis-kor` | 월·주·연(매일 확인) |
| 법령·조례 대조 | `lawwatch` — 조례 21건(`ORDINANCES` 표의 공포번호·시행일)과 법령 인용 조문·별표(`collector/law-watch.json`의 기준 해시)를 국가법령정보센터 현행본·시행 예정본과 견줌 | 매일 |
| 자료 현황·알림 | `sources` → `web/data/sources.json`, `notify` → 개정 감지·자료 지연을 저장소 이슈로 한 번씩 알림 | 매일 |

법령·조례가 개정된 것으로 잡히면 앱은 해당 판정을 '조건부'로 낮추고 화면에 표시한다. **값(이격거리 등)은 자동으로 바꾸지 않는다** — 원문을 대조한 뒤 `web/js/permit.mjs`의 `ORDINANCES`(ver·date·거리, 미리 대조한 시행 예정본은 `next`)와 인용 문구를 고치고 `node collector/lawwatch.mjs --baseline`으로 기준 해시를 다시 기록한다.

손으로 갱신하는 자료: `data/stations.json`(국가철도공단 역 좌표, 연 1회 XLSX) · `data/ivs-party.json`(외래관광객조사 원자료 집계, 연 1회) · `data/ivs-2026q.json`(분기 잠정치 보고서) · 브이월드 인증키(만료일은 `collector/sources-lib.mjs`의 `VWORLD_KEY_EXPIRES`). 갱신할 때가 지나면 자료 현황과 이슈에 뜬다.

## 신청 완료된 API (2026-11-28, 자동승인)

숙박업 `lodgings` · 관광숙박업 `tourist_accommodations` · 농어촌민박업 `rural_homestays` ·
한옥체험업 `hanok_experience` · 관광펜션업 `tourist_pensions` · 외국인관광 도시민박업 `foreigner_city_homestays`

개발계정 일일 트래픽: 상세기능당 10,000건.
