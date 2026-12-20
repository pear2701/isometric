/* Viewer + owner editor for GitHub Pages.
   data.json holds floors, room names, room details, perspectives and the project text; pictures added by the owner are in img/,
   small versions of all pictures in thumb/. The owner signs in with a GitHub token (open the site with #edit). Saving makes one
   commit through GitHub's API, so GitHub itself decides who may change the site.
   Addresses: #overview #plans/f3 #gallery #project · #f3 model · #f3-sim2 picture · #f3-sim2-3d same view in the model · #f3/r4 room without picture */
(async()=>{
const $=id=>document.getElementById(id),copy=x=>JSON.parse(JSON.stringify(x));
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const calm=matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- data ---------- */
/* older data has no room ids, details or project text: add them, always the same way */
function norm(d){
  d.floors.forEach(f=>{f.desc=f.desc||'';f.info=f.info||{};(f.labels||[]).forEach((r,i)=>{if(!r[3])r[3]='r'+(i+1);});});
  d.about=d.about||{text:'',facts:[['ที่ตั้ง',''],['พื้นที่ใช้สอยรวม',''],['ผู้ออกแบบ',''],['สถานะโครงการ','']]};
  return d;
}
const published=norm(await (await fetch('data.json',{cache:'no-cache'})).json());
let S=published;                                     // what is saved

/* ---------- GitHub ---------- */
const REPO=(()=>{const m=document.querySelector('meta[name=github-repo]').content.trim();if(m)return m;
  const u=location.hostname.match(/^([\w-]+)\.github\.io$/i);return u?u[1]+'/'+(location.pathname.split('/').filter(x=>x&&!x.endsWith('.html'))[0]||location.hostname):'';})();
let token='',branch='main';
async function api(path,body,method){
  const r=await fetch('https://api.github.com/repos/'+REPO+path,{method:method||(body?'POST':'GET'),cache:'no-store',
    headers:{Accept:'application/vnd.github+json',Authorization:'Bearer '+token},body:body?JSON.stringify(body):undefined});
  if(!r.ok)throw Object.assign(Error('GitHub '+r.status),{status:r.status});return r.json();
}
const bytes=b64=>Uint8Array.from(atob(b64.replace(/\s/g,'')),c=>c.charCodeAt(0));
const remote=async ref=>norm(JSON.parse(new TextDecoder().decode(bytes((await api('/contents/data.json?ref='+ref)).content))));
const b64=blob=>new Promise((r,j)=>{const f=new FileReader();f.onload=()=>r(f.result.split(',')[1]);f.onerror=()=>j(Error('อ่านไฟล์ไม่ได้'));f.readAsDataURL(blob);});
const uploads=d=>[...new Set(d.floors.flatMap(f=>(f.persp||[]).map(p=>p.img)).filter(i=>/^img\//.test(i||'')))];
const live=new Set(uploads(published));              // pictures the public site already serves
let shas={};                                         // pictures uploaded but not yet committed: path -> git blob
const WHY=e=>e.status===401?'GitHub ไม่รู้จักรหัสนี้ อาจคัดลอกมาไม่ครบหรือหมดอายุแล้ว':e.status===403||e.status===404?'รหัสนี้ไม่มีสิทธิ์แก้เว็บนี้ ต้องเลือก repository นี้ และให้สิทธิ์ Contents แบบ Read and write':e.status===409||e.status===422?'มีการบันทึกจากที่อื่นพร้อมกัน ลองใหม่อีกครั้ง':e.status?'GitHub ขัดข้อง ('+e.status+') ลองใหม่อีกครั้ง':e.message==='Failed to fetch'?'ต่ออินเทอร์เน็ตไม่ได้':e.message;
async function connect(){const r=await api('');if(!r.permissions?.push)throw Object.assign(Error(),{status:403});branch=r.default_branch;S=await remote(branch);}

/* The token is never in the source and never stored as plain text. It lives in this tab only, or, when the owner asks to be
   remembered, encrypted in IndexedDB with a key the browser refuses to export. It is sent to api.github.com and nowhere else. */
const TK='iso-github-token',MARK='iso-owner';
const vault=(mode,fn)=>new Promise((r,j)=>{const o=indexedDB.open('iso-owner',1);o.onupgradeneeded=()=>o.result.createObjectStore('k');o.onerror=()=>j(o.error);
  o.onsuccess=()=>{const t=o.result.transaction('k',mode),q=fn(t.objectStore('k'));t.oncomplete=()=>{o.result.close();r(q.result);};t.onerror=()=>j(t.error);};});
async function keepToken(remember){
  try{sessionStorage.setItem(TK,token);}catch(e){}
  if(!remember)return;
  const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']),iv=crypto.getRandomValues(new Uint8Array(12));
  const data=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(token));
  await vault('readwrite',s=>s.put({key,iv,data},'t'));localStorage.setItem(MARK,'1');
}
async function loadToken(){
  try{const old=localStorage.getItem(TK);if(old){localStorage.removeItem(TK);token=old;await keepToken(true);return;}}catch(e){}
  try{token=sessionStorage.getItem(TK)||'';}catch(e){}
  if(!token)try{if(localStorage.getItem(MARK)){const x=await vault('readonly',s=>s.get('t'));if(x)token=new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:x.iv},x.key,x.data));}}catch(e){}
}
function forget(){token='';$('eb').hidden=true;try{localStorage.removeItem(TK);sessionStorage.removeItem(TK);if(localStorage.getItem(MARK)){localStorage.removeItem(MARK);vault('readwrite',s=>s.delete('t')).catch(()=>{});}}catch(e){}}

/* ---------- state ---------- */
let D=null,PV=false;                                 // the owner's draft, and whether it is shown as visitors will see it
let R={page:''},now='',view='iso',frame=null,ready=false,busy=false,target='',toRoom='';
const base={},baseLb={},areas={},urls={},DRAFT='iso-draft',openRooms=new Set();
let undo=[],hidOpen=false;                           // earlier room-name lists of this floor
const E=()=>!!D&&!PV,st=()=>D||S,floorOf=id=>st().floors.find(f=>f.id===id),fl=()=>floorOf(now),dirty=()=>!!D&&JSON.stringify(D)!==JSON.stringify(S);
const list=f=>f.persp||base[f.id]||[],shown=f=>list(f).filter(p=>!p.hidden),namesOf=f=>f.labels||baseLb[f.id]||[],names=()=>namesOf(fl());
const own=()=>{const f=fl();if(!f.persp)f.persp=copy(base[f.id]||[]);return f.persp;};
const info=(f,id)=>f.info[id]||{};
/* a picture is a file of this site: lounge.webp, or img/... for the owner's uploads */
const pic=i=>!/^(img\/)?[\w-]+\.(webp|jpg|png)$/.test(i||'')?'':urls[i]||(/^img\//.test(i)&&!live.has(i)?`https://raw.githubusercontent.com/${REPO}/${branch}/${i}`:i);
const thumbPath=i=>'thumb/'+i.replace(/^img\//,'').replace(/\.\w+$/,'')+'.webp';
const small=i=>urls[i]||(/^img\//.test(i)&&!live.has(i)?pic(i):thumbPath(i));
const img=(i,alt='',cls='',eager)=>`<img src="${esc(small(i))}" data-full="${esc(pic(i))}" alt="${esc(alt)}" class="${cls}" ${eager?'':'loading="lazy"'} decoding="async">`;
/* a small version may not exist yet: show the picture itself */
document.addEventListener('error',e=>{const t=e.target;if(t.tagName==='IMG'&&t.dataset.full&&t.getAttribute('src')!==t.dataset.full)t.src=t.dataset.full;},true);

/* which room a picture belongs to: the owner's choice, otherwise the room name nearest to the middle of its line of sight */
function roomOf(f,p){
  const L=namesOf(f);if(p.room!==undefined)return L.find(r=>r[3]===p.room)||null;if(!p.cam)return null;
  const x=(p.cam[0]+p.cam[2])/2,y=(p.cam[1]+p.cam[3])/2,d=r=>Math.hypot(r[1]-x,r[2]-y);
  return L.reduce((a,r)=>!a||d(r)<d(a)?r:a,null);
}
const viewsOf=(f,id)=>shown(f).filter(p=>(p.img||p.cam)&&(roomOf(f,p)||[])[3]===id);
const TYPES=[[/simulation|sim\b/i,'ห้องจำลองสถานการณ์'],[/control|ควบคุม/i,'ห้องควบคุม'],[/observ|สังเกต/i,'ห้องสังเกตการณ์'],[/storage|เก็บของ/i,'ห้องเก็บของ'],[/ward/i,'หอผู้ป่วยจำลอง'],[/ปฏิบัติการ/,'ห้องปฏิบัติการ'],[/ห้องเรียน/,'ห้องเรียน'],[/ห้องน้ำ/,'ห้องน้ำ'],[/บันได|ลิฟต์|ทางเดิน|โถง/,'พื้นที่ส่วนกลาง']];
const guess=n=>(TYPES.find(t=>t[0].test(n))||[,''])[1];
const typeOf=(f,r)=>info(f,r[3]).type||guess(r[0]);
const num=n=>Number(n).toLocaleString('th-TH',{maximumFractionDigits:1});
const brief=(f,r)=>[typeOf(f,r),info(f,r[3]).area?num(info(f,r[3]).area)+' ตร.ม.':'',info(f,r[3]).cap?'จุ '+num(info(f,r[3]).cap)+' คน':''].filter(Boolean).join(' · ');
const hrefP=(f,p)=>`#${f.id}-${p.id}${p.img?'':'-3d'}`;
const hrefR=(f,r)=>{const p=viewsOf(f,r[3]);return p.length?hrefP(f,p.find(p=>p.img)||p[0]):`#${f.id}/${r[3]}`;};

let tt;function toast(m,bad){$('toast').textContent=m;$('toast').className=bad?'bad':'';$('toast').hidden=false;clearTimeout(tt);tt=setTimeout(()=>$('toast').hidden=true,bad?9000:5000);}

/* ---------- addresses ---------- */
const PAGES=['overview','model','plans','gallery','project'];
function parse(h){
  try{h=decodeURIComponent(h);}catch(e){}
  const F=st().floors,ok=id=>F.some(f=>f.id===id);let m;
  if((m=h.match(/^plans\/(\w+)$/))&&ok(m[1]))return{page:'plans',floor:m[1]};
  if((m=h.match(/^(\w+)\/(\w+)$/))&&ok(m[1]))return{page:'model',floor:m[1],room:m[2]};
  const[id,v,k]=h.split('-');if(ok(id))return{page:'model',floor:id,persp:v||'',inside:k==='3d'};
  if(h==='model')return{page:'model',floor:now||F[0].id};
  return{page:PAGES.includes(h)?h:'overview',floor:R.floor};
}
const open=h=>{if(location.hash==='#'+h)route();else location.hash=h;};
function route(){
  const h=location.hash.slice(1);
  if(h==='edit'){history.replaceState(null,'','#'+(R.page==='model'?now:R.page||'overview'));if(!R.page)route();signIn();return;}
  const was=R;R=parse(h);
  PAGES.forEach(p=>$(p).hidden=p!==R.page);
  document.querySelectorAll('#nav a').forEach(a=>a.dataset.n===R.page?a.setAttribute('aria-current','page'):a.removeAttribute('aria-current'));
  if(innerWidth<900)document.querySelector('#nav [aria-current]')?.scrollIntoView({block:'nearest',inline:'center'});
  document.title=({overview:'',model:'Isometric View',plans:'Floor Plans',gallery:'Room Gallery',project:'Project Information'}[R.page]||'')+(R.page==='overview'?'':' · ')+'คณะพยาบาลศาสตร์';
  if(R.page==='model')model();else{draw();if(was.page!==R.page)$(R.page).scrollTop=0;}
  if($('box').open)$('box').close();
}
addEventListener('hashchange',route);
function draw(){if(R.page==='overview')overview();if(R.page==='plans')plans();if(R.page==='gallery')gallery();if(R.page==='project')project();if(now)panelDraw();if(D)status();}

/* ---------- overview ---------- */
let opened=false;
function overview(){
  const F=[...st().floors].reverse(),n=F.length;
  $('overview').innerHTML=`<section class="hero${opened||calm?'':' rise'}"><div class="intro"><h1>อาคาร<wbr>คณะพยาบาล<wbr>ศาสตร์</h1>
    <p>โมเดลสามมิติและภาพออกแบบภายใน ${esc(st().floors[0].name).replace(/ /g,"&nbsp;")} ถึง ${esc(F[0].name).replace(/ /g,"&nbsp;")} เลือกชั้นจากอาคาร แล้วคลิกห้องเพื่อเข้าไปดูภาพ Perspective</p>
    <div class="row"><a class="btn gold" href="#${esc(F[n-1].id)}">เปิดโมเดลอาคาร</a><a class="btn" href="#gallery">ดูภาพทั้งหมด</a></div></div>
   <div class="stack" style="--n:${n}">${F.map((f,i)=>`<a class="plate" style="--i:${i}" href="#${esc(f.id)}" aria-label="เปิดโมเดล${esc(f.name)}"><img src="plates/${esc(f.id)}-plate.webp" width="1600" height="1000" alt=""></a>`).join('')}
    ${F.map((f,i)=>`<a class="tag" style="--i:${i}" href="#${esc(f.id)}" tabindex="-1" aria-hidden="true"><b>${esc(f.name)}</b></a>`).join('')}</div></section>
   <section class="levels">${F.map(f=>{const p=shown(f).filter(p=>p.img)[0];return`<article><div><h2><a href="#${esc(f.id)}">${esc(f.name)}</a></h2>${f.desc?`<p>${esc(f.desc)}</p>`:''}
     <ul>${namesOf(f).map(r=>`<li><a href="${esc(hrefR(f,r))}" class="${viewsOf(f,r[3]).length?'has':''}">${esc(r[0])}</a></li>`).join('')}</ul></div>
     ${p?`<a class="shot" href="${esc(hrefP(f,p))}">${img(p.img,p.name)}<span>${esc(p.name)}</span></a>`:''}</article>`;}).join('')}</section>`;
  opened=true;
}
/* pointing at a floor lifts it out of the stack */
$('overview').addEventListener('pointerover',e=>{const a=e.target.closest('.plate,.tag'),s=e.target.closest('.stack');document.querySelectorAll('.stack').forEach(x=>{const i=a&&s===x?a.style.getPropertyValue('--i'):'';x.classList.toggle('pick',i!=='');x.querySelectorAll('.plate,.tag').forEach(p=>p.classList.toggle('on',i!==''&&p.style.getPropertyValue('--i')===i));});});
$('overview').addEventListener('pointerleave',()=>document.querySelector('.stack')?.classList.remove('pick'));

/* ---------- floor plans: the model seen from above, always 68 m wide with the same middle ---------- */
let planK=1;
const MID={f2:1017.2,f3:1137.2,f4:1255.55,f5:1371.71};
function plans(){
  const F=st().floors,f=floorOf(R.floor)||F[0],L=namesOf(f),mx=MID[f.id];R.floor=f.id;
  $('plans').innerHTML=`<div class="bar"><h1>Floor Plans</h1><div class="chips">${F.map(x=>`<a href="#plans/${esc(x.id)}" ${x===f?'aria-current="true"':''}>${esc(x.name)}</a>`).join('')}</div></div>
   <div class="plan"><figure><div class="sheet" id="psc" tabindex="0" aria-label="แปลน${esc(f.name)}"><div id="pim" style="--k:${planK}"><img src="plates/${esc(f.id)}-plan.webp" width="1400" height="1400" alt="แปลน${esc(f.name)} มองจากด้านบน">
     ${mx?L.map((r,i)=>`<a class="pin ${viewsOf(f,r[3]).length?'has':''}" data-r="${esc(r[3])}" style="left:${((r[1]-mx)/68+.5)*100}%;top:${((-399.34-r[2])/68+.5)*100}%" href="${esc(hrefR(f,r))}" title="${esc(r[0])}" aria-label="${esc(r[0])}">${i+1}</a>`).join(''):''}
     <i class="scale"><span>10 ม.</span></i></div></div>
     <figcaption><span class="north" aria-hidden="true">N</span><button id="zm" aria-label="ซูมออก">−</button><button id="zp" aria-label="ซูมเข้า">+</button><a class="btn" href="#${esc(f.id)}">ดูชั้นนี้เป็นโมเดล</a></figcaption></figure>
    <div class="key"><h2>${esc(f.name)}</h2>${f.desc?`<p>${esc(f.desc)}</p>`:''}<ol>${L.map(r=>`<li data-r="${esc(r[3])}"><a href="${esc(hrefR(f,r))}" class="${viewsOf(f,r[3]).length?'has':''}"><b>${esc(r[0])}</b><span>${esc(brief(f,r))}</span></a></li>`).join('')}</ol>
     <p class="note"><i class="dot"></i>มีภาพ Perspective</p></div></div>`;
  const zoom=k=>{const s=$('psc'),o=planK,cx=(s.scrollLeft+s.clientWidth/2)/o,cy=(s.scrollTop+s.clientHeight/2)/o;planK=Math.min(3,Math.max(1,k));$('pim').style.setProperty('--k',planK);s.scrollLeft=cx*planK-s.clientWidth/2;s.scrollTop=cy*planK-s.clientHeight/2;$('zm').disabled=planK<=1;$('zp').disabled=planK>=3;};
  $('zp').onclick=()=>zoom(planK+.5);$('zm').onclick=()=>zoom(planK-.5);zoom(planK);
  /* drag to move the enlarged plan */
  let g=null;const s=$('psc');s.onpointerdown=e=>{if(e.pointerType==='mouse'&&!e.target.closest('a')&&planK>1){g={x:e.clientX+s.scrollLeft,y:e.clientY+s.scrollTop};s.setPointerCapture(e.pointerId);e.preventDefault();}};
  s.onpointermove=e=>{if(g){s.scrollLeft=g.x-e.clientX;s.scrollTop=g.y-e.clientY;}};s.onpointerup=s.onpointercancel=()=>g=null;
}
for(const t of['pointerover','focusin'])$('plans').addEventListener(t,e=>{const r=e.target.closest('[data-r]');$('plans').querySelectorAll('[data-r]').forEach(x=>x.classList.toggle('on',!!r&&x.dataset.r===r.dataset.r));});

/* ---------- gallery ---------- */
const Q={floor:'',type:'',q:'',sort:'floor'};let shots=[];
const allShots=()=>st().floors.flatMap(f=>shown(f).filter(p=>p.img).map(p=>{const r=roomOf(f,p);return{f,p,r,type:r?typeOf(f,r):guess(p.name)};}));
function gallery(){
  const A=allShots(),types=[...new Set(A.map(s=>s.type).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'th'));if(!types.includes(Q.type))Q.type='';
  $('gallery').innerHTML=`<div class="bar"><h1>Room Gallery</h1>
    <div class="chips" role="group" aria-label="เลือกชั้น">${[{id:'',name:'ทุกชั้น'},...st().floors].map(f=>`<button data-f="${esc(f.id)}" aria-pressed="${Q.floor===f.id}">${esc(f.name)}</button>`).join('')}</div>
    <div class="find"><input id="gq" type="search" placeholder="ค้นหาชื่อห้องหรือภาพ" aria-label="ค้นหา" value="${esc(Q.q)}">
    <select id="gt" aria-label="ประเภทห้อง"><option value="">ทุกประเภทห้อง</option>${types.map(t=>`<option ${t===Q.type?'selected':''}>${esc(t)}</option>`).join('')}</select>
    <select id="gs" aria-label="เรียงลำดับ">${[['floor','เรียงจากชั้นล่าง'],['floord','เรียงจากชั้นบน'],['name','เรียงตามชื่อ'],['type','เรียงตามประเภท']].map(o=>`<option value="${o[0]}" ${o[0]===Q.sort?'selected':''}>${o[1]}</option>`).join('')}</select></div></div><div id="gl"></div>`;
  $('gq').oninput=e=>{Q.q=e.target.value;grid();};$('gt').onchange=e=>{Q.type=e.target.value;grid();};$('gs').onchange=e=>{Q.sort=e.target.value;grid();};grid();
}
function grid(){
  const q=Q.q.trim().toLowerCase(),nm=(a,b)=>a.p.name.localeCompare(b.p.name,'th',{numeric:true});
  shots=allShots().filter(s=>(!Q.floor||s.f.id===Q.floor)&&(!Q.type||s.type===Q.type)&&(!q||[s.p.name,s.r&&s.r[0],s.type,s.f.name].join(' ').toLowerCase().includes(q)));
  if(Q.sort==='floord')shots=st().floors.slice().reverse().flatMap(f=>shots.filter(s=>s.f===f));
  if(Q.sort==='name')shots.sort(nm);if(Q.sort==='type')shots.sort((a,b)=>a.type.localeCompare(b.type,'th')||nm(a,b));
  $('gl').innerHTML=shots.length?shots.map((s,i)=>`<button class="shot" data-i="${i}">${img(s.p.img,s.p.name)}<span>${esc(s.p.name)}<small>${esc([s.f.name,s.type].filter(Boolean).join(' · '))}</small></span></button>`).join(''):`<p class="none">ไม่พบภาพที่ตรงกับเงื่อนไข <button class="line" data-clear>ล้างตัวกรอง</button></p>`;
}
$('gallery').addEventListener('click',e=>{
  const c=e.target.closest('[data-f]'),s=e.target.closest('[data-i]');
  if(c){Q.floor=c.dataset.f;$('gallery').querySelectorAll('[data-f]').forEach(b=>b.setAttribute('aria-pressed',b===c));grid();}
  if(s)light(shots,+s.dataset.i);
  if(e.target.closest('[data-clear]')){Object.assign(Q,{floor:'',type:'',q:''});gallery();}
});

/* ---------- full-screen picture ---------- */
let LX=[],li=0;
function light(L,i){LX=L;li=i;lightDraw();if(!$('box').open)$('box').showModal();}
function lightDraw(){const s=LX[li],n=LX.length;
  $('box').innerHTML=`<div class="lbar"><p><b>${esc(s.p.name)}</b> ${esc([s.f.name,s.r&&s.r[0]!==s.p.name?s.r[0]:''].filter(Boolean).join(' · '))}</p><span>${li+1} / ${n}</span><a class="btn" href="${esc(hrefP(s.f,s.p))}">ดูในอาคาร</a><button data-go="x" aria-label="ปิด">✕</button></div>
   <div class="lpic"><img src="${esc(pic(s.p.img))}" alt="${esc(s.p.name)}"></div>${n>1?'<button class="lprev" data-go="-1" aria-label="ภาพก่อนหน้า">‹</button><button class="lnext" data-go="1" aria-label="ภาพถัดไป">›</button>':''}`;}
const step=d=>{if(LX.length>1){li=(li+d+LX.length)%LX.length;lightDraw();}};
$('box').onclick=e=>{const g=e.target.closest('[data-go]');if(g)g.dataset.go==='x'?$('box').close():step(+g.dataset.go);else if(e.target.closest('a'))$('box').close();else if(e.target.tagName==='IMG')e.target.parentNode.classList.toggle('big');else if(e.target.closest('.lpic'))$('box').close();};
$('box').onkeydown=e=>{if(e.key==='ArrowRight')step(1);if(e.key==='ArrowLeft')step(-1);};
let tx=0;$('box').addEventListener('touchstart',e=>tx=e.touches.length===1?e.touches[0].clientX:0,{passive:true});
$('box').addEventListener('touchend',e=>{const d=tx?e.changedTouches[0].clientX-tx:0;if(Math.abs(d)>60&&!$('box').querySelector('.big'))step(d<0?1:-1);},{passive:true});

/* ---------- project information ---------- */
function project(){
  const a=st().about,F=st().floors,facts=a.facts.filter(x=>x[1].trim());
  $('project').innerHTML=`<div class="bar"><h1>Project Information</h1></div>
   ${E()?`<section class="pedit"><label>คำอธิบายโครงการ<textarea id="at" rows="5" maxlength="3000">${esc(a.text)}</textarea></label>
     <h2>ข้อมูลโครงการ</h2><p>หัวข้อที่ยังไม่กรอก ผู้ชมจะไม่เห็น</p>${a.facts.map((x,i)=>`<div class="fact" data-i="${i}"><input data-c="0" aria-label="หัวข้อ" maxlength="60" value="${esc(x[0])}"><input data-c="1" aria-label="ข้อมูล" maxlength="300" value="${esc(x[1])}"><button class="bad" data-del>ลบ</button></div>`).join('')}<button class="line" data-add>เพิ่มหัวข้อ</button></section>`
    :`<section class="about">${a.text?`<p>${esc(a.text).replace(/\n/g,'<br>')}</p>`:`<p>ชุดนำเสนออาคารคณะพยาบาลศาสตร์ ${esc(F[0].name)} ถึง ${esc(F[F.length-1].name)} ประกอบด้วยโมเดลสามมิติ แปลน และภาพออกแบบภายใน</p>`}
     ${facts.length?`<dl>${facts.map(x=>`<div><dt>${esc(x[0])}</dt><dd>${esc(x[1])}</dd></div>`).join('')}</dl>`:''}</section>`}
   <section class="sched"><h2>ตารางห้อง</h2><div class="tw"><table class="${['area','cap'].filter(k=>!F.some(f=>namesOf(f).some(r=>info(f,r[3])[k]))).map(k=>'no-'+k).join(' ')}"><thead><tr><th>ห้อง</th><th>ประเภท</th><th class="n area">พื้นที่ (ตร.ม.)</th><th class="n cap">ความจุ (คน)</th><th class="n">ภาพ</th></tr></thead>
    ${F.map(f=>`<tbody><tr><th colspan="5">${esc(f.name)}</th></tr>${namesOf(f).map(r=>{const x=info(f,r[3]),n=viewsOf(f,r[3]).filter(p=>p.img).length;return`<tr><td><a href="${esc(hrefR(f,r))}">${esc(r[0])}</a></td><td>${esc(typeOf(f,r))||'–'}</td><td class="n area">${x.area?num(x.area):'–'}</td><td class="n cap">${x.cap?num(x.cap):'–'}</td><td class="n">${n||'–'}</td></tr>`;}).join('')}</tbody>`).join('')}</table></div>
    <p class="note">โมเดลสร้างจากแบบ CAD ของแต่ละชั้น ความสูง วัสดุ และเฟอร์นิเจอร์บางส่วนเป็นค่าสมมติเพื่อการนำเสนอ</p></section>`;
}
$('project').addEventListener('input',e=>{if(!E())return;const a=D.about,f=e.target.closest('.fact');if(e.target.id==='at')a.text=e.target.value;else if(f)a.facts[+f.dataset.i][+e.target.dataset.c]=e.target.value;keep();status();});
$('project').addEventListener('click',e=>{if(!E())return;const d=e.target.closest('[data-del]');if(d)D.about.facts.splice(+d.closest('.fact').dataset.i,1);else if(e.target.closest('[data-add]'))D.about.facts.push(['','']);else return;keep();project();status();});

/* ---------- model page ---------- */
function model(){
  const f=floorOf(R.floor);
  if(now!==f.id){
    now=f.id;view='iso';ready=false;undo=[];openRooms.clear();
    /* a fresh frame per floor keeps the browser's Back button on the floor tabs */
    frame=document.createElement('iframe');frame.title='โมเดลสามมิติ '+f.name;frame.allow='clipboard-write; fullscreen';frame.src=f.src;$('stage').replaceChildren(frame);
  }
  tabs();settle();panelDraw();if(D)status();
}
function tabs(){$('tabs').innerHTML=[...st().floors].reverse().map(f=>`<button role="tab" id="t-${esc(f.id)}" data-id="${esc(f.id)}" aria-controls="stage" aria-selected="${f.id===now}" tabindex="${f.id===now?0:-1}">${esc(f.name)}</button>`).join('');}
$('tabs').onclick=e=>{const b=e.target.closest('button');if(b)open(b.dataset.id);};
$('tabs').onkeydown=e=>{const d=/ArrowDown|ArrowRight/.test(e.key)?-1:/ArrowUp|ArrowLeft/.test(e.key)?1:0;if(!d)return;e.preventDefault();const F=st().floors,n=F.length,f=F[(F.findIndex(f=>f.id===now)+d+n)%n];open(f.id);route();$('t-'+f.id).focus();};
/* bring model and picture sheet in line with the address */
function settle(){
  const f=fl(),p=list(f).find(p=>p.id===R.persp)||null,inside=!!p&&(E()||!!p.cam&&(R.inside||!p.img)),want=inside?p.id:'iso';
  if(want!==view){view=want;send({iso:'go',id:want,model:!E()});}
  const was=!$('sheet').hidden;
  if(p&&!inside&&!E())sheet(f,p);else{$('sheet').hidden=true;if(was&&!inside){send({iso:'fit'});(frame||document.body).focus?.();}}
  if(R.room&&!E())send({iso:'focus',id:R.room});
  $('home').hidden=E()||view==='iso';mark();
}
$('home').onclick=()=>open(now);

/* ---------- the picture of a room, over the model ---------- */
function sheet(f,p){
  const r=roomOf(f,p),V=r?viewsOf(f,r[3]):[p],all=shown(f).filter(x=>x.img),i=all.indexOf(p),x=r?info(f,r[3]):{},title=r?r[0]:p.name;
  const dl=[['ชั้น',f.name],['ประเภท',r?typeOf(f,r):guess(p.name)],['พื้นที่',x.area?num(x.area)+' ตร.ม.':''],['ความจุ',x.cap?num(x.cap)+' คน':'']].filter(d=>d[1]);
  $('sheet').innerHTML=`<div class="big"><button id="back" class="gold">กลับไปที่โมเดล</button><img src="${esc(pic(p.img))}" alt="${esc(p.name)}" style="background-image:url('${esc(small(p.img))}')">
    ${all.length>1?`<a class="prev" href="${esc(hrefP(f,all[(i-1+all.length)%all.length]))}" aria-label="ภาพก่อนหน้า">‹</a><a class="next" href="${esc(hrefP(f,all[(i+1)%all.length]))}" aria-label="ภาพถัดไป">›</a>`:''}</div>
   <div class="facts"><h2>${esc(title)}</h2>${p.name!==title?`<p class="sub">${esc(p.name)}</p>`:''}<dl>${dl.map(d=>`<div><dt>${d[0]}</dt><dd>${esc(d[1])}</dd></div>`).join('')}</dl>${x.note?`<p>${esc(x.note).replace(/\n/g,'<br>')}</p>`:''}
    ${V.length>1?`<h3>ภาพของห้องนี้</h3><div class="more">${V.map(v=>`<a href="${esc(hrefP(f,v))}" ${v===p?'aria-current="true"':''}>${v.img?img(v.img,v.name):'<span>มุมในโมเดล</span>'}</a>`).join('')}</div>`:''}
    <div class="row">${p.cam?`<a class="btn" href="#${esc(f.id)}-${esc(p.id)}-3d">ดูมุมนี้ในโมเดล 3D</a>`:''}<button class="line" id="full">ดูเต็มจอ</button></div></div>`;
  const first=$('sheet').hidden;$('sheet').hidden=false;$('back').onclick=()=>open(now);if(first)$('back').focus({preventScroll:true});
  $('full').onclick=()=>light(all.map(p=>{const r=roomOf(f,p);return{f,p,r,type:''};}),i);
}
addEventListener('keydown',e=>{if(R.page!=='model'||$('sheet').hidden||$('box').open||$('lg').open||/INPUT|SELECT|TEXTAREA/.test(e.target.tagName))return;
  if(e.key==='Escape')open(now);if(e.key==='ArrowRight')$('sheet').querySelector('.next')?.click();if(e.key==='ArrowLeft')$('sheet').querySelector('.prev')?.click();});
/* a chosen room: the model turns to it first, then its picture opens */
let gt;function enter(id,focus){const f=fl(),r=namesOf(f).find(r=>r[3]===id);if(!r)return;if(focus)send({iso:'focus',id});clearTimeout(gt);gt=setTimeout(()=>{if(R.page==='model'&&now===f.id)open(hrefR(f,r).slice(1));},calm?0:480);}

/* ---------- talking to the model ---------- */
const send=m=>{if(frame&&ready)frame.contentWindow.postMessage(m,'*');};
const persp=()=>shown(fl()).map(p=>({id:p.id,name:p.name,src:pic(p.img),cam:p.cam||null}));
const marks=()=>Object.fromEntries(names().map(r=>[r[3],{pic:viewsOf(fl(),r[3]).length>0}]));
const tell=()=>send({iso:'init',labels:fl().labels||baseLb[now]||null,persp:persp(),edit:E(),rooms:marks(),sel:R.room||''});
addEventListener('message',e=>{
  const m=e.data;if(!frame||e.source!==frame.contentWindow||!m)return;
  if(m.iso==='ready'){base[now]=m.base;baseLb[now]=m.labels.map((r,i)=>[r[0],r[1],r[2],'b'+i]);ready=true;view='iso';tell();settle();panelDraw();}
  if(m.iso==='areas'){areas[now]=m.areas||{};if(E())panelDraw();}
  if(m.iso==='room'&&!E()&&m.id)enter(String(m.id));
  if(m.iso==='view'&&m.id!==view){view=String(m.id);open(view==='iso'?now:now+'-'+view);}
  if(!E())return;
  if(m.iso==='labels'){
    undo.push(copy(names()));
    if(Array.isArray(m.labels))fl().labels=m.labels.map(r=>[String(r[0]).slice(0,120),+r[1],+r[2],/^\w{1,20}$/.test(r[3])?r[3]:newId()]);else delete fl().labels;
    keep();panelDraw();status();if(m.old){tell();toast('นำชื่อห้องที่เคยแก้ในเครื่องนี้มาใส่ให้แล้ว กดบันทึกเพื่อให้ทุกคนเห็น');}}
  if(m.iso==='aimed'&&Array.isArray(m.cam)&&m.cam.length===5&&m.cam.every(Number.isFinite)){
    const L=own();let p=L.find(p=>p.id===m.id);
    if(p)p.cam=m.cam;else{p={id:m.id,name:'มุมใหม่',img:'',cam:m.cam};L.push(p);}
    changed(p.id,true);}
});

/* ---------- side panel: visitors pick a room, the owner edits ---------- */
function panelDraw(){
  const f=fl();if(!f)return;$('own').hidden=!E();$('ph').textContent='Perspective '+f.name;
  $('pl').innerHTML=E()?(!ready?'<p>กำลังโหลด…</p>':ownerPanel(f)):viewPanel(f);mark();
}
function viewPanel(f){
  const L=namesOf(f),free=shown(f).filter(p=>(p.img||p.cam)&&!roomOf(f,p)),sel=R.room&&L.find(r=>r[3]===R.room);
  return`<h2>${esc(f.name)}</h2>${f.desc?`<p>${esc(f.desc)}</p>`:''}
   ${sel?`<div class="pickd"><h3>${esc(sel[0])}</h3><p>${esc(brief(f,sel))}</p>${info(f,sel[3]).note?`<p>${esc(info(f,sel[3]).note)}</p>`:''}<p>ห้องนี้ยังไม่มีภาพ Perspective</p></div>`:''}
   <ul class="rooms">${L.map(r=>{const p=viewsOf(f,r[3]).find(p=>p.img);return`<li><button data-room="${esc(r[3])}" class="${p?'':'no'}">${p?img(p.img):''}<span><b>${esc(r[0])}</b><small>${esc(brief(f,r))}</small></span></button></li>`;}).join('')}</ul>
   ${free.length?`<h3>ภาพอื่นในชั้นนี้</h3><ul class="rooms">${free.map(p=>`<li><a href="${esc(hrefP(f,p))}">${p.img?img(p.img):'<i></i>'}<span><b>${esc(p.name)}</b></span></a></li>`).join('')}</ul>`:''}
   <p class="note"><i class="dot"></i>ห้องสีทองในโมเดลมีภาพ Perspective</p>`;
}
function ownerPanel(f){
  const L=shown(f);
  return L.map((p,i)=>card(f,p,i,L.length)).join('')+hiddenList(f)+roomList(f)+
   `<section class="sec"><h2>ข้อมูลชั้น</h2><label>ชื่อชั้น<input data-fl="name" maxlength="60" value="${esc(f.name)}"></label><label>คำอธิบายชั้น<textarea data-fl="desc" rows="3" maxlength="600">${esc(f.desc)}</textarea></label></section>`;
}
function card(f,p,i,n){
  const id=esc(p.id),r=roomOf(f,p),t=p.img?img(p.img):'<span>มุมในโมเดล 3D</span>';
  return`<div class="card" data-p="${id}"><button data-a="see" aria-label="ดู ${esc(p.name)}">${t}</button>
   <input id="n-${id}" aria-label="ชื่อ Perspective" maxlength="80" value="${esc(p.name)}">
   <label class="in">อยู่ในห้อง<select data-a="room"><option value="">ไม่ผูกกับห้อง</option>${namesOf(f).map(x=>`<option value="${esc(x[3])}" ${r===x?'selected':''}>${esc(x[0])}</option>`).join('')}</select></label>
   <div class="tools"><button data-a="up" aria-label="เลื่อนขึ้น" ${i?'':'disabled'}>↑</button><button data-a="down" aria-label="เลื่อนลง" ${i<n-1?'':'disabled'}>↓</button><button data-a="hide">ซ่อน</button>
   <button data-a="img">${p.img?'เปลี่ยนภาพ':'ใส่ภาพ'}</button>${p.img&&p.cam?'<button data-a="noimg">เอาภาพออก</button>':''}<button data-a="aim">${p.cam?'ตั้งมุมใหม่':'ผูกกับมุมในโมเดล'}</button><button data-a="del" class="bad">ลบ</button></div></div>`;
}
/* hidden and removed perspectives stay out of the way, but can come back */
const gone=f=>f.persp?(base[f.id]||[]).filter(b=>!f.persp.some(p=>p.id===b.id)):[];
function hiddenList(f){
  const H=list(f).filter(p=>p.hidden),g=gone(f).length;if(!H.length&&!g)return'';
  return`<details id="hd" ${hidOpen?'open':''}><summary>ที่ซ่อนไว้ (${H.length})</summary>
   ${H.map(p=>`<div class="line1" data-p="${esc(p.id)}"><span>${esc(p.name)}</span><button data-a="hide">แสดง</button><button data-a="del" class="bad">ลบ</button></div>`).join('')}
   <div class="tools">${H.length>1?'<button data-x="purge" class="bad">ลบที่ซ่อนทั้งหมด</button>':''}${g?`<button data-x="back">เอามุมเดิมที่ลบไปกลับมา (${g})</button>`:''}</div></details>`;
}
function roomList(f){
  const A=areas[f.id]||{};
  return`<section class="sec"><h2>ห้องในชั้นนี้</h2><p>คลิกชื่อบนโมเดลเพื่อแก้ ลากเพื่อย้าย กด × เพื่อลบ หรือแก้จากรายการนี้</p><datalist id="tys">${[...new Set(TYPES.map(t=>t[1]))].map(t=>`<option>${t}</option>`).join('')}</datalist>
   ${names().map((r,i)=>{const x=info(f,r[3]),k=esc(r[3]),a=A[r[3]];return`<div class="rm" data-l="${i}"><div class="line1"><input id="l-${i}" data-n aria-label="ชื่อห้อง" maxlength="120" value="${esc(r[0])}"><button data-x="more" aria-expanded="${openRooms.has(r[3])}" aria-label="รายละเอียด ${esc(r[0])}">รายละเอียด</button></div>
     ${openRooms.has(r[3])?`<div class="det"><label>ประเภทห้อง<input data-k="type" list="tys" maxlength="60" placeholder="${esc(guess(r[0]))}" value="${esc(x.type)}"></label>
      <div class="two"><label>พื้นที่ (ตร.ม.)<input data-k="area" type="number" min="0" step="0.1" inputmode="decimal" value="${esc(x.area)}"></label><label>ความจุ (คน)<input data-k="cap" type="number" min="0" step="1" inputmode="numeric" value="${esc(x.cap)}"></label></div>
      ${a&&a!==x.area?`<button class="line" data-x="area">ใช้พื้นที่จากโมเดล ≈ ${num(a)} ตร.ม.</button>`:''}
      <label>รายละเอียดเพิ่มเติม<textarea data-k="note" rows="3" maxlength="1000">${esc(x.note)}</textarea></label>
      <div class="tools"><button data-x="roomimg">เพิ่มภาพของห้องนี้</button><button data-x="dl" class="bad" aria-label="ลบ ${esc(r[0])}">ลบห้อง</button></div></div>`:''}</div>`;}).join('')||'<p>ไม่มีชื่อห้องในชั้นนี้</p>'}
   <div class="tools"><button data-x="undo" ${undo.length?'':'disabled'}>เลิกทำ</button></div></section>`;
}
function setNames(L){fl().labels=L;keep();send({iso:'names',labels:L});send({iso:'rooms',rooms:marks()});}
const mark=()=>$('pl').querySelectorAll('[data-p]').forEach(c=>c.classList.toggle('on',c.dataset.p===view));
function panel(on){$('ed').hidden=!on;$('pb').setAttribute('aria-expanded',on);$('model').classList.toggle('withed',on);}
$('pb').onclick=()=>panel($('ed').hidden);
$('pl').addEventListener('click',e=>{const b=e.target.closest('[data-room]');if(b&&!E())enter(b.dataset.room,true);});
let over='';$('pl').addEventListener('pointerover',e=>{const b=e.target.closest('[data-room]'),id=b?b.dataset.room:R.room||'';if(!E()&&id!==over){over=id;send({iso:'rooms',rooms:marks(),sel:id});}});
$('pl').addEventListener('pointerleave',()=>{over='';if(!E())send({iso:'rooms',rooms:marks(),sel:R.room||''});});

/* ---------- editing (owner) ---------- */
const keep=()=>{try{dirty()?localStorage.setItem(DRAFT,JSON.stringify({d:D,shas})):localStorage.removeItem(DRAFT);}catch(e){}};
function status(m,bad){const d=dirty();$('st').className=bad?'bad':'';$('st').textContent=m||(PV?'ตัวอย่าง: แบบที่ผู้ชมจะเห็นหลังบันทึก':d?'ยังไม่ได้บันทึก คนอื่นยังเห็นแบบเดิม':'โหมดแก้ไข ทุกอย่างบันทึกแล้ว');$('sv').disabled=busy||!d;$('cx').textContent=d?'ทิ้งการแก้ไข':'ปิดโหมดแก้ไข';}
function changed(id,see){keep();panelDraw();status();send({iso:'persp',persp:persp()});send({iso:'rooms',rooms:marks()});if(see){view=id;send({iso:'go',id});mark();history.replaceState(null,'','#'+now+'-'+id);R=parse(now+'-'+id);$('n-'+id)?.scrollIntoView({block:'center'});}}
function mode(){$('edf').hidden=!D;document.body.classList.toggle('editing',E());$('pv').setAttribute('aria-pressed',PV);$('pv').textContent=PV?'กลับไปแก้ไข':'ดูตัวอย่าง';$('eb').hidden=!!D||!token;
  if(now){view='iso';tell();send({iso:'go',id:'iso'});}route();}
async function edit(on){
  if(busy)return;
  D=on?copy(S):null;PV=false;shas={};
  try{if(on){const w=JSON.parse(localStorage.getItem(DRAFT));if(w&&w.d.rev===S.rev&&Array.isArray(w.d.floors)){
      for(const[p,s]of Object.entries(w.shas))if(!p.startsWith('thumb/'))urls[p]=URL.createObjectURL(new Blob([bytes((await api('/git/blobs/'+s)).content)]));
      D=norm(w.d);shas=w.shas;toast('เปิดงานที่แก้ค้างไว้ให้แล้ว');}}
    else localStorage.removeItem(DRAFT);}catch(e){D=on?copy(S):null;shas={};}
  if(on)panel(true);mode();
}
$('pv').onclick=()=>{if(busy)return;PV=!PV;mode();};
/* second click confirms */
function sure(b,label){if(b.dataset.sure)return true;const old=b.textContent;b.dataset.sure=1;b.textContent=label;setTimeout(()=>{delete b.dataset.sure;if(b.isConnected&&b.textContent===label)b.textContent=old;},3500);return false;}
const newId=()=>'p'+Math.random().toString(36).slice(2,9);
$('pl').addEventListener('toggle',e=>{if(e.target.id==='hd')hidOpen=e.target.open;},true);
$('pl').addEventListener('focusin',e=>{const r=e.target.closest('[data-l]');if(E()&&r){if(view!=='iso')open(now);send({iso:'hl',i:+r.dataset.l});}});
$('pl').addEventListener('focusout',e=>{if(E()&&e.target.closest('[data-l]'))send({iso:'hl',i:-1});});
/* a name is saved when the field is left; an emptied one is removed */
$('pl').addEventListener('change',e=>{if(!E())return;const r=e.target.closest('[data-l]');
  if(e.target.matches('[data-fl=name]')){if(!e.target.value.trim())fl().name=S.floors.find(f=>f.id===now).name;keep();tabs();panelDraw();status();return;}
  if(e.target.matches('[data-a=room]')){own().find(p=>p.id===e.target.closest('[data-p]').dataset.p).room=e.target.value;keep();status();send({iso:'rooms',rooms:marks()});return;}
  if(!r||!e.target.matches('[data-n]'))return;const L=copy(names()),i=+r.dataset.l,t=e.target.value.trim();undo.push(copy(L));
  if(t)L[i][0]=t;else L.splice(i,1);setNames(L);status();if(t)$('pl').querySelector('[data-x=undo]').disabled=false;else panelDraw();});
$('pl').addEventListener('input',e=>{if(!E())return;const t=e.target,c=t.closest('[data-p]'),r=t.closest('[data-l]');
  if(t.dataset.fl)fl()[t.dataset.fl]=t.value;
  else if(t.dataset.k&&r){const id=names()[+r.dataset.l][3],x=fl().info[id]=fl().info[id]||{},v=t.type==='number'?Math.max(0,+t.value)||'':t.value;if(v==='')delete x[t.dataset.k];else x[t.dataset.k]=v;if(!Object.keys(x).length)delete fl().info[id];}
  else if(c&&t.matches('input')){own().find(p=>p.id===c.dataset.p).name=t.value;send({iso:'persp',persp:persp()});}
  else return;keep();status();});
$('pl').addEventListener('click',e=>{
  const t=e.target.closest('[data-x]');if(!E()||!t||busy)return;const x=t.dataset.x,row=t.closest('[data-l]'),id=row&&names()[+row.dataset.l][3];
  if(x==='more'){openRooms.has(id)?openRooms.delete(id):openRooms.add(id);panelDraw();$('pl').querySelector(`[data-l="${row.dataset.l}"] [data-x=more]`).focus();}
  if(x==='area'){(fl().info[id]=fl().info[id]||{}).area=areas[now][id];keep();panelDraw();status();}
  if(x==='roomimg'){target='';toRoom=id;$('fi').multiple=true;$('fi').click();}
  if(x==='dl'){const L=copy(names());undo.push(copy(L));L.splice(+row.dataset.l,1);setNames(L);panelDraw();status();}
  if(x==='undo'&&undo.length){setNames(undo.pop());panelDraw();status();}
  if(x==='purge'&&sure(t,'กดอีกครั้งเพื่อลบทั้งหมด')){const f=fl();own();f.persp=f.persp.filter(p=>!p.hidden);changed();}
  if(x==='back'){const f=fl();f.persp.push(...copy(gone(f)).map(p=>({...p,hidden:true})));hidOpen=true;changed();}
});
$('pl').addEventListener('click',e=>{
  const t=e.target.closest('button[data-a]');if(!E()||!t||busy)return;const id=t.closest('[data-p]').dataset.p,a=t.dataset.a;
  if(a==='see'){open(now+'-'+id);return;}
  if(a==='img'){target=id;toRoom='';$('fi').multiple=false;$('fi').click();return;}
  if(a==='aim'){send({iso:'aim',id});return;}
  if(a==='del'&&!sure(t,'กดอีกครั้งเพื่อลบ'))return;
  const L=own(),i=L.findIndex(p=>p.id===id),p=L[i];
  if(a==='up'||a==='down'){const d=a==='up'?-1:1;let k=i+d;while(L[k]&&L[k].hidden)k+=d;if(L[k])[L[k],L[i]]=[p,L[k]];}
  if(a==='hide'){if(p.hidden)delete p.hidden;else p.hidden=true;}
  if(a==='noimg')p.img='';
  if(a==='del')L.splice(i,1);
  changed();
});
$('ai').onclick=()=>{if(busy||!ready)return;target='';toRoom='';$('fi').multiple=true;$('fi').click();};
$('am').onclick=()=>{if(!busy)send({iso:'aim',id:newId()});};
$('fi').onchange=async()=>{
  const files=[...$('fi').files];$('fi').value='';if(!files.length||!D)return;
  const floor=now,L=own(),to=target,room=toRoom;let last='',err='';busy=true;
  for(const[i,file]of files.entries()){
    status(`กำลังอัปโหลดภาพ ${i+1}/${files.length}…`);
    try{const{full:b,tiny}=await shrink(file),id='img/'+newId()+Date.now().toString(36)+'.'+({'image/png':'png','image/webp':'webp'}[b.type]||'jpg');
      const up=async x=>(await api('/git/blobs',{content:await b64(x),encoding:'base64'})).sha;
      shas[id]=await up(b);if(tiny)shas[thumbPath(id)]=await up(tiny);urls[id]=URL.createObjectURL(b);
      const p=to&&L.find(p=>p.id===to);
      if(p){p.img=id;last=p.id;}else{last=newId();const n={id:last,name:file.name.replace(/\.[^.]+$/,'').slice(0,80)||'Perspective ใหม่',img:id};if(room)n.room=room;L.push(n);}
    }catch(e){err='อัปโหลดไม่สำเร็จ: '+WHY(e);}
  }
  busy=false;if(floor===now)changed(last,!!last);else keep();status(err,!!err);if(err)toast(err,true);
};
/* big renders are resized before upload so the page stays quick; lists use a 640 px version */
async function shrink(file){
  let bm;try{bm=await createImageBitmap(file);}catch(e){throw Error('เปิดไฟล์นี้ไม่ได้ ใช้ไฟล์ JPG, PNG หรือ WebP');}
  const draw=(k,type,q)=>{const c=document.createElement('canvas');c.width=Math.max(1,Math.round(bm.width*k));c.height=Math.max(1,Math.round(bm.height*k));
    const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.imageSmoothingQuality='high';g.drawImage(bm,0,0,c.width,c.height);return new Promise(r=>c.toBlob(r,type,q));};
  const tiny=await draw(Math.min(1,640/bm.width),'image/webp',.8),k=Math.min(1,3200/Math.max(bm.width,bm.height));
  if(k===1&&file.size<1.5e6&&/jpeg|png|webp/.test(file.type))return{full:file,tiny};
  const full=await draw(k,'image/webp',.9);if(!full)throw Error('ย่อภาพไม่สำเร็จ');return{full,tiny};
}
$('cx').onclick=()=>{if(!busy&&(!dirty()||sure($('cx'),'กดอีกครั้งเพื่อทิ้ง')))edit(false);};
$('eb').onclick=()=>edit(true);

/* ---------- save: one commit with data.json, new pictures, and without the pictures no longer used ---------- */
$('sv').onclick=async()=>{
  if(busy||!dirty())return;
  const n=copy(D);n.rev=(S.rev||0)+1;n.floors.forEach(f=>{f.name=f.name.trim()||S.floors.find(x=>x.id===f.id).name;(f.persp||[]).forEach(p=>p.name=p.name.trim()||'ไม่มีชื่อ');});n.about.facts=n.about.facts.filter(x=>x[0].trim()||x[1].trim());
  busy=true;status('กำลังบันทึก…');
  try{
    const head=(await api('/git/ref/heads/'+branch)).object.sha;
    if((await remote(head)).rev!==S.rev)throw Error('เว็บถูกแก้จากเครื่องอื่นไปแล้ว จดสิ่งที่แก้ไว้ก่อน แล้วรีเฟรชเพื่อแก้จากเวอร์ชันล่าสุด (งานที่ยังไม่บันทึกในหน้านี้จะหายไป)');
    const used=uploads(n),item=(path,x)=>({path,mode:'100644',type:'blob',...x}),root=(await api('/git/commits/'+head)).tree.sha;
    const there=new Set((await api('/git/trees/'+root+'?recursive=1')).tree.map(t=>t.path)),drop=uploads(S).filter(p=>!used.includes(p)).flatMap(p=>[p,thumbPath(p)]).filter(p=>there.has(p));
    const tree=await api('/git/trees',{base_tree:root,tree:[item('data.json',{content:JSON.stringify(n,null,1)}),
      ...used.flatMap(p=>[p,thumbPath(p)]).filter(p=>shas[p]).map(p=>item(p,{sha:shas[p]})),...drop.map(p=>item(p,{sha:null}))]});
    const c=await api('/git/commits',{message:'แก้ไขเว็บ ครั้งที่ '+n.rev,tree:tree.sha,parents:[head]});
    await api('/git/refs/heads/'+branch,{sha:c.sha},'PATCH');
    S=n;D=copy(n);shas={};keep();busy=false;draw();status();toast('บันทึกสำเร็จ กำลังเผยแพร่ คนอื่นจะเห็นในอีกประมาณ 1–2 นาที');watch(n.rev);
  }catch(e){busy=false;const m='บันทึกไม่สำเร็จ: '+WHY(e);status(m,true);toast(m,true);}
};
/* tell the owner when the public site really shows the new version */
async function watch(rev){for(let i=0;i<24;i++){await new Promise(r=>setTimeout(r,10000));if(S.rev!==rev)return;
  try{if((await (await fetch('data.json?'+Date.now(),{cache:'no-store'})).json()).rev>=rev){toast('เว็บจริงอัปเดตแล้ว ทุกคนเห็นเวอร์ชันใหม่');return;}}catch(e){}}}

/* ---------- owner sign-in ---------- */
function signIn(){if(D)return;if(token&&!$('eb').hidden)return void edit(true);$('le').textContent=REPO?'':'เว็บนี้ยังไม่ได้อยู่บน GitHub Pages จึงยังเข้าสู่ระบบไม่ได้';$('lb').disabled=!REPO;if(!$('lg').open)$('lg').showModal();}
$('lx').onclick=()=>$('lg').close();$('lg').onclose=()=>{$('tk').value='';$('tk').type='password';$('sh').checked=false;};
$('sh').onchange=()=>$('tk').type=$('sh').checked?'text':'password';$('tk').oninput=()=>$('le').textContent='';
$('lf').onsubmit=async e=>{e.preventDefault();
  /* whatever was copied along with the token is ignored */
  const m=$('tk').value.match(/github_pat_\w+|gh[a-z]_\w+/);if(!m){$('le').textContent='ข้อความนี้ไม่ใช่รหัส token รหัสที่ถูกต้องขึ้นต้นด้วย github_pat_ และยาวมาก กดปุ่มคัดลอกข้างรหัสใน GitHub แล้ววางใหม่';return;}
  token=m[0];$('lb').disabled=true;$('le').textContent='';
  try{await connect();const r=$('rm').checked;try{await keepToken(r);}catch(x){}$('lg').close();edit(true);}
  catch(x){forget();$('le').textContent=WHY(x);}$('lb').disabled=false;};
$('lo').onclick=async()=>{if(busy||dirty()&&!sure($('lo'),'ทิ้งงานที่ยังไม่บันทึกแล้วออก'))return;forget();await edit(false);toast('ออกจากระบบแล้ว');};

/* ---------- start ---------- */
panel(innerWidth>820);route();
await loadToken();
if(token&&REPO)try{await connect();$('eb').hidden=!!D;}catch(e){if(e.status===401){forget();toast('รหัส GitHub หมดอายุแล้ว เปิดเว็บด้วย #edit เพื่อใส่รหัสใหม่',true);}}
})();
