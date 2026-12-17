import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { DesktopController, type Engine } from '../desktop/controller.js';
import { defaults } from '../desktop/model.js';
import { atomicJson } from '../desktop/storage.js';
import type { Status } from '../engine/worker.js';

const settings={...defaults,operator:'Test operator',stores:['store-a','store-b'],validated:true,allowUpdates:true};
async function idle(c:DesktopController){for(let i=0;i<100&&c.busy;i++)await new Promise(r=>setTimeout(r,10));assert.equal(c.busy,false);}
function fake(actions:string[],fail=false):Engine{
 let status:Status={phase:'idle',message:'Ready'};
 return {status:()=>status,setProgress:()=>{},shutdown:async()=>{},
  startLogin:async store=>{actions.push('login:'+store);status={phase:'login',message:'Login'};},saveLogin:async()=>{status={phase:'idle',message:'Saved'};},cancelLogin:async()=>{status={phase:'idle',message:'Closed'};},
  startRead:async store=>{actions.push('read:'+store);status={phase:'reading',message:'Reading'};setTimeout(()=>status={phase:'idle',message:'Captured',resultCode:'read_complete'},30);},
  startUpdate:async store=>{actions.push('update:'+store);status={phase:'updating',message:'Updating'};setTimeout(()=>status={phase:'idle',message:fail?'Stopped':'Saved (unverified)',resultCode:fail?'update_failed':'update_complete',run:'synthetic-run'},30);}
 };
}
test('standalone controller runs selected stores serially, stops between stores, and blocks after an uncertain update',async()=>{
 const root=await mkdtemp(resolve(tmpdir(),'desktop-controller-')),actions:string[]=[];let protectedCount=0;
 try{
  const c=await DesktopController.create(root,{before:async()=>{},betweenStores:async()=>{},after:async()=>{protectedCount++;}},async()=>fake(actions));
  await assert.rejects(c.login(settings,[]),/at least one store/);
  await assert.rejects(c.login(settings,['store-a','unknown']),/configuration/);
  await assert.rejects(c.start('read',settings,['other-store']),/configuration/);
  await c.login(settings,['store-b','store-a']);assert.equal(c.status().phase,'login');await assert.rejects(c.start('read',settings,['store-a']),/current operation/);await c.saveLogin();assert.equal(c.busy,false);
  await c.start('read',settings,settings.stores);await idle(c);assert.deepEqual(actions,['login:store-b','read:store-a','read:store-b']);assert.equal(c.status().history[0].results.length,2);
  await c.start('update',settings,settings.stores);c.stopAfterCurrent();await idle(c);assert.equal(actions.filter(a=>a==='update:store-b').length,0);assert.equal(c.status().history[0].state,'stopped');assert.ok(protectedCount>=3);
  const failing=await DesktopController.create(root,{before:async()=>{},betweenStores:async()=>{},after:async()=>{}},async()=>fake(actions,true));
  await failing.start('update',settings,settings.stores);await idle(failing);assert.equal(failing.status().blocked,true);assert.equal(failing.status().history[0].results.length,1);
  await assert.rejects(failing.start('update',settings,['store-a']),/Review/);await failing.acknowledge();assert.equal(failing.status().blocked,false);
  const journal=JSON.parse(await readFile(resolve(root,'jobs.json'),'utf8'));journal.current={id:'2fac250b-dda8-4a5a-89f1-9cc3926d13a1',type:'update',stores:['store-a'],started:new Date().toISOString(),state:'running',results:[]};await atomicJson(resolve(root,'jobs.json'),journal);
  const restarted=await DesktopController.create(root,{before:async()=>{},betweenStores:async()=>{},after:async()=>{}},async()=>fake(actions));assert.equal(restarted.status().blocked,true);assert.equal(restarted.status().history[0].state,'interrupted');assert.equal(restarted.status().current,null);
 }finally{await rm(root,{recursive:true,force:true});}
});
