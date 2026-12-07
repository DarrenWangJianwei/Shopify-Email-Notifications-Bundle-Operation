import { z } from 'zod';
import { mkdir, open, rename, unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

export const MAX_SESSION_BYTES=10*1024*1024;
const index=z.object({name:z.string(),keyPath:z.string().optional(),keyPathArray:z.array(z.string()).optional(),multiEntry:z.boolean(),unique:z.boolean()}).strict();
const database=z.object({name:z.string(),version:z.number().int(),stores:z.array(z.object({
 name:z.string(),autoIncrement:z.boolean(),keyPath:z.string().optional(),keyPathArray:z.array(z.string()).optional(),
 records:z.array(z.object({key:z.unknown().optional(),keyEncoded:z.unknown().optional(),value:z.unknown().optional(),valueEncoded:z.unknown().optional()}).strict()),indexes:z.array(index)
}).strict())}).strict();
const schema=z.object({
 cookies:z.array(z.object({name:z.string().min(1),value:z.string(),domain:z.string().min(1),path:z.string().startsWith('/'),expires:z.number().finite(),httpOnly:z.boolean(),secure:z.boolean(),sameSite:z.enum(['Strict','Lax','None']),partitionKey:z.string().optional(),_crHasCrossSiteAncestor:z.boolean().optional()}).strict()).min(1).max(10000),
 origins:z.array(z.object({origin:z.string().url().refine(value=>{const u=new URL(value);return ['http:','https:'].includes(u.protocol)&&u.origin===value;}),localStorage:z.array(z.object({name:z.string(),value:z.string()}).strict()),indexedDB:z.array(database).optional()}).strict()).max(1000)
}).strict();
export type SessionState=z.infer<typeof schema>;
export function parseSession(value:unknown):SessionState {
 // Return only allowlisted structural paths; never values, arbitrary keys or parser excerpts.
 const result=schema.safeParse(value);
 if(!result.success) {
  const allowed=new Set(['cookies','origins','name','value','domain','path','expires','httpOnly','secure','sameSite','partitionKey','_crHasCrossSiteAncestor','localStorage','origin','indexedDB','version','stores','autoIncrement','keyPath','keyPathArray','records','key','keyEncoded','valueEncoded','indexes','multiEntry','unique']);
  const details=result.error.issues.slice(0,3).map(issue=>{
   const path=issue.path.map(p=>typeof p==='number'?`[${p}]`:allowed.has(p)?p:'[field]').join('.').replace(/\.\[/g,'[')||'root';
   const reason=issue.code==='unrecognized_keys'?'unsupported metadata':issue.code==='invalid_type'?'missing field or incorrect type':issue.code==='invalid_enum_value'?'unsupported option':'invalid structure';
   return `${path}: ${reason}`;
  }).join('; ');
  throw Error(`Invalid session file. ${details}. Paste the complete Playwright session.json containing cookies and origins.`);
 }
 if(!result.data.cookies.some(c=>/(^|\.)shopify\.com$/i.test(c.domain))) throw Error('No Shopify login cookies found in this session file.');
 if(Buffer.byteLength(JSON.stringify(result.data))>MAX_SESSION_BYTES) throw Error('Session file exceeds the 10 MB limit.');
 return result.data;
}
export async function writeSession(dataDir:string,state:SessionState) {
 const directory=resolve(dataDir,'.private');await mkdir(directory,{recursive:true,mode:0o700});
 const temp=resolve(directory,`session-${randomUUID()}.tmp`);
 try {
  const file=await open(temp,'wx',0o600);
  try {await file.writeFile(JSON.stringify(state));await file.sync();} finally {await file.close();}
  await rename(temp,resolve(directory,'session.json'));
 } finally {await unlink(temp).catch(()=>{});}
}
