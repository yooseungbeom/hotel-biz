import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseKinder } from '../collector/kinder-lib.mjs';

test('parseKinder: 유치원알리미 기본현황 → {name, kind:kinder, lat, lng}, 좌표 없거나 국외 좌표 제외', () => {
  const items = parseKinder({ status: 'SUCCESS', kinderInfo: [
    { kindername: '호수유치원', lttdcdnt: '35.9295412712099', lngtcdnt: '128.642886058257' },
    { kindername: '좌표없음유치원', lttdcdnt: '', lngtcdnt: '' },
    { kindername: '0좌표유치원', lttdcdnt: '0', lngtcdnt: '0' },
  ] });
  assert.deepEqual(items, [{ name: '호수유치원', kind: 'kinder', lat: 35.929541, lng: 128.642886 }]);
});

test('parseKinder: 실패 응답은 null(수집 실패로 처리)', () => {
  assert.equal(parseKinder({ status: 'DENIED', message: '유효하지 않은 키' }), null);
  assert.equal(parseKinder(null), null);
});
