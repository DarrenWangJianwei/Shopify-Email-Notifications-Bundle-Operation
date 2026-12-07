import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { mkdir, readFile, open, rename, unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import { z } from 'zod';

const id=z.string().regex(/^[a-z0-9][a-z0-9-]{0,80}$/);
export const jobType=z.enum(['login','save-login','cancel-login','read','update']);
export type JobType=z.infer<typeof jobType>;
const inventory=z.array(z.object({id,templates:z.array(id).min(1).max(100)}).strict()).max(2000);
export const heartbeat=z.object({phase:z.enum(['idle','starting','login','reading','updating']),stores:inventory,allowUpdates:z.boolean(),activeJob:z.string().uuid().nullable()}).strict();
export const resultSchema=z.object({state:z.enum(['succeeded','failed','uncertain']),phase:heartbeat.shape.phase,code:z.enum(['ok','operation_failed','read_failed','update_failed','interrupted','login_required','config_mismatch','updates_disabled']),run:z.string().regex(/^[\w.-]{1,120}$/).optional(),counts:z.array(z.object({template:id,bodyCharacters:z.number().int().min(0)}).strict()).max(100).optional()}).strict();
type Result=z.infer<typeof resultSchema>;
type Agent={id:string;owner:string;label:string;tokenHash:string;revoked:boolean;seen:number;phase:z.infer<typeof heartbeat>['phase'];stores:z.infer<typeof inventory>;allowUpdates:boolean;activeJob:string|null;blocked:boolean};
type Job={id:string;workerId:string;type:JobType;store:string;state:'queued'|'running'|'succeeded'|'failed'|'uncertain';created:number;updated:number;result?:Result;progress?:{template:string;state:'reading'|'backup_saved'|'saved'|'already_current'}};
type State={version:1;agents:Agent[];jobs:Job[]};
const digest=(s:string)=>createHash('sha256').update(s).digest('hex');

export class LocalHub {
 private codes=new Map<string,{owner:string;expires:number}>();
 private chain:Promise<unknown>=Promise.resolve();
 private state:State={version:1,agents:[],jobs:[]};
 private constructor(private dir:string,private now=()=>Date.now()) {}
 static async create(dir:string,now?:()=>number) {
  const hub=new LocalHub(dir,now);await mkdir(resolve(dir,'.private'),{recursive:true,mode:0o700});
  try {hub.state=JSON.parse(await readFile(hub.path(),'utf8'));if(hub.state.version!==1 || !Array.isArray(hub.state.agents) || !Array.isArray(hub.state.jobs))throw Error('Invalid worker registry');}
  catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw Error('Local-worker registry could not be loaded. Restore it from protected storage.');}
  return hub;
 }
 private path(){return resolve(this.dir,'.private/local-workers.json');}
 private async transact<T>(fn:()=>T):Promise<T> {
  const operation=this.chain.then(async()=>{
   const before=structuredClone(this.state);
   try {
    const result=fn();const tmp=resolve(this.dir,'.private','hub-'+randomUUID()+'.tmp');
    try {const f=await open(tmp,'wx',0o600);try{await f.writeFile(JSON.stringify(this.state));await f.sync();}finally{await f.close();}await rename(tmp,this.path());}finally{await unlink(tmp).catch(()=>{});}
    return result;
   }catch(error){this.state=before;throw error;}
  });this.chain=operation.then(()=>{},()=>{});return operation;
 }
 private expire() {
  for(const a of this.state.agents)if(a.activeJob && this.now()-a.seen>90000){
   const job=this.state.jobs.find(j=>j.id===a.activeJob);
   if(job && ['queued','running'].includes(job.state)){job.state='uncertain';job.updated=this.now();a.blocked=true;}
  }
 }
 private authenticate(token:string) {
  if(!/^[a-f0-9]{64}$/.test(token))throw Error('Worker authentication failed');
  const a=this.state.agents.find(a=>!a.revoked && a.tokenHash===digest(token));if(!a)throw Error('Worker authentication failed');return a;
 }
 private owned(owner:string,id:string){const a=this.state.agents.find(a=>a.owner===owner && a.id===id && !a.revoked);if(!a)throw Error('Worker not found');return a;}
 pairCode(owner:string) {
  for(const [key,value] of this.codes)if(value.expires<this.now() || value.owner===owner)this.codes.delete(key);
  if(this.codes.size>=100)throw Error('Too many pending pairings');
  const code=randomBytes(16).toString('hex');this.codes.set(digest(code),{owner,expires:this.now()+5*60*1000});return {code,expiresInSeconds:300};
 }
 async pair(code:string,label:string) {
  if(!/^[a-f0-9]{32}$/.test(code) || !label.trim() || label.length>60)throw Error('Invalid pairing request');
  return this.transact(()=>{
   const pairing=this.codes.get(digest(code));if(!pairing || pairing.expires<=this.now())throw Error('Pairing code expired or invalid');
   if(this.state.agents.filter(a=>a.owner===pairing.owner && !a.revoked).length>=10)throw Error('Revoke an unused worker before pairing another');
   const token=randomBytes(32).toString('hex'),workerId=randomUUID();
   this.state.agents.push({id:workerId,owner:pairing.owner,label:label.trim(),tokenHash:digest(token),revoked:false,seen:0,phase:'idle',stores:[],allowUpdates:false,activeJob:null,blocked:false});
   this.codes.delete(digest(code));return {workerId,token};
  });
 }
 async beat(token:string,input:unknown) {
  const report=heartbeat.parse(input);
  return this.transact(()=>{
   this.expire();const a=this.authenticate(token);a.seen=this.now();a.phase=report.phase;a.stores=report.stores;a.allowUpdates=report.allowUpdates;
   if(a.activeJob && report.activeJob!==a.activeJob) {
    const j=this.state.jobs.find(j=>j.id===a.activeJob);
    // A queued job has not been claimed yet; otherwise a missing local job means interrupted execution.
    if(j && j.state!=='queued' && this.now()-j.updated>15000){j.state='uncertain';a.blocked=true;}
   }
   return {ok:true,blocked:a.blocked};
  });
 }
 async list(owner:string) {
  return this.transact(()=>{
   this.expire();return this.state.agents.filter(a=>a.owner===owner && !a.revoked).map(a=>({id:a.id,label:a.label,online:this.now()-a.seen<20000 && a.seen>0,phase:a.phase,stores:a.stores,allowUpdates:a.allowUpdates,blocked:a.blocked,activeJob:a.activeJob,jobs:this.state.jobs.filter(j=>j.workerId===a.id).slice(-20).reverse()}));
  });
 }
 async createJob(owner:string,workerId:string,type:JobType,store:string) {
  return this.transact(()=>{
   this.expire();const a=this.owned(owner,workerId);
   if(a.blocked || a.activeJob)throw Error('Worker is busy or has an interrupted job to review');
   if(!a.seen || this.now()-a.seen>=20000)throw Error('Worker is offline. Start the local helper first.');
   if(!a.stores.some(s=>s.id===store))throw Error('Store is not configured on this computer');
   if(type==='update' && !a.allowUpdates)throw Error('Updates are not enabled on this computer');
   if(['save-login','cancel-login'].includes(type)?a.phase!=='login':a.phase!=='idle')throw Error('Worker is not ready for this action');
   const job:Job={id:randomUUID(),workerId,type,store,state:'queued',created:this.now(),updated:this.now()};
   this.state.jobs.push(job);a.activeJob=job.id;
   // Keep bounded history without removing any active job.
   while(this.state.jobs.length>1000){const i=this.state.jobs.findIndex(j=>!this.state.agents.some(a=>a.activeJob===j.id));if(i<0)break;this.state.jobs.splice(i,1);}
   return {jobId:job.id};
  });
 }
 async poll(token:string) {
  return this.transact(()=>{
   this.expire();const a=this.authenticate(token);a.seen=this.now();
   if(a.blocked)return {job:null,blocked:true};
   const job=this.state.jobs.find(j=>j.workerId===a.id && j.state==='queued');
   if(!job)return {job:null,blocked:false};
   job.state='running';job.updated=this.now();return {job:{id:job.id,type:job.type,store:job.store},blocked:false};
  });
 }
 async complete(token:string,jobId:string,input:unknown) {
  const result=resultSchema.parse(input);
  return this.transact(()=>{
   const a=this.authenticate(token),job=this.state.jobs.find(j=>j.id===jobId && j.workerId===a.id);
   if(!job)throw Error('Unknown job');
   if(job.result)return {ok:true}; // Lost acknowledgement: accept the same completion without executing twice.
   if(a.activeJob!==job.id || job.state==='queued')throw Error('Job is not claimed by this worker');
   job.result=result;job.state=result.state;job.updated=this.now();a.activeJob=null;a.phase=result.phase;
   a.blocked=result.state==='uncertain';return {ok:true};
  });
 }
 async progress(token:string,jobId:string,input:unknown) {
  const value=z.object({template:id,state:z.enum(['reading','backup_saved','saved','already_current'])}).strict().parse(input);
  return this.transact(()=>{const a=this.authenticate(token),j=this.state.jobs.find(j=>j.id===jobId&&j.workerId===a.id);if(!j || a.activeJob!==j.id || j.state==='queued')throw Error('Job is not active');j.progress=value;j.updated=this.now();return {ok:true};});
 }
 async resolveInterrupted(owner:string,workerId:string) {
  return this.transact(()=>{
   const a=this.owned(owner,workerId);if(!a.blocked || a.phase!=='idle' || this.now()-a.seen>=20000)throw Error('Review the local computer and wait until its helper is online and idle');
   a.activeJob=null;a.blocked=false;return {ok:true};
  });
 }
 async revoke(owner:string,workerId:string) {
  return this.transact(()=>{const a=this.owned(owner,workerId);a.revoked=true;if(a.activeJob){const j=this.state.jobs.find(j=>j.id===a.activeJob);if(j){j.state='uncertain';j.updated=this.now();}}return {ok:true};});
 }
}
