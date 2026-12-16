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
const show=v=>{for(const id of ['authView','hhView','appView'])$('#'+id).hidden=id!==v;$('#stats').hidden=v!=='appView';$('#hdActs').hidden=v!=='appView'};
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
 if(!data.length||!data[0].households){show('hhView');sync('냉장고를 만들거나 초대 코드로 참여해 주세요');return}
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
function showInvite(){if(!hh)return;$('#invCode').textContent=hh.invite_code;$('#invDlg').showModal()}
$('#inviteBtn').addEventListener('click',()=>{if(hh)showInvite();else show('hhView')});
$('#invCopy').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(hh.invite_code);$('#invCopy').textContent='복사됨'}catch(e){}});
$('#logoutBtn').hidden=true;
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
render();
}
