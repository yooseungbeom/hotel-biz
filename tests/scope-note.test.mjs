import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scopeNote, selectedLevel } from '../web/js/format.mjs';

test('selectedLevel: 선택 상태 → 단계', () => {
  assert.equal(selectedLevel({ sido: '전국', sgg: '전체', dong: '전체' }), 'nat');
  assert.equal(selectedLevel({ sido: '서울', sgg: '전체', dong: '전체' }), 'sido');
  assert.equal(selectedLevel({ sido: '서울', sgg: '마포구', dong: '전체' }), 'sgg');
  assert.equal(selectedLevel({ sido: '서울', sgg: '마포구', dong: '서교동' }), 'dong');
});

test('scopeNote: 자료 단위가 선택보다 넓을 때만 "바꿔도 그대로" 안내', () => {
  assert.equal(scopeNote('sgg', 'sgg', '마포구'), null);
  assert.equal(scopeNote('sido', 'sido', '서울'), null);
  assert.equal(scopeNote('dong', 'sgg', '서울 마포구'), '⚠️ 서울 마포구 단위 값이에요 — 동·읍·면을 바꿔도 이 수치는 그대로예요.');
  assert.equal(scopeNote('sgg', 'sido', '부산'), '⚠️ 부산 단위 값이에요 — 시·군·구를 바꿔도 이 수치는 그대로예요.');
  assert.equal(scopeNote('dong', 'sido', '부산'), '⚠️ 부산 단위 값이에요 — 시·군·구·동·읍·면을 바꿔도 이 수치는 그대로예요.');
  assert.equal(scopeNote('sido', 'nat', '전국'), '⚠️ 전국 단위 값이에요 — 지역을 바꿔도 이 수치는 그대로예요.');
  assert.equal(scopeNote('nat', 'nat', '전국'), '⚠️ 전국 단위 값이에요 — 지역을 바꿔도 이 수치는 그대로예요.'); // 전국 고정 자료는 항상 안내
});
