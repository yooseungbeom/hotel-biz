// 지방행정 인허가 API 6종 설정
// 베이스 URL과 슬러그는 2026-11-28 data.go.kr 상세 페이지에서 확인.
// 응답 필드명(fieldMap)은 probe 실행 후 실제 응답을 보고 확정한다.

export const API_BASE = 'https://apis.data.go.kr/1741000';
export const MAX_ROWS_PER_PAGE = 100; // numOfRows max (문서 명시)
// 오퍼레이션 경로: <slug>/info = 데이터 조회, <slug>/history = 이력조회 (2026-11-28 호출로 확인)
export const OP_INFO = 'info';
export const OP_HISTORY = 'history';

export const SERVICES = [
  { id: 'lodging',  slug: 'lodgings',                 name: '숙박업',             dataGoKrId: '15155124' },
  { id: 'tourist',  slug: 'tourist_accommodations',   name: '관광숙박업',         dataGoKrId: '15155090' },
  { id: 'rural',    slug: 'rural_homestays',          name: '농어촌민박업',       dataGoKrId: '15155113' },
  { id: 'hanok',    slug: 'hanok_experience',         name: '한옥체험업',         dataGoKrId: '15154808' },
  { id: 'pension',  slug: 'tourist_pensions',         name: '관광펜션업',         dataGoKrId: '15155103' },
  { id: 'foreign',  slug: 'foreigner_city_homestays', name: '외국인관광 도시민박업', dataGoKrId: '15155139' },
];

// 앱 분류 규칙 (세부 업종 값은 probe/첫 수집에서 실제 값 목록을 보고 확정)
// 기본값 결정: 숙박업(생활)은 별도 분류 'living'으로 표시, 휴양콘도미니엄업은 제외.
export const CATEGORY_RULES = {
  hostel: { services: ['tourist'], uptae: ['호스텔업'] },
  hotel:  { services: ['tourist', 'lodging'], uptae: ['관광호텔업', '소형호텔업', '수상관광호텔업', '가족호텔업', '전통호텔업', '일반호텔'] },
  motel:  { services: ['lodging'], uptae: ['여관업', '여인숙업'] },
  stay:   { services: ['rural', 'hanok', 'pension', 'foreign'], uptae: null }, // 업종 자체로 구분
  living: { services: ['lodging'], uptae: ['숙박업(생활)', '생활숙박업'] },      // 별도 토글
};
export const EXCLUDE_UPTAE = ['휴양콘도미니엄업'];

// .env 간이 로더 (의존성 없이)
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

export function loadServiceKey() {
  if (process.env.DATA_GO_KR_SERVICE_KEY) return process.env.DATA_GO_KR_SERVICE_KEY.trim();
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const envPath = join(root, '.env');
  if (existsSync(envPath)) {
    for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*DATA_GO_KR_SERVICE_KEY\s*=\s*(.+)\s*$/);
      if (m) return m[1].trim();
    }
  }
  return null;
}
