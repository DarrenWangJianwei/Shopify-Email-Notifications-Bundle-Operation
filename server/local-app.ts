import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { z } from 'zod';
import { Auth } from './auth.js';
import { LocalHub, jobType } from './local-hub.js';

export function createLocalDashboard(o:{password:string;origin:string;hub:LocalHub;publicDir:string;secureCookies?:boolean}) {
 const parsed=new URL(o.origin),origin=parsed.origin;
 if(parsed.protocol!=='https:' && !['localhost','127.0.0.1'].includes(parsed.hostname))throw Error('APP_ORIGIN requires HTTPS');
 const auth=new Auth(o.password),secure=o.secureCookies!==false?'; Secure':'';
 const cookie=(name:string,value:string,age:number)=>`${name}=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}${secure}`;
 const reply=(res:ServerResponse,status:number,data:unknown)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(data));};
 async function body(req:IncomingMessage) {
  const buffers:Buffer[]=[];let bytes=0;
  for await(const chunk of req){bytes+=chunk.length;if(bytes>512*1024)throw Error('Request too large');buffers.push(Buffer.from(chunk));}
  try{return JSON.parse(Buffer.concat(buffers).toString('utf8')||'{}');}catch{throw Error('Invalid JSON request');}
 }
 let attempts=0,window=0;
 const server=createServer((req,res)=>{void handle(req,res).catch(error=>{
  const message=error instanceof z.ZodError?'Invalid request':error instanceof Error?error.message:'Request failed';
  if(!res.headersSent)reply(res,message==='Worker authentication failed'?401:400,{error:message});else res.end();
 });});
 async function handle(req:IncomingMessage,res:ServerResponse) {
  res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','strict-origin-when-cross-origin');res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'");
  const path=new URL(req.url??'/',origin).pathname;
  if(req.method==='GET' && path==='/health'){reply(res,200,{ok:true,mode:'local-workers'});return;}
  if(path.startsWith('/agent/')) {
   if(req.method!=='POST' || req.headers.origin){reply(res,403,{error:'Native worker requests only'});return;}
   if(path==='/agent/pair') {
    if(Date.now()-window>60000){window=Date.now();attempts=0;}
    if(++attempts>30){reply(res,429,{error:'Wait one minute before pairing again'});return;}
    const data=z.object({code:z.string().regex(/^[a-f0-9]{32}$/),label:z.string().min(1).max(60)}).strict().parse(await body(req));
    reply(res,200,await o.hub.pair(data.code,data.label));return;
   }
   const token=/^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization??'')?.[1];
   if(!token){reply(res,401,{error:'Worker authentication failed'});return;}
   const data=await body(req);
   if(path==='/agent/heartbeat'){reply(res,200,await o.hub.beat(token,data));return;}
   if(path==='/agent/poll'){reply(res,200,await o.hub.poll(token));return;}
   if(path==='/agent/complete' || path==='/agent/progress') {
    const id=z.string().uuid().parse(data.jobId);
    reply(res,200,path.endsWith('complete')?await o.hub.complete(token,id,data.result):await o.hub.progress(token,id,data.progress));return;
   }
   reply(res,404,{error:'Unknown worker action'});return;
  }
  if(req.method==='POST' && req.headers.origin!==origin){reply(res,403,{error:'Origin rejected'});return;}
  if(req.method==='POST' && path==='/login') {
   const chunks=[];let length=0;for await(const c of req){length+=c.length;if(length>8192)throw Error('Request too large');chunks.push(c);}
   const password=new URLSearchParams(Buffer.concat(chunks).toString()).get('password')??'';
   const owner=auth.ownerCookie(req);let session;
   try{session=auth.login(password,owner.owner);}catch{reply(res,429,{error:'Too many attempts'});return;}
   if(!session){reply(res,401,{error:'Invalid password'});return;}
   res.writeHead(303,{Location:'/', 'Set-Cookie':[cookie('dashboard',session.token,3600),cookie('console_owner',owner.value,30*24*3600)]});res.end();return;
  }
  const session=auth.session(req);
  if(!session) {
   if(req.method==='GET' && path==='/'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Notification console sign in</title><h1>Shopify notification console</h1><form method="post" action="/login"><label>Dashboard password <input name="password" type="password" autocomplete="current-password" required></label><button>Sign in</button></form>');return;}
   reply(res,401,{error:'Sign in required'});return;
  }
  if(req.method==='GET' && ['/', '/dashboard.js','/dashboard.css'].includes(path)) {
   const file=path==='/'?'local.html':path==='/dashboard.js'?'local-dashboard.js':'dashboard.css';
   res.writeHead(200,{'Content-Type':file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html; charset=utf-8'});res.end(await readFile(resolve(o.publicDir,file)));return;
  }
  if(req.method==='GET' && path==='/api/status'){reply(res,200,{mode:'local-workers',csrf:session.csrf,workers:await o.hub.list(session.owner)});return;}
  if(req.method==='POST') {
   if(req.headers['x-csrf-token']!==session.csrf){reply(res,403,{error:'CSRF token rejected'});return;}
   if(path==='/api/logout'){auth.logout(req);res.setHeader('Set-Cookie',cookie('dashboard','',0));reply(res,200,{ok:true});return;}
   if(path==='/api/pairing'){reply(res,200,o.hub.pairCode(session.owner));return;}
   const data=await body(req);
   if(path==='/api/jobs') {
    const request=z.object({workerId:z.string().uuid(),type:jobType,store:z.string().min(1)}).strict().parse(data);
    reply(res,200,await o.hub.createJob(session.owner,request.workerId,request.type,request.store));return;
   }
   if(path==='/api/workers/revoke' || path==='/api/workers/resolve') {
    const id=z.string().uuid().parse(data.workerId);
    reply(res,200,path.endsWith('revoke')?await o.hub.revoke(session.owner,id):await o.hub.resolveInterrupted(session.owner,id));return;
   }
  }
  reply(res,404,{error:'Not found. Browser sessions are stored only on paired computers.'});
 }
 return {server};
}
