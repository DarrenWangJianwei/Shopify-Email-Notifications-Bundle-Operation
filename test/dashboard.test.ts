import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { createServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { chromium } from 'playwright';
import { Auth } from '../server/auth.js';
import { createDashboard } from '../server/app.js';
import type { Operations, Status } from '../server/worker.js';
import { MAX_SESSION_BYTES } from '../server/session.js';
const sessionFixture={cookies:[{name:'fake-cookie',value:'FAKE-SECRET-FOR-IMPORT-TEST',domain:'.shopify.com',path:'/',expires:-1,httpOnly:true,secure:true,sameSite:'Lax'}],origins:[]};

test('dashboard credentials expire and sign-in attempts are limited',()=>{
 let now=100000;const auth=new Auth('strong-local-test-password-123',()=>now);
 assert.equal(auth.login('wrong'),null);
 const signed=auth.login('strong-local-test-password-123')!;
 const req={headers:{cookie:`dashboard=${signed.token}`}} as any;
 assert.ok(auth.session(req));now+=3600001;assert.equal(auth.session(req),undefined);
 const other=new Auth('another-local-test-password-123',()=>now);
 for(let i=0;i<10;i++)other.login('wrong');
 assert.throws(()=>other.login('wrong'),/Too many/);
 assert.throws(()=>new Auth('short'),/24/);
});

test('browser form sign-in preserves Origin and opens the dashboard',async()=>{
 const dir=await mkdtemp(resolve(tmpdir(),'railway-browser-'));await mkdir(resolve(dir,'artifacts'));
 const reserve=createServer();reserve.listen(0,'127.0.0.1');await once(reserve,'listening');
 const port=(reserve.address() as any).port;await new Promise<void>(r=>reserve.close(()=>r()));
 const origin=`http://127.0.0.1:${port}`;
 let imported:unknown;
 const worker:Operations={status:()=>({phase:'idle',message:'Ready'}),stores:()=>[{id:'test-store',templates:['order']}],async startLogin(){},async saveLogin(){},async cancelLogin(){},async startRead(){},async importSession(value){imported=value;},async shutdown(){}};
 const app=createDashboard({password:'local-browser-test-password-123',origin,dataDir:dir,publicDir:resolve('server/public'),worker,secureCookies:false});
 app.server.listen(port,'127.0.0.1');await once(app.server,'listening');
 const browser=await chromium.launch({headless:true});
 try {
  const page=await browser.newPage();page.setDefaultTimeout(10000);await page.goto(origin);
  await page.locator('input[name=password]').fill('local-browser-test-password-123');
  await page.getByRole('button',{name:'Sign in',exact:true}).click();
  await page.getByRole('button',{name:'Run read-only check'}).waitFor();
  await page.waitForFunction(()=>document.querySelector('#store')?.textContent?.includes('test-store'));
  assert.equal(await page.locator('#status').innerText(),'Ready');
  await page.locator('#session-json').fill(JSON.stringify(sessionFixture));
  await page.getByRole('button',{name:'Import and replace session',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('#import-status')?.textContent?.startsWith('Session imported.'));
  assert.equal(await page.locator('#session-json').inputValue(),'');
  assert.deepEqual(imported,sessionFixture);
  assert.ok(!(await page.locator('body').innerText()).includes(sessionFixture.cookies[0].value));
  await page.locator('#session-json').fill('not valid JSON');
  await page.getByRole('button',{name:'Import and replace session',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('#import-status')?.textContent?.startsWith('Invalid JSON.'));
  assert.equal(await page.locator('#session-json').inputValue(),'');
 } finally {await browser.close();app.server.closeAllConnections();await new Promise<void>(r=>app.server.close(()=>r()));await rm(dir,{recursive:true,force:true});}
});

test('HTTP and WebSocket access controls protect login, reads, desktop and artifacts',async()=>{
 const dir=await mkdtemp(resolve(tmpdir(),'railway-console-'));
 await mkdir(resolve(dir,'artifacts','2026-12-04T12-00-00-000Z','test-store'),{recursive:true});
 await writeFile(resolve(dir,'artifacts','2026-12-04T12-00-00-000Z','test-store','order.body.liquid'),'{{ order.name }}');
 const desktop=createServer((_req,res)=>{res.end('desktop test');});
 const desktopWs=new WebSocketServer({server:desktop});
 desktopWs.on('connection',s=>{s.send('ready');s.on('message',(value,binary)=>s.send(value,{binary}));});
 desktop.listen(0,'127.0.0.1');await once(desktop,'listening');
 let phase:Status['phase']='idle',reads=0,imports=0;
 const worker:Operations={status:()=>({phase,message:'test'}),stores:()=>[{id:'test-store',templates:['order']}],
  async startLogin(){phase='login';},async saveLogin(){phase='idle';},async cancelLogin(){phase='idle';},async startRead(){reads++;},async importSession(){imports++;},async shutdown(){}};
 const app=createDashboard({password:'strong-local-test-password-123',origin:'https://console.test',dataDir:dir,publicDir:resolve('server/public'),worker,desktopPort:(desktop.address() as any).port});
 app.server.listen(0,'127.0.0.1');await once(app.server,'listening');
 const base=`http://127.0.0.1:${(app.server.address() as any).port}`;
 const origin={Origin:'https://console.test'};
 try {
  assert.equal((await fetch(base+'/health')).status,200);
  assert.equal((await fetch(base+'/api/status')).status,401);
  assert.equal((await fetch(base+'/desktop/vnc.html')).status,401);
  assert.equal((await fetch(base+'/api/artifact')).status,401);
  assert.equal((await fetch(base+'/api/session/import',{method:'POST',headers:origin,body:'{}'})).status,401);
  const signed=await fetch(base+'/login',{method:'POST',headers:origin,body:new URLSearchParams({password:'strong-local-test-password-123'}),redirect:'manual'});
  assert.equal(signed.status,303);
  const setCookie=signed.headers.get('set-cookie')!;assert.match(setCookie,/HttpOnly/);assert.match(setCookie,/Secure/);assert.match(setCookie,/SameSite=Strict/);
  const Cookie=setCookie.split(';')[0];
  const state=await (await fetch(base+'/api/status',{headers:{Cookie}})).json() as any;
  assert.equal(state.writeEnabled,false);
  const headers={...origin,Cookie,'Content-Type':'application/json','X-CSRF-Token':state.csrf};
  const importBody=JSON.stringify({session:sessionFixture});
  assert.equal((await fetch(base+'/api/session/import',{method:'POST',headers:{Cookie,...origin},body:importBody})).status,403);
  assert.equal((await fetch(base+'/api/session/import',{method:'POST',headers:{...headers,Origin:'https://evil.test'},body:importBody})).status,403);
  const invalid=await fetch(base+'/api/session/import',{method:'POST',headers,body:JSON.stringify({session:{secret:'DO-NOT-ECHO-THIS'}})});
  assert.equal(invalid.status,400);assert.ok(!(await invalid.text()).includes('DO-NOT-ECHO-THIS'));
  assert.equal((await fetch(base+'/api/session/import',{method:'POST',headers,body:'{"secret":"DO-NOT-ECHO-THIS"'})).status,400);
  assert.equal((await fetch(base+'/api/session/import',{method:'POST',headers,body:importBody})).status,200);
  assert.equal((await fetch(base+'/api/session/import',{method:'POST',headers,body:JSON.stringify({session:{...sessionFixture,cookies:[{...sessionFixture.cookies[0],value:'x'.repeat(16000)}]}})})).status,200,'session imports may exceed the old 8 KB body limit');
  assert.equal(imports,2);
  assert.equal((await fetch(base+'/api/session/import',{method:'POST',headers,body:'x'.repeat(MAX_SESSION_BYTES+10)})).status,413);
  assert.equal((await fetch(base+'/api/session.json',{headers:{Cookie}})).status,404,'private sessions must have no download route');
  assert.equal((await fetch(base+'/api/read',{method:'POST',headers:{Cookie,...origin},body:'{}'})).status,403);
  assert.equal((await fetch(base+'/api/read',{method:'POST',headers:{...headers,Origin:'https://evil.test'},body:'{}'})).status,403);
  assert.equal((await fetch(base+'/api/read',{method:'POST',headers,body:'{"store":"unconfigured"}'})).status,400);
  assert.equal((await fetch(base+'/api/read',{method:'POST',headers,body:'{"store":"test-store"}'})).status,200);assert.equal(reads,1);
  assert.equal((await fetch(base+'/api/update',{method:'POST',headers,body:'{}'})).status,404);
  assert.equal((await fetch(base+'/desktop/vnc.html',{headers:{Cookie}})).status,409);
  assert.equal((await fetch(base+'/api/artifact?run=../.private&store=test-store&file=session.json',{headers:{Cookie}})).status,400);
  const record='/api/artifact?run=2026-12-04T12-00-00-000Z&store=test-store&file=order.body.liquid';
  assert.equal(await (await fetch(base+record,{headers:{Cookie}})).text(),'{{ order.name }}');
  const rejected=new WebSocket(base.replace('http:','ws:')+'/desktop/websockify',{headers:origin});
  const rejectedStatus=await new Promise<number>(r=>{rejected.on('unexpected-response',(_req,res)=>{r(res.statusCode!);res.resume();rejected.terminate();});rejected.on('error',()=>{});});
  assert.equal(rejectedStatus,403);
  await fetch(base+'/api/login/start',{method:'POST',headers,body:'{"store":"test-store"}'});
  assert.equal((await fetch(base+'/api/session/import',{method:'POST',headers,body:importBody})).status,409,'busy browser operations block session replacement');
  assert.equal(await (await fetch(base+'/desktop/vnc.html',{headers:{Cookie}})).text(),'desktop test');
  const socket=new WebSocket(base.replace('http:','ws:')+'/desktop/websockify',{headers:{Cookie,...origin}});
  assert.equal((await once(socket,'message'))[0].toString(),'ready');
  socket.send(Buffer.from('binary roundtrip'));
  assert.equal((await once(socket,'message'))[0].toString(),'binary roundtrip');
  await fetch(base+'/api/logout',{method:'POST',headers,body:'{}'});
  assert.equal((await fetch(base+'/api/status',{headers:{Cookie}})).status,401);
  socket.terminate();
 } finally {
  app.closeDesktop();app.server.closeAllConnections();await new Promise<void>(r=>app.server.close(()=>r()));
  for(const client of desktopWs.clients)client.terminate();desktopWs.close();desktop.closeAllConnections();await new Promise<void>(r=>desktop.close(()=>r()));
  await rm(dir,{recursive:true,force:true});
 }
});
