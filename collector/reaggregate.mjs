// API 재호출 없이 data/listings.json에서 지역 집계·지도 파일만 다시 생성
// 사용: node collector/reaggregate.mjs
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { aggregate, writeAggregates } from './aggregate.mjs';
import { assignParentDistricts } from './normalize.mjs';
import { writeMapFiles } from './mapfiles.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'web', 'data');

const listings = JSON.parse(readFileSync(join(ROOT, 'data', 'listings.json'), 'utf8'));
const { fields, rows, generated } = listings;
const records = rows.map((r) => Object.fromEntries(fields.map((f, i) => [f, r[i]])));
// 예전 수집본 호환: 외국인관광 도시민박업이 'stay'로 저장돼 있으면 현재 분류('urban')로 옮김
for (const r of records) if (r.svc === 'foreign') r.cat = 'urban';
assignParentDistricts(records);

const aggs = aggregate(records);
writeAggregates(OUT, generated, aggs);
const mapOut = writeMapFiles(OUT, generated, records);
console.log(
  `재집계 완료: ${records.length} records → 시군구 ${Object.keys(aggs.sgg).length}곳, 동 파일 ${Object.keys(aggs.dongBySgg).length}개, 지도 파일 ${mapOut.files}개`,
);
