{
const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const today=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
const pd=s=>{const[a,b,c]=s.split('-').map(Number);return new Date(a,b-1,c)};
const dleft=s=>s?Math.round((pd(s)-pd(today()))/864e5):null;
let items={},place='전체',kind='전체',editing=null,undo=null,tTimer;

// ---- 연결: Supabase (로그인 · 공용 DB · 실시간) ----
const cfg=window.FRIDGE_CONFIG||{};
if(!cfg.SUPABASE_URL||cfg.SUPABASE_URL.includes('여기에')){document.body.innerHTML='<p style="padding:24px;font:16px sans-serif">config.js에 Supabase 주소와 키를 넣어 주세요. (README 참고)</p>';throw new Error('config')}
const sb=supabase.createClient(cfg.SUPABASE_URL,cfg.SUPABASE_ANON_KEY,{auth:{persistSession:true,autoRefreshToken:true}});
let session=null,hh=null,chan=null;
const show=v=>{for(const id of ['authView','hhView','appView'])$('#'+id).hidden=id!==v;for(const id of ['stats','hdActs','tabbar','fab'])$('#'+id).hidden=v!=='appView'};
function sync(t,bad){const s=$('#sync');s.textContent=t;s.style.color=bad?'#ffd0d0':''}
const toRow=it=>({id:it.id,household_id:hh.id,kind:it.kind,name:it.name,qty:it.qty,total:it.full,unit:it.unit||null,place:it.place,buy:it.buy||null,exp:it.exp||null,memo:it.memo||null,updated_at:new Date().toISOString(),updated_by:session.user.id});
const fromRow=r=>({id:r.id,kind:r.kind,name:r.name,qty:r.qty==null?null:+r.qty,full:r.total==null?null:+r.total,unit:r.unit||'',place:r.place,buy:r.buy||'',exp:r.exp||'',memo:r.memo||''});
async function put(it){items[it.id]=it;render();const{error}=await sb.from('items').upsert(toRow(it));if(error)sync('저장 실패: 인터넷 연결을 확인해 주세요',1)}
async function del(id){delete items[id];render();const{error}=await sb.from('items').delete().eq('id',id);if(error)sync('삭제 실패',1)}
async function loadItems(){
 sync('불러오는 중…');
 const{data,error}=await sb.from('items').select('*').eq('household_id',hh.id);
 if(error){sync('불러오기 실패: 새로고침해 주세요',1);return}
 items={};for(const r of data)items[r.id]=fromRow(r);render();
 sync(`${hh.name} · 자동 저장 · 가족과 실시간 공유`);
}
function listen(){
 if(chan)sb.removeChannel(chan);
 chan=sb.channel('items-'+hh.id).on('postgres_changes',{event:'*',schema:'public',table:'items',filter:'household_id=eq.'+hh.id},p=>{
  if(p.eventType==='DELETE'){delete items[p.old.id]}else{items[p.new.id]=fromRow(p.new)}render();
 }).subscribe();
}
async function enter(){
 const{data,error}=await sb.from('members').select('household_id, households(id,name,invite_code)').eq('user_id',session.user.id).limit(1);
 if(error){sync('연결 실패: 새로고침해 주세요',1);return}
 if(!data.length||!data[0].households){show('hhView');sync('냉장고를 만들거나 초대 코드로 참여해 주세요');if(joinCode){$('#hhCode').value=joinCode.toUpperCase();clearJoin();$('#hhJoin').click()}return}
 if(joinCode){clearJoin()}
 hh=data[0].households;show('appView');await loadItems();listen();
}
// 회원가입 없이: 처음 열면 이 기기에 익명 계정을 자동으로 만들고, 초대 코드로 냉장고에 연결
let anonTried=false;
async function autoLogin(){
 if(anonTried)return;anonTried=true;sync('연결 중…');
 const{error}=await sb.auth.signInAnonymously();
 if(error){sync('연결 실패: 새로고침해 주세요',1);anonTried=false}
}
sb.auth.onAuthStateChange((ev,s)=>{
 const was=session?.user?.id;session=s;
 if(!s){hh=null;items={};if(chan){sb.removeChannel(chan);chan=null}show('none');setTimeout(autoLogin,0);return}
 if(was!==s.user.id)setTimeout(enter,0);
});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&hh)loadItems()});
const msg=(el,t,bad)=>{const m=$(el);m.textContent=t;m.className=bad?'err':''};
$('#authForm').addEventListener('submit',async e=>{e.preventDefault();msg('#authMsg','로그인 중…');
 const{error}=await sb.auth.signInWithPassword({email:$('#aEmail').value.trim(),password:$('#aPw').value});
 if(error)msg('#authMsg',error.message.includes('Invalid')?'이메일이나 비밀번호가 맞지 않아요.':error.message.includes('confirm')?'가입 확인 메일의 링크를 먼저 눌러 주세요.':error.message,1)});
$('#signupBtn').addEventListener('click',async()=>{const email=$('#aEmail').value.trim(),pw=$('#aPw').value;
 if(!email||pw.length<6){msg('#authMsg','이메일과 6자 이상 비밀번호를 입력해 주세요.',1);return}
 msg('#authMsg','가입 중…');const{data,error}=await sb.auth.signUp({email,password:pw,options:{emailRedirectTo:location.origin}});
 if(error)msg('#authMsg',error.message,1);else if(!data.session)msg('#authMsg','가입 확인 메일을 보냈어요. 메일의 링크를 누른 뒤 로그인해 주세요.')});
$('#hhCreate').addEventListener('click',async()=>{msg('#hhMsg','만드는 중…');const{data,error}=await sb.rpc('create_household',{p_name:$('#hhName').value});
 if(error)msg('#hhMsg',error.message,1);else{msg('#hhMsg','');hh=data;show('appView');await loadItems();listen();showInvite()}});
$('#hhJoin').addEventListener('click',async()=>{msg('#hhMsg','참여 중…');const{data,error}=await sb.rpc('join_household',{p_code:$('#hhCode').value});
 if(error)msg('#hhMsg',error.message.includes('초대')?'초대 코드가 맞지 않아요.':error.message,1);else{msg('#hhMsg','');hh=data;show('appView');await loadItems();listen()}});
const invLink=()=>location.origin+'/?join='+encodeURIComponent(hh.invite_code);
function showInvite(){if(!hh)return;$('#invCode').textContent=hh.invite_code;$('#invLink').textContent=invLink();$('#invCopy').textContent='코드 복사';$('#invLinkCopy').textContent='링크 복사';$('#invShare').hidden=!navigator.share;$('#invDlg').showModal()}
async function copyTxt(t,btn){try{await navigator.clipboard.writeText(t)}catch(e){const x=document.createElement('textarea');x.value=t;document.body.append(x);x.select();document.execCommand('copy');x.remove()}btn.textContent='복사됨 ✓'}
$('#invLinkCopy').addEventListener('click',()=>copyTxt(invLink(),$('#invLinkCopy')));
$('#invShare').addEventListener('click',async()=>{try{await navigator.share({title:'우리집 냉장고',text:`우리집 냉장고 같이 써요! 링크를 누르면 바로 연결돼요.`,url:invLink()})}catch(e){}});
// 초대 링크(?join=코드)로 들어오면 코드 자동 입력 후 바로 참여
const joinCode=new URLSearchParams(location.search).get('join');
function clearJoin(){if(joinCode)history.replaceState(null,'',location.pathname)}
$('#inviteBtn').addEventListener('click',()=>{if(hh)showInvite();else show('hhView')});
$('#invCopy').addEventListener('click',()=>copyTxt(hh.invite_code,$('#invCopy')));
$('#logoutBtn').hidden=true;
if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});
// ---- 푸시 알림 (아이폰은 홈 화면에 추가한 앱에서만 가능) ----
const isIOS=/iP(hone|ad|od)/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
const standalone=matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
const pushOK=()=>'serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window;
const b64u=s=>{const p='='.repeat((4-s.length%4)%4),b=atob((s+p).replace(/-/g,'+').replace(/_/g,'/'));return Uint8Array.from(b,c=>c.charCodeAt(0))};
async function curSub(){if(!pushOK())return null;const r=await navigator.serviceWorker.ready;return r.pushManager.getSubscription()}
async function pushState(){const s=await curSub().catch(()=>null);$('#pushBtn').textContent=s&&Notification.permission==='granted'?'🔔 알림 켜짐':'🔔 알림';return s}
const pm=(t,bad)=>{const m=$('#pushMsg');m.textContent=t;m.className=bad?'err':''};
async function openPush(){
 pm('');const B=$('#pushBody');
 if(isIOS&&!standalone){B.innerHTML=`<p style="margin:0"><b>아이폰은 먼저 홈 화면에 추가해야 알림을 받을 수 있어요.</b></p><ol class="howto"><li><b>Safari</b>로 이 사이트를 열어요 (카톡 안 브라우저 말고요)</li><li>아래쪽 <b>공유 버튼</b>(네모에 위쪽 화살표)을 눌러요</li><li><b>홈 화면에 추가</b> → <b>추가</b></li><li>홈 화면에 생긴 <b>냉장고</b> 아이콘으로 열고, 다시 <b>🔔 알림</b>을 눌러요</li></ol><p class="note" style="margin:0">홈 화면 앱은 Safari와 따로 저장돼서, 처음 열면 냉장고 연결 화면이 나와요. 그때 <b>초대 코드로 참여</b>에 아래 코드를 넣으면 지금 냉장고 그대로 이어져요.</p><div style="display:flex;gap:8px;align-items:center;justify-content:center"><b style="font-size:26px;letter-spacing:.08em">${esc(hh?.invite_code||'')}</b><button type="button" id="pushCode">코드 복사</button></div>`;$('#pushDlg').showModal();return}
 if(!pushOK()){B.innerHTML='<p style="margin:0">이 브라우저에서는 알림을 받을 수 없어요. 안드로이드는 <b>크롬</b>으로 열어 주세요. (카톡 안 브라우저는 안 돼요)</p>';$('#pushDlg').showModal();return}
 const s=await pushState();
 if(Notification.permission==='denied'){B.innerHTML=`<p style="margin:0">알림이 차단돼 있어요. ${isIOS?'아이폰 <b>설정 → 알림 → 냉장고</b>에서 알림 허용을 켜 주세요.':'크롬 주소창 왼쪽 <b>아이콘(⚙ 또는 자물쇠) → 권한 → 알림</b>을 <b>허용</b>으로 바꾼 뒤 다시 눌러 주세요.'}</p>`;$('#pushDlg').showModal();return}
 B.innerHTML=s?`<p style="margin:0">✅ 이 휴대폰은 알림이 켜져 있어요.</p><button type="button" class="pri" id="pushTest">지금 테스트 알림 받기</button><button type="button" id="pushOff">이 휴대폰 알림 끄기</button>`:`<button type="button" class="pri" id="pushOn">알림 켜기</button>`;
 $('#pushDlg').showModal();
}
async function pushTest(){pm('보내는 중…');try{const r=await fetch('/api/push-test',{method:'POST',headers:{Authorization:'Bearer '+session.access_token}});const j=await r.json().catch(()=>({}));
 if(r.ok)pm(j.ok?'보냈어요. 잠시 뒤 알림이 와요. (앱을 닫으면 더 잘 보여요)':'보내지 못했어요. 알림을 껐다가 다시 켜 주세요.',!j.ok);else pm(r.status===501?'서버 설정이 아직 안 끝났어요. (Vercel에 키 넣기)':'보내지 못했어요: '+(j.error||r.status),1)}catch(e){pm('인터넷 연결을 확인해 주세요',1)}}
$('#pushBody').addEventListener('click',async e=>{
 const id=e.target.id;
 if(id==='pushOn'){let st='';const P=t=>{st=t.slice(0,1);pm(t)};const T=(p,ms,why)=>Promise.race([p,new Promise((_,r)=>setTimeout(()=>r(new Error(why)),ms))]);try{
   P('① 알림 권한 확인 중… 허용 창이 뜨면 "허용"을 눌러 주세요. 창이 안 보이면 주소창 옆 🔔(또는 종 모양) 아이콘을 눌러 보세요.');
   let perm=Notification.permission;if(perm!=='granted')perm=await T(Notification.requestPermission(),60000,'① 권한 창에서 응답이 없었어요. 주소창 옆 종 아이콘을 눌러 허용한 뒤 다시 눌러 주세요.');
   if(perm!=='granted'){pm(perm==='denied'?'알림이 차단돼 있어요. 크롬 주소창 왼쪽 아이콘 → 권한 → 알림을 "허용"으로 바꾼 뒤 다시 눌러 주세요.':'알림을 허용해야 받을 수 있어요. 다시 눌러서 "허용"을 선택해 주세요.',1);return}
   P('② 서버에서 알림 키 받는 중…');
   const r=await T(fetch('/api/vapid'),15000,'② 서버 응답이 없어요. 인터넷 연결을 확인해 주세요.');const j=await r.json();if(!r.ok)throw new Error(r.status===501?'서버 설정이 아직 안 끝났어요':j.error);
   P('③ 앱 준비 중…');
   let reg=await navigator.serviceWorker.getRegistration();if(!reg)reg=await navigator.serviceWorker.register('/sw.js');
   reg=await T(navigator.serviceWorker.ready,15000,'③ 앱 준비가 끝나지 않았어요. 페이지를 새로고침한 뒤 다시 눌러 주세요.');
   P('④ 휴대폰에 알림 등록 중…');
   let sub=await reg.pushManager.getSubscription();
   if(!sub)sub=await T(reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64u(j.key)}),30000,'④ 휴대폰이 알림 등록에 응답하지 않았어요. 크롬 앱에서 열었는지 확인해 주세요. (카톡·인스타 안 브라우저는 안 돼요)');
   P('⑤ 저장 중…');
   const{error}=await sb.from('push_subs').upsert({endpoint:sub.endpoint,household_id:hh.id,user_id:session.user.id,sub:sub.toJSON()});if(error)throw error;
   await pushState();await openPush();await pushTest();
  }catch(x){pm('켜지 못했어요'+(st?` (${st}단계)`:'')+': '+(x.message||x),1)}}
 else if(id==='pushCode')copyTxt(hh.invite_code,e.target);
 else if(id==='pushTest')pushTest();
 else if(id==='pushOff'){const s=await curSub();if(s){await sb.from('push_subs').delete().eq('endpoint',s.endpoint);await s.unsubscribe()}await pushState();openPush();pm('이 휴대폰 알림을 껐어요.')}
});
$('#pushBtn').addEventListener('click',openPush);
setTimeout(()=>pushState().catch(()=>{}),1500);

// ---- render ----
const PLACES=['전체','냉장','냉동','실온','임박'];
const KINDS=['전체','재료','완성 요리','레토르트·간편식'];
const kindOf=i=>i.kind||'재료';
function cls(d){return d===null?'none':d<0?'over':d<=3?'soon':''}
function ddText(d){return d===null?'기한 없음':d<0?`${-d}일 지남`:d===0?'오늘까지':'D-'+d}
// 유통기한을 안 적은 재료: 넣은 날 + 재료별 보통 보관 기간으로 "오래됐는지" 판단
function shelf(i){if(i.exp||!i.buy)return null;const g=guess(i.name),pl=i.place||'냉장';let d=g?g[3]:kindOf(i)==='완성 요리'?(pl==='냉동'?30:3):null;if(d==null)return null;
 if(g&&pl==='냉동'&&g[2]!=='냉동')d=Math.max(d*8,30);else if(g&&g[2]==='냉동'&&pl!=='냉동')d=Math.min(d,2);return d}
function est(i){const d=shelf(i);if(d==null)return null;const age=Math.max(0,-dleft(i.buy));return{age,d,left:d-age}}
function alertOf(i){const d=dleft(i.exp);
 if(d!==null){if(d<0)return{lv:'over',t:`유통기한 ${-d}일 지남`};if(d<=2)return{lv:'soon',t:d===0?'오늘까지 먹어야 해요':`유통기한 ${d}일 남음`};return null}
 const e=est(i);if(!e)return null;if(e.left<0)return{lv:'over',t:`넣은 지 ${e.age}일째 · 보통 ${e.d}일 안에 먹어요`};if(e.left<=1)return{lv:'soon',t:`넣은 지 ${e.age}일째 · 보통 ${e.d}일 가요`};return null}
const sortKey=i=>{const d=dleft(i.exp);if(d!==null)return d;const e=est(i);return e?e.left:1e4};
const ALK='alert-hide-v1';
function renderAlerts(all){
 const box=$('#alerts');const a=all.map(i=>({i,a:alertOf(i)})).filter(x=>x.a).sort((x,y)=>sortKey(x.i)-sortKey(y.i));
 const sig=today()+':'+a.map(x=>x.i.id).join(',');let hid='';try{hid=localStorage.getItem(ALK)||''}catch(e){}
 if(!a.length||hid===sig){box.hidden=true;box.innerHTML='';return}
 const nOver=a.filter(x=>x.a.lv==='over').length;
 box.hidden=false;box.className='alerts'+(nOver?' bad':'');box.dataset.sig=sig;
 box.innerHTML=`<div class="ah"><b>⚠️ 확인해 볼 것 ${a.length}개</b><button type="button" data-al="hide" aria-label="오늘은 숨기기">오늘은 그만</button></div><ul>${a.slice(0,matchMedia('(max-width:600px)').matches?3:5).map(x=>`<li data-al="edit" data-id="${esc(x.i.id)}" class="${x.a.lv}"><span>${esc(x.i.name)}</span><small>${esc(x.a.t)}</small></li>`).join('')}</ul>${a.length>(matchMedia('(max-width:600px)').matches?3:5)?`<button type="button" data-al="all" class="more">모두 보기 (${a.length}개)</button>`:''}`;
}
function fmtQ(n){return n==null||n===''?'':(+n%1?(+n).toFixed(1):+n)}
const md=s=>{if(!s)return'';const[,m,d]=s.split('-');return `${+m}/${+d}`};
function quickHTML(){const have=new Set(Object.values(items).map(i=>i.name));return QUICK.filter(n=>!have.has(n)).slice(0,14).map(n=>`<button type="button" data-quick="${esc(n)}">+ ${esc(n)}</button>`).join('')}
function render(){
 const all=Object.values(items);
 const soon=all.filter(i=>{const d=dleft(i.exp);return d!==null&&d>=0&&d<=3}).length,over=all.filter(i=>{const d=dleft(i.exp);return d!==null&&d<0}).length,warnN=all.filter(i=>alertOf(i)||(dleft(i.exp)!==null&&dleft(i.exp)<=3)).length;renderAlerts(all);
 $('#sTotal').textContent=all.length;$('#sSoon').textContent=soon;$('#sOver').textContent=over;
 $('#sSoonB').classList.toggle('alert',soon>0);$('#sOverB').classList.toggle('alert',over>0);
 $('#kinds').innerHTML=KINDS.map(k=>`<button type="button" data-k="${k}" aria-pressed="${k===kind}">${k==='레토르트·간편식'?'간편식':k}<small>${k==='전체'?all.length:all.filter(i=>kindOf(i)===k).length}</small></button>`).join('');
 $('#tabs').innerHTML=PLACES.map(p=>{const n=p==='임박'?warnN:p==='전체'?0:all.filter(i=>(i.place||'냉장')===p).length;return `<button type="button" data-p="${p}" aria-pressed="${p===place}">${p==='임박'?'⚠️ 임박·지남':p}${n?`<small>${n}</small>`:''}</button>`}).join('');
 const q=$('#q').value.trim();
 let l=all.filter(i=>(kind==='전체'||kindOf(i)===kind)&&(place==='전체'||(place==='임박'?(!!alertOf(i)||(dleft(i.exp)!==null&&dleft(i.exp)<=3)):(i.place||'냉장')===place))&&(!q||i.name.includes(q)));
 l.sort((a,b)=>sortKey(a)-sortKey(b)||a.name.localeCompare(b.name,'ko'));
 if(!l.length){$('#list').innerHTML=all.length?`<div class="empty"><p>조건에 맞는 게 없어요.</p><button type="button" data-reset>필터 지우기</button></div>`:`<div class="empty"><p><b>냉장고가 비어 있어요.</b><br>자주 넣는 재료를 눌러 바로 넣거나, 아래 <b>+ 추가</b>로 직접 적어 보세요.</p><div class="quick">${quickHTML()}</div></div>`;return}
 $('#list').innerHTML=l.map(i=>{
  const d=dleft(i.exp),e=d===null?est(i):null,ec=e?(e.left<0?'over':e.left<=1?'soon':'none'):cls(d),et=e?(e.left<0?`${e.age}일째⚠`:`${e.age}일째`):(d===null?'기한 +':ddText(d)),full=+i.full||+i.qty||0,pct=full?Math.max(0,Math.min(100,(+i.qty||0)/full*100)):0;
  const meta=[i.place||'냉장',i.buy?md(i.buy)+' 넣음':'',i.exp?'~'+md(i.exp):'',i.memo].filter(Boolean).map(esc).join(' · ');
  return `<div class="it ${ec}" data-id="${esc(i.id)}" data-act="edit" role="button" tabindex="0" aria-label="${esc(i.name)} 수정">
<div class="info"><div class="nm">${esc(i.name)}${kindOf(i)!=='재료'?`<span class="kd">${kindOf(i)==='레토르트·간편식'?'간편식':esc(kindOf(i))}</span>`:''}</div><div class="meta">${meta}</div></div><div class="qty"><button type="button" data-act="minus" aria-label="${esc(i.name)} 줄이기">−</button><span class="q">${esc(fmtQ(i.qty))}${esc(i.unit||'')}</span><button type="button" data-act="plus" aria-label="${esc(i.name)} 늘리기">+</button></div><button type="button" class="dd" data-act="exp" title="${e?`보통 ${e.d}일 안에 먹어요 · `:''}눌러서 유통기한 바꾸기" aria-label="${esc(i.name)} 유통기한 바꾸기">${et}</button><span class="meter${pct<=25?' low':''}" title="남은 비율 ${Math.round(pct)}%"><i style="width:${pct}%"></i></span></div>`}).join('')+(all.length<6&&!q&&quickHTML()?`<div class="empty" style="padding-top:12px"><p style="font-size:14px">자주 넣는 재료 — 누르면 바로 들어가요</p><div class="quick">${quickHTML()}</div></div>`:'');
}

// ---- events ----
$('#tabs').addEventListener('click',e=>{const b=e.target.closest('button');if(b){place=b.dataset.p;render()}});
$('#kinds').addEventListener('click',e=>{const b=e.target.closest('button');if(b){kind=b.dataset.k;render()}});
$('#q').addEventListener('input',render);
$('#quickExp').addEventListener('change',e=>{const it=items[e.target.dataset.id];if(!it)return;const v=e.target.value;put({...it,exp:v,updated:Date.now()});toast(v?`${it.name} 유통기한 ${md(v)}로 바꿨어요`:`${it.name} 유통기한을 지웠어요`)});
$('#list').addEventListener('click',e=>{
 const qb=e.target.closest('[data-quick]');if(qb){quickAdd(qb.dataset.quick);return}
 if(e.target.closest('[data-reset]')){kind='전체';place='전체';$('#q').value='';render();return}
 const b=e.target.closest('[data-act]');if(!b)return;
 const it=items[b.closest('.it').dataset.id];if(!it)return;
 const a=b.dataset.act;
 if(a==='edit')openDlg(it);
 else if(a==='exp'){const x=$('#quickExp');x.value=it.exp||addDays(7);x.dataset.id=it.id;try{x.showPicker()}catch(er){openDlg(it);setTimeout(()=>$('#fExp').focus(),100)}}
 else{const step=['g','ml'].includes(it.unit)?50:1;const n=Math.max(0,(+it.qty||0)+(a==='plus'?step:-step));
  if(n===0&&a==='minus'){toast(`${it.name} 다 썼어요 · 목록에서 뺐습니다`,{...it});del(it.id)}else put({...it,qty:n})}
});
// 이름으로 단위·보관·유통기한 자동 채우기 (흔한 재료 기준, 직접 바꿀 수 있음)
const GUESS=[['김치','통','냉장',60],['대파','단','냉장',7],['쪽파','단','냉장',5],['양파','개','실온',30],['감자','개','실온',21],['고구마','개','실온',21],['당근','개','냉장',14],['애호박','개','냉장',7],['호박','개','냉장',7],['오이','개','냉장',7],['양배추','통','냉장',14],['배추','통','냉장',14],['무','개','냉장',14],['콩나물','봉','냉장',3],['숙주','봉','냉장',3],['시금치','단','냉장',4],['깻잎','묶음','냉장',5],['상추','봉','냉장',5],['팽이버섯','봉','냉장',7],['버섯','팩','냉장',5],['청양고추','개','냉장',10],['고추','개','냉장',10],['파프리카','개','냉장',7],['브로콜리','개','냉장',5],['토마토','개','냉장',7],['다진마늘','g','냉장',14],['마늘','통','냉장',14],['생강','개','냉장',14],
['순두부','봉','냉장',5],['연두부','개','냉장',5],['두부','모','냉장',5],['계란','개','냉장',21],['달걀','개','냉장',21],['우유','L','냉장',7],['요거트','개','냉장',10],['치즈','장','냉장',30],['버터','개','냉장',60],
['삼겹살','g','냉장',3],['목살','g','냉장',3],['돼지고기','g','냉장',3],['소고기','g','냉장',3],['다진고기','g','냉장',2],['닭가슴살','g','냉장',2],['닭','g','냉장',2],['스팸','캔','실온',365],['햄','개','냉장',14],['소시지','개','냉장',14],['베이컨','팩','냉장',10],['어묵','봉','냉장',7],['참치','캔','실온',365],
['새우','봉','냉동',90],['오징어','마리','냉동',60],['고등어','마리','냉동',60],['연어','g','냉장',2],['떡국떡','봉','냉동',90],['떡','봉','냉장',5],['만두','봉','냉동',180,'레토르트·간편식'],['교자','봉','냉동',180,'레토르트·간편식'],['냉동','봉','냉동',90,'레토르트·간편식'],['햇반','개','실온',180,'레토르트·간편식'],['라면','봉','실온',150,'레토르트·간편식'],['즉석','개','실온',180,'레토르트·간편식'],
['사과','개','냉장',21],['바나나','송이','실온',5],['딸기','팩','냉장',4],['귤','개','실온',10],['레몬','개','냉장',21]];
const QUICK=['대파','양파','계란','두부','삼겹살','김치','감자','당근','애호박','콩나물','우유','버섯','햄','햇반'];
const guess=n=>{n=String(n||'').replace(/\s/g,'');return n?GUESS.find(g=>specOk(n,g[0])&&n.includes(g[0])):null};
const addDays=k=>{const d=pd(today());d.setDate(d.getDate()+k);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
const newId=()=>'i'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
function quickAdd(name){const g=guess(name);put({id:newId(),kind:g?.[4]||'재료',name,qty:1,full:1,unit:g?.[1]||'개',place:g?.[2]||'냉장',buy:today(),exp:g?addDays(g[3]):'',memo:'',updated:Date.now()});toast(`${name} 넣었어요${g?` · 기한 ${md(addDays(g[3]))}로 짐작`:''}`)}
const dlg=$('#dlg');let touched={};
function setSeg(seg,inp,v){$(inp).value=v;for(const b of $(seg).children)b.setAttribute('aria-checked',b.dataset.v===v)}
for(const[seg,inp]of[['#fKindSeg','#fKind'],['#fPlaceSeg','#fPlace']]){for(const b of $(seg).children)b.setAttribute('role','radio');$(seg).addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;setSeg(seg,inp,b.dataset.v);touched[inp]=1})}
function expUI(){const v=$('#fExp').value,d=dleft(v);$('#fExpTxt').textContent=v?`${md(v)} (${ddText(d)})`:'없음';for(const b of $('#fExpQ').children)b.setAttribute('aria-pressed',b.dataset.e===''?!v:(v&&addDays(+b.dataset.e)===v)?'true':'false')}
$('#fExpQ').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;$('#fDays').value='';$('#fExp').value=b.dataset.e===''?'':addDays(+b.dataset.e);touched.exp=1;expUI()});
$('#fExp').addEventListener('input',()=>{touched.exp=1;$('#fDays').value='';expUI()});
$('#fDays').addEventListener('input',()=>{const n=parseInt($('#fDays').value,10);if(n>=0){$('#fExp').value=addDays(n);touched.exp=1;expUI()}});
$('#fPick').addEventListener('click',()=>{try{$('#fExp').showPicker()}catch(er){$('#fExp').focus()}});
$('#fUnit').addEventListener('input',()=>touched.unit=1);
$('.step').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;const u=$('#fUnit').value.trim(),st=['g','ml'].includes(u)?50:1;$('#fQty').value=Math.max(0,(+$('#fQty').value||(b.dataset.q>0?0:1))+st*b.dataset.q)});
function applyGuess(){
 if(editing)return;const g=guess($('#fName').value);
 $('#fHint').hidden=!g;if(!g)return;
 if(!touched.unit)$('#fUnit').value=g[1];if(!touched['#fPlace'])setSeg('#fPlaceSeg','#fPlace',g[2]);if(!touched.exp){$('#fExp').value=addDays(g[3]);expUI()}if(g[4]&&!touched['#fKind'])setSeg('#fKindSeg','#fKind',g[4]);
 $('#fHint').textContent=`보통 ${g[2]} 보관, 약 ${g[3]>=30?Math.round(g[3]/30)+'달':g[3]>=7?Math.round(g[3]/7)+'주':g[3]+'일'} 가요. 단위·기한을 채워 뒀어요 (바꿔도 돼요).`;
}
$('#fName').addEventListener('input',()=>{applyGuess();$('#fQuick').hidden=!!$('#fName').value||!!editing});
$('#fQuick').addEventListener('click',e=>{const b=e.target.closest('[data-quick]');if(!b)return;$('#fName').value=b.dataset.quick;applyGuess();$('#fQuick').hidden=true;$('#fQty').focus()});
function openDlg(it){
 editing=it||null;touched={};$('#dlgT').textContent=it?'수정하기':'추가하기';$('#fDel').hidden=!it;$('#fAgain').hidden=!!it;
 setSeg('#fKindSeg','#fKind',it?kindOf(it):(kind==='전체'?'재료':kind));setSeg('#fPlaceSeg','#fPlace',it?.place||(place==='냉동'||place==='실온'?place:'냉장'));
 $('#fName').value=it?.name||'';$('#fQty').value=it?.qty??'';$('#fUnit').value=it?.unit||'';$('#fFull').value=it?.full??'';
 $('#fBuy').value=it?.buy||today();$('#fExp').value=it?.exp||'';$('#fMemo').value=it?.memo||'';$('#fMore').open=!!(it?.memo);
 $('#fHint').hidden=true;$('#fQuick').innerHTML=QUICK.map(n=>`<button type="button" data-quick="${esc(n)}">${esc(n)}</button>`).join('');$('#fQuick').hidden=!!it;expUI();
 dlg.showModal();if(!it&&matchMedia('(min-width:601px)').matches)$('#fName').focus();
}
$('#addBtn').addEventListener('click',()=>openDlg());$('#fab').addEventListener('click',()=>openDlg());
$('#fX').addEventListener('click',()=>dlg.close());
function save(){
 const name=$('#fName').value.trim();if(!name){$('#fName').reportValidity();return false}
 const qty=$('#fQty').value===''?1:+$('#fQty').value,full=$('#fFull').value===''?(editing?.full&&editing.full>=qty?editing.full:qty):+$('#fFull').value;
 put({kind:$('#fKind').value,id:editing?.id||newId(),name,qty,full,unit:$('#fUnit').value.trim(),place:$('#fPlace').value,buy:$('#fBuy').value,exp:$('#fExp').value,memo:$('#fMemo').value.trim(),updated:Date.now()});
 return true;
}
$('#frm').addEventListener('submit',e=>{e.preventDefault();if(save()){dlg.close();if(!editing)toast(`${$('#fName').value.trim()} 넣었어요`)}});
$('#fAgain').addEventListener('click',()=>{const n=$('#fName').value.trim();if(save()){openDlg();toast(`${n} 넣었어요 · 다음 것을 적어 주세요`)}});
$('#fDel').addEventListener('click',()=>{if(!editing)return;toast(`${editing.name} 삭제됨`,{...editing});del(editing.id);dlg.close()});
$('#list').addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.matches('.it')){e.preventDefault();e.target.click()}});
$('#alerts').addEventListener('click',e=>{const t=e.target.closest('[data-al]');if(!t)return;const k=t.dataset.al;
 if(k==='hide'){try{localStorage.setItem(ALK,$('#alerts').dataset.sig)}catch(x){}render()}
 else if(k==='edit'){const it=items[t.dataset.id];if(it)openDlg(it)}
 else{place='임박';kind='전체';$('#q').value='';render()}});
$('#stats').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;place=b.dataset.f;kind='전체';$('#q').value='';render();setTab('fridge');$('#invPanel').scrollIntoView({behavior:'smooth',block:'start'})});
function setTab(t){document.body.dataset.tab=t;for(const x of $('#tabbar').children){if(x.dataset.t===t)x.setAttribute('aria-current','page');else x.removeAttribute('aria-current')}
 if(t==='rec'&&!$('#recipes').children.length&&Object.keys(items).length)$('#recBtn').click();scrollTo(0,0)}
$('#tabbar').addEventListener('click',e=>{const b=e.target.closest('button');if(b)setTab(b.dataset.t)});
document.body.dataset.tab='fridge';
function toast(msg,restore){undo=restore;$('#tUndo').hidden=!restore;$('#tMsg').textContent=msg;$('#toast').style.display='flex';clearTimeout(tTimer);tTimer=setTimeout(()=>$('#toast').style.display='none',restore?3500:1800)}
$('#tUndo').addEventListener('click',()=>{if(undo)put(undo);undo=null;$('#toast').style.display='none'});

// ---- recipes: 기본 레시피 DB + 식약처 레시피 DB (API 비용 없음) ----
const STAPLE=['소금','간장','국간장','진간장','설탕','식용유','기름','참기름','들기름','후추','깨','통깨','식초','물','다진마늘','마늘','고춧가루','올리고당','물엿','맛술','미림','육수','멸치육수'];
const ALIAS=[['계란','달걀'],['돼지고기','삼겹살','목살','앞다리','뒷다리','항정살','대패','돼지'],['소고기','쇠고기','차돌','양지','우둔','등심','안심','불고기용'],['닭고기','닭가슴살','닭다리','닭봉','닭안심','닭'],['다진고기','다짐육','간고기','다진 고기'],['대파','쪽파','파'],['햄','스팸','런천미트'],['소시지','비엔나','후랑크'],['파스타','스파게티','펜네'],['소면','국수','중면'],['우동면','우동'],['짜장라면','짜파게티'],['라면'],['고추','청양고추','풋고추'],['버섯','표고','새송이','팽이','느타리','양송이'],['김치','묵은지','배추김치'],['새우','칵테일새우'],['치즈','슬라이스치즈','모짜렐라','모차렐라'],['떡','떡볶이떡','가래떡','떡국떡'],['어묵','오뎅'],['식빵','빵'],['밥','햇반','즉석밥'],['토마토소스','파스타소스'],['카레','카레가루'],['만두','교자'],['참치','참치캔'],['양상추','상추']];
const EXACT=new Set(['고추','파','밥','떡','빵','닭','김','배','무']);
const aliasHit=(s,a)=>{a=a.replace(/\s/g,'');return s===a||(!EXACT.has(a)&&a.length>=2&&s.includes(a))};
const canon=s=>{s=String(s||'').replace(/\s/g,'');for(const g of ALIAS)if(g.some(a=>aliasHit(s,a)))return g[0];return s};
const tokens=p=>String(p).split(/[,·:()\[\]\/]+|\s+/).map(t=>t.replace(/[\d.]+.*$/,'').trim()).filter(t=>t.length>=1);
const isStaple=s=>STAPLE.includes(String(s).replace(/\s/g,''));
let RECIPES=null,FS=null,recList=[],recPage=0;
async function loadRecipes(){
 if(!RECIPES){try{RECIPES=await (await fetch('/recipes.json')).json()}catch(e){RECIPES=[]}}
 if(!FS){
  try{const c=JSON.parse(localStorage.getItem('fs-v1')||'null');if(c&&Date.now()-c.t<7*864e5)FS=c.r}catch(e){}
  if(!FS){try{const r=await fetch('/api/foodsafety');if(r.ok){FS=(await r.json()).recipes||[];try{localStorage.setItem('fs-v1',JSON.stringify({t:Date.now(),r:FS}))}catch(e){}}else FS=[]}catch(e){FS=[]}}
 }
}
function fridge(){ // 기한 지난 것 제외, 이름별 남은 날짜
 return Object.values(items).filter(i=>kindOf(i)==='재료'&&(dleft(i.exp)??0)>=0).map(i=>({name:i.name,c:canon(i.name),d:dleft(i.exp)}));
}
// 이름이 겹쳐도 다른 재료(순두부≠두부, 고추장≠고추 등): 한쪽에만 들어 있으면 같은 재료로 보지 않음
const SPEC=['순두부','연두부','고추장','고춧가루','빵가루','부침가루','튀김가루','카레가루','김치국물','참치액','멸치액젓','까나리','어묵탕','쌀국수','떡국떡','만두피'];
const specOk=(a,b)=>{a=String(a).replace(/\s/g,'');b=String(b).replace(/\s/g,'');return SPEC.every(w=>a.includes(w)===b.includes(w))};
function hasIng(F,ing){const c=canon(ing);return F.find(f=>specOk(f.name,ing)&&(f.c===c||(f.name.length>=2&&!EXACT.has(f.name)&&ing.includes(f.name))||(ing.length>=2&&!EXACT.has(ing)&&f.name.includes(ing))))}
const urg=f=>f.d===null?0:f.d<=3?1.5:f.d<=7?.5:0;
function okType(r,type,src){
 if(!type)return src==='fs'?r.c!=='후식':true;
 if(type==='간단한 안주')return src==='db'&&r.g.includes('안주');
 if(type==='아이 반찬')return src==='db'?r.g.includes('아이'):r.c==='반찬';
 return src==='db'?r.t===type:type==='한식'&&r.c!=='후식';
}
function okTime(r,time,src){if(!time)return true;if(src==='fs')return false;return r.m<=({'15분':15,'30분':30,'1시간':60}[time]||999)}
function scoreAll(type,time){
 const F=fridge(),out=[];
 for(const r of RECIPES||[]){
  if(!okType(r,type,'db')||!okTime(r,time,'db'))continue;
  const mains=r.i.map(x=>x[0]).filter(x=>!isStaple(x)),hitM=[],miss=[];let u=0;
  for(const x of mains){const f=hasIng(F,x);if(f){hitM.push(f.name);u+=urg(f)}else miss.push(x)}
  if(!hitM.length||hitM.length/mains.length<.5)continue;
  const hitO=[];for(const [x] of r.o){if(isStaple(x))continue;const f=hasIng(F,x);if(f&&!hitM.includes(f.name)){hitO.push(f.name);u+=urg(f)/2}}
  const ing=[...r.i.map(x=>({n:x[0],a:x[1],main:1,have:!!hasIng(F,x[0])})),...r.o.map(x=>({n:x[0],a:x[1],main:0,have:!!hasIng(F,x[0])}))];
  out.push({name:r.n,src:'기본 레시피',time:r.m+'분',sv:r.sv,uses:[...hitM,...hitO],missing:miss,ing,sauce:r.y,steps:r.s,score:hitM.length/mains.length*3+hitO.length*.4+u});
 }
 for(const r of FS||[]){
  if(!okType(r,type,'fs')||!okTime(r,time,'fs'))continue;
  const used=[];let u=0;
  if(!r._t)r._t=tokens(r.p);
  for(const f of F){const names=[...(ALIAS.find(g=>g[0]===f.c)||[]),f.name];if(r._t.some(t=>specOk(t,f.name)&&names.some(a=>t===a||(a.length>=2&&(t.endsWith(a)||t.startsWith(a))&&!/(장|가루|소스|즙|액젓|기름)$/.test(t.slice(a.length)))))){used.push(f.name);u+=urg(f)}}
  if(used.length<2&&!(used.length===1&&u>=1.5))continue;
  out.push({name:r.n,src:'식약처 레시피',time:r.w||'',uses:used,missing:[],parts:r.p,steps:r.s,score:Math.min(used.length,4)*.7+u*.7});
 }
 const seen=new Set();
 return out.sort((a,b)=>b.score-a.score).filter(r=>{const k=r.name.replace(/\s/g,'');if(seen.has(k))return false;seen.add(k);return true});
}
const mkLink=q=>'https://www.10000recipe.com/recipe/list.html?q='+encodeURIComponent(q);
function recCard(r){
 const hot=new Set(Object.values(items).filter(i=>{const d=dleft(i.exp);return d!==null&&d<=3}).map(i=>i.name));
 const ingHtml=r.ing?`<h4>재료 <small>${r.sv}인분 기준</small></h4><ul class="ing">${r.ing.map(x=>`<li class="${x.have?'have':''}${x.main?' main':''}"><span>${esc(x.n)}</span><b>${esc(x.a)}</b>${x.have?'<i>있음</i>':''}</li>`).join('')}</ul>${r.sauce&&r.sauce.length?`<h4>양념</h4><p class="sauce">${r.sauce.map(esc).join(' · ')}</p>`:''}`:(r.parts?`<h4>재료</h4><p class="sauce">${esc(r.parts)}</p>`:'');
 const stepHtml=`<h4>만드는 법</h4><ol class="steps">${(r.steps||[]).map(s=>Array.isArray(s)?`<li>${esc(s[0])}<span class="st">${s[1]}분</span></li>`:`<li>${esc(s)}</li>`).join('')}</ol>`;
 return `<article class="rc"><h3>${esc(r.name)}</h3><div class="tm">${esc(r.src)}${r.time?' · '+esc(r.time):''}${r.sv?' · '+r.sv+'인분':''}${r.why?' · '+esc(r.why):''}</div>
  <div class="chips">${(r.uses||[]).map(u=>`<span class="chip ${hot.has(u)?'hot':''}">${esc(u)}</span>`).join('')}${(r.missing||[]).map(m=>`<span class="chip miss">+ ${esc(m)}</span>`).join('')}</div>
  <details><summary>재료와 만드는 법 보기</summary>${ingHtml}${stepHtml}</details>
  ${/레시피$/.test(r.src)?`<a class="ext" href="${mkLink(r.name)}" target="_blank" rel="noopener">만개의레시피에서 '${esc(r.name)}' 더 보기 →</a>`:''}</article>`;
}
function readyCards(){
 return Object.values(items).filter(i=>kindOf(i)!=='재료'&&(dleft(i.exp)??0)>=0).sort((a,b)=>(dleft(a.exp)??1e4)-(dleft(b.exp)??1e4)).slice(0,3).map(i=>({name:i.name,src:kindOf(i),time:'5~10분',why:(i.exp?ddText(dleft(i.exp))+' · ':'')+'그대로 데워 먹기',uses:[i.name],steps:[i.place==='냉동'?'냉장실에서 해동하거나 전자레인지 해동 기능을 쓴다.':'용기째 꺼내 덜어 담는다.','전자레인지나 냄비로 속까지 충분히 데운다.']}));
}
function showRecs(){
 const box=$('#recipes'),PER=6,slice=recList.slice(recPage*PER,recPage*PER+PER);
 const F=fridge().sort((a,b)=>(a.d??1e4)-(b.d??1e4)).slice(0,3).map(f=>f.name);
 const top=F.length?`<a class="ext" href="${mkLink(F.join(' '))}" target="_blank" rel="noopener">만개의레시피에서 '${esc(F.join(' '))}'(으)로 검색 →</a>`:'';
 const ready=recPage===0&&!$('#rType').value?readyCards():[];
 const fsNote=FS&&FS.length?`기본 레시피 ${RECIPES.length}개 + 식약처 레시피 ${FS.length}개에서 골랐어요.`:`기본 레시피 ${RECIPES?RECIPES.length:0}개에서 골랐어요.`;
 if(!slice.length&&!ready.length){box.innerHTML=`<p class="note">조건에 맞는 레시피가 없어요. 종류나 시간을 바꿔 보세요.</p>${top}`;return}
 box.innerHTML=`<p class="note">${fsNote}</p>${top}`+[...ready,...slice].map(recCard).join('')+(recList.length>(recPage+1)*PER?`<button type="button" id="recMore">다른 메뉴 더 보기 (${recPage+1}/${Math.ceil(recList.length/PER)})</button>`:(recPage>0?`<button type="button" id="recMore">처음 추천으로</button>`:''));
}
$('#recipes').addEventListener('click',e=>{if(e.target.id==='recMore'){recPage=recList.length>(recPage+1)*6?recPage+1:0;showRecs();$('#recipes').scrollIntoView({block:'start'})}});
let busy=false;
$('#recBtn').addEventListener('click',async()=>{
 if(busy)return;const box=$('#recipes');
 if(!Object.keys(items).length){box.innerHTML='<p class="note">재료를 먼저 등록해 주세요.</p>';return}
 busy=true;$('#recBtn').textContent='추천 찾는 중…';box.innerHTML='<p class="note">레시피를 살펴보는 중이에요…</p>';
 try{await loadRecipes();recList=scoreAll($('#rType').value,$('#rTime').value);recPage=0;showRecs()}
 finally{busy=false;$('#recBtn').textContent='냉장고 재료로 요리 추천받기'}
});
for(const id of ['#rType','#rTime'])$(id).addEventListener('change',()=>{if($('#recipes').children.length)$('#recBtn').click()});
render();
}
