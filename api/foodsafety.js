// 식약처(식품안전나라) 조리식품 레시피 DB(COOKRCP01)를 받아 앱에서 쓰기 좋은 모양으로 정리해 돌려줍니다.
// 필요한 환경 변수(Vercel → Settings → Environment Variables):
//   FOODSAFETY_KEY : 식품안전나라 Open API 인증키 (무료 발급)
// 결과는 Vercel CDN에 7일 동안 캐시되어, 식약처 서버는 거의 호출되지 않습니다.

const clean = s => String(s || '').replace(/\s+/g, ' ').trim();
const step = s => clean(s).replace(/^\d+\.\s*/, '').replace(/[a-z]$/, '').trim();

function map(r) {
  const steps = [];
  for (let k = 1; k <= 20; k++) {
    const v = step(r['MANUAL' + String(k).padStart(2, '0')]);
    if (v) steps.push(v);
  }
  // 재료 문자열: 첫 줄이 요리 이름인 경우가 많아 제거
  let parts = String(r.RCP_PARTS_DTLS || '').split('\n').map(clean).filter(Boolean);
  if (parts.length > 1 && parts[0].replace(/\s/g, '') === clean(r.RCP_NM).replace(/\s/g, '')) parts = parts.slice(1);
  return {
    n: clean(r.RCP_NM),
    c: clean(r.RCP_PAT2),     // 반찬, 국&찌개, 후식, 일품, 밥, 기타
    w: clean(r.RCP_WAY2),     // 끓이기, 볶기, 굽기 …
    p: parts.join(', '),      // 재료 원문
    s: steps,
  };
}

export default async function handler(req, res) {
  const key = process.env.FOODSAFETY_KEY;
  if (!key) return res.status(501).json({ error: 'not configured' });
  try {
    const base = `http://openapi.foodsafetykorea.go.kr/api/${encodeURIComponent(key)}/COOKRCP01/json`;
    const first = await (await fetch(`${base}/1/1000`)).json();
    const head = first.COOKRCP01;
    if (!head || !Array.isArray(head.row)) return res.status(502).json({ error: 'bad response', detail: head && head.RESULT });
    let rows = head.row;
    const total = +head.total_count || rows.length;
    for (let start = 1001; start <= total; start += 1000) {
      const more = await (await fetch(`${base}/${start}/${Math.min(start + 999, total)}`)).json();
      if (more.COOKRCP01 && Array.isArray(more.COOKRCP01.row)) rows = rows.concat(more.COOKRCP01.row);
    }
    const recipes = rows.map(map).filter(r => r.n && r.p);
    res.setHeader('Cache-Control', 'public, s-maxage=604800, stale-while-revalidate=86400');
    return res.status(200).json({ count: recipes.length, recipes });
  } catch (e) {
    return res.status(502).json({ error: 'fetch failed' });
  }
}
