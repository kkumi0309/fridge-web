import { admin, vapid, sendTo } from './_push.js';
import { alertsFor, message } from './_shelf.js';
// 매일 오후 5시쯤(한국 시간) Vercel이 호출합니다. 냉장고마다 확인할 게 있을 때만 알림을 보냅니다.
export default async function handler(req,res){
  if(process.env.CRON_SECRET&&req.headers.authorization!==`Bearer ${process.env.CRON_SECRET}`)return res.status(401).end();
  try{
    const db=admin();await vapid(db);
    const {data:subs,error}=await db.from('push_subs').select('endpoint,sub,household_id');
    if(error)throw error;
    const byH={};for(const s of subs||[])(byH[s.household_id]??=[]).push(s);
    let sent=0;
    for(const [h,list] of Object.entries(byH)){
      const {data:items}=await db.from('items').select('name,kind,place,buy,exp').eq('household_id',h);
      const al=alertsFor(items||[]);if(!al.length)continue;
      const r=await sendTo(db,list,{...message(al),url:'/'});sent+=r.ok;
    }
    res.status(200).json({households:Object.keys(byH).length,sent});
  }catch(e){res.status(500).json({error:e.message})}
}
