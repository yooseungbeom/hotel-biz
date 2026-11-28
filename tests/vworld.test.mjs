import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zoneTileUrl, vworldKey, ZONE_LAYERS } from '../web/js/vworld.mjs';

test('zoneTileUrl: 필수 WMS 파라미터와 bbox 토큰 포함', () => {
  const u = zoneTileUrl('TESTKEY', 'example.test');
  assert.ok(u.includes('REQUEST=GetMap'));
  assert.ok(u.includes(`LAYERS=${ZONE_LAYERS}`));
  assert.ok(u.includes(`STYLES=${ZONE_LAYERS}`));
  assert.ok(u.includes('BBOX={bbox-epsg-3857}'));
  assert.ok(u.includes('TRANSPARENT=true'));
  assert.ok(u.includes('KEY=TESTKEY'));
  assert.ok(u.includes('DOMAIN=example.test'));
});

test('vworldKey: 미등록 호스트는 null', () => {
  assert.equal(vworldKey('unknown.example'), null);
});
