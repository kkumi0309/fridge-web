import webpush from 'web-push';
import { createClient } from '@supabase/supabase-js';

// 서버 전용: Vercel 환경변수 SUPABASE_SERVICE_KEY 가 필요합니다. (Supabase > Project Settings > API keys > service_role)
export function admin(){
  const url=process.env.SUPABASE_URL||'https://hptvgkrxrjjgrlstzxfl.supabase.co';
  const key=process.env.SUPABASE_SERVICE_KEY;
  if(!key)throw Object.assign(new Error('SUPABASE_SERVICE_KEY 환경변수가 없어요'),{code:'NOKEY'});
  return createClient(url,key,{auth:{persistSession:false}});
}
// 알림 서명 키(VAPID)는 처음 한 번 서버가 만들어 Supabase의 비공개 표에 보관합니다.
export async function vapid(db){
  const {data}=await db.from('app_secrets').select('name,value').in('name',['vapid_public','vapid_private']);
  let pub=data?.find(r=>r.name==='vapid_public')?.value,priv=data?.find(r=>r.name==='vapid_private')?.value;
  if(!pub||!priv){
    const k=webpush.generateVAPIDKeys();
    const {error}=await db.from('app_secrets').upsert([{name:'vapid_public',value:k.publicKey},{name:'vapid_private',value:k.privateKey}],{onConflict:'name',ignoreDuplicates:true});
    if(error)throw error;
    return vapid(db);
  }
  webpush.setVapidDetails('mailto:noreply@kkumi-fridge.vercel.app',pub,priv);
  return pub;
}
export async function sendTo(db,subs,payload){
  let ok=0,gone=0;
  for(const s of subs){
    try{await webpush.sendNotification(s.sub,JSON.stringify(payload),{TTL:6*3600,urgency:'normal'});ok++}
    catch(e){if(e.statusCode===404||e.statusCode===410){await db.from('push_subs').delete().eq('endpoint',s.endpoint);gone++}else console.error('push fail',e.statusCode,e.body)}
  }
  return {ok,gone};
}
