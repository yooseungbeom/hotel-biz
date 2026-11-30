import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zoneTileUrl, vworldKey, ZONE_LAYERS, ZONE_OPTIONS, zoneLayersFor } from '../web/js/vworld.mjs';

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

test('ZONE_OPTIONS: 전체 + 4개 용도지역 선택지', () => {
  assert.deepEqual(ZONE_OPTIONS.map((o) => o.id), ['all', 'urban', 'mgmt', 'agri', 'nature']);
  assert.equal(ZONE_OPTIONS.find((o) => o.id === 'urban').layers, 'lt_c_uq111');
  assert.equal(ZONE_OPTIONS.find((o) => o.id === 'all').layers, ZONE_LAYERS);
});

test('zoneTileUrl: 선택한 레이어만 요청', () => {
  const u = zoneTileUrl('K', 'd.test', 'lt_c_uq113');
  assert.ok(u.includes('LAYERS=lt_c_uq113&STYLES=lt_c_uq113'));
});

test('zoneLayersFor: 모르는 선택값은 전체', () => {
  assert.equal(zoneLayersFor('x'), ZONE_LAYERS);
  assert.equal(zoneLayersFor('nature'), 'lt_c_uq114');
});

test('vworldKey: 미등록 호스트는 null', () => {
  assert.equal(vworldKey('unknown.example'), null);
});
