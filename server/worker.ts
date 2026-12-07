import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { mkdir, open, readFile, rename, stat, unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { configSchema, content, durable, durableText, hash, json, same, requireValidated, validateTemplateSource, type Config, type Content } from '../src/core.js';
import { updateEntry, type UpdateEntry } from '../src/update.js';
import { Editor } from '../src/adapter.js';
import { parseSession, writeSession } from './session.js';
import { diagnoseRead, type ReadContext } from './diagnostics.js';
import { inspectFailedPage, captureFailureScreenshot } from './inspection.js';

export type Status={phase:'idle'|'starting'|'login'|'reading'|'updating';message:string;run?:string;resultCode?:'read_complete'|'read_failed'|'update_complete'|'update_failed';lastRead?:{store:string;template:string;bodyCharacters:number}[]};
export interface Operations {
 status():Status;
 stores():{id:string;templates:string[]}[];
 startLogin(store:string):Promise<void>;
 saveLogin():Promise<void>;
 cancelLogin():Promise<void>;
 startRead(store:string):Promise<void>;
 importSession(value:unknown):Promise<void>;
 shutdown():Promise<void>;
}
export class Worker implements Operations {
 private current:Status={phase:'idle',message:'Ready. Hosted proof of concept: automatic reads only.'};
 private browser?:Browser;private context?:BrowserContext;private page?:Page;
 private lease?:Awaited<ReturnType<typeof open>>;
 private timer?:ReturnType<typeof setTimeout>;
 private loginStore?:string;
 private background?:Promise<void>;
 private closing=false;
 private progress?: (template:string,state:'reading'|'backup_saved'|'saved'|'already_current')=>void;
 private constructor(private c:Config,private dataDir:string,private headless:boolean,private location:'server'|'local') {}
 static async create(configFile:string,dataDir:string,headless=false,location:'server'|'local'='server') {
  const c=configSchema.parse(await json(configFile));
  if(c.concurrency!==1) throw Error('Browser worker requires concurrency 1');
  await mkdir(resolve(dataDir,'.private'),{recursive:true,mode:0o700});
  await mkdir(resolve(dataDir,'artifacts'),{recursive:true,mode:0o700});
  // Fail startup if persistent storage is not writable.
  const probe=resolve(dataDir,'.private',`.probe-${randomUUID()}`);
  await durable(probe,{ok:true});await unlink(probe);
  return new Worker(c,dataDir,headless,location);
 }
 status():Status {return structuredClone(this.current);}
 stores() {return this.c.stores.map(s=>({id:s.id,templates:this.c.templates.map(t=>t.id)}));}
 setProgress(listener:NonNullable<Worker['progress']>){this.progress=listener;}
 private assertStore(store:string) {if(!this.c.stores.some(s=>s.id===store)) throw Error('Unknown configured store');}
 private authFile() {return resolve(this.dataDir,'.private/session.json');}
 private lockFile() {return resolve(this.dataDir,'.private/operator.lock');}
 private async acquire() {
  if(this.closing || this.current.phase!=='idle') throw Error('Another operation is active');
  this.current={phase:'starting',message:'Starting browser'};
  try {
   this.lease=await open(this.lockFile(),'wx',0o600);
   await this.lease.writeFile(JSON.stringify({pid:process.pid,started:new Date().toISOString()}));await this.lease.sync();
  } catch(error) {this.current={phase:'idle',message:'Could not acquire the operation lock. Check for another process or a stale lock.'};throw error;}
 }
 private async release() {
  clearTimeout(this.timer);
  try {await this.browser?.close();} finally {
   this.browser=undefined;this.context=undefined;this.page=undefined;
   if(this.lease) {await this.lease.close();this.lease=undefined;await unlink(this.lockFile());}
  }
 }
 private async audit(event:string,details:object={}) {
  const file=await open(resolve(this.dataDir,'artifacts','hosted-audit.jsonl'),'a',0o600);
  try {await file.writeFile(JSON.stringify({time:new Date().toISOString(),operator:this.c.operator,event,...details})+'\n');await file.sync();} finally {await file.close();}
 }
 private async launch(session=false) {
  this.browser=await chromium.launch({headless:this.headless,args:['--disable-dev-shm-usage','--window-size=1280,900']});
  this.context=await this.browser.newContext({viewport:{width:1240,height:820},...(session?{storageState:this.authFile()}:{})});
  this.page=await this.context.newPage();this.page.setDefaultTimeout(20000);
 }
 async startLogin(store:string) {
  this.assertStore(store);await this.acquire();
  try {
   await this.launch();this.loginStore=store;
   await this.page!.goto(`https://admin.shopify.com/store/${store}`,{waitUntil:'domcontentloaded',timeout:45000});
   this.current={phase:'login',message:`Complete Shopify login/MFA in the ${this.location==='local'?'local':'remote'} browser, open ${store}, then Save session.`};
   this.timer=setTimeout(()=>{void this.cancelLogin().catch(()=>{});},15*60*1000);this.timer.unref();
   await this.audit('login_opened',{store});
  } catch {await this.release();this.current={phase:'idle',message:'Could not open Shopify login. Check browser/server logs and try manually.'};throw Error(this.current.message);}
 }
 async saveLogin() {
  if(this.current.phase!=='login' || !this.page || !this.context) throw Error('No login is active');
  const url=new URL(this.page.url()),prefix=`/store/${this.loginStore}`;
  if(url.origin!=='https://admin.shopify.com' || !(url.pathname===prefix || url.pathname.startsWith(prefix+'/'))) throw Error('Session not saved: complete login and open the selected Shopify store first');
  const tmp=resolve(this.dataDir,'.private',`session-${randomUUID()}.tmp`);
  await this.context.storageState({path:tmp,indexedDB:true});
  const file=await open(tmp,'r+');try {await file.chmod(0o600);await file.sync();} finally {await file.close();}
  await rename(tmp,this.authFile());
  await this.audit('session_saved',{store:this.loginStore});await this.release();
  this.current={phase:'idle',message:`Session saved ${this.location==='local'?'on this computer':'on the server'}. Run a read-only check to validate reuse.`};
 }
 async cancelLogin() {
  if(!['login','starting'].includes(this.current.phase)) throw Error('No login is active');
  await this.release();this.current={phase:'idle',message:'Login browser closed.'};
 }
 async importSession(value:unknown) {
  const state=parseSession(value);
  await this.acquire();
  this.current={phase:'starting',message:'Importing private session file'};
  let message='Session import failed; check server storage permissions.';
  let saved=false;
  try {
   await writeSession(this.dataDir,state);
   saved=true;
   // Only the action is audited; no session contents, cookie names or token values.
   await this.audit('session_imported');
   message='Session imported. Run a read-only check to confirm Shopify accepts it from this server.';
  } catch {if(saved)message='Session file saved, but audit recording failed. Check server storage before using it.';throw Error(message);} finally {
   await this.release();this.current={phase:'idle',message};
  }
 }
 async startRead(store:string) {
  this.assertStore(store);await stat(this.authFile()).catch(()=>{throw Error('Sign into Shopify and save a server session first');});
  await this.acquire();
  this.current={phase:'reading',message:`Reading ${store}. No automatic edits or saves.`};
  this.background=this.read(store).catch(()=>{});
 }
 private async read(store:string) {
  const run=new Date().toISOString().replace(/[:.]/g,'-')+'-'+randomUUID().slice(0,8);
  const dir=resolve(this.dataDir,'artifacts',run,store);
  const results:NonNullable<Status['lastRead']>=[];
  let outcome:Status={phase:'idle',message:'Read stopped.',run};
  let stage:ReadContext['stage']='browser',activeTemplate=this.c.templates[0]?.id,blockedStatus:number|undefined;
  try {
   await this.audit('read_started',{store,run});await this.launch(true);
   this.page!.on('response',r=>{if(new URL(r.url()).hostname==='admin.shopify.com' && [401,403,429].includes(r.status()))blockedStatus=r.status();});
   const editor=new Editor(this.page!,this.c);
   for(const t of this.c.templates) {
    activeTemplate=t.id;stage='navigation';
    this.progress?.(t.id,'reading');
    if(blockedStatus || this.closing) throw Error('Read stopped');
    const first=await editor.load(store,t.id);stage='readback';
    const second=await editor.read();
    if(blockedStatus || !same(first,second)) throw Error('Read blocked or unstable');
    stage='storage';
    await durable(resolve(dir,t.id+'.calibration.json'),first);
    await durableText(resolve(dir,t.id+'.body.liquid'),first.body);
    await durableText(resolve(dir,t.id+'.subject.txt'),first.subject);
    results.push({store,template:t.id,bodyCharacters:first.body.length});
    await this.audit('template_read',{run,store,template:t.id,contentHash:hash(first)});
    await new Promise(r=>setTimeout(r,this.c.intervalMs));
   }
   await durable(resolve(this.dataDir,'artifacts',run,'receipt.json'),{kind:'calibration',success:true,configHash:hash(this.c),store,results});
   outcome={phase:'idle',message:'Read completed. Compare the captured content with a manual full copy before trusting the adapter.',run,lastRead:results,resultCode:'read_complete'};
   await this.audit('read_completed',{store,run});
  } catch(error) {
   // Raw errors/URLs/headings may include tokens. Inspect in memory, return only fixed messages/codes.
   const raw=error instanceof Error?error.message:'';
   const selector=(['heading','subject','body'] as const).find(name=>raw.includes(`locator('${name==='heading'?this.c.adapter.title:this.c.adapter[name]}')`));
   const headings=this.page?await this.page.locator('h1, [role="heading"]').allTextContents().then(v=>v.join(' ').slice(0,3000)).catch(()=>''):'';
   let timeout:ReturnType<typeof setTimeout>|undefined;
   const inspection=this.page?await Promise.race([
    inspectFailedPage(this.page,this.c.adapter).catch(()=>undefined),
    new Promise<undefined>(r=>{timeout=setTimeout(()=>r(undefined),3000);})
   ]).finally(()=>clearTimeout(timeout)):undefined;
   const diagnostic=diagnoseRead({stage,url:this.page?.url(),expectedPath:this.c.stores.find(s=>s.id===store)?.templates[activeTemplate],headings,blockedStatus,selector,verification:inspection?.verification,accessDenied:inspection?.accessDenied});
   const screenshotAvailable=this.page?await captureFailureScreenshot(this.page,resolve(dir,activeTemplate+'.diagnostic.png')):false;
   outcome={phase:'idle',message:`Read failed [${diagnostic.code}]. ${diagnostic.message}${screenshotAvailable?' A masked diagnostic screenshot is available in the local run records.':''}`,run,resultCode:'read_failed'};
   await durable(resolve(dir,activeTemplate+'.diagnostic.json'),{store,template:activeTemplate,stage,...diagnostic,page:inspection,screenshotAvailable}).catch(()=>{});
   await this.audit('read_failed',{store,run,template:activeTemplate,stage,code:diagnostic.code});
  } finally {await this.release();this.current=outcome;}
 }
 async startUpdate(store:string) {
  this.assertStore(store);requireValidated(this.c,'update');
  await stat(this.authFile()).catch(()=>{throw Error('Sign into Shopify locally first');});
  await this.acquire();this.current={phase:'updating',message:`Updating ${store} using local template files.`};
  this.background=this.update(store).catch(()=>{});
 }
 private async update(store:string) {
  const run=new Date().toISOString().replace(/[:.]/g,'-')+'-'+randomUUID().slice(0,8),dir=resolve(this.dataDir,'artifacts',run);
  const configured=this.c.stores.find(s=>s.id===store)!;
  let outcome:Status={phase:'idle',message:'Update stopped. Review local records before retrying.',run,resultCode:'update_failed'};
  try {
   if(configured.wave!=='pilot') {
    const gate=await json(resolve(this.dataDir,'.private',`pilot-${this.c.version}.json`));
    const receipt=await json(resolve(this.dataDir,gate.successReceipt));
    if(gate.version!==this.c.version || gate.configHash!==hash(this.c) || !gate.reviewedBy || !gate.evidence || !receipt.success || receipt.verified!==true || receipt.configHash!==hash(this.c) || receipt.wave!=='pilot')throw Error('Missing verified pilot sign-off');
   }
   const targets=new Map<string,Content>();
   for(const t of this.c.templates) {
    const value=content.parse({subject:await readFile(resolve(this.dataDir,t.subject),'utf8'),body:await readFile(resolve(this.dataDir,t.body),'utf8')});validateTemplateSource(value,t.id);targets.set(t.id,value);
   }
   await durable(resolve(dir,'release.json'),{version:this.c.version,configHash:hash(this.c),targets:Object.fromEntries(targets)});
   await this.launch(true);let blocked=false;
   this.page!.on('response',r=>{if(new URL(r.url()).hostname==='admin.shopify.com'&&[401,403,429].includes(r.status()))blocked=true;});
   const check=()=>{if(blocked||this.closing)throw Error('Update stopped');};
   const editor=new Editor(this.page!,this.c),entries:UpdateEntry[]=[];
   const makePlan=(entries:UpdateEntry[])=>({schema:1,kind:'deploy',created:new Date().toISOString(),version:this.c.version,configHash:hash(this.c),wave:configured.wave,entries});
   const throttle=async()=>{await new Promise(r=>setTimeout(r,this.c.intervalMs));};
   let verified=true;
   for(const t of this.c.templates) {
    if(entries.length)await throttle();this.progress?.(t.id,'reading');
    const result=await updateEntry(editor,store,t.id,targets.get(t.id)!,async entry=>{
     const prefix=resolve(dir,store,t.id);await durable(prefix+'.backup.json',entry);
     await durableText(prefix+'.before.subject.txt',entry.before.subject);await durableText(prefix+'.before.body.liquid',entry.before.body);
     await durable(prefix+'.recovery-plan.json',makePlan([entry]));
     await this.audit('local_update_intent',{store,template:t.id,run,beforeHash:hash(entry.before),targetHash:hash(entry.target)});this.progress?.(t.id,'backup_saved');
    },true,throttle,check);
    entries.push(result.entry);verified&&=result.verified;this.progress?.(t.id,result.status);
    await this.audit('local_update_completed',{store,template:t.id,run,status:result.status,verified:result.verified});
   }
   const plan=makePlan(entries);await durable(resolve(dir,'plan.json'),plan);
   await durable(resolve(dir,'receipt.json'),{success:true,verified,kind:'deploy',wave:configured.wave,version:this.c.version,configHash:hash(this.c),planHash:hash(plan)});
   outcome={phase:'idle',message:'Update completed. Post-save verification was skipped; review local records and Shopify Preview.',run,resultCode:'update_complete'};
  } catch {await this.audit('local_update_failed',{store,run}).catch(()=>{});}
  finally {await this.release();this.current=outcome;}
 }
 async shutdown() {
  this.closing=true;await this.browser?.close();
  if(this.background)await this.background;
  await this.release();
 }
}
