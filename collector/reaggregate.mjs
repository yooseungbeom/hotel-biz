// API 재호출 없이 web/data/listings.json에서 지역 집계만 다시 생성
// 사용: node collector/reaggregate.mjs
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { aggregate, writeAggregates } from './aggregate.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'web', 'data');

const listings = JSON.parse(readFileSync(join(OUT, 'listings.json'), 'utf8'));
const { fields, rows, generated } = listings;
const records = rows.map((r) => Object.fromEntries(fields.map((f, i) => [f, r[i]])));

const aggs = aggregate(records);
writeAggregates(OUT, generated, aggs);
console.log(
  `재집계 완료: ${records.length} records → 시군구 ${Object.keys(aggs.sgg).length}곳, 동 파일 ${Object.keys(aggs.dongBySgg).length}개`,
);
