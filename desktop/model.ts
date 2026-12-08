import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { z } from 'zod';
import { atomicFile, atomicJson } from './storage.js';
import { configSchema, validateTemplateSource } from '../src/core.js';

export const notifications = [
 { id:'order-confirmation', name:'Order confirmation', route:'order_confirmation' },
 { id:'shipping-confirmation', name:'Shipping confirmation', route:'shipping_confirmation' }
] as const;
export function storeId(value:string) {
 let id=value.trim();
 if(id.startsWith('https://')) {const url=new URL(id);if(url.origin!=='https://admin.shopify.com'||url.username||url.password)throw Error('Use a Shopify admin store URL');id=/^\/store\/([^/]+)(?:\/|$)/.exec(url.pathname)?.[1]??'';}
 return z.string().regex(/^[a-z0-9][a-z0-9-]{0,80}$/, 'Use a store ID such as bkstr-9975 or its Shopify admin URL').parse(id);
}
export const settingsSchema=z.object({
 operator:z.string().trim().min(2).max(100),
 stores:z.array(z.string().transform(storeId)).max(1000),
 selected:z.array(z.enum(['order-confirmation','shipping-confirmation'])).min(1),
 validated:z.boolean(), allowUpdates:z.boolean()
}).strict().superRefine((s,c)=>{if(new Set(s.stores).size!==s.stores.length)c.addIssue({code:'custom',message:'Remove duplicate stores'});if(new Set(s.selected).size!==s.selected.length)c.addIssue({code:'custom',message:'Duplicate notifications'});});
export type Settings=z.infer<typeof settingsSchema>;
export const defaults:Settings={operator:'',stores:[],selected:['order-confirmation','shipping-confirmation'],validated:false,allowUpdates:false};
export async function source(root:string,id:string) {
 if(!notifications.some(t=>t.id===id))throw Error('Unknown notification');
 const optional=async(path:string)=>{try{return await readFile(path,'utf8');}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return '';throw e;}};
 const value={subject:await optional(resolve(root,'templates',id+'.subject.txt')),body:await optional(resolve(root,'templates',id+'.liquid'))};
 return value.subject||value.body?value:null;
}
export async function saveForm(root:string,input:unknown){
 const {subjects,...values}=z.object({subjects:z.object({'order-confirmation':z.string().max(2000),'shipping-confirmation':z.string().max(2000)}).strict()}).passthrough().parse(input);
 const settings=settingsSchema.parse(values);
 if(settings.allowUpdates&&!settings.validated)throw Error('Read and review the selected stores before enabling updates');
 for(const n of notifications)if(/[\r\n]/.test(subjects[n.id]))throw Error('Email subjects must be a single line');
 if(settings.allowUpdates)for(const id of settings.selected){const value=await source(root,id);if(!subjects[id].trim()||!value?.body)throw Error('Enter an email subject and choose a body file for every selected notification');validateTemplateSource({subject:subjects[id],body:value.body},id);}
 for(const n of notifications)await atomicFile(resolve(root,'templates',n.id+'.subject.txt'),subjects[n.id]);
 return saveSettings(root,settings);
}
export async function saveSettings(root:string,input:unknown) {
 const settings=settingsSchema.parse(input);
 let previous:Settings|undefined;
 try{previous=settingsSchema.parse(JSON.parse(await readFile(resolve(root,'settings.json'),'utf8')));}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
 // A new store or notification needs a fresh read/review before writes can be enabled.
 if(previous && (JSON.stringify(previous.stores)!==JSON.stringify(settings.stores)||JSON.stringify(previous.selected)!==JSON.stringify(settings.selected))) {settings.validated=false;settings.allowUpdates=false;}
 if(settings.allowUpdates){if(!settings.validated)throw Error('Read and review the selected stores before enabling updates');for(const id of settings.selected){const value=await source(root,id);if(!value?.subject.trim()||!value.body)throw Error('Choose a subject and body file for every selected notification');validateTemplateSource(value,id);}}
 await mkdir(root,{recursive:true});await atomicJson(resolve(root,'settings.json'),settings);
 if(settings.stores.length){
  const config=configSchema.parse({adapterValidated:settings.validated,operator:settings.operator,version:'desktop-v1',concurrency:1,intervalMs:5000,
   stores:settings.stores.map(id=>({id,wave:'pilot',templates:Object.fromEntries(settings.selected.map(t=>[t,`/email_templates/${notifications.find(n=>n.id===t)!.route}/edit`]))})),
   templates:settings.selected.map(id=>({id,subject:`templates/${id}.subject.txt`,body:`templates/${id}.liquid`})),
   adapter:{bodyType:'codemirror',title:'role=heading[level=1]',titles:Object.fromEntries(notifications.map(t=>[t.id,`Edit ${t.name}`])),subject:'input[id="P0-0"]',body:'.cm-editor .cm-content[contenteditable="true"]',save:'button[data-save-bar-action="save"]'}});
  await mkdir(resolve(root,'config'),{recursive:true});await atomicJson(resolve(root,'config/local.json'),config);
 }
 return settings;
}
