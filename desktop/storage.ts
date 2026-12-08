import { mkdir, open, rename, unlink } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';

export async function atomicFile(path:string,value:string|Buffer){
 await mkdir(dirname(path),{recursive:true,mode:0o700});const temp=path+'.'+randomUUID()+'.tmp';
 try{const f=await open(temp,'wx',0o600);try{await f.writeFile(value);await f.sync();}finally{await f.close();}await rename(temp,path);}finally{await unlink(temp).catch(()=>{});}
}
export async function atomicJson(path:string,value:unknown){await atomicFile(path,JSON.stringify(value,null,2));}
