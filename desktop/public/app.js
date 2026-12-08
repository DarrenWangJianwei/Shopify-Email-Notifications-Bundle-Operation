const $=id=>document.getElementById(id);let current,busy=false,dirty=false,targets=[];
const ids=['order-confirmation','shipping-confirmation'];
for(const [i,id] of ids.entries()){
 const box=document.createElement('div');box.className='notification';box.innerHTML=`<label class="check"><input id="select-${id}" type="checkbox">${i===0?'Order confirmation':'Shipping confirmation'}</label><small id="source-${id}">No source files chosen</small><div class="actions"><label>Email subject<input id="subject-${id}" type="text" maxlength="2000" placeholder="Enter email subject (Liquid is supported)"></label><button data-template="${id}" data-field="body">Choose body file</button></div>`;$('templates').append(box);
}
async function call(name,data){const result=await window.desktop.call(name,data);if(!result.ok)throw Error(result.error);return result.value;}
function paint(s,fields=false){current=s;const op=s.operation,active=busy||op.busy,login=op.phase==='login';$('status').textContent=op.busy?(login?'Shopify login':op.phase):op.blocked?'Review required':'Ready';
 if(fields){$('operator').value=s.settings.operator;$('stores').value=s.settings.stores.join('\n');for(const id of ids)$('select-'+id).checked=s.settings.selected.includes(id);$('validated').checked=s.settings.validated;$('allowUpdates').checked=s.settings.allowUpdates;dirty=false;}
 for(const item of s.sources){if(fields)$('subject-'+item.id).value=item.subject;$('source-'+item.id).textContent=item.bodyCharacters?`${item.bodyCharacters.toLocaleString()} body characters · Subject: ${item.subject||'(choose subject file)'}`:item.subject?'Subject ready · Choose body file':'No body file chosen';}
 for(const el of document.querySelectorAll('#setup input, #setup textarea, #setup button'))el.disabled=active;
 const signature=s.settings.stores.join('|');if($('targets').dataset.signature!==signature){targets=targets.filter(t=>s.settings.stores.includes(t));$('targets').replaceChildren();for(const id of s.settings.stores){const label=document.createElement('label');label.className='check';const input=document.createElement('input');input.type='checkbox';input.value=id;input.checked=targets.includes(id);input.onchange=()=>{targets=[...document.querySelectorAll('#targets input:checked')].map(x=>x.value);paint(current);};label.append(input,document.createTextNode(id));$('targets').append(label);}$('targets').dataset.signature=signature;}
 for(const el of document.querySelectorAll('#targets input')){el.disabled=active;el.checked=targets.includes(el.value);}
 $('selectAll').disabled=active;$('selectNone').disabled=active;
 const ready=!active&&!dirty&&targets.length>0;
 $('login').disabled=!ready||targets.length!==1;$('read').disabled=!ready||!s.hasSession;$('update').disabled=!ready||!s.hasSession||!s.settings.validated||!s.settings.allowUpdates||op.blocked;
 $('save-login').disabled=busy||!login;$('cancel-login').disabled=busy||!login;$('stop').disabled=busy||!op.busy||login;
 $('session').textContent=s.hasSession?'Shopify login is saved locally. Login again if it expires.':'No Shopify login saved. Select one store and log in first.';
 $('operation').textContent=op.message;$('progress').textContent=[op.store,op.progress].filter(Boolean).join(' · ');$('review').hidden=!op.blocked;$('acknowledge').disabled=active;
 $('history').replaceChildren();const jobs=[...(op.current?[op.current]:[]),...op.history];if(!jobs.length)$('history').textContent='No jobs yet.';
 for(const job of jobs.slice(0,20)){const box=document.createElement('article');box.className='job';const heading=document.createElement('strong');heading.textContent=`${job.type==='read'?'Read':'Update'} · ${job.state} · ${new Date(job.started).toLocaleString()}`;box.append(heading);const count=document.createElement('p');count.className='hint';count.textContent=`${job.results.length} of ${job.stores.length} stores processed`;box.append(count);for(const result of job.results){const line=document.createElement('p');line.textContent=`${result.store}: ${result.message}${result.run?' (local run '+result.run+')':''}`;box.append(line);}$('history').append(box);}
}
async function run(name,data,fields=false){if(busy)return;busy=true;if(current)paint(current);$('message').textContent='';try{const state=await call(name,data);paint(state,fields);$('message').textContent=name==='save'?'Settings saved.':name==='import'?'Source file copied. Review it before enabling updates.':'';$('message').className='good';}catch(e){$('message').textContent=e.message;$('message').className='';}finally{busy=false;if(current)paint(current);}}
$('setup').addEventListener('input',()=>{dirty=true;if(current)paint(current);});
$('save').onclick=()=>run('save',{operator:$('operator').value,stores:$('stores').value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean),selected:ids.filter(id=>$('select-'+id).checked),validated:$('validated').checked,allowUpdates:$('allowUpdates').checked,subjects:Object.fromEntries(ids.map(id=>[id,$('subject-'+id).value]))},true);
for(const name of ['backups','save-login','cancel-login','stop','acknowledge'])$(name).onclick=()=>run(name);
for(const name of ['login','read','update'])$(name).onclick=()=>run(name,{stores:targets});
$('selectAll').onclick=()=>{targets=[...current.settings.stores];paint(current);};$('selectNone').onclick=()=>{targets=[];paint(current);};
for(const button of document.querySelectorAll('[data-template]'))button.onclick=()=>{if(dirty){$('message').textContent='Save your settings before choosing a source file.';return;}run('import',{id:button.dataset.template,field:button.dataset.field},true);};
call('status').then(s=>paint(s,true)).catch(e=>$('message').textContent=e.message);
setInterval(()=>{if(!busy)call('status').then(s=>paint(s)).catch(()=>{});},1000);
