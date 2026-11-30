// 일회성: 방문자 API에서 시군구 코드(LAWD 5자리) 매핑을 뽑아 collector/lawd-codes.json 생성
import { writeFileSync } from 'node:fs';
import { loadServiceKey } from './config.mjs';
import { SIDO_BY_PREFIX } from './visitors-lib.mjs';

const KEY = loadServiceKey();
if (!KEY) { console.error('.env DATA_GO_KR_SERVICE_KEY 필요'); process.exit(1); }

const d = new Date(Date.now() - 40 * 86400000); // 공표 지연 고려 40일 전 하루
const ymd = d.toISOString().slice(0, 10).replace(/-/g, '');
const url =
  `https://apis.data.go.kr/B551011/DataLabService/locgoRegnVisitrDDList?serviceKey=${encodeURIComponent(KEY)}` +
  `&numOfRows=9000&pageNo=1&MobileOS=ETC&MobileApp=hotelbiz&startYmd=${ymd}&endYmd=${ymd}&_type=json`;

const res = await fetch(url, { signal: AbortSignal.timeout(90000) });
const j = await res.json();
let items = j?.response?.body?.items?.item ?? [];
if (!Array.isArray(items)) items = [items];
const seen = new Map();
for (const it of items) {
  const code = String(it.signguCode || '');
  if (code.length !== 5 || seen.has(code)) continue;
  const sido = SIDO_BY_PREFIX[code.slice(0, 2)];
  if (!sido) continue;
  seen.set(code, { code, name: String(it.signguNm || '').trim(), sido });
}
const rows = [...seen.values()].sort((a, b) => a.code.localeCompare(b.code));
writeFileSync(new URL('./lawd-codes.json', import.meta.url), JSON.stringify(rows, null, 1));
console.log('lawd-codes.json:', rows.length, '곳');
