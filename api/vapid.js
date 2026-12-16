import { admin, vapid } from './_push.js';
// 앱이 알림을 구독할 때 쓰는 공개 키를 돌려줍니다.
export default async function handler(req,res){
  try{const key=await vapid(admin());res.setHeader('Cache-Control','no-store');res.status(200).json({key})}
  catch(e){res.status(e.code==='NOKEY'?501:500).json({error:e.message})}
}
