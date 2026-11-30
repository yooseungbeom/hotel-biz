// 온비드 공매물건 — 숙박시설 필터·정규화 (순수 로직)

const LODGING_RE = /숙박|호텔|모텔|여관|여인숙|콘도|펜션|리조트/;

export function isLodgingItem(raw) {
  if (String(raw.cltrUsgSclsCtgrNm || '').includes('숙박시설')) return true;
  return LODGING_RE.test(String(raw.onbidCltrNm || ''));
}

const num = (v) => {
  const n = Number(String(v ?? '').replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : null;
};

const dt = (s) => {
  const m = String(s || '').match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}` : null;
};

export function normalizeOnbid(raw) {
  return {
    no: raw.cltrMngNo || null,
    onbidNo: raw.onbidCltrno ?? null,
    pbancNo: raw.onbidPbancNo ?? null,
    name: raw.onbidCltrNm || '',
    sido: raw.lctnSdnm || '',
    sgg: raw.lctnSggnm || '',
    emd: raw.lctnEmdNm || '',
    cat: raw.cltrUsgSclsCtgrNm || '',
    prpt: raw.prptDivNm || '',
    apprAmt: num(raw.apslEvlAmt),
    minBid: num(raw.lowstBidPrcIndctCont),
    feeRate: raw.feeRate ?? null,
    failedCnt: num(raw.usbdNft),
    bidBegin: dt(raw.cltrBidBgngDt),
    bidEnd: dt(raw.cltrBidEndDt),
    landArea: num(raw.landSqms),
    bldArea: num(raw.bldSqms),
    status: raw.pbctStatNm || '',
  };
}
