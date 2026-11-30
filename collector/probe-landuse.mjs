// 일회성 probe: 브이월드 국토정보 API(getLandUseAttr)가 현재 키로 동작하는지 확인
// 사용: node collector/probe-landuse.mjs [pnu]
import { VWORLD_KEYS } from '../web/js/vworld.mjs';

const KEY = VWORLD_KEYS['yooseungbeom.github.io'];
const pnu = process.argv[2] || '1114010300100310000'; // 서울 중구 태평로1가 31 (시청)

for (const base of [
  `https://api.vworld.kr/ned/data/getLandUseAttr?key=${KEY}&pnu=${pnu}&format=json&numOfRows=100&domain=yooseungbeom.github.io`,
  `https://api.vworld.kr/ned/data/getLandUseAttr?key=${KEY}&pnu=${pnu}&format=json&numOfRows=100`,
]) {
  try {
    const res = await fetch(base);
    const text = await res.text();
    console.log('===', base.replace(KEY, '<key>'));
    console.log('status', res.status);
    console.log(text.slice(0, 1500));
  } catch (e) {
    console.log('ERR', e.message);
  }
}
