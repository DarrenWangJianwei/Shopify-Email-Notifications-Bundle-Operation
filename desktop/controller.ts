import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { atomicJson } from './storage.js';
import { type Settings } from './model.js';
import { Worker, type Status } from '../engine/worker.js';

const jobSchema=z.object({id:z.string().uuid(),type:z.enum(['read','update']),stores:z.array(z.string()),started:z.string(),state:z.enum(['running','completed','failed','stopped','interrupted']),results:z.array(z.object({store:z.string(),state:z.enum(['completed','failed']),message:z.string(),run:z.string().optional()}))});
type Job=z.infer<typeof jobSchema>;
const journalSchema=z.object({schema:z.literal(1),blocked:z.boolean(),current:jobSchema.nullable(),history:z.array(jobSchema)});
type Journal=z.infer<typeof journalSchema>;
export interface Engine {
 status():Status;startLogin(store:string):Promise<void>;saveLogin():Promise<void>;cancelLogin():Promise<void>;
 startRead(store:string):Promise<void>;startUpdate(store:string):Promise<void>;shutdown():Promise<void>;
 setProgress(listener:(template:string,state:'reading'|'backup_saved'|'saved'|'already_current')=>void):void;
}
type Factory=()=>Promise<Engine>;
export class DesktopController {
 private worker?:Engine;private task?:Promise<void>;private preparing=false;private cancel=false;
 private message='Ready';private store:string|null=null;private progress:string|null=null;
 private journal:Journal={schema:1,blocked:false,current:null,history:[]};
 private constructor(private root:string,private factory:Factory,private before:()=>Promise<void>,private after:()=>Promise<void>,private betweenStores:()=>Promise<void>){}
 static async create(root:string,hooks:{before:()=>Promise<void>;after:()=>Promise<void>;betweenStores?:()=>Promise<void>},factory?:Factory){
  const c=new DesktopController(root,factory??(()=>Worker.create(resolve(root,'config/local.json'),root,false,'local')),hooks.before,hooks.after,hooks.betweenStores??(()=>new Promise(r=>setTimeout(r,5000))));
  try{c.journal=journalSchema.parse(JSON.parse(await readFile(resolve(root,'jobs.json'),'utf8')));}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw Error('Local job history is unreadable. Keep the records and contact your administrator.');}
  if(c.journal.current){c.journal.current.state='interrupted';c.journal.history.unshift(c.journal.current);c.journal.current=null;c.journal.blocked=true;await c.persist();c.message='A previous operation was interrupted. Review Shopify and local records before enabling another update.';}
  return c;
 }
 private persist(){this.journal.history=this.journal.history.slice(0,100);return atomicJson(resolve(this.root,'jobs.json'),this.journal);}
 get busy(){return this.preparing||!!this.task||!!this.worker&&this.worker.status().phase!=='idle';}
 status(){const engine=this.worker?.status();return {busy:this.busy,phase:this.preparing?'starting':this.task?(engine?.phase==='idle'?'finishing':engine?.phase??'starting'):engine?.phase??'idle',message:this.message,store:this.store,progress:this.progress,blocked:this.journal.blocked,history:this.journal.history,current:this.journal.current};}
 private async prepare(){if(this.busy)throw Error('Finish the current operation first');this.preparing=true;try{await this.worker?.shutdown();this.worker=undefined;await this.before();this.worker=await this.factory();this.worker.setProgress((template,state)=>{this.progress=`${template}: ${state}`;});}catch(e){await this.after();throw e;}finally{this.preparing=false;}}
 private select(settings:Settings,stores:unknown){const selected=z.array(z.string()).min(1,'Select at least one store').parse(stores);if(new Set(selected).size!==selected.length||selected.some(s=>!settings.stores.includes(s)))throw Error('Select stores from the saved configuration');return selected;}
 async login(settings:Settings,stores:unknown){const selected=this.select(settings,stores);if(selected.length!==1)throw Error('Select exactly one store for Shopify login');await this.prepare();this.store=selected[0];try{await this.worker!.startLogin(selected[0]);this.message='Complete Shopify login in the local browser, then click Save login.';}catch(e){await this.worker!.shutdown();this.worker=undefined;await this.after();throw e;}}
 async saveLogin(){if(this.task||this.preparing||this.worker?.status().phase!=='login')throw Error('Open Shopify login first');this.preparing=true;try{await this.worker.saveLogin();this.message='Shopify login saved on this computer.';}finally{this.preparing=false;if(this.worker?.status().phase==='idle'){await this.worker.shutdown();this.worker=undefined;await this.after();}}}
 async cancelLogin(){if(this.task||this.preparing)throw Error('An operation is active');if(this.worker){await this.worker.cancelLogin();await this.worker.shutdown();this.worker=undefined;await this.after();}this.message='Login browser closed.';}
 async start(type:'read'|'update',settings:Settings,stores:unknown){
  const selected=this.select(settings,stores);
  if(type==='update'&&(this.journal.blocked||!settings.validated||!settings.allowUpdates))throw Error('Review prior results and enable updates in saved settings first');
  await this.prepare();this.cancel=false;
  this.journal.current={id:randomUUID(),type,stores:selected,started:new Date().toISOString(),state:'running',results:[]};
  try{await this.persist();}catch(e){await this.worker!.shutdown();this.worker=undefined;await this.after();throw e;}
  this.task=this.run(type,selected).finally(()=>{this.task=undefined;});
 }
 private async run(type:'read'|'update',stores:string[]){
  const job=this.journal.current!;
  try{
   for(const [index,store] of stores.entries()){if(index&&!this.cancel)await this.betweenStores();if(this.cancel){job.state='stopped';break;}this.store=store;this.progress=null;this.message=`${type==='read'?'Reading':'Updating'} ${store}`;
    try{
     await (type==='read'?this.worker!.startRead(store):this.worker!.startUpdate(store));
     while(['starting','reading','updating'].includes(this.worker!.status().phase))await new Promise(r=>setTimeout(r,100));
     const status=this.worker!.status(),success=status.resultCode===(type==='read'?'read_complete':'update_complete');
     job.results.push({store,state:success?'completed':'failed',message:status.message,run:status.run});
     if(!success){job.state='failed';if(type==='update')this.journal.blocked=true;break;}
     await this.persist();
    }catch{job.results.push({store,state:'failed',message:type==='read'?'Read failed. Complete login, check store access and review local records.':'Update stopped. Review Shopify and local records before retrying.'});job.state='failed';if(type==='update')this.journal.blocked=true;break;}
   }
   if(job.state==='running')job.state=this.cancel?'stopped':'completed';
  }catch{job.state='interrupted';this.journal.blocked=true;}
  finally{
   try{await this.worker?.shutdown();this.worker=undefined;await this.after();}catch{job.state='interrupted';this.journal.blocked=true;}
   this.message=job.state==='completed'?(type==='read'?'Read completed. Open local records to review the full captures.':'Updates saved. Post-save verification was skipped; review the results in Shopify.'):job.state==='stopped'?'Stopped after the current store. Remaining stores were not processed.':'Operation stopped. Review the results and local records before retrying.';
   this.journal.history.unshift(job);this.journal.current=null;this.store=null;this.progress=null;
   await this.persist().catch(()=>{this.journal.blocked=true;this.message='Could not save job history. Keep local records and contact your administrator.';});
  }
 }
 stopAfterCurrent(){this.cancel=true;this.message='Will stop after the current store finishes.';}
 async acknowledge(){if(this.busy)throw Error('Wait for the operation to finish');this.journal.blocked=false;await this.persist();this.message='Review acknowledged. A new update can be started explicitly.';}
 async shutdown(){this.cancel=true;if(this.task)await this.task;else if(this.worker){await this.worker.shutdown();this.worker=undefined;await this.after();}}
}
