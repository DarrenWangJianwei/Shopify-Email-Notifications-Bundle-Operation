import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { LocalHub } from '../server/local-hub.js';
import { createLocalDashboard } from '../server/local-app.js';

test('native helper pairs, polls, reports failures without leaking its credential, and stops on revoke',{timeout:30000},async()=>{
 const dir=await mkdtemp(resolve(tmpdir(),'native-agent-'));
 await mkdir(resolve(dir,'config'));const config=JSON.parse(await readFile('config/railway.example.json','utf8'));
 const configFile=resolve(dir,'config/local.json');await writeFile(configFile,JSON.stringify(config));
 const hub=await LocalHub.create(resolve(dir,'broker'));
 const reserve=createServer();reserve.listen(0,'127.0.0.1');await once(reserve,'listening');const port=(reserve.address() as any).port;await new Promise<void>(r=>reserve.close(()=>r()));
 const origin=`http://127.0.0.1:${port}`;
 const {server}=createLocalDashboard({password:'test-dashboard-password-long-enough',origin,hub,publicDir:resolve('server/public'),secureCookies:false});
 server.listen(port,'127.0.0.1');await once(server,'listening');
 let runner:ChildProcess|undefined;
 const entry=fileURLToPath(new URL('../agent/runner.ts',import.meta.url));
 try {
  const code=hub.pairCode('owner').code;
  const pair=spawn(process.execPath,['--import','tsx',entry,'pair','--server',origin,'--config',configFile,'--name','Native test computer'],{cwd:process.cwd(),stdio:['pipe','pipe','pipe']});
  let output='';pair.stdout!.on('data',s=>output+=s);pair.stderr!.on('data',s=>output+=s);pair.stdin!.end(code+'\n');
  assert.equal((await once(pair,'exit'))[0],0);
  const credential=JSON.parse(await readFile(resolve(dir,'.private/worker.json'),'utf8'));
  assert.ok(!output.includes(credential.token));
  runner=spawn(process.execPath,['--import','tsx',entry,'run','--config',configFile],{cwd:process.cwd(),stdio:['pipe','pipe','pipe']});
  runner.stdout!.on('data',s=>output+=s);runner.stderr!.on('data',s=>output+=s);
  let online=false;
  for(let i=0;i<40;i++){if((await hub.list('owner'))[0]?.online){online=true;break;}await new Promise(r=>setTimeout(r,100));}
  assert.equal(online,true);
  const worker=(await hub.list('owner'))[0];assert.equal(worker.allowUpdates,false);
  await hub.createJob('owner',worker.id,'read',config.stores[0].id);
  let completed=false;
  for(let i=0;i<60;i++){if((await hub.list('owner'))[0].jobs[0]?.state==='failed'){completed=true;break;}await new Promise(r=>setTimeout(r,100));}
  assert.equal(completed,true,'no local Shopify session should produce a safe failed read, without opening a browser');
  assert.ok(!output.includes(credential.token));
  const exit=once(runner,'exit');await hub.revoke('owner',worker.id);await exit;runner=undefined;
 }finally{
  if(runner && runner.exitCode===null){runner.kill();await once(runner,'exit').catch(()=>{});}
  server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));await rm(dir,{recursive:true,force:true});
 }
});
