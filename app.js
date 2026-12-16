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
const show=v=>{for(const id of ['authView','hhView','appView'])$('#'+id).hidden=id!==v;$('#stats').hidden=v!=='appView';$('#hdActs').hidden=v==='authView'};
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
 if(!data.length||!data[0].households){show('hhView');sync(session.user.email+' 로그인됨');return}
 hh=data[0].households;show('appView');await loadItems();listen();
}
sb.auth.onAuthStateChange((ev,s)=>{
 const was=session?.user?.id;session=s;
 if(!s){hh=null;items={};if(chan){sb.removeChannel(chan);chan=null}show('authView');sync('로그인해 주세요');return}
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
function showInvite(){if(!hh)return;$('#invCode').textContent=hh.invite_code;$('#invDlg').showModal()}
$('#inviteBtn').addEventListener('click',()=>{if(hh)showInvite();else show('hhView')});
$('#invCopy').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(hh.invite_code);$('#invCopy').textContent='복사됨'}catch(e){}});
$('#logoutBtn').addEventListener('click',()=>sb.auth.signOut());
if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});

// ---- render ----
const PLACES=['전체','냉장','냉동','실온','임박'];
const KINDS=['전체','재료','완성 요리','레토르트·간편식'];
const kindOf=i=>i.kind||'재료';
function cls(d){return d===null?'none':d<0?'over':d<=3?'soon':''}
function ddText(d){return d===null?'기한 없음':d<0?`${-d}일 지남`:d===0?'오늘까지':'D-'+d}
function fmtQ(n){return n==null||n===''?'':(+n%1?(+n).toFixed(1):+n)}
function render(){
 const all=Object.values(items);
 $('#sTotal').textContent=all.length;
 $('#sSoon').textContent=all.filter(i=>{const d=dleft(i.exp);return d!==null&&d>=0&&d<=3}).length;
 $('#sOver').textContent=all.filter(i=>{const d=dleft(i.exp);return d!==null&&d<0}).length;
 $('#kinds').innerHTML=KINDS.map(k=>`<button type="button" data-k="${k}" aria-pressed="${k===kind}">${k}${k==='전체'?'':' '+all.filter(i=>kindOf(i)===k).length}</button>`).join('');
 $('#tabs').innerHTML=PLACES.map(p=>`<button type="button" data-p="${p}" aria-pressed="${p===place}">${p}</button>`).join('');
 const q=$('#q').value.trim();
 let l=all.filter(i=>(kind==='전체'||kindOf(i)===kind)&&(place==='전체'||(place==='임박'?(dleft(i.exp)!==null&&dleft(i.exp)<=3):i.place===place))&&(!q||i.name.includes(q)));
 l.sort((a,b)=>(dleft(a.exp)??1e4)-(dleft(b.exp)??1e4)||a.name.localeCompare(b.name,'ko'));
 if(!l.length){$('#list').innerHTML=`<div class="empty">${all.length?'조건에 맞는 재료가 없어요.':'아직 등록한 게 없어요. <b>+ 추가</b>로 재료, 완성 요리, 레토르트를 넣어보세요.'}</div>`;return}
 $('#list').innerHTML=l.map(i=>{
  const d=dleft(i.exp),full=+i.full||+i.qty||0,pct=full?Math.max(0,Math.min(100,(+i.qty||0)/full*100)):0;
  return `<div class="it ${cls(d)}" data-id="${esc(i.id)}">
   <div class="nm" data-act="edit">${esc(i.name)}${kindOf(i)!=='재료'?`<span class="kd">${esc(kindOf(i))}</span>`:''}</div><div class="dd">${ddText(d)}</div>
   <div class="qty"><button type="button" data-act="minus" aria-label="${esc(i.name)} 하나 줄이기">−</button><span class="q">${esc(fmtQ(i.qty))} ${esc(i.unit||'')}</span><button type="button" data-act="plus" aria-label="${esc(i.name)} 하나 늘리기">+</button><span class="meter" title="남은 비율 ${Math.round(pct)}%"><i style="width:${pct}%"></i></span><button type="button" data-act="edit">수정</button></div>
   <div class="meta"><span>${esc(i.place||'냉장')}</span><span>넣은 날 ${esc(i.buy||'-')}</span>${i.exp?`<span>유통기한 ${esc(i.exp)}</span>`:''}${i.memo?`<span>${esc(i.memo)}</span>`:''}</div></div>`}).join('');
}

// ---- events ----
$('#tabs').addEventListener('click',e=>{const b=e.target.closest('button');if(b){place=b.dataset.p;render()}});
$('#kinds').addEventListener('click',e=>{const b=e.target.closest('button');if(b){kind=b.dataset.k;render()}});
$('#q').addEventListener('input',render);
$('#list').addEventListener('click',e=>{
 const b=e.target.closest('[data-act]');if(!b)return;
 const it=items[b.closest('.it').dataset.id];if(!it)return;
 const a=b.dataset.act;
 if(a==='edit')openDlg(it);
 else{const step=['g','ml'].includes(it.unit)?50:1;const n=Math.max(0,(+it.qty||0)+(a==='plus'?step:-step));
  if(n===0&&a==='minus'){toast(`${it.name} 다 썼어요 · 목록에서 뺐습니다`,{...it});del(it.id)}else put({...it,qty:n})}
});
const dlg=$('#dlg');
function openDlg(it){
 editing=it||null;$('#dlgT').textContent=it?'수정하기':'추가하기';$('#fKind').value=it?kindOf(it):(kind==='전체'?'재료':kind);$('#fDel').style.visibility=it?'visible':'hidden';
 $('#fName').value=it?.name||'';$('#fQty').value=it?.qty??'';$('#fUnit').value=it?.unit||'';$('#fFull').value=it?.full??'';
 $('#fPlace').value=it?.place||'냉장';$('#fBuy').value=it?.buy||today();$('#fExp').value=it?.exp||'';$('#fMemo').value=it?.memo||'';
 dlg.showModal();$('#fName').focus();
}
$('#addBtn').addEventListener('click',()=>openDlg());
$('#fCancel').addEventListener('click',()=>dlg.close());
$('#frm').addEventListener('submit',e=>{
 e.preventDefault();const name=$('#fName').value.trim();if(!name)return;
 const qty=$('#fQty').value===''?1:+$('#fQty').value,full=$('#fFull').value===''?(editing?.full&&editing.full>=qty?editing.full:qty):+$('#fFull').value;
 put({kind:$('#fKind').value,id:editing?.id||('i'+Date.now().toString(36)+Math.random().toString(36).slice(2,6)),name,qty,full,unit:$('#fUnit').value.trim(),place:$('#fPlace').value,buy:$('#fBuy').value,exp:$('#fExp').value,memo:$('#fMemo').value.trim(),updated:Date.now()});
 dlg.close();
});
$('#fDel').addEventListener('click',()=>{if(!editing)return;toast(`${editing.name} 삭제됨`,{...editing});del(editing.id);dlg.close()});
function toast(msg,restore){undo=restore;$('#tMsg').textContent=msg;$('#toast').style.display='flex';clearTimeout(tTimer);tTimer=setTimeout(()=>$('#toast').style.display='none',6000)}
$('#tUndo').addEventListener('click',()=>{if(undo)put(undo);undo=null;$('#toast').style.display='none'});

// ---- recipes ----
const BASIC=[
 {name:'김치볶음밥',time:'15분',need:['김치','밥','계란'],steps:['김치를 잘게 썰어 기름에 볶는다.','밥을 넣고 고루 볶은 뒤 간장으로 간한다.','계란 프라이를 올린다.']},
 {name:'계란말이',time:'10분',need:['계란','대파'],steps:['계란을 풀고 다진 파, 소금을 넣는다.','약불 팬에 얇게 부어 말아가며 익힌다.']},
 {name:'된장찌개',time:'25분',need:['된장','두부','애호박','양파'],steps:['물에 된장을 풀어 끓인다.','양파, 애호박을 넣고 끓인다.','두부를 넣고 5분 더 끓인다.']},
 {name:'제육볶음',time:'30분',need:['돼지고기','고추장','양파','대파'],steps:['고기에 고추장, 간장, 설탕, 다진 마늘을 버무린다.','양파와 함께 센불에 볶고 파를 넣어 마무리한다.']},
 {name:'두부조림',time:'20분',need:['두부','간장','대파'],steps:['두부를 도톰하게 썰어 노릇하게 굽는다.','간장, 고춧가루, 물, 파 양념을 붓고 졸인다.']},
 {name:'감자채볶음',time:'15분',need:['감자','양파'],steps:['감자를 채 썰어 물에 헹군다.','양파와 함께 볶고 소금으로 간한다.']},
 {name:'참치마요덮밥',time:'10분',need:['참치','밥','마요네즈','계란'],steps:['참치 기름을 빼고 간장, 마요네즈와 섞는다.','밥 위에 스크램블 에그와 참치를 올린다.']},
 {name:'어묵볶음',time:'15분',need:['어묵','양파'],steps:['어묵을 썰어 데친다.','양파와 볶다가 간장, 올리고당으로 간한다.']},
 {name:'토마토 계란볶음',time:'10분',need:['토마토','계란','대파'],steps:['계란을 반숙으로 볶아 덜어둔다.','토마토를 볶다 계란을 다시 넣고 소금, 설탕으로 간한다.']},
 {name:'라면 업그레이드',time:'10분',need:['라면','계란','대파'],steps:['라면을 끓이다 계란과 파를 넣는다.']}
];
function recCard(r){
 const hot=new Set(Object.values(items).filter(i=>{const d=dleft(i.exp);return d!==null&&d<=3}).map(i=>i.name));
 return `<article class="rc"><h3>${esc(r.name)}</h3><div class="tm">${esc(r.time||'')}${r.why?' · '+esc(r.why):''}</div>
  <div class="chips">${(r.uses||[]).map(u=>`<span class="chip ${hot.has(u)?'hot':''}">${esc(u)}</span>`).join('')}${(r.missing||[]).map(m=>`<span class="chip miss">+ ${esc(m)}</span>`).join('')}</div>
  <details><summary>만드는 법 보기</summary><ol>${(r.steps||[]).map(s=>`<li>${esc(s)}</li>`).join('')}</ol></details></article>`;
}
function basicRecs(){
 const names=Object.values(items).filter(i=>kindOf(i)!=='완성 요리').map(i=>i.name);
 const has=n=>names.some(x=>x.includes(n)||n.includes(x));
 return BASIC.map(r=>({...r,uses:r.need.filter(has),missing:r.need.filter(n=>!has(n))})).filter(r=>r.uses.length).sort((a,b)=>b.uses.length/b.need.length-a.uses.length/a.need.length).slice(0,5);
}
let busy=false;
$('#recBtn').addEventListener('click',async()=>{
 if(busy)return;const all=Object.values(items);const box=$('#recipes');
 if(!all.length){box.innerHTML='<p class="note">재료를 먼저 등록해 주세요.</p>';return}
 busy=true;$('#recBtn').textContent='추천 만드는 중…';box.innerHTML='<p class="note">냉장고를 살펴보는 중이에요…</p>';
 try{
  const inv=all.map(i=>({kind:kindOf(i),name:i.name,qty:i.qty,unit:i.unit||'',place:i.place||'냉장',daysLeft:dleft(i.exp)}));
  const res=await fetch('/api/recipes',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+(session?.access_token||'')},body:JSON.stringify({items:inv,type:$('#rType').value,time:$('#rTime').value})});
  if(res.status===429)throw{code:'rate_limited'};
  if(!res.ok)throw{code:'http'};
  const r=await res.json();const list=Array.isArray(r)?r:(r&&r.recipes)||[];
  if(!list.length)throw{code:'empty'};
  box.innerHTML=list.map(recCard).join('');
 }catch(e){
  const ready=Object.values(items).filter(i=>kindOf(i)!=='재료'&&(dleft(i.exp)??0)>=0).sort((a,b)=>(dleft(a.exp)??1e4)-(dleft(b.exp)??1e4)).slice(0,3).map(i=>({name:i.name,time:'5~10분',why:kindOf(i)+(i.exp?' · '+ddText(dleft(i.exp)):'')+' · 그대로 데워 먹기',uses:[i.name],steps:[i.place==='냉동'?'냉장실에서 해동하거나 전자레인지 해동 기능을 쓴다.':'용기째 꺼내 덜어 담는다.','전자레인지나 냄비로 속까지 충분히 데운다.']}));
  const b=[...ready,...basicRecs()];
  box.innerHTML=(e&&e.code==='rate_limited'?'<p class="note err">잠시 후 다시 눌러 주세요. 우선 기본 레시피에서 골랐어요.</p>':'<p class="note">기본 레시피에서 고른 추천이에요.</p>')+(b.length?b.map(recCard).join(''):'<p class="note">맞는 기본 레시피가 없어요.</p>');
 }finally{busy=false;$('#recBtn').textContent='냉장고 재료로 요리 추천받기'}
});
render();
}
