import { createHash } from 'node:crypto';
import { mkdir, open, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { z } from 'zod';
export const hash = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex');
export const same = (a: unknown, b: unknown) => hash(a) === hash(b);
export const content = z.object({subject:z.string().min(1),body:z.string().min(1)}).strict();
export type Content = z.infer<typeof content>;
export function validateTemplateSource(value:Content,template:string) {
 content.parse(value);
 const placeholders=new Set(['REPLACE WITH YOUR APPROVED SUBJECT','REPLACE WITH YOUR COMPLETE APPROVED SHOPIFY LIQUID / HTML TEMPLATE']);
 for(const field of ['subject','body'] as const) {
  if(placeholders.has(value[field].trim())) throw Error(`Template placeholder in ${template} ${field}: replace the starter text with your approved content`);
 }
}
const id = z.string().regex(/^[a-z0-9][a-z0-9-]{0,80}$/);
export const configSchema = z.object({
 adapterValidated:z.boolean(), operator:z.string().min(2), version:id,
 concurrency:z.number().int().min(1).max(2), intervalMs:z.number().int().min(3000),
 stores:z.array(z.object({id,wave:id,identityText:z.string().min(1).optional(),templates:z.record(z.string())}).strict().transform(store=>({
  ...store,templates:Object.fromEntries(Object.entries(store.templates).map(([key,path])=>[key,
   path.startsWith('/email_templates/') || path.startsWith('/settings/notifications/') ? `/store/${store.id}${path}` : path]))
 }))).min(1),
 templates:z.array(z.object({id,subject:z.string(),body:z.string()}).strict()).min(1),
 adapter:z.object({identity:z.string(),identityText:z.string().min(1).optional(),title:z.string(),titles:z.record(z.string()),subject:z.string(),body:z.string(),save:z.string(),bodyType:z.enum(['textarea','codemirror']).default('textarea')}).strict()
}).strict().superRefine((c,ctx)=>{
 for(const list of [c.stores,c.templates]) if(new Set(list.map(x=>x.id)).size!==list.length) ctx.addIssue({code:'custom',message:'Duplicate IDs'});
 if(JSON.stringify(c).includes('REPLACE')) ctx.addIssue({code:'custom',message:'Replace all placeholders'});
 for(const s of c.stores) if(!s.identityText && !c.adapter.identityText) ctx.addIssue({code:'custom',message:`Missing identityText for store ${s.id}`});
 for(const s of c.stores) for(const t of c.templates) {
  const p=s.templates[t.id];
  if(!validRoute(s.id,p)) ctx.addIssue({code:'custom',message:`Invalid notification route ${s.id}/${t.id}`});
  if(!c.adapter.titles[t.id]) ctx.addIssue({code:'custom',message:'Missing title guard'});
 }
});
export type Config = z.infer<typeof configSchema>;
export function validRoute(store:string,path:unknown):boolean {
 if(typeof path!=='string') return false;
 const base=`/store/${store}/`;
 return path.startsWith(base) && /^(?:settings\/notifications\/[a-zA-Z0-9_/-]+|email_templates\/[a-zA-Z0-9_-]+\/edit)$/.test(path.slice(base.length)) && !path.includes('//');
}
export function requireValidated(c:Config,command:string) {
 if(!c.adapterValidated && !['login','calibrate'].includes(command)) throw Error('Adapter is unvalidated. Use login and read-only calibrate first; deployment remains blocked.');
 if(c.adapter.bodyType==='codemirror' && c.concurrency!==1) throw Error('CodeMirror requires concurrency 1 to keep editor focus isolated.');
}
export async function json(path:string) { return JSON.parse(await readFile(path,'utf8')); }
// Exclusive, durable writes: backups and plans are never overwritten.
export async function durable(path:string, value:unknown) {
 return durableText(path,JSON.stringify(value,null,2));
}
export async function durableText(path:string,value:string) {
 await mkdir(dirname(path),{recursive:true,mode:0o700});
 const f=await open(path,'wx',0o600);
 try { await f.writeFile(value); await f.sync(); } finally { await f.close(); }
}
export function decision(current:Content,before:Content,target:Content) {
 if(same(current,target)) return 'noop';
 if(!same(current,before)) throw Error('Concurrent edit conflict; re-plan after review');
 return 'write';
}
