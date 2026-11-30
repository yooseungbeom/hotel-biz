# hotelbiz-proxy (Cloudflare Worker)

data.go.kr 인증키를 숨긴 채 브라우저에서 건축물대장·토지이용계획을 조회하기 위한 프록시.

## 엔드포인트
- `GET /bldg?sigunguCd=&bjdongCd=&bun=&ji=` — 건축HUB 표제부(getBrTitleInfo) 요약
- `GET /expos?sigunguCd=&bjdongCd=&bun=&ji=` — 전유부(getBrExposInfo), 전유 레코드만
- `GET /landuse?pnu=` — 토지이용계획(지역·지구 목록)

CORS: `https://yooseungbeom.github.io`, `http://localhost:*`, `http://127.0.0.1:*`만 허용.

## 배포 (Cloudflare 계정 d19f9113185d655e7077a60c9ef6e25d)
```bash
cd proxy
npx wrangler login                      # 브라우저 승인 1회
npx wrangler secret put DATA_GO_KR_KEY  # .env의 데이터포털 키 입력 (절대 커밋 금지)
npx wrangler deploy
```
배포 URL을 `web/js/proxy.mjs`의 `WORKER_URL`에 기록한다.

## 테스트
`node --test tests/worker.test.mjs` (네트워크 없이 fetchImpl 주입)
