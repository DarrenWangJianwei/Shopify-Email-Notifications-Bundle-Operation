import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, writeFile, rm, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { parseSession } from '../engine/session.js';
import { Worker } from '../engine/worker.js';

export const sampleSession={cookies:[{name:'fake-test-cookie',value:'TEST-SECRET-NOT-A-REAL-SESSION',domain:'.shopify.com',path:'/',expires:-1,httpOnly:true,secure:true,sameSite:'Lax'}],origins:[{
 origin:'https://admin.shopify.com',localStorage:[{name:'test-key',value:'test-value'}],indexedDB:[{name:'test-db',version:1,stores:[{name:'test-store',autoIncrement:false,keyPath:'id',records:[{value:{id:1,value:'test-indexeddb-data'}}],indexes:[]}]}]
}]};

test('session schema preserves cookies, local storage and IndexedDB, and rejects invalid imports',()=>{
 assert.deepEqual(parseSession(sampleSession),sampleSession);
 for(const invalid of [null,{}, {cookies:[],origins:[]},{...sampleSession,cookies:[{...sampleSession.cookies[0],sameSite:'invalid'}]}]) assert.throws(()=>parseSession(invalid),/Invalid session file/);
 assert.throws(()=>parseSession({...sampleSession,cookies:[{...sampleSession.cookies[0],domain:'shopify.com.evil.test'}]}),/No Shopify login cookies/);
 assert.throws(()=>parseSession({...sampleSession,cookies:[{...sampleSession.cookies[0],value:'x'.repeat(11*1024*1024)}]}),/10 MB/);
});

test('Playwright Chromium cookie metadata is preserved and validation errors never expose credentials',()=>{
 const state={...sampleSession,cookies:[{...sampleSession.cookies[0],partitionKey:'https://shopify.com',_crHasCrossSiteAncestor:true}]};
 assert.deepEqual(parseSession(state),state);
 try {parseSession({...state,cookies:[{...state.cookies[0],sameSite:'SECRET-INPUT-MUST-NOT-BE-ECHOED'}]});assert.fail('invalid cookie must fail');}
 catch(error){assert.match((error as Error).message,/cookies\[0\]\.sameSite/);assert.ok(!(error as Error).message.includes('SECRET-INPUT'));}
 try {parseSession({...state,cookies:[{...state.cookies[0],'SECRET-PROPERTY-NAME':'secret'}]});assert.fail('unknown metadata must fail');}
 catch(error){assert.match((error as Error).message,/unsupported metadata/);assert.ok(!(error as Error).message.includes('SECRET-PROPERTY'));}
});

test('worker imports privately, replaces atomically, retains old state on validation failure and never audits credentials',async()=>{
 const dir=await mkdtemp(resolve(tmpdir(),'session-import-'));
 const worker=await Worker.create(resolve('test/fixtures/worker-config.json'),dir,true);
 const file=resolve(dir,'.private/session.json');
 try {
  await worker.importSession(sampleSession);
  assert.deepEqual(JSON.parse(await readFile(file,'utf8')),sampleSession);
  if(process.platform!=='win32')assert.equal((await stat(file)).mode&0o777,0o600);
  const next={...sampleSession,cookies:[{...sampleSession.cookies[0],value:'NEW-TEST-SECRET'}]};
  await worker.importSession(next);
  assert.deepEqual(JSON.parse(await readFile(file,'utf8')),next);
  await assert.rejects(worker.importSession({invalid:'secret-input'}),/Invalid session/);
  assert.deepEqual(JSON.parse(await readFile(file,'utf8')),next);
  assert.deepEqual((await readdir(resolve(dir,'.private'))).sort(),['session.json']);
  const audit=await readFile(resolve(dir,'artifacts/local-audit.jsonl'),'utf8');
  assert.match(audit,/session_imported/);assert.ok(!audit.includes('TEST-SECRET'));assert.ok(!audit.includes('test-indexeddb-data'));
  assert.equal(worker.status().phase,'idle');
  await writeFile(resolve(dir,'.private/operator.lock'),'another process');
  await assert.rejects(worker.importSession(sampleSession));
  assert.deepEqual(JSON.parse(await readFile(file,'utf8')),next,'active/stale lock must preserve the saved session');
 } finally {await worker.shutdown();await rm(dir,{recursive:true,force:true});}
});
