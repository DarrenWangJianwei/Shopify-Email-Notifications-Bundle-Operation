const $=id=>document.getElementById(id);let current,busy=false,dirty=false,targets=[],pageNumber=1;
let ids=[],catalog=[];
function buildTemplates(items){
 catalog=items;ids=items.map(n=>n.id);let category;
 for(const item of items){
  if(category?.dataset.group!==item.group){category=document.createElement('details');category.className='template-group';category.dataset.group=item.group;category.open=items.some(n=>n.group===item.group&&current?.settings.selected.includes(n.id));const summary=document.createElement('summary');summary.textContent=item.group;category.append(summary);$('templates').append(category);}
  const box=document.createElement('div');box.className='notification';box.innerHTML=`<label class="check"><input id="select-${item.id}" type="checkbox">${item.name}</label><small id="source-${item.id}">No body file chosen</small><div class="actions"><label class="subject-field">Email subject<input id="subject-${item.id}" type="text" maxlength="2000" placeholder="Enter email subject (Liquid is supported)"></label><button data-template="${item.id}" data-field="body">Choose body file</button></div>`;category.append(box);
 }
}
function showPage(number){
 pageNumber=number;
 for(const [index,id] of ['setup','run-page','monitor-page'].entries()){const selected=index+1===number;$(id).hidden=!selected;const button=$('step-'+(index+1));if(selected)button.setAttribute('aria-current','step');else button.removeAttribute('aria-current');}
 document.querySelector(`#${['setup-title','run-title','monitor-title'][number-1]}`)?.focus({preventScroll:true});window.scrollTo(0,0);
}
function friendlyTemplate(id){return catalog.find(n=>n.id===id)?.name||id||'—';}
function paintMonitor(op){
 const job=op.current||op.history[0];const completed=job?.results.filter(r=>r.state==='completed').length||0,total=job?.stores.length||0,failed=job?.results.filter(r=>r.state==='failed').length||0;
 const percent=total?Math.floor(completed/total*100):0;
 $('process-bar').value=percent;$('process-bar').textContent=percent+'%';$('progress-percent').textContent=percent+'%';$('progress-count').textContent=`${completed} of ${total} stores completed`;
 const names={running:'In progress',completed:'Completed',failed:'Needs review',stopped:'Stopped',interrupted:'Interrupted'};
 $('job-title').textContent=job?`${job.type==='read'?'Read current templates':'Update templates'}`:'No process running';$('job-state').textContent=job?names[job.state]:op.phase==='login'?'Login open':'Ready';$('job-state').dataset.state=job?.state||'idle';
 const [template,stage]=(op.progress||'').split(': '),stages={reading:'Reading current template',backup_saved:'Backup saved; writing approved template',saved:'Saved (not verified)',already_current:'Already up to date'};
 $('current-store').textContent=op.current?op.store||'Preparing…':'—';$('current-template').textContent=op.current?friendlyTemplate(template):'—';$('current-action').textContent=op.current?(op.phase==='finishing'?'Finishing store or waiting before next store':stages[stage]||'Opening Shopify editor'):job?names[job.state]:'Waiting to start';
 $('progress').textContent=job?`${failed} failed · ${Math.max(0,total-(job.results.length))} ${job.state==='running'?'remaining':'not processed'}`:'Start a Read or Update on step 2 to see its progress here.';
}
async function call(name,data){const result=await window.desktop.call(name,data);if(!result.ok)throw Error(result.error);return result.value;}
function paint(s,fields=false){current=s;if(!ids.length)buildTemplates(s.catalog);const op=s.operation,active=busy||op.busy,login=op.phase==='login';$('status').textContent=op.busy?(login?'Shopify login':op.phase):op.blocked?'Review required':'Ready';
 if(fields){$('operator').value=s.settings.operator;$('stores').value=s.settings.stores.join('\n');for(const id of ids)$('select-'+id).checked=s.settings.selected.includes(id);$('validated').checked=s.settings.validated;$('allowUpdates').checked=s.settings.allowUpdates;dirty=false;}
 for(const item of s.sources){if(fields)$('subject-'+item.id).value=item.subject;$('source-'+item.id).textContent=item.bodyCharacters?`${item.bodyCharacters.toLocaleString()} body characters · Subject: ${item.subject||'(enter subject)'}`:item.subject?'Subject ready · Choose body file':'No body file chosen';}
 for(const el of document.querySelectorAll('#setup input, #setup textarea, #setup button'))el.disabled=active;
 const signature=s.settings.stores.join('|');if($('targets').dataset.signature!==signature){targets=targets.filter(t=>s.settings.stores.includes(t));$('targets').replaceChildren();for(const id of s.settings.stores){const label=document.createElement('label');label.className='check';const input=document.createElement('input');input.type='checkbox';input.value=id;input.checked=targets.includes(id);input.onchange=()=>{targets=[...document.querySelectorAll('#targets input:checked')].map(x=>x.value);paint(current);};label.append(input,document.createTextNode(id));$('targets').append(label);}$('targets').dataset.signature=signature;}
 for(const el of document.querySelectorAll('#targets input')){el.disabled=active;el.checked=targets.includes(el.value);}
 $('selectAll').disabled=active;$('selectNone').disabled=active;
 const ready=!active&&!dirty&&targets.length>0;
 $('login').disabled=!ready||targets.length!==1;$('read').disabled=!ready||!s.hasSession;$('update').disabled=!ready||!s.hasSession||!s.settings.validated||!s.settings.allowUpdates||op.blocked;
 $('save-login').disabled=busy||!login;$('cancel-login').disabled=busy||!login;$('stop').disabled=busy||!op.busy||login;
 $('session').textContent=s.hasSession?'Shopify login is saved locally. Login again if it expires.':'No Shopify login saved. Select one store and log in first.';
 $('operation').textContent=op.message;$('run-status').textContent=op.message;paintMonitor(op);$('review').hidden=!op.blocked;$('acknowledge').disabled=active;
 $('history').replaceChildren();const jobs=[...(op.current?[op.current]:[]),...op.history];if(!jobs.length)$('history').textContent='No jobs yet.';
 for(const job of jobs.slice(0,20)){const box=document.createElement('article');box.className='job';const heading=document.createElement('strong');heading.textContent=`${job.type==='read'?'Read':'Update'} · ${job.state} · ${new Date(job.started).toLocaleString()}`;box.append(heading);const count=document.createElement('p');count.className='hint';count.textContent=`${job.results.length} of ${job.stores.length} stores processed`;box.append(count);for(const result of job.results){const line=document.createElement('p');line.textContent=`${result.store}: ${result.message}${result.run?' (local run '+result.run+')':''}`;box.append(line);}$('history').append(box);}
}
async function run(name,data,fields=false){if(busy)return;busy=true;if(current)paint(current);$('message').textContent='';try{const state=await call(name,data);paint(state,fields);if(['read','update'].includes(name)&&state.operation.current)showPage(3);$('message').textContent=name==='save'?'Settings saved.':name==='import'?'Source file copied. Review it before enabling updates.':'';$('message').className='good';}catch(e){$('message').textContent=e.message;$('message').className='';}finally{busy=false;if(current)paint(current);}}
for(const button of document.querySelectorAll('[data-page],[data-go]'))button.onclick=()=>showPage(Number(button.dataset.page||button.dataset.go));
$('next-setup').onclick=()=>{if(dirty){$('message').textContent='Save settings before continuing.';return;}if(!current.settings.stores.length){$('message').textContent='Add a store and save settings first.';return;}showPage(2);};
$('monitor-records').onclick=()=>run('backups');
$('setup').addEventListener('input',()=>{dirty=true;if(current)paint(current);});
$('save').onclick=()=>run('save',{operator:$('operator').value,stores:$('stores').value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean),selected:ids.filter(id=>$('select-'+id).checked),validated:$('validated').checked,allowUpdates:$('allowUpdates').checked,subjects:Object.fromEntries(ids.map(id=>[id,$('subject-'+id).value]))},true);
for(const name of ['backups','save-login','cancel-login','stop','acknowledge'])$(name).onclick=()=>run(name);
for(const name of ['login','read','update'])$(name).onclick=()=>run(name,{stores:targets});
$('selectAll').onclick=()=>{targets=[...current.settings.stores];paint(current);};$('selectNone').onclick=()=>{targets=[];paint(current);};
$('templates').addEventListener('click',event=>{const button=event.target.closest('[data-template]');if(!button)return;if(dirty){$('message').textContent='Save your settings before choosing a source file.';return;}run('import',{id:button.dataset.template,field:button.dataset.field},true);});
call('status').then(s=>paint(s,true)).catch(e=>$('message').textContent=e.message);
setInterval(()=>{if(!busy)call('status').then(s=>paint(s)).catch(()=>{});},1000);
