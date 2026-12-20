/* Viewer + owner editor for GitHub Pages.
   data.json holds floors, room names and perspectives; pictures added by the owner are in img/.
   The owner signs in with a GitHub token (open the site with #edit). Saving makes one commit through GitHub's API,
   so GitHub itself decides who may change the site. A floor without "persp" uses the list built into its model. */
(async()=>{
const $=id=>document.getElementById(id),copy=x=>JSON.parse(JSON.stringify(x));
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const published=await (await fetch('data.json',{cache:'no-cache'})).json();
let S=published;                                     // what is saved
/* ---------- GitHub ---------- */
const REPO=(()=>{const m=document.querySelector('meta[name=github-repo]').content.trim();if(m)return m;
  const u=location.hostname.match(/^([\w-]+)\.github\.io$/i);return u?u[1]+'/'+(location.pathname.split('/').filter(x=>x&&!x.endsWith('.html'))[0]||location.hostname):'';})();
const TK='iso-github-token';let token='',branch='main';
try{token=sessionStorage.getItem(TK)||localStorage.getItem(TK)||'';}catch(e){}
async function api(path,body,method){
  const r=await fetch('https://api.github.com/repos/'+REPO+path,{method:method||(body?'POST':'GET'),cache:'no-store',
    headers:{Accept:'application/vnd.github+json',Authorization:'Bearer '+token},body:body?JSON.stringify(body):undefined});
  if(!r.ok)throw Object.assign(Error('GitHub '+r.status),{status:r.status});return r.json();
}
const bytes=b64=>Uint8Array.from(atob(b64.replace(/\s/g,'')),c=>c.charCodeAt(0));
const remote=async ref=>JSON.parse(new TextDecoder().decode(bytes((await api('/contents/data.json?ref='+ref)).content)));
const b64=blob=>new Promise((r,j)=>{const f=new FileReader();f.onload=()=>r(f.result.split(',')[1]);f.onerror=()=>j(Error('อ่านไฟล์ไม่ได้'));f.readAsDataURL(blob);});
const uploads=d=>[...new Set(d.floors.flatMap(f=>(f.persp||[]).map(p=>p.img)).filter(i=>/^img\//.test(i||'')))];
const live=new Set(uploads(published));              // pictures the public site already serves
let shas={};                                         // pictures uploaded but not yet committed: path -> git blob
const WHY=e=>e.status===401?'รหัสไม่ถูกต้องหรือหมดอายุ':e.status===403||e.status===404?'รหัสนี้ไม่มีสิทธิ์แก้เว็บนี้ ต้องเลือก repository นี้ และให้สิทธิ์ Contents แบบ Read and write':e.status===409||e.status===422?'มีการบันทึกจากที่อื่นพร้อมกัน ลองใหม่อีกครั้ง':e.status?'GitHub ขัดข้อง ('+e.status+') ลองใหม่อีกครั้ง':e.message==='Failed to fetch'?'ต่ออินเทอร์เน็ตไม่ได้':e.message;
async function connect(){const r=await api('');if(!r.permissions?.push)throw Object.assign(Error(),{status:403});branch=r.default_branch;S=await remote(branch);}
function forget(){token='';try{localStorage.removeItem(TK);sessionStorage.removeItem(TK);}catch(e){}$('eb').hidden=true;}
let D=null;                                          // the owner's draft while editing
let now='',view='iso',frame=null,ready=false,busy=false,target='';
const base={},baseLb={},urls={},DRAFT='iso-draft';
let undo=[],hidOpen=false;                           // earlier room-name lists of this floor
const st=()=>D||S,fl=()=>st().floors.find(f=>f.id===now),dirty=()=>!!D&&JSON.stringify(D)!==JSON.stringify(S);
const list=f=>f.persp||base[f.id]||[],names=()=>fl().labels||baseLb[now]||[];
const own=()=>{const f=fl();if(!f.persp)f.persp=copy(base[f.id]||[]);return f.persp;};
/* a picture is a file of this site: lounge.webp, or img/... for the owner's uploads */
const pic=i=>!/^(img\/)?[\w-]+\.(webp|jpg|png)$/.test(i||'')?'':urls[i]||(/^img\//.test(i)&&!live.has(i)?`https://raw.githubusercontent.com/${REPO}/${branch}/${i}`:i);

let tt;function toast(m){$('toast').textContent=m;$('toast').hidden=false;clearTimeout(tt);tt=setTimeout(()=>$('toast').hidden=true,4500);}

/* ---------- floors ---------- */
$('tabs').innerHTML=S.floors.map(f=>`<button role="tab" id="t-${esc(f.id)}" data-id="${esc(f.id)}" aria-controls="stage">${esc(f.name)}</button>`).join('');
function go(h){
  if(h==='edit'){if(!now)go('');history.replaceState(null,'','#'+now);signIn();return;}
  const[id,v]=h.split('-'),f=S.floors.find(f=>f.id===id)||S.floors[0],want=v||'iso';
  if(now===f.id){if(want!==view)send({iso:'go',id:want});return;}
  now=f.id;view=want;ready=false;undo=[];
  /* a fresh frame per floor keeps the browser's Back button on the floor tabs */
  frame=document.createElement('iframe');frame.title='โมเดลสามมิติ '+f.name;frame.allow='clipboard-write; fullscreen';frame.src=f.src;$('stage').replaceChildren(frame);
  S.floors.forEach(x=>{const b=$('t-'+x.id),on=x===f;b.setAttribute('aria-selected',on);b.tabIndex=on?0:-1;});
  draw();
}
const open=id=>{location.hash=id;go(id);};
$('tabs').onclick=e=>{const b=e.target.closest('button');if(b)open(b.dataset.id);};
$('tabs').onkeydown=e=>{const d=e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:0;if(!d)return;const n=S.floors.length,f=S.floors[(S.floors.findIndex(f=>f.id===now)+d+n)%n];open(f.id);$('t-'+f.id).focus();};
addEventListener('hashchange',()=>go(location.hash.slice(1)));

/* ---------- talking to the model ---------- */
const send=m=>{if(frame&&ready)frame.contentWindow.postMessage(m,'*');};
const persp=()=>list(fl()).filter(p=>!p.hidden).map(p=>({id:p.id,name:p.name,src:pic(p.img),cam:p.cam||null}));
const tell=()=>send({iso:'init',labels:fl().labels||null,persp:persp(),edit:!!D});
addEventListener('message',e=>{
  const m=e.data;if(!frame||e.source!==frame.contentWindow||!m)return;
  if(m.iso==='ready'){base[now]=m.base;baseLb[now]=m.labels;ready=true;const v=view;tell();if(v!=='iso')send({iso:'go',id:v});draw();}
  if(m.iso==='view'&&m.id!==view){view=String(m.id);const h=view==='iso'?now:now+'-'+view;if(location.hash.slice(1)!==h)location.hash=h;mark();}
  if(!D)return;
  if(m.iso==='labels'){
    undo.push(copy(names()));
    if(Array.isArray(m.labels))fl().labels=m.labels.map(r=>[String(r[0]).slice(0,120),+r[1],+r[2]]);else delete fl().labels;
    keep();draw();if(m.old)toast('นำชื่อห้องที่เคยแก้ในเครื่องนี้มาใส่ให้แล้ว กดบันทึกเพื่อให้ทุกคนเห็น');}
  if(m.iso==='aimed'&&Array.isArray(m.cam)&&m.cam.length===5&&m.cam.every(Number.isFinite)){
    const L=own();let p=L.find(p=>p.id===m.id);
    if(p)p.cam=m.cam;else{p={id:m.id,name:'มุมใหม่',img:'',cam:m.cam};L.push(p);}
    changed(p.id,true);}
});

/* ---------- the perspective panel: everyone picks, the owner also edits ---------- */
function draw(){
  const f=fl(),L=list(f).filter(p=>!p.hidden);
  $('ph').textContent='Perspective '+f.name;$('own').hidden=$('edf').hidden=!D;
  $('pl').innerHTML=!ready?'<p>กำลังโหลด…</p>':(D?'':card({id:'iso',name:'ภาพรวมทั้งชั้น'}))+L.map((p,i)=>card(p,i,L.length)).join('')+(D?hiddenList(f)+nameList():'');
  mark();if(D)status();
}
function card(p,i,n){
  const t=p.img?`<img src="${esc(pic(p.img))}" alt="" loading="lazy">`:`<span>${p.id==='iso'?'โมเดลทั้งชั้น':'มุมในโมเดล 3D'}</span>`,id=esc(p.id);
  if(!D)return`<button class="card" data-p="${id}" data-a="see">${t}<b>${esc(p.name)}</b></button>`;
  return`<div class="card" data-p="${id}"><button data-a="see" aria-label="ดู ${esc(p.name)}">${t}</button>
   <input id="n-${id}" aria-label="ชื่อ Perspective" maxlength="80" value="${esc(p.name)}">
   <div class="tools"><button data-a="up" aria-label="เลื่อนขึ้น" ${i?'':'disabled'}>↑</button><button data-a="down" aria-label="เลื่อนลง" ${i<n-1?'':'disabled'}>↓</button><button data-a="hide">ซ่อน</button>
   <button data-a="img">${p.img?'เปลี่ยนภาพ':'ใส่ภาพ'}</button>${p.img&&p.cam?'<button data-a="noimg">เอาภาพออก</button>':''}<button data-a="aim">${p.cam?'ตั้งมุมใหม่':'ผูกกับมุมในโมเดล'}</button><button data-a="del" class="del">ลบ</button></div></div>`;
}
/* hidden and removed perspectives stay out of the way, but can come back */
const gone=f=>f.persp?(base[f.id]||[]).filter(b=>!f.persp.some(p=>p.id===b.id)):[];
function hiddenList(f){
  const H=list(f).filter(p=>p.hidden),g=gone(f).length;if(!H.length&&!g)return'';
  return`<details id="hd" ${hidOpen?'open':''}><summary>ที่ซ่อนไว้ (${H.length})</summary>
   ${H.map(p=>`<div class="line1" data-p="${esc(p.id)}"><span>${esc(p.name)}</span><button data-a="hide">แสดง</button><button data-a="del" class="del">ลบ</button></div>`).join('')}
   <div class="tools">${H.length>1?'<button data-x="purge" class="del">ลบที่ซ่อนทั้งหมด</button>':''}${g?`<button data-x="back">เอามุมเดิมที่ลบไปกลับมา (${g})</button>`:''}</div></details>`;
}
function nameList(){
  return`<section id="nm"><h2>ชื่อห้องบนโมเดล</h2><p>คลิกชื่อบนโมเดลเพื่อแก้ ลากเพื่อย้าย กด × เพื่อลบ หรือแก้จากรายการนี้</p>
   ${names().map((r,i)=>`<div class="line1" data-l="${i}"><input id="l-${i}" aria-label="ชื่อห้อง" maxlength="120" value="${esc(r[0])}"><button data-x="dl" class="del" aria-label="ลบ ${esc(r[0])}">ลบ</button></div>`).join('')||'<p>ไม่มีชื่อห้องในชั้นนี้</p>'}
   <div class="tools"><button data-x="undo" ${undo.length?'':'disabled'}>เลิกทำ</button></div></section>`;
}
function setNames(L){fl().labels=L;keep();send({iso:'names',labels:L});}
const mark=()=>$('pl').querySelectorAll('[data-p]').forEach(c=>c.classList.toggle('on',c.dataset.p===view));
function panel(on){$('ed').hidden=!on;$('pb').setAttribute('aria-expanded',on);}
$('pb').onclick=()=>panel($('ed').hidden);

/* ---------- editing (owner) ---------- */
const keep=()=>{try{dirty()?localStorage.setItem(DRAFT,JSON.stringify({d:D,shas})):localStorage.removeItem(DRAFT);}catch(e){}};
function status(m,bad){const d=dirty();$('st').className=bad?'bad':'';$('st').textContent=m||(d?'ยังไม่ได้บันทึก คนอื่นยังเห็นแบบเดิม':'ทุกอย่างบันทึกแล้ว');$('sv').disabled=busy||!d;$('cx').textContent=d?'ทิ้งการแก้ไข':'ปิดโหมดแก้ไข';}
function changed(id,see){keep();draw();send({iso:'persp',persp:persp()});if(see){send({iso:'go',id});$('n-'+id)?.scrollIntoView({block:'center'});}}
async function edit(on){
  if(busy)return;
  D=on?copy(S):null;shas={};
  try{if(on){const w=JSON.parse(localStorage.getItem(DRAFT));if(w&&w.d.rev===S.rev&&Array.isArray(w.d.floors)){
      for(const[p,s]of Object.entries(w.shas))urls[p]=URL.createObjectURL(new Blob([bytes((await api('/git/blobs/'+s)).content)]));
      D=w.d;shas=w.shas;toast('เปิดงานที่แก้ค้างไว้ให้แล้ว');}}
    else localStorage.removeItem(DRAFT);}catch(e){D=on?copy(S):null;shas={};}
  $('eb').hidden=on||!token;if(on)panel(true);draw();tell();
}
/* second click confirms */
function sure(b,label){if(b.dataset.sure)return true;const old=b.textContent;b.dataset.sure=1;b.textContent=label;setTimeout(()=>{delete b.dataset.sure;if(b.isConnected&&b.textContent===label)b.textContent=old;},3500);return false;}
const newId=()=>'p'+Math.random().toString(36).slice(2,9);
$('pl').addEventListener('toggle',e=>{if(e.target.id==='hd')hidOpen=e.target.open;},true);
$('pl').addEventListener('focusin',e=>{const r=e.target.closest('[data-l]');if(D&&r){if(view!=='iso')send({iso:'go',id:'iso'});send({iso:'hl',i:+r.dataset.l});}});
$('pl').addEventListener('focusout',e=>{if(!e.target.closest('[data-l]'))return;send({iso:'hl',i:-1});});
/* a name is saved when the field is left; an emptied one is removed */
$('pl').addEventListener('change',e=>{const r=e.target.closest('[data-l]');if(!D||!r)return;const L=copy(names()),i=+r.dataset.l,t=e.target.value.trim();undo.push(copy(L));
  if(t)L[i][0]=t;else L.splice(i,1);setNames(L);if(t){status();$('pl').querySelector('[data-x=undo]').disabled=false;}else draw();});
$('pl').addEventListener('click',e=>{
  const t=e.target.closest('[data-x]');if(!D||!t||busy)return;const x=t.dataset.x;
  if(x==='dl'){const L=copy(names());undo.push(copy(L));L.splice(+t.closest('[data-l]').dataset.l,1);setNames(L);draw();}
  if(x==='undo'&&undo.length){setNames(undo.pop());draw();}
  if(x==='purge'&&sure(t,'กดอีกครั้งเพื่อลบทั้งหมด')){const f=fl();own();f.persp=f.persp.filter(p=>!p.hidden);changed();}
  if(x==='back'){const f=fl();f.persp.push(...copy(gone(f)).map(p=>({...p,hidden:true})));hidOpen=true;changed();}
});
$('pl').addEventListener('input',e=>{const c=e.target.closest('[data-p]');if(!D||!c)return;own().find(p=>p.id===c.dataset.p).name=e.target.value;keep();status();send({iso:'persp',persp:persp()});});
$('pl').addEventListener('click',e=>{
  const t=e.target.closest('[data-a]');if(!t||busy)return;const id=t.closest('[data-p]').dataset.p,a=t.dataset.a;
  if(a==='see'){send({iso:'go',id});if(innerWidth<=820&&!D)panel(false);return;}
  if(!D)return;
  if(a==='img'){target=id;$('fi').multiple=false;$('fi').click();return;}
  if(a==='aim'){send({iso:'aim',id});return;}
  if(a==='del'&&!sure(t,'กดอีกครั้งเพื่อลบ'))return;
  const L=own(),i=L.findIndex(p=>p.id===id),p=L[i];
  if(a==='up'||a==='down'){const d=a==='up'?-1:1;let k=i+d;while(L[k]&&L[k].hidden)k+=d;if(L[k])[L[k],L[i]]=[p,L[k]];}
  if(a==='hide'){if(p.hidden)delete p.hidden;else p.hidden=true;}
  if(a==='noimg')p.img='';
  if(a==='del')L.splice(i,1);
  changed();
});
$('ai').onclick=()=>{if(busy||!ready)return;target='';$('fi').multiple=true;$('fi').click();};
$('am').onclick=()=>{if(!busy)send({iso:'aim',id:newId()});};
$('fi').onchange=async()=>{
  const files=[...$('fi').files];$('fi').value='';if(!files.length||!D)return;
  const floor=now,L=own(),to=target;let last='',err='';busy=true;
  for(const[i,file]of files.entries()){
    status(`กำลังอัปโหลดภาพ ${i+1}/${files.length}…`);
    try{const b=await shrink(file),r={id:'img/'+newId()+Date.now().toString(36)+'.'+({'image/png':'png','image/webp':'webp'}[b.type]||'jpg')};
      shas[r.id]=(await api('/git/blobs',{content:await b64(b),encoding:'base64'})).sha;urls[r.id]=URL.createObjectURL(b);
      const p=to&&L.find(p=>p.id===to);
      if(p){p.img=r.id;last=p.id;}else{last=newId();L.push({id:last,name:file.name.replace(/\.[^.]+$/,'').slice(0,80)||'Perspective ใหม่',img:r.id});}
    }catch(e){err='อัปโหลดไม่สำเร็จ: '+WHY(e);}
  }
  busy=false;if(floor===now)changed(last,!!last);else keep();status(err,!!err);
};
/* big renders are resized before upload so the page stays quick */
async function shrink(file){
  let bm;try{bm=await createImageBitmap(file);}catch(e){throw Error('เปิดไฟล์นี้ไม่ได้ ใช้ไฟล์ JPG, PNG หรือ WebP');}
  const k=Math.min(1,3200/Math.max(bm.width,bm.height));if(k===1&&file.size<3e6&&/jpeg|png|webp/.test(file.type))return file;
  const c=document.createElement('canvas');c.width=Math.round(bm.width*k);c.height=Math.round(bm.height*k);
  const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.drawImage(bm,0,0,c.width,c.height);
  return new Promise((r,j)=>c.toBlob(b=>b?r(b):j(Error('ย่อภาพไม่สำเร็จ')),'image/jpeg',.9));
}
$('cx').onclick=()=>{if(!busy&&(!dirty()||sure($('cx'),'กดอีกครั้งเพื่อทิ้ง')))edit(false);};
$('eb').onclick=()=>edit(true);

/* ---------- save: one commit with data.json, new pictures, and without the pictures no longer used ---------- */
$('sv').onclick=async()=>{
  if(busy||!dirty())return;
  const n=copy(D);n.rev=(S.rev||0)+1;n.floors.forEach(f=>(f.persp||[]).forEach(p=>p.name=p.name.trim()||'ไม่มีชื่อ'));
  busy=true;status('กำลังบันทึก…');
  try{
    const head=(await api('/git/ref/heads/'+branch)).object.sha;
    if((await remote(head)).rev!==S.rev)throw Error('เว็บถูกแก้จากเครื่องอื่นไปแล้ว จดสิ่งที่แก้ไว้ก่อน แล้วรีเฟรชเพื่อแก้จากเวอร์ชันล่าสุด (งานที่ยังไม่บันทึกในหน้านี้จะหายไป)');
    const used=uploads(n),item=(path,x)=>({path,mode:'100644',type:'blob',...x});
    const tree=await api('/git/trees',{base_tree:(await api('/git/commits/'+head)).tree.sha,tree:[item('data.json',{content:JSON.stringify(n,null,1)}),
      ...used.filter(p=>shas[p]).map(p=>item(p,{sha:shas[p]})),...uploads(S).filter(p=>!used.includes(p)).map(p=>item(p,{sha:null}))]});
    const c=await api('/git/commits',{message:'แก้ไขเว็บ ครั้งที่ '+n.rev,tree:tree.sha,parents:[head]});
    await api('/git/refs/heads/'+branch,{sha:c.sha},'PATCH');
    S=n;D=copy(n);shas={};keep();busy=false;draw();toast('บันทึกแล้ว คนอื่นจะเห็นในอีกประมาณ 1–2 นาที');
  }catch(e){busy=false;status('บันทึกไม่สำเร็จ: '+WHY(e),true);}
};

/* ---------- owner sign-in ---------- */
function signIn(){if(D)return;if(token&&!$('eb').hidden)return void edit(true);$('le').textContent=REPO?'':'เว็บนี้ยังไม่ได้อยู่บน GitHub Pages จึงยังเข้าสู่ระบบไม่ได้';$('lb').disabled=!REPO;if(!$('lg').open)$('lg').showModal();}
$('lx').onclick=()=>$('lg').close();
$('lf').onsubmit=async e=>{e.preventDefault();token=$('tk').value.trim();$('lb').disabled=true;$('le').textContent='';
  try{await connect();try{($('rm').checked?localStorage:sessionStorage).setItem(TK,token);}catch(x){}$('tk').value='';$('lg').close();edit(true);}
  catch(x){forget();$('le').textContent=WHY(x);}$('lb').disabled=false;};
$('lo').onclick=async()=>{if(busy||dirty()&&!sure($('lo'),'ทิ้งงานที่ยังไม่บันทึกแล้วออก'))return;forget();await edit(false);toast('ออกจากระบบแล้ว');};

/* ---------- start ---------- */
let wrong='';
if(token&&REPO)try{await connect();$('eb').hidden=false;}catch(e){if(e.status===401){forget();wrong='รหัส GitHub หมดอายุแล้ว เปิดเว็บด้วย #edit เพื่อใส่รหัสใหม่';}}
panel(innerWidth>1100);go(location.hash.slice(1));if(wrong)toast(wrong);
})();