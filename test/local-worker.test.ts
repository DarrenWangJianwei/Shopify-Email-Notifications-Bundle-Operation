import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { chromium } from 'playwright';
import { Worker } from '../server/worker.js';

test('local update job uses local files and writes complete recovery records before saving',async()=>{
 const root=await mkdtemp(resolve(tmpdir(),'local-browser-update-'));
 const c={adapterValidated:true,operator:'Test operator',version:'v1',concurrency:1,intervalMs:3000,
  stores:[{id:'test-store',wave:'pilot',templates:{order:'/email_templates/order_confirmation/edit'}}],
  templates:[{id:'order',subject:'templates/subject.txt',body:'templates/body.liquid'}],
  adapter:{bodyType:'textarea',title:'h1',titles:{order:'Edit Order confirmation'},subject:'#subject',body:'#body',save:'#save'}};
 await mkdir(resolve(root,'templates'));await mkdir(resolve(root,'config'));
 await writeFile(resolve(root,'templates/subject.txt'),'New subject');await writeFile(resolve(root,'templates/body.liquid'),'New {{ order.name }}\n');
 const config=resolve(root,'config/local.json');await writeFile(config,JSON.stringify(c));
 const worker=await Worker.create(config,root,true,'local');
 await writeFile(resolve(root,'.private/session.json'),'{"cookies":[],"origins":[]}');
 const progress:string[]=[];worker.setProgress((_template,state)=>progress.push(state));
 const internals=worker as any;
 internals.launch=async()=>{
  internals.browser=await chromium.launch({headless:true});internals.context=await internals.browser.newContext();internals.page=await internals.context.newPage();internals.page.setDefaultTimeout(5000);
  await internals.context.route('**/*',async(route:any)=>{
   const url=new URL(route.request().url());
   if(url.origin!=='https://admin.shopify.com' || url.pathname!=='/store/test-store/email_templates/order_confirmation/edit')return route.abort();
   return route.fulfill({contentType:'text/html',body:'<h1>Edit Order confirmation</h1><input id="subject" value="Old subject"><textarea id="body">Old body</textarea><button id="save" hidden>Save</button><script>for(const e of document.querySelectorAll("input,textarea"))e.oninput=()=>document.querySelector("button").hidden=false;document.querySelector("button").onclick=function(){this.hidden=true;}</script>'});
  });
 };
 try {
  await worker.startUpdate('test-store');
  for(let i=0;i<100 && worker.status().phase!=='idle';i++)await new Promise(r=>setTimeout(r,100));
  assert.equal(worker.status().resultCode,'update_complete');
  const run=worker.status().run!,dir=resolve(root,'artifacts',run,'test-store');
  const backup=JSON.parse(await readFile(resolve(dir,'order.backup.json'),'utf8'));
  assert.equal(backup.before.subject,'Old subject');assert.equal(backup.before.body,'Old body');
  assert.equal(backup.target.subject,'New subject');assert.equal(backup.target.body,'New {{ order.name }}\n');
  assert.ok((await readdir(dir)).includes('order.recovery-plan.json'));
  assert.ok(progress.indexOf('backup_saved')<progress.indexOf('saved'));
  const receipt=JSON.parse(await readFile(resolve(root,'artifacts',run,'receipt.json'),'utf8'));
  assert.equal(receipt.success,true);assert.equal(receipt.verified,false);
 } finally {await worker.shutdown();await rm(root,{recursive:true,force:true});}
});
