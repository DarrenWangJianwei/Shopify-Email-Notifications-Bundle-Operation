import { mkdir, open, rename, unlink } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';

export function serverOrigin(input:string) {
 const url=new URL(input);
 if(url.username||url.password||url.search||url.hash||url.pathname!=='/')throw Error('Use the Railway origin only, without credentials or a path');
 if(url.protocol!=='https:' && !(url.protocol==='http:'&&['127.0.0.1','localhost'].includes(url.hostname)))throw Error('Worker connections require HTTPS except on localhost');
 return url.origin;
}
export class ApiError extends Error {constructor(public status:number){super(status===401?'Worker credential was rejected. Pair again after checking the dashboard.':'Dashboard request failed');}}
export async function agentRequest(server:string,path:string,data:unknown,token?:string) {
 const response=await fetch(server+path,{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(data)});
 if(!response.ok)throw new ApiError(response.status);
 return response.json();
}
export async function atomicJson(path:string,value:unknown) {
 await mkdir(dirname(path),{recursive:true,mode:0o700});const temp=path+'.'+randomUUID()+'.tmp';
 try {const f=await open(temp,'wx',0o600);try {await f.writeFile(JSON.stringify(value,null,2));await f.sync();}finally{await f.close();}await rename(temp,path);}finally{await unlink(temp).catch(()=>{});}
}
