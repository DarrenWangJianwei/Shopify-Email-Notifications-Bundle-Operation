let state,csrf='',pending=false;
const el=id=>document.getElementById(id),selected=()=>state?.workers.find(w=>w.id===el('worker').value);
function options(id,items,value,label){const previous=el(id).value;el(id).replaceChildren(...items.map(x=>{const o=document.createElement('option');o.value=value(x);o.textContent=label(x);return o;}));if(items.some(x=>value(x)===previous))el(id).value=previous;}
function render(){
 const w=selected();options('store',w?.stores||[],s=>s.id,s=>s.id);
 el('worker-info').textContent=w?`${w.label} · ${w.online?'online':'offline'} · ${w.phase} · updates ${w.allowUpdates?'enabled':'disabled'}`:'No paired computer. Generate a code and pair your local helper.';
 el('templates').textContent='Notifications: '+(w?.stores.find(s=>s.id===el('store').value)?.templates.join(', ')||'none');
 const idle=!!w?.online&&!w.activeJob&&!w.blocked&&w.phase==='idle'&&!pending;
 for(const id of ['login','read'])el(id).disabled=!idle;
 el('update').disabled=!idle||!w?.allowUpdates;
 for(const id of ['save','cancel'])el(id).disabled=!w?.online||!!w?.activeJob||w?.blocked||w?.phase!=='login'||pending;
 el('revoke').disabled=!w||pending;el('resolve').disabled=!w?.blocked||!w?.online||w?.phase!=='idle'||pending;
 el('recovery').textContent=w?.blocked?'Review the local backups and current Shopify content before acknowledging this interrupted job. Do not replay it blindly.':'';
 el('target').textContent=w?`Target computer: ${w.label}. Target store: ${el('store').value||'none'}. Local artifacts will be saved on that computer.`:'';
 el('status').textContent=w?.activeJob?'A job is queued or running.':w?.online?'Ready for the selected computer.':'Waiting for a local helper.';
 el('jobs').replaceChildren(...(w?.jobs||[]).map(j=>{const div=document.createElement('div'),title=document.createElement('p'),details=document.createElement('p');title.textContent=`${j.type} · ${j.store} · ${j.state}`;details.textContent=[j.progress?`${j.progress.template}: ${j.progress.state}`:'',j.result?.code||'',...(j.result?.counts||[]).map(r=>`${r.template}: ${r.bodyCharacters.toLocaleString()} body characters`),j.type==='update'&&j.state==='succeeded'?'post-save verification skipped':'',j.result?.run?`Local run: ${j.result.run}`:''].filter(Boolean).join(' · ');div.append(title,details);return div;}));
}
async function refresh(){const r=await fetch('/api/status');if(r.status===401){location.href='/';return;}if(!r.ok)throw Error('Could not load workers');state=await r.json();csrf=state.csrf;options('worker',state.workers,w=>w.id,w=>w.label+(w.online?' (online)':' (offline)'));render();}
async function post(path,data={}){const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify(data)});const v=await r.json();if(!r.ok)throw Error(v.error||'Request failed');return v;}
async function action(fn){if(pending)return;pending=true;el('error').textContent='';render();try{await fn();}catch(e){el('error').textContent=e.message;}finally{pending=false;await refresh().catch(()=>{});}}
el('pair').onclick=()=>action(async()=>{const p=await post('/api/pairing');el('pairing').textContent=`Pairing code: ${p.code} — expires in five minutes. Paste only into your local helper.`;setTimeout(()=>el('pairing').textContent='',p.expiresInSeconds*1000);});
for(const [id,type]of [['login','login'],['save','save-login'],['cancel','cancel-login'],['read','read'],['update','update']])el(id).onclick=()=>action(()=>post('/api/jobs',{workerId:el('worker').value,store:el('store').value,type}));
el('revoke').onclick=()=>action(()=>post('/api/workers/revoke',{workerId:el('worker').value}));
el('resolve').onclick=()=>action(()=>post('/api/workers/resolve',{workerId:el('worker').value}));
el('logout').onclick=()=>action(async()=>{await post('/api/logout');location.href='/';});
el('worker').onchange=render;el('store').onchange=render;
refresh().catch(e=>el('error').textContent=e.message);setInterval(()=>{if(!pending)refresh().catch(()=>el('error').textContent='Connection interrupted');},3000);
