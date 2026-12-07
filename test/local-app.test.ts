import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { once } from 'node:events';
import { LocalHub } from '../server/local-hub.js';
import { createLocalDashboard } from '../server/local-app.js';
import { agentRequest, serverOrigin } from '../agent/client.js';
import { createServer } from 'node:http';
import { chromium } from 'playwright';

test('dashboard-to-local-agent flow enforces ownership and never accepts uploaded browser sessions',async()=>{
 const dir=await mkdtemp(resolve(tmpdir(),'local-app-')),origin='https://console.test';
 const hub=await LocalHub.create(dir);
 const {server}=createLocalDashboard({password:'test-dashboard-password-long-enough',origin,hub,publicDir:resolve('server/public')});
 server.listen(0,'127.0.0.1');await once(server,'listening');const base=`http://127.0.0.1:${(server.address() as any).port}`;
 const login=async()=>{
  const response=await fetch(base+'/login',{method:'POST',headers:{Origin:origin},body:new URLSearchParams({password:'test-dashboard-password-long-enough'}),redirect:'manual'});
  assert.equal(response.status,303);const Cookie=response.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ');
  const status=await (await fetch(base+'/api/status',{headers:{Cookie}})).json() as any;
  return {Cookie,Origin:origin,'X-CSRF-Token':status.csrf,'Content-Type':'application/json'};
 };
 try {
  const a=await login(),b=await login();
  assert.equal((await fetch(base+'/api/status')).status,401);
  assert.equal((await fetch(base+'/api/pairing',{method:'POST',headers:{Cookie:a.Cookie,Origin:origin}})).status,403);
  const pairing=await (await fetch(base+'/api/pairing',{method:'POST',headers:a,body:'{}'})).json() as any;
  const p=await agentRequest(base,'/agent/pair',{code:pairing.code,label:'Test local computer'}) as any;
  await agentRequest(base,'/agent/heartbeat',{phase:'idle',stores:[{id:'test-store',templates:['order']}],allowUpdates:false,activeJob:null},p.token);
  const status=await (await fetch(base+'/api/status',{headers:a})).json() as any;
  assert.equal(status.workers[0].id,p.workerId);assert.ok(!JSON.stringify(status).includes(p.token));
  assert.equal((await (await fetch(base+'/api/status',{headers:b})).json() as any).workers.length,0);
  const request={workerId:p.workerId,type:'login',store:'test-store'};
  assert.equal((await fetch(base+'/api/jobs',{method:'POST',headers:b,body:JSON.stringify(request)})).status,400);
  assert.equal((await fetch(base+'/api/jobs',{method:'POST',headers:a,body:JSON.stringify(request)})).status,200);
  const claim=await agentRequest(base,'/agent/poll',{},p.token) as any;
  assert.equal(claim.job.type,'login');assert.equal((await agentRequest(base,'/agent/poll',{},p.token) as any).job,null);
  await agentRequest(base,'/agent/complete',{jobId:claim.job.id,result:{state:'succeeded',phase:'login',code:'ok'}},p.token);
  assert.equal((await fetch(base+'/api/session/import',{method:'POST',headers:a,body:'{}'})).status,404);
  assert.equal((await fetch(base+'/desktop/vnc.html',{headers:a})).status,404);
  assert.equal((await fetch(base+'/agent/poll',{method:'POST',headers:{Origin:origin},body:'{}'})).status,403);
  await fetch(base+'/api/workers/revoke',{method:'POST',headers:a,body:JSON.stringify({workerId:p.workerId})});
  await assert.rejects(agentRequest(base,'/agent/poll',{},p.token));
  assert.throws(()=>serverOrigin('http://remote.example'));
  assert.throws(()=>serverOrigin('https://example.com/path'));
 } finally {server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));await rm(dir,{recursive:true,force:true});}
});

test('browser pairs a named computer and sends login to that computer',async()=>{
 const dir=await mkdtemp(resolve(tmpdir(),'local-ui-')),hub=await LocalHub.create(dir);
 const reserve=createServer();reserve.listen(0,'127.0.0.1');await once(reserve,'listening');const port=(reserve.address() as any).port;await new Promise<void>(r=>reserve.close(()=>r()));
 const origin=`http://127.0.0.1:${port}`;
 const {server}=createLocalDashboard({password:'test-dashboard-password-long-enough',origin,hub,publicDir:resolve('server/public'),secureCookies:false});
 server.listen(port,'127.0.0.1');await once(server,'listening');const browser=await chromium.launch({headless:true});
 try {
  const page=await browser.newPage();page.setDefaultTimeout(15000);await page.goto(origin);
  await page.locator('input').fill('test-dashboard-password-long-enough');await page.getByRole('button',{name:'Sign in',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('#status')?.textContent==='Waiting for a local helper.');
  await page.getByRole('button',{name:'Generate pairing code',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('#pairing')?.textContent?.includes('Pairing code:'));
  const code=/[a-f0-9]{32}/.exec(await page.locator('#pairing').innerText())![0];
  const paired=await agentRequest(origin,'/agent/pair',{code,label:'My local test computer'}) as any;
  await agentRequest(origin,'/agent/heartbeat',{phase:'idle',stores:[{id:'test-store',templates:['order']}],allowUpdates:false,activeJob:null},paired.token);
  await page.waitForFunction(()=>!document.querySelector<HTMLButtonElement>('#login')?.disabled);
  assert.match(await page.locator('#worker-info').innerText(),/My local test computer/);
  assert.equal(await page.locator('#update').isDisabled(),true);
  await page.getByRole('button',{name:'Open Shopify login on this computer',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('#jobs')?.textContent?.includes('queued'));
  const claim=await agentRequest(origin,'/agent/poll',{},paired.token) as any;
  assert.equal(claim.job.type,'login');assert.equal(claim.job.store,'test-store');
  assert.ok(!(await page.locator('body').innerText()).includes(paired.token));
 }finally {await browser.close();server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));await rm(dir,{recursive:true,force:true});}
});
