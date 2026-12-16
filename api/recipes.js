// Vercel 서버 함수: 로그인한 사용자만 요리 추천을 받을 수 있습니다.
// 필요한 환경 변수(Vercel → Settings → Environment Variables):
//   ANTHROPIC_API_KEY  : Claude API 키 (없으면 앱이 기본 레시피로 대신 추천)
//   SUPABASE_URL       : config.js와 같은 값
//   SUPABASE_ANON_KEY  : config.js와 같은 값
//   ANTHROPIC_MODEL    : (선택) 기본값 claude-haiku-5-5

const hits = new Map(); // 아주 단순한 사용자별 호출 제한(서버 인스턴스 단위)

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const { ANTHROPIC_API_KEY, SUPABASE_URL, SUPABASE_ANON_KEY } = process.env;
  if (!ANTHROPIC_API_KEY || !SUPABASE_URL || !SUPABASE_ANON_KEY) return res.status(501).json({ error: 'not configured' });

  // 1) 로그인 확인
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return res.status(401).json({ error: 'login required' });
  const u = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { Authorization: `Bearer ${token}`, apikey: SUPABASE_ANON_KEY } });
  if (!u.ok) return res.status(401).json({ error: 'login required' });
  const user = await u.json();

  // 2) 1분에 5번까지
  const now = Date.now(), list = (hits.get(user.id) || []).filter(t => now - t < 60000);
  if (list.length >= 5) return res.status(429).json({ error: 'too many' });
  list.push(now); hits.set(user.id, list);

  // 3) 입력 정리
  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const clean = v => String(v ?? '').replace(/[\r\n]/g, ' ').slice(0, 40);
  const items = (Array.isArray(body.items) ? body.items : []).slice(0, 150);
  if (!items.length) return res.status(400).json({ error: 'no items' });
  const inv = items.map(i => {
    const d = Number.isFinite(i.daysLeft) ? i.daysLeft : null;
    const left = d === null ? '' : d < 0 ? `, 유통기한 ${-d}일 지남` : `, 유통기한 ${d}일 남음`;
    return `- [${clean(i.kind)}] ${clean(i.name)}: ${clean(i.qty)}${clean(i.unit)} (${clean(i.place)}${left})`;
  }).join('\n');

  const prompt = `당신은 가정식 요리 도우미입니다. 아래 냉장고 목록으로 만들 수 있는 요리 4~5가지를 추천하세요.
규칙:
- 유통기한이 가까운 것을 우선 사용. 기한이 지난 것은 쓰지 말 것.
- 소금·간장·설탕·식용유·다진마늘 같은 기본 양념은 있다고 가정.
- 목록에 없는 재료는 꼭 필요한 것만 missing에 적기.
- [완성 요리]는 이미 만들어 둔 음식이니 기한이 가까우면 그대로 데워 먹는 한 끼나 곁들일 반찬으로 먼저 제안하고, 리메이크(예: 카레→카레우동)도 가능.
- [레토르트·간편식]은 그대로 먹거나 다른 재료와 섞어 업그레이드하는 요리로 활용 가능.
요리 종류: ${clean(body.type) || '상관없음'} / 조리시간: ${clean(body.time) || '상관없음'}
냉장고 목록:
${inv}
JSON 배열만 출력(설명 문장 없이): [{"name":"요리명","time":"20분","why":"한 줄 이유","uses":["목록의 이름 그대로"],"missing":["추가로 필요한 재료"],"steps":["단계1","단계2"]}]`;

  // 4) Claude 호출
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: process.env.ANTHROPIC_MODEL || 'claude-haiku-5-5', max_tokens: 2500, messages: [{ role: 'user', content: prompt }] }),
  });
  if (!r.ok) return res.status(502).json({ error: 'claude error', status: r.status });
  const data = await r.json();
  const text = (data.content || []).filter(c => c.type === 'text').map(c => c.text).join('');
  const m = text.match(/\[[\s\S]*\]/);
  let recipes = [];
  try { recipes = JSON.parse(m ? m[0] : text); } catch { return res.status(502).json({ error: 'bad output' }); }
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({ recipes: Array.isArray(recipes) ? recipes.slice(0, 6) : [] });
}
