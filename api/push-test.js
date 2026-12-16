import { admin, vapid, sendTo } from './_push.js';
import { alertsFor, message } from './_shelf.js';
// 로그인한 사람의 기기로 지금 바로 알림을 보내 봅니다.
export default async function handler(req,res){
  try{
    const token=(req.headers.authorization||'').replace(/^Bearer /,'');
    const db=admin();const {data:u,error}=await db.auth.getUser(token);
    if(error||!u?.user)return res.status(401).json({error:'로그인이 필요해요'});
    await vapid(db);
    const {data:subs}=await db.from('push_subs').select('endpoint,sub,household_id').eq('user_id',u.user.id);
    if(!subs?.length)return res.status(404).json({error:'이 기기에서 알림이 아직 켜지지 않았어요'});
    const {data:items}=await db.from('items').select('name,kind,place,buy,exp').eq('household_id',subs[0].household_id);
    const al=alertsFor(items||[]);
    const m=al.length?message(al):{title:'🧊 알림이 잘 켜졌어요',body:'지금은 확인할 재료가 없어요. 매일 오후 5시쯤 알려 드릴게요.'};
    const r=await sendTo(db,subs,{...m,url:'/'});
    res.status(200).json(r);
  }catch(e){res.status(e.code==='NOKEY'?501:500).json({error:e.message})}
}
