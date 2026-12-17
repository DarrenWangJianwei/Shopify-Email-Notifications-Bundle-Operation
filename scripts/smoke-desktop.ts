import { _electron as electron } from 'playwright';
import { mkdtemp, mkdir, writeFile, readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
await mkdir(resolve('work'),{recursive:true});
const profile=await mkdtemp(resolve('work','standalone-smoke-')),root=resolve(profile,'worker-data');
const executable=process.env.DESKTOP_SMOKE_EXE||resolve(process.platform==='darwin'?'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron':'node_modules/electron/dist/electron.exe');
const packaged=!!process.env.DESKTOP_SMOKE_EXE;
const env={...process.env,DESKTOP_TEST_DATA_DIR:packaged?'':profile,...(packaged?{PLAYWRIGHT_BROWSERS_PATH:resolve(profile,'empty-browser-cache')}:{})};delete env.ELECTRON_RUN_AS_NODE;
const application=await electron.launch({executablePath:executable,args:packaged?[`--user-data-dir=${profile}`]:['.',`--user-data-dir=${profile}`],env,timeout:30000});
try{
 if(packaged)await application.evaluate(({app})=>{const require=process.getBuiltinModule('module').createRequire(app.getAppPath()+'/package.json');const pw=require('playwright'),path=process.getBuiltinModule('path');const expected=path.join(process.resourcesPath,'playwright');if(!pw.chromium.executablePath().startsWith(expected+path.sep))throw Error('Packaged Chromium resolved outside bundled resources');});
 const page=await application.firstWindow();await page.waitForSelector('#save-stores');
 const invoke=async(name:string,data?:unknown)=>page.evaluate(async({name,data})=>{const result=await (window as any).desktop.call(name,data);if(!result.ok)throw Error(result.error);return result.value;},{name,data});
 assert.equal(await page.locator('#server').count(),0);assert.equal(await page.locator('#pair').count(),0);await page.locator('#select-order-confirmation').waitFor({state:'attached'});assert.equal(await page.locator('#templates input[type=checkbox]').count(),62);assert.equal(await page.locator('#templates input[type=checkbox]:checked').count(),2);assert.equal(await page.locator('details.notification-tier').count(),3);assert.equal(await page.locator('[data-tier=staff] input[type=checkbox]').count(),7);assert.equal(await page.locator('[data-tier=fulfillment-request] input[type=checkbox]').count(),1);assert.equal(await page.locator('#select-new-change-request').count(),0);assert.match(await page.locator('[data-tier=staff]').textContent()||'',/New change request.*Not available/);
 await page.locator('#operator').fill('Test operator');await page.locator('#stores').fill('https://admin.shopify.com/store/synthetic-a\nsynthetic-b');
 assert.equal(await page.locator('#stores-page').isVisible(),true);assert.equal(await page.locator('#setup').isVisible(),false);assert.equal(await page.locator('#templates').isVisible(),false);assert.equal(await page.locator('#run-page').isVisible(),false);assert.equal(await page.locator('#monitor-page').isVisible(),false);assert.equal(await page.locator('nav.steps button').count(),4);
 await page.locator('#save-stores').click();await page.getByText('Stores saved.',{exact:true}).waitFor();assert.deepEqual((await invoke('status')).settings.stores,['synthetic-a','synthetic-b']);
 await page.screenshot({path:resolve('work','stores-step-preview.png'),fullPage:true});await page.locator('#next-stores').click();assert.equal(await page.locator('#setup').isVisible(),true);assert.equal(await page.locator('#stores-page').isVisible(),false);
 await page.locator('#select-shipping-confirmation').uncheck();await page.locator('#subject-order-confirmation').fill('Initial {{name}} subject');
 await page.locator('#step-1').click();await page.locator('#operator').fill('Updated operator');await page.locator('#save-stores').click();await page.getByText('Stores saved.',{exact:true}).waitFor();await page.locator('#next-stores').click();assert.equal(await page.locator('#subject-order-confirmation').inputValue(),'Initial {{name}} subject');assert.equal(await page.locator('#select-shipping-confirmation').isChecked(),false);
 await page.locator('#save').click();await page.getByText('Templates saved.',{exact:true}).waitFor();await page.screenshot({path:resolve('work','email-templates-step-preview.png'),fullPage:true});await page.locator('#next-setup').click();assert.equal(await page.locator('#run-page').isVisible(),true);assert.equal(await page.locator('#setup').isVisible(),false);assert.equal(await page.locator('#step-3').getAttribute('aria-current'),'step');
 // Real bundled Chromium, intercepted local fixtures only. Never allow a network request to Shopify.
 await application.evaluate(async({app,dialog})=>{
  (dialog as any).showMessageBox=async()=>({response:1,checkboxChecked:false});
  const require=process.getBuiltinModule('module').createRequire(app.getAppPath()+'/package.json');
  const pw=require(app.getAppPath()+'/node_modules/playwright'),launch=pw.chromium.launch.bind(pw.chromium);
  const saved:Record<string,{subject:string;body:string}>={};(globalThis as any).fixtureSaved=saved;
  pw.chromium.launch=async(options:any)=>{
   const browser=await launch(options),newContext=browser.newContext.bind(browser);
   browser.newContext=async(options:any)=>{
    const context=await newContext(options);
    await context.route('**/*',async(route:any)=>{
     const request=route.request(),url=new URL(request.url());
     if(url.origin!=='https://admin.shopify.com')return route.abort();
     const store=/^\/store\/(synthetic-[ab])(?:\/|$)/.exec(url.pathname)?.[1];if(!store)return route.abort();
     if(url.pathname===`/store/${store}`)return route.fulfill({contentType:'text/html',body:'<h1>Fixture store admin</h1>'});
     if(url.pathname===`/store/${store}/fixture-save`&&request.method()==='POST'){saved[store]=JSON.parse(request.postData());return route.fulfill({contentType:'application/json',body:'{}'});}
     const editors:Record<string,string>={order_confirmation:'Order confirmation',draft_order_invoice:'Draft order invoice',in_store_receipts:'Email and SMS receipts',return_created:'Return created',customer_account_activate:'Customer account invite',subscription_payment_reminder:'Payment reminder',new_order_notification:'New order',subscription_new:'New subscription order',subscription_new_merchant:'New subscription order',subscription_payment_failure_merchant:'Payment failure',fulfillment_request:'Fulfillment request'};const kind=/\/email_templates\/([^/]+)\/edit$/.exec(url.pathname)?.[1];if(!kind||!editors[kind]||(kind==='in_store_receipts'&&url.search!=='?receipt=order'))return route.abort();
     const state=saved[store]||{subject:'Old subject',body:'Old body'};
     return route.fulfill({contentType:'text/html',body:`<h1>Edit ${editors[kind]}</h1><input id="P0-0"><textarea id="body"></textarea><button data-save-bar-action="save" hidden>Save</button><script>const initial=${JSON.stringify(state)};document.querySelector('input').value=initial.subject;document.querySelector('textarea').value=initial.body;for(const e of document.querySelectorAll('input,textarea'))e.oninput=()=>document.querySelector('button').hidden=false;document.querySelector('button').onclick=async function(){await fetch('/store/${store}/fixture-save',{method:'POST',body:JSON.stringify({subject:document.querySelector('input').value,body:document.querySelector('textarea').value})});this.hidden=true;};</script>`});
    });return context;
   };return browser;
  };
 });
 const fixtureConfig=async()=>{const path=resolve(root,'config/local.json'),c=JSON.parse(await readFile(path,'utf8'));c.adapter.bodyType='textarea';c.adapter.body='#body';await writeFile(path,JSON.stringify(c));};
 await fixtureConfig();
 await page.locator('#selectAll').click();await page.locator('#login').click();await page.locator('#save-login').waitFor({state:'visible'});
 for(let i=0;i<100;i++){if((await invoke('status')).operation.phase==='login')break;await page.waitForTimeout(100);}
 await page.locator('#save-login').click();
 for(let i=0;i<100;i++){const s=await invoke('status');if(s.hasSession&&!s.operation.busy)break;await page.waitForTimeout(100);}
 assert.equal((await invoke('status')).hasSession,true);
 const encrypted=await readFile(resolve(root,'.private/desktop-session.bin'));assert.ok(!encrypted.toString().includes('"cookies"'));assert.equal((await readdir(resolve(root,'.private'))).includes('session.json'),false);
 assert.equal(await page.locator('#targets input:checked').count(),2);await page.locator('#read').click();await page.locator('#monitor-page').waitFor({state:'visible'});assert.equal(await page.locator('#step-4').getAttribute('aria-current'),'step');assert.equal(await page.locator('#run-page').isVisible(),false);await page.getByText('1 of 2 stores completed',{exact:true}).waitFor({timeout:25000});assert.equal(await page.locator('#process-bar').evaluate((el:any)=>el.value),50);await page.screenshot({path:resolve('work','progress-running.png'),fullPage:true});
 for(let i=0;i<200;i++){const s=await invoke('status');if(!s.operation.busy&&s.operation.history.length)break;await page.waitForTimeout(100);}
 let state=await invoke('status');assert.equal(state.operation.history[0].state,'completed');assert.equal(state.operation.history[0].results.length,2);
 await mkdir(resolve(root,'templates'),{recursive:true});await writeFile(resolve(root,'templates/order-confirmation.subject.txt'),'New {{name}} subject');await writeFile(resolve(root,'templates/order-confirmation.liquid'),'New body {{ order.name }}\n');
 await page.locator('#step-2').click();await page.locator('#subject-order-confirmation').fill('New {{name}} subject');await page.waitForTimeout(1200);assert.equal(await page.locator('#subject-order-confirmation').inputValue(),'New {{name}} subject');await page.locator('#validated').check();await page.locator('#allowUpdates').check();await page.locator('#save').click();await page.getByText('Templates saved.',{exact:true}).waitFor();assert.equal((await invoke('status')).sources[0].subject,'New {{name}} subject');assert.equal(await page.getByRole('button',{name:'Choose subject file'}).count(),0);await fixtureConfig();await page.waitForTimeout(1200);await page.locator('#step-3').click();await page.locator('#update').click();await page.locator('#monitor-page').waitFor({state:'visible'});assert.equal(await page.locator('#step-4').getAttribute('aria-current'),'step');
 for(let i=0;i<250;i++){const s=await invoke('status');if(!s.operation.busy&&s.operation.history[0]?.type==='update')break;await page.waitForTimeout(100);}
 state=await invoke('status');assert.equal(state.operation.history[0].state,'completed');assert.equal(state.operation.history[0].results.length,2);
 const saved=await application.evaluate(()=> (globalThis as any).fixtureSaved);assert.equal(saved['synthetic-a'].subject,'New {{name}} subject');assert.equal(saved['synthetic-b'].body,'New body {{ order.name }}\n');
 for(const result of state.operation.history[0].results){const backup=JSON.parse(await readFile(resolve(root,'artifacts',result.run,result.store,'order-confirmation.backup.json'),'utf8'));assert.equal(backup.before.body,'Old body');}
 assert.equal((await readdir(resolve(root,'.private'))).includes('session.json'),false);
 await page.waitForTimeout(1200);assert.equal(await page.locator('#process-bar').evaluate((el:any)=>el.value),100);assert.equal(await page.locator('#job-state').textContent(),'Completed');await page.screenshot({path:resolve('work','standalone-preview.png'),fullPage:true});
 await page.locator('#step-2').click();const orderGroup=page.locator('details.template-group').filter({has:page.locator('summary',{hasText:'Order processing'})});if(!await orderGroup.evaluate(el=>(el as HTMLDetailsElement).open))await orderGroup.locator('summary').click();await page.locator('#select-order-confirmation').uncheck();const fulfillment=page.locator('details[data-tier=fulfillment-request]');if(!await fulfillment.evaluate(el=>(el as HTMLDetailsElement).open))await fulfillment.locator(':scope > summary').click();await page.locator('#select-fulfillment-request').check(); await page.locator('#save').click();await page.getByText('Templates saved.',{exact:true}).waitFor();
 assert.equal((await invoke('status')).settings.allowUpdates,false);await fixtureConfig();await page.locator('#step-3').click();await page.locator('#read').click();await page.locator('#monitor-page').waitFor({state:'visible'});assert.equal(await page.locator('#step-4').getAttribute('aria-current'),'step');
 for(let i=0;i<600;i++){const s=await invoke('status');if(!s.operation.busy&&s.operation.history[0]?.type==='read')break;await page.waitForTimeout(100);}
 const expanded=await invoke('status');assert.equal(expanded.operation.history[0].state,'completed');assert.equal(expanded.operation.history[0].results.length,2);
 for(const result of expanded.operation.history[0].results){const receipt=JSON.parse(await readFile(resolve(root,'artifacts',result.run,'receipt.json'),'utf8'));assert.equal(receipt.results.length,1);assert.deepEqual(receipt.results.map((r:any)=>r.template),['fulfillment-request']);}await page.locator('#step-2').click();await page.screenshot({path:resolve('work','catalog-preview.png'),fullPage:true});
 console.log('Standalone packaged smoke passed: no website or pairing, local login and encryption, multi-store read and update, original backups and local history. All browser traffic intercepted; no Shopify network access.');
}finally{await application.close();}
