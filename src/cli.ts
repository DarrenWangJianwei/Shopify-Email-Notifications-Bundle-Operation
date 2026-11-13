import { chromium } from 'playwright';
import { mkdir, open, readFile, unlink } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { configSchema, content, decision, durable, durableText, hash, json, same, requireValidated, validateTemplateSource, type Content } from './core.js';
import { Editor } from './adapter.js';
import { saveAndVerify, skipPostSaveCheck } from './save.js';
import { updateEntry } from './update.js';

const [command,configFile,waveOrPlan,...options]=process.argv.slice(2);
const approval=command==='deploy'?options[0]:undefined;
const flags=command==='deploy'?options.slice(1):options;
const skipPostSaveVerify=skipPostSaveCheck(command,flags);
if(!['login','calibrate','update','plan','deploy','verify','rollback-plan'].includes(command) || !configFile) throw Error('Usage: npm run cli -- update config.json wave [--verify], or login|calibrate|plan|deploy|verify|rollback-plan config.json [wave|plan.json] [plan-sha256]');
const configPath=resolve(configFile), c=configSchema.parse(await json(configPath));
requireValidated(c,command);
if(command!=='login' && !waveOrPlan) throw Error('Supply a wave or plan path');
const root=resolve(dirname(configPath),'..');
const privateDir=resolve(root,'.private'), artifacts=resolve(root,'artifacts');
await mkdir(privateDir,{recursive:true,mode:0o700}); await mkdir(artifacts,{recursive:true,mode:0o700});
const lockPath=resolve(privateDir,'operator.lock');
const lock=await open(lockPath,'wx',0o600).catch(()=>{throw Error('Another run or stale lock exists. Reconcile the prior run before removing .private/operator.lock.');});
let browser:Awaited<ReturnType<typeof chromium.launch>>|undefined;
const run=new Date().toISOString().replace(/[:.]/g,'-');
const runDir=resolve(artifacts,run); await mkdir(runDir,{mode:0o700});
let seq=0;
async function audit(event:string,detail:object={}) {
 const row={seq:++seq,time:new Date().toISOString(),operator:c.operator,event,...detail};
 const f=await open(resolve(runDir,'audit.jsonl'),'a',0o600);
 try {await f.writeFile(JSON.stringify(row)+'\n');await f.sync();} finally {await f.close();}
}
type Entry={store:string;template:string;before:Content;target:Content};
type Plan={schema:1;kind:'deploy'|'rollback';created:string;version:string;configHash:string;wave:string;entries:Entry[];source?:string};
function validatePlan(p:Plan) {
 if(p.schema!==1 || !['deploy','rollback'].includes(p.kind) || p.configHash!==hash(c) || p.version!==c.version || !Array.isArray(p.entries) || !p.entries.length) throw Error('Invalid plan/config/version');
 const keys=new Set<string>();
 for(const e of p.entries) {
  if(!c.stores.some(s=>s.id===e.store && s.wave===p.wave) || !c.templates.some(t=>t.id===e.template)) throw Error('Plan scope mismatch');
  content.parse(e.before);content.parse(e.target);
  const key=e.store+'/'+e.template;if(keys.has(key)) throw Error('Duplicate plan target');keys.add(key);
 }
}
async function requirePilot(wave:string) {
 if(wave==='pilot') return;
 const gate=await json(resolve(privateDir,`pilot-${c.version}.json`));
 if(gate.version!==c.version || gate.configHash!==hash(c) || !gate.reviewedBy || !gate.evidence || !gate.successReceipt) throw Error('Missing human pilot sign-off');
 const receipt=await json(resolve(gate.successReceipt));
 if(receipt.wave!=='pilot' || receipt.kind!=='deploy' || receipt.configHash!==hash(c) || receipt.version!==c.version || !receipt.success || receipt.verified!==true) throw Error('Invalid or unverified pilot receipt; run verify and use its receipt');
}
try {
 await audit('start',{command,configHash:hash(c),version:c.version,skipPostSaveVerify});
 if(skipPostSaveVerify) console.log('Post-save verification disabled: completion will be recorded as unverified.');
 const auth=resolve(privateDir,'session.json');
 if(command==='login') {
  browser=await chromium.launch({headless:false});const context=await browser.newContext();const page=await context.newPage();
  const loginStore=c.stores.find(s=>s.wave==='pilot') ?? c.stores[0];
  await page.goto(`https://admin.shopify.com/store/${loginStore.id}`);
  const rl=createInterface({input:stdin,output:stdout});
  try {await rl.question(`In THIS newly opened browser, complete SSO/MFA and open store ${loginStore.id}. Then press Enter here. Never share credentials. `);} finally {rl.close();}
  const current=new URL(page.url());
  const prefix=`/store/${loginStore.id}`;
  if(current.origin!=='https://admin.shopify.com' || !(current.pathname===prefix || current.pathname.startsWith(prefix+'/'))) throw Error(`Login not saved: this browser is not on store ${loginStore.id}. Run login again and sign in inside the newly opened window.`);
  // Session files are credentials; operator must apply OS ACLs before use.
  await context.storageState({path:auth,indexedDB:true});await audit('session_saved');
 } else if(command==='calibrate') {
  const stores=c.stores.filter(s=>s.wave===waveOrPlan);
  if(!stores.length) throw Error('Empty calibration wave');
  browser=await chromium.launch({headless:false});
  const context=await browser.newContext({storageState:auth});
  try {
   const page=await context.newPage();page.setDefaultTimeout(15000);
   let blocked=false;
   page.on('response',r=>{if(new URL(r.url()).hostname==='admin.shopify.com' && [401,403,429].includes(r.status())) blocked=true;});
   const editor=new Editor(page,c);
   for(const store of stores) for(const template of c.templates) {
    if(blocked) throw Error('Calibration stopped after authentication, permission or rate-limit response');
    const first=await editor.load(store.id,template.id);
    const second=await editor.read();
    if(blocked || !same(first,second)) throw Error('Calibration blocked or unstable full-document read');
    await durable(resolve(runDir,`${store.id}-${template.id}.calibration.json`),first);
    await durableText(resolve(runDir,`${store.id}-${template.id}.body.liquid`),first.body);
    await durableText(resolve(runDir,`${store.id}-${template.id}.subject.txt`),first.subject);
    await audit('calibration_read',{store:store.id,template:template.id,contentHash:hash(first),bodyCharacters:first.body.length});
    console.log(`${store.id}/${template.id}: ${first.body.length} body characters; review calibration.json against a manual full copy.`);
    await new Promise(r=>setTimeout(r,c.intervalMs));
   }
   console.log('Read-only calibration completed. No fields filled or saved. Compare with a manual full copy before marking validated; rehearse writes/rollback on a test store before fleet rollout.');
  } finally {await context.close();}
 } else if(command==='update') {
  const stores=c.stores.filter(s=>s.wave===waveOrPlan);
  if(!stores.length) throw Error('Empty wave');
  await requirePilot(waveOrPlan);
  const targets=new Map<string,Content>();
  // Snapshot source files once so every selected store gets the same release.
  for(const t of c.templates) {
   const value=content.parse({subject:await readFile(resolve(root,t.subject),'utf8'),body:await readFile(resolve(root,t.body),'utf8')});
   validateTemplateSource(value,t.id);
   targets.set(t.id,value);
  }
  await durable(resolve(runDir,'release.json'),{version:c.version,configHash:hash(c),targets:Object.fromEntries(targets)});
  browser=await chromium.launch({headless:false});
  const context=await browser.newContext({storageState:auth});
  try {
   const page=await context.newPage();page.setDefaultTimeout(15000);
   let blocked=false;
   page.on('response',r=>{if(new URL(r.url()).hostname==='admin.shopify.com' && [401,403,429].includes(r.status())) blocked=true;});
   const check=()=>{if(blocked) throw Error('Authentication, permission or rate-limit response; update stopped');};
   const editor=new Editor(page,c), entries:Entry[]=[];
   const throttle=async()=>{await new Promise(r=>setTimeout(r,c.intervalMs));};
   let allVerified=true;
   const makePlan=(entries:Entry[]):Plan=>({schema:1,kind:'deploy',created:new Date().toISOString(),version:c.version,configHash:hash(c),wave:waveOrPlan,entries});
   // Conservative sequential processing also isolates CodeMirror focus.
   for(const store of stores) for(const t of c.templates) {
    if(entries.length) await throttle();
    const result=await updateEntry(editor,store.id,t.id,targets.get(t.id)!,async entry=>{
     const prefix=resolve(runDir,`${entry.store}-${entry.template}`);
     await durable(prefix+'.backup.json',entry);
     await durableText(prefix+'.before.subject.txt',entry.before.subject);
     await durableText(prefix+'.before.body.liquid',entry.before.body);
     // Per-template recovery plan survives a later failed/interrupted fleet run.
     await durable(prefix+'.recovery-plan.json',makePlan([entry]));
     await audit('backup_saved',{store:entry.store,template:entry.template,beforeHash:hash(entry.before),targetHash:hash(entry.target)});
     await audit('update_intent',{store:entry.store,template:entry.template});
    },skipPostSaveVerify,throttle,check);
    entries.push(result.entry);allVerified &&=result.verified;
    await audit(result.verified?'verified':'completed_unverified',{store:store.id,template:t.id,status:result.status,targetHash:hash(result.entry.target)});
    console.log(`${store.id}/${t.id}: ${result.status}${result.verified?' (verified)':' (not verified)'}`);
   }
   const plan=makePlan(entries);
   await durable(resolve(runDir,'plan.json'),plan);
   await durable(resolve(runDir,'receipt.json'),{success:true,verified:allVerified,kind:'deploy',wave:waveOrPlan,version:c.version,configHash:hash(c),planHash:hash(plan)});
   console.log('Update complete. Original content and recovery records are saved in artifacts.');
  } finally {await context.close();}
 } else {
  let plan:Plan|undefined;
  if(command!=='plan') {plan=await json(resolve(waveOrPlan));validatePlan(plan!);}
  if(command==='rollback-plan') {
   const p:Plan={...plan!,kind:'rollback',created:new Date().toISOString(),source:hash(plan),entries:plan!.entries.map(e=>({...e,before:e.target,target:e.before}))};
   await durable(resolve(runDir,'plan.json'),p);console.log(`Rollback plan: ${resolve(runDir,'plan.json')}\nApproval SHA256: ${hash(p)}`);
  } else {
   if(command==='deploy' && approval!==hash(plan)) throw Error('Supply the independently reviewed plan SHA256');
   if(command==='deploy' && plan!.kind==='deploy' && plan!.wave!=='pilot') {
    await requirePilot(plan!.wave);
   }
   browser=await chromium.launch({headless:false});
   // One context per worker; shared storageState is read-only. No persistent profile sharing.
   let stopped=false, next=0, lastStart=0, turn=Promise.resolve();
   const responses=new Set([401,403,429]);
   const entries:Entry[]=plan?.entries ?? [];
   const jobs=command==='plan' ? c.stores.filter(s=>s.wave===waveOrPlan).flatMap(s=>c.templates.map(t=>({store:s.id,template:t.id}))) : entries;
   if(!jobs.length) throw Error('Empty wave');
   const desired=new Map<string,Content>();
   if(command==='plan') for(const t of c.templates) {
    const value={subject:await readFile(resolve(root,t.subject),'utf8'),body:await readFile(resolve(root,t.body),'utf8')};
    validateTemplateSource(value,t.id);desired.set(t.id,value);
   }
   const throttle=()=>{const wait=turn.then(async()=>{const delay=Math.max(0,lastStart+c.intervalMs-Date.now());await new Promise(r=>setTimeout(r,delay));lastStart=Date.now();});turn=wait;return wait;};
   const failures:unknown[]=[];
   await Promise.all(Array.from({length:c.concurrency},async()=>{
    const context=await browser!.newContext({storageState:auth});const page=await context.newPage();page.setDefaultTimeout(15000);
    page.on('response',r=>{if(new URL(r.url()).hostname==='admin.shopify.com' && responses.has(r.status())) stopped=true;});
    const editor=new Editor(page,c);
    try {while(!stopped && next<jobs.length) {
     const job=jobs[next++];await throttle();if(stopped) throw Error('Circuit breaker open');
     const before=await editor.load(job.store,job.template);
     if(stopped) throw Error('Authentication, permission or rate-limit response');
     if(command==='plan') {
      const e={...job,before,target:desired.get(job.template)!};entries.push(e);
      await durable(resolve(runDir,`${job.store}-${job.template}.backup.json`),e);
      await audit('planned',{store:job.store,template:job.template,beforeHash:hash(before),targetHash:hash(e.target)});
     } else {
      const e=job as Entry;
      if(command==='verify') {if(!same(before,e.target)) throw Error('Verification mismatch');}
      else if(decision(before,e.before,e.target)==='write') {
       await durable(resolve(runDir,`${e.store}-${e.template}.backup.json`),{...e,before});
       await audit('write_intent',{store:e.store,template:e.template,beforeHash:hash(before),targetHash:hash(e.target)});
       // Re-read just before fill; operational edit freeze still required (UI has no CAS).
       if(!same(await editor.read(),before) || stopped) throw Error('Editor changed or breaker open');
       await saveAndVerify(editor,e,skipPostSaveVerify,throttle);
      }
      await audit(skipPostSaveVerify?'completed_unverified':'verified',{store:e.store,template:e.template,targetHash:hash(e.target)});
     }
    }} catch(error) {stopped=true;failures.push(error);await audit('failure',{reason:error instanceof Error?error.message:'Unknown failure'});} finally {await context.close();}
   }));
   if(failures.length || stopped) throw Error('Run stopped. Inspect audit; no writes retried automatically.');
   if(command==='plan') {
    const p:Plan={schema:1,kind:'deploy',created:new Date().toISOString(),version:c.version,configHash:hash(c),wave:waveOrPlan,entries};
    await durable(resolve(runDir,'plan.json'),p);console.log(`Dry-run plan: ${resolve(runDir,'plan.json')}\nApproval SHA256: ${hash(p)}`);
   } else {
    await durable(resolve(runDir,'receipt.json'),{success:true,verified:!skipPostSaveVerify,kind:plan!.kind,wave:plan!.wave,version:c.version,configHash:hash(c),planHash:hash(plan)});
    if(skipPostSaveVerify) console.log('Completed without post-save verification. Shopify persistence has not been confirmed.');
   }
  }
 }
 await audit('complete');console.log(`Artifacts: ${runDir}`);
} catch(error) {await audit('aborted',{reason:error instanceof Error?error.message:'Unknown'});process.exitCode=1;console.error(error instanceof Error?error.message:'Failed');}
finally {await browser?.close();await lock.close();await unlink(lockPath);}
