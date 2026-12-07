import { readFile, mkdir, open, unlink } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { hostname } from 'node:os';
import { z } from 'zod';
import { Worker } from '../server/worker.js';
import { configSchema } from '../src/core.js';
import { jobType, resultSchema } from '../server/local-hub.js';
import { agentRequest, ApiError, atomicJson, serverOrigin } from './client.js';

const [command,...args]=process.argv.slice(2),options:Record<string,string|boolean>={};
for(let i=0;i<args.length;i++) {
 const key=args[i];if(key==='--allow-updates'){options[key]=true;continue;}
 if(!['--server','--name','--config','--state'].includes(key)||!args[i+1]||args[i+1].startsWith('--'))throw Error('Unknown or incomplete worker option');
 options[key]=args[++i];
}
if(!['pair','run'].includes(command))throw Error('Usage: npm run worker -- pair --server HTTPS_URL [--name COMPUTER], or run --config config/local.json [--allow-updates]');
const configFile=resolve(String(options['--config']??'config/local.json')),root=resolve(dirname(configFile),'..');
const stateFile=resolve(String(options['--state']??resolve(root,'.private/worker.json')));
if(command==='pair') {
 const server=serverOrigin(String(options['--server']??''));
 await mkdir(dirname(stateFile),{recursive:true,mode:0o700});
 try{await readFile(stateFile);throw Error('A pairing already exists here. Revoke it in the dashboard before removing the local worker.json file and pairing again.');}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
 const terminal=createInterface({input:stdin,output:stdout});
 let code='';try{code=(await terminal.question('Paste the one-time pairing code from your dashboard: ')).trim();}finally{terminal.close();}
 if(!/^[a-f0-9]{32}$/.test(code))throw Error('Invalid pairing code format');
 const result=await agentRequest(server,'/agent/pair',{code,label:String(options['--name']??hostname()).slice(0,60)}) as any;
 code='';const valid=z.object({workerId:z.string().uuid(),token:z.string().regex(/^[a-f0-9]{64}$/)}).strict().parse(result);
 await atomicJson(stateFile,{server,...valid});console.log('Computer paired. Start the local worker with npm run worker -- run --config config/local.json');
} else {
 const pairing=z.object({server:z.string(),workerId:z.string().uuid(),token:z.string().regex(/^[a-f0-9]{64}$/)}).strict().parse(JSON.parse(await readFile(stateFile,'utf8')));
 const server=serverOrigin(pairing.server),config=configSchema.parse(JSON.parse(await readFile(configFile,'utf8')));
 const allowUpdates=options['--allow-updates']===true && config.adapterValidated;
 const lockPath=resolve(root,'.private/worker-runner.lock'),pendingPath=resolve(root,'.private/worker-active.json');
 const worker=await Worker.create(configFile,root,false,'local');
 const lock=await open(lockPath,'wx',0o600).catch(()=>{throw Error('Another local helper is running, or its runner lock needs manual review after a crash.');});
 let stopping=false,active:string|null=null,beatBusy=false;
 const inventory=worker.stores();
 const heartbeat=async()=>{
  if(beatBusy||stopping)return;beatBusy=true;
  try{await agentRequest(server,'/agent/heartbeat',{phase:worker.status().phase,stores:inventory,allowUpdates,activeJob:active},pairing.token);}
  catch(error){if(error instanceof ApiError&&error.status===401){stopping=true;await worker.shutdown();console.error('Pairing revoked or rejected. Helper stopped.');}}
  finally{beatBusy=false;}
 };
 const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));
 type Result=z.infer<typeof resultSchema>;
 const report=async(id:string,result:Result)=>{
  while(!stopping){try{await agentRequest(server,'/agent/complete',{jobId:id,result},pairing.token);return true;}catch(error){if(error instanceof ApiError&&error.status===401){stopping=true;return false;}if(error instanceof ApiError&&[400,404].includes(error.status)){stopping=true;console.error('The broker no longer recognizes the pending job. Review worker-active.json and local backups before pairing or retrying.');return false;}console.error('Completion acknowledgement pending; no job will be replayed.');await sleep(5000);}}return false;
 };
 const execute=async(type:z.infer<typeof jobType>,store:string):Promise<Result>=>{
  const terminalResult=(code:Result['code'],state:Result['state']='failed'):Result=>({state,code,phase:worker.status().phase});
  if(!inventory.some(s=>s.id===store))return terminalResult('config_mismatch');
  try {
   if(type==='login')await worker.startLogin(store);
   if(type==='save-login')await worker.saveLogin();
   if(type==='cancel-login')await worker.cancelLogin();
   if(type==='read')await worker.startRead(store);
   if(type==='update'){if(!allowUpdates)return terminalResult('updates_disabled');await worker.startUpdate(store);}
   while(!stopping&&['starting','reading','updating'].includes(worker.status().phase))await sleep(500);
   const status=worker.status();
   if(stopping)return terminalResult('interrupted','uncertain');
   if(status.resultCode==='read_failed'&&type==='read')return {...terminalResult('read_failed'),run:status.run};
   if(status.resultCode==='update_failed'&&type==='update')return {...terminalResult('update_failed','uncertain'),run:status.run};
   return {state:'succeeded',code:'ok',phase:status.phase,...(type==='read'||type==='update'?{run:status.run}:{}),...(type==='read'?{counts:status.lastRead?.map(r=>({template:r.template,bodyCharacters:r.bodyCharacters}))}:{})};
  } catch {return terminalResult('operation_failed',type==='update'?'uncertain':'failed');}
 };
 worker.setProgress((template,state)=>{if(active)void agentRequest(server,'/agent/progress',{jobId:active,progress:{template,state}},pairing.token).catch(()=>{});});
 for(const signal of ['SIGTERM','SIGINT'] as const)process.on(signal,()=>{stopping=true;void worker.shutdown();});
 const timer=setInterval(()=>void heartbeat(),5000);
 try {
  // A restart reports unfinished work as uncertain. It never executes the old command again.
  let previous:any;
  try{previous=JSON.parse(await readFile(pendingPath,'utf8'));}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw Error('Pending job record needs manual review');}
  if(previous){if(previous.workerId && previous.workerId!==pairing.workerId)throw Error('Pending work belongs to a previous pairing. Review local artifacts and worker-active.json before continuing.');active=z.string().uuid().parse(previous.id);const result=previous.result?resultSchema.parse(previous.result):{state:'uncertain' as const,code:'interrupted' as const,phase:'idle' as const};await heartbeat();if(await report(active,result)){await unlink(pendingPath);active=null;}}
  console.log(`Local helper online. Updates ${allowUpdates?'ENABLED using local files':'disabled'}. Shopify sessions and backups stay on this computer.`);
  await heartbeat();
  while(!stopping) {
   try {
    const response=await agentRequest(server,'/agent/poll',{},pairing.token) as any;
    if(!response.job){await sleep(2000);continue;}
    const job=z.object({id:z.string().uuid(),type:jobType,store:z.string().regex(/^[a-z0-9][a-z0-9-]{0,80}$/)}).strict().parse(response.job);
    active=job.id;await atomicJson(pendingPath,{...job,workerId:pairing.workerId});console.log(`Starting ${job.type} for ${job.store}`);
    const result=await execute(job.type,job.store);await atomicJson(pendingPath,{...job,workerId:pairing.workerId,result});
    if(await report(job.id,result)){await unlink(pendingPath);active=null;console.log(`Job ${result.state}: ${result.code}${result.run?' 路 local run '+result.run:''}`);}
   } catch(error){if(error instanceof ApiError&&error.status===401){stopping=true;break;}console.error('Dashboard connection unavailable. Waiting without replaying any browser action.');await sleep(5000);}
  }
 } finally {clearInterval(timer);await worker.shutdown();await lock.close();await unlink(lockPath);}
}
