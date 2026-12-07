let state,csrf='',pending=false;
const el=id=>document.getElementById(id);
async function refresh(){
 const response=await fetch('/api/status');if(response.status===401){location.href='/';return;}
 state=await response.json();csrf=state.csrf;
 const selected=el('store').value;
 el('store').replaceChildren(...state.stores.map(s=>{const option=document.createElement('option');option.value=s.id;option.textContent=s.id;return option;}));
 if(state.stores.some(s=>s.id===selected))el('store').value=selected;
 el('templates').textContent='Notifications: '+(state.stores.find(s=>s.id===el('store').value)?.templates.join(', ')||'None');
 el('status').textContent=state.message;
 el('start').disabled=pending||state.phase!=='idle';el('read').disabled=pending||state.phase!=='idle';
 el('store').disabled=pending||state.phase!=='idle';
 el('import-session').disabled=pending||state.phase!=='idle';
 el('session-json').disabled=pending||state.phase!=='idle';
 el('save').disabled=pending||state.phase!=='login';el('cancel').disabled=pending||state.phase!=='login';
 el('desktop').setAttribute('aria-disabled',String(state.phase!=='login'));
 el('results').replaceChildren(...(state.lastRead||[]).map(r=>{const li=document.createElement('li');li.textContent=`${r.store}/${r.template}: ${r.bodyCharacters.toLocaleString()} body characters`;return li;}));
 const runs=await (await fetch('/api/runs')).json();
 el('runs').replaceChildren(...runs.map(r=>{const div=document.createElement('div'),title=document.createElement('h3'),list=document.createElement('ul');title.textContent=r.run;div.append(title,list);for(const f of r.records){const li=document.createElement('li'),a=document.createElement('a');a.textContent=f.store+'/'+f.file;a.href='/api/artifact?'+new URLSearchParams({run:r.run,...f});li.append(a);list.append(li);}return div;}));
}
async function action(path){
 if(pending)return;pending=true;el('error').textContent='';
 try{
  const response=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({store:el('store').value})});
  const data=await response.json();if(!response.ok)throw Error(data.error||'Request failed');
  if(path==='/api/logout'){location.href='/';return;}
 }catch(error){el('error').textContent=error.message;}finally{pending=false;await refresh();}
}
for(const [id,path]of [['start','/api/login/start'],['save','/api/login/save'],['cancel','/api/login/cancel'],['read','/api/read'],['logout','/api/logout']])el(id).onclick=()=>action(path);
el('store').onchange=()=>{el('templates').textContent='Notifications: '+state.stores.find(s=>s.id===el('store').value).templates.join(', ');};
el('clear-session').onclick=()=>{el('session-json').value='';};
el('import-session').onclick=async()=>{
 if(pending||state?.phase!=='idle')return;
 let session;
 try {session=JSON.parse(el('session-json').value);}catch{el('session-json').value='';el('import-status').textContent='Invalid JSON. Copy the complete contents of session.json and try again.';return;}
 el('session-json').value='';pending=true;el('import-session').disabled=true;el('error').textContent='';
 el('import-status').textContent='Importing session…';
 try {
  const response=await fetch('/api/session/import',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({session})});
  session=null;
  if(response.status===401){location.href='/';return;}
  const data=await response.json();if(!response.ok)throw Error(data.error||'Session import failed');
  el('import-status').textContent='Session imported. Run a read-only check to confirm access.';
 }catch(error){el('import-status').textContent=error.message;}finally{session=null;pending=false;await refresh();}
};
window.addEventListener('pagehide',()=>{el('session-json').value='';});
refresh().catch(()=>el('error').textContent='Could not connect to the server');
setInterval(()=>{if(!pending)refresh().catch(()=>el('error').textContent='Connection interrupted');},3000);
