// 첫 호출 probe: 6개 API를 각각 3건씩 호출해
//  - HTTP 상태, 전체 건수(totalCount 류)
//  - 응답 구조(상위 키)
//  - 첫 레코드의 실제 필드명 목록과 샘플 값
// 을 출력하고, 원본 응답을 data/probe/<id>.json 에 저장한다.
// 인증키는 절대 출력하지 않는다.

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { API_BASE, OP_INFO, SERVICES, loadServiceKey } from './config.mjs';

const KEY = loadServiceKey();
if (!KEY) {
  console.error('인증키가 없습니다. .env.example을 .env로 복사하고 DATA_GO_KR_SERVICE_KEY를 채워주세요.');
  process.exit(1);
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'data', 'probe');
mkdirSync(outDir, { recursive: true });

function shape(obj, depth = 0) {
  if (depth > 2 || obj === null || typeof obj !== 'object') return typeof obj;
  if (Array.isArray(obj)) return [`array(${obj.length})`, obj.length ? shape(obj[0], depth + 1) : null];
  const out = {};
  for (const k of Object.keys(obj)) out[k] = shape(obj[k], depth + 1);
  return out;
}

function findFirstRecord(obj) {
  // 배열 속 객체 중 필드가 가장 많은 것을 레코드로 간주 (응답 포맷을 모르는 상태라 일반 탐색)
  let best = null;
  (function walk(o) {
    if (o === null || typeof o !== 'object') return;
    if (Array.isArray(o)) { for (const v of o) walk(v); return; }
    const keys = Object.keys(o);
    const scalarKeys = keys.filter((k) => typeof o[k] !== 'object' || o[k] === null);
    if (scalarKeys.length >= 5 && (!best || scalarKeys.length > Object.keys(best).length)) best = o;
    for (const k of keys) walk(o[k]);
  })(obj);
  return best;
}

for (const svc of SERVICES) {
  const url = `${API_BASE}/${svc.slug}/${OP_INFO}?serviceKey=${encodeURIComponent(KEY)}&pageNo=1&numOfRows=3&returnType=json`;
  process.stdout.write(`\n=== ${svc.name} (${svc.slug}) ===\n`);
  try {
    const res = await fetch(url);
    const text = await res.text();
    process.stdout.write(`HTTP ${res.status}, ${text.length} bytes\n`);
    let json;
    try { json = JSON.parse(text); } catch {
      process.stdout.write(`JSON 아님(앞 400자):\n${text.slice(0, 400)}\n`);
      writeFileSync(join(outDir, `${svc.id}.raw.txt`), text);
      continue;
    }
    writeFileSync(join(outDir, `${svc.id}.json`), JSON.stringify(json, null, 2));
    process.stdout.write(`구조: ${JSON.stringify(shape(json))}\n`);
    const rec = findFirstRecord(json);
    if (rec) {
      process.stdout.write(`첫 레코드 필드 ${Object.keys(rec).length}개:\n`);
      for (const [k, v] of Object.entries(rec)) {
        const s = String(v ?? '');
        process.stdout.write(`  ${k} = ${s.length > 60 ? s.slice(0, 60) + '…' : s}\n`);
      }
    } else {
      process.stdout.write('레코드형 객체를 찾지 못함 — 저장된 원본 확인 필요\n');
    }
  } catch (e) {
    process.stdout.write(`호출 실패: ${e.message}\n`);
  }
}
process.stdout.write(`\n원본 저장 위치: data/probe/\n`);
