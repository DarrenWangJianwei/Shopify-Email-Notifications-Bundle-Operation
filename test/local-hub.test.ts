import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { LocalHub } from '../server/local-hub.js';
import { Auth } from '../server/auth.js';

const inventory=[{id:'test-store',templates:['order-confirmation']}];
test('pairing is single-use/expiring, credentials are hashed, and owners cannot control another worker',async()=>{
 const dir=await mkdtemp(resolve(tmpdir(),'local-hub-'));let now=1000000;
 try {
  const hub=await LocalHub.create(dir,()=>now);
  const code=hub.pairCode('owner-a').code,paired=await hub.pair(code,'Computer A');
  await assert.rejects(hub.pair(code,'Duplicate'));
  const expired=hub.pairCode('owner-b').code;now+=300001;await assert.rejects(hub.pair(expired,'Expired'));
  assert.deepEqual(await hub.list('owner-b'),[]);
  await hub.beat(paired.token,{phase:'idle',stores:inventory,allowUpdates:false,activeJob:null});
  await assert.rejects(hub.createJob('owner-b',paired.workerId,'login','test-store'),/not found/);
  await assert.rejects(hub.createJob('owner-a',paired.workerId,'read','another-store'),/not configured/);
  await assert.rejects(hub.createJob('owner-a',paired.workerId,'update','test-store'),/not enabled/);
  const file=await readFile(resolve(dir,'.private/local-workers.json'),'utf8');
  assert.ok(!file.includes(paired.token));assert.ok(!file.includes(code));
  await hub.revoke('owner-a',paired.workerId);await assert.rejects(hub.poll(paired.token),/authentication failed/);
 } finally {await rm(dir,{recursive:true,force:true});}
});

test('claims survive restart without replay and completion acknowledgements are idempotent',async()=>{
 const dir=await mkdtemp(resolve(tmpdir(),'local-jobs-'));let now=1000000;
 try {
  let hub=await LocalHub.create(dir,()=>now);const p=await hub.pair(hub.pairCode('owner').code,'My computer');
  await hub.beat(p.token,{phase:'idle',stores:inventory,allowUpdates:true,activeJob:null});
  const {jobId}=await hub.createJob('owner',p.workerId,'update','test-store');
  await assert.rejects(hub.createJob('owner',p.workerId,'read','test-store'),/busy/);
  assert.equal((await hub.poll(p.token)).job?.id,jobId);
  // A heartbeat racing the first poll response must not mark a fresh claim interrupted.
  await hub.beat(p.token,{phase:'idle',stores:inventory,allowUpdates:true,activeJob:null});
  hub=await LocalHub.create(dir,()=>now);
  assert.equal((await hub.poll(p.token)).job,null,'claimed work is never requeued after a service restart');
  await hub.progress(p.token,jobId,{template:'order-confirmation',state:'backup_saved'});
  const result={state:'succeeded',phase:'idle',code:'ok'};
  await hub.complete(p.token,jobId,result);await hub.complete(p.token,jobId,result);
  assert.equal((await hub.list('owner'))[0].jobs[0].state,'succeeded');
  const second=await hub.createJob('owner',p.workerId,'read','test-store');await hub.poll(p.token);
  now+=100000;
  assert.equal((await hub.list('owner'))[0].blocked,true);
  await hub.beat(p.token,{phase:'idle',stores:inventory,allowUpdates:true,activeJob:second.jobId});
  await hub.complete(p.token,second.jobId,{state:'uncertain',phase:'idle',code:'interrupted'});
  await assert.rejects(hub.createJob('owner',p.workerId,'read','test-store'),/interrupted/);
  await hub.resolveInterrupted('owner',p.workerId);
  assert.ok((await hub.createJob('owner',p.workerId,'read','test-store')).jobId);
 } finally {await rm(dir,{recursive:true,force:true});}
});

test('dashboard ownership cookie is signed and survives a new dashboard login',()=>{
 const auth=new Auth('test-dashboard-password-long-enough');
 const first=auth.ownerCookie({headers:{}} as any);
 const next=auth.ownerCookie({headers:{cookie:'console_owner='+first.value}} as any);
 assert.equal(next.owner,first.owner);
 const tampered=auth.ownerCookie({headers:{cookie:'console_owner='+first.value.replace(/.$/,first.value.endsWith('0')?'1':'0')}} as any);
 assert.notEqual(tampered.owner,first.owner);
 assert.equal(auth.login('test-dashboard-password-long-enough',next.owner)?.owner,first.owner);
});
