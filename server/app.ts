import { createServer, request as proxyRequest, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile, readdir, realpath, stat } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { WebSocket, WebSocketServer } from 'ws';
import { Auth } from './auth.js';
import type { Operations } from './worker.js';
import { MAX_SESSION_BYTES, parseSession } from './session.js';

type Options={password:string;origin:string;dataDir:string;publicDir:string;worker:Operations;secureCookies?:boolean;desktopPort?:number};
export function createDashboard(o:Options) {
 const origin=new URL(o.origin).origin;
 if(new URL(origin).protocol!=='https:' && new URL(origin).hostname!=='localhost' && new URL(origin).hostname!=='127.0.0.1') throw Error('APP_ORIGIN must use HTTPS except on localhost');
 const auth=new Auth(o.password),connections=new Map<WebSocket,string>();
 const wss=new WebSocketServer({noServer:true,maxPayload:16*1024*1024});
 let mutationActive=false;
 const cookie=(value:string)=>`dashboard=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${value?3600:0}${o.secureCookies!==false?'; Secure':''}`;
 const json=(res:ServerResponse,code:number,value:unknown)=>{res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(value));};
 async function body(req:IncomingMessage,limit=8192):Promise<string> {
  return new Promise((resolve,reject)=>{
   const chunks:Buffer[]=[];let size=0,exceeded=false;
   req.on('data',(chunk:Buffer)=>{size+=chunk.length;if(exceeded)return;
    if(size>limit){exceeded=true;chunks.length=0;reject(Error('Request too large'));return;}chunks.push(chunk);
   });
   req.on('end',()=>{if(!exceeded)resolve(Buffer.concat(chunks).toString('utf8'));});
   req.on('error',()=>reject(Error('Request interrupted')));
   req.on('aborted',()=>reject(Error('Request interrupted')));
  });
 }
 const closeDesktop=()=>{for(const s of connections.keys())s.close(1000,'Desktop closed');};
 const server=createServer((req,res)=>{void handle(req,res).catch(()=>{if(!res.headersSent)json(res,400,{error:'Request failed. Check the operation status.'});else res.end();});});
 async function handle(req:IncomingMessage,res:ServerResponse) {
  res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','strict-origin-when-cross-origin');res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' ws: wss:; worker-src 'self' blob:; frame-ancestors 'none'; form-action 'self'");
  const url=new URL(req.url??'/',origin),method=req.method??'GET';
  if(url.pathname==='/health' && method==='GET') {json(res,200,{ok:true,mode:'read-only'});return;}
  if(!['GET','POST'].includes(method)){json(res,405,{error:'Method not allowed'});return;}
  // Do not trust forwarded Host/Origin values for CSRF validation.
  if(method==='POST' && req.headers.origin!==origin){json(res,403,{error:'Origin rejected'});return;}
  if(url.pathname==='/login' && method==='POST') {
   const password=new URLSearchParams(await body(req)).get('password')??'';
   let session;try{session=auth.login(password);}catch{json(res,429,{error:'Too many attempts; wait one minute'});return;}
   if(!session){json(res,401,{error:'Invalid password'});return;}
   res.writeHead(303,{'Set-Cookie':cookie(session.token),Location:'/'});res.end();return;
  }
  const session=auth.session(req);
  if(!session) {
   if(url.pathname==='/' && method==='GET') {
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
    res.end('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Notification console sign in</title><body><h1>Shopify notification console</h1><p>Read-only Railway proof of concept</p><form action="/login" method="post"><label>Dashboard password <input name="password" type="password" autocomplete="current-password" required></label><button>Sign in</button></form></body></html>');return;
   }
   json(res,401,{error:'Sign in required'});return;
  }
  if(method==='GET' && (url.pathname==='/' || url.pathname==='/dashboard.js' || url.pathname==='/dashboard.css')) {
   const name=url.pathname==='/'?'index.html':url.pathname.slice(1);
   res.writeHead(200,{'Content-Type':name.endsWith('.js')?'text/javascript':name.endsWith('.css')?'text/css':'text/html; charset=utf-8'});
   res.end(await readFile(resolve(o.publicDir,name)));return;
  }
  if(method==='GET' && url.pathname==='/api/status') {json(res,200,{...o.worker.status(),stores:o.worker.stores(),csrf:session.csrf,writeEnabled:false});return;}
  if(method==='GET' && url.pathname==='/api/runs') {
   const artifacts=resolve(o.dataDir,'artifacts');
   const dirs=(await readdir(artifacts,{withFileTypes:true})).filter(d=>d.isDirectory() && /^\d{4}-[\w-]+$/.test(d.name)).map(d=>d.name).sort().reverse().slice(0,20);
   const runs=[];
   for(const run of dirs) {
    const records=[];
    for(const store of o.worker.stores()) {
     const names=await readdir(resolve(artifacts,run,store.id)).catch(()=>[]);
     for(const file of names.filter(n=>/^[a-z0-9-]+\.(?:calibration\.json|diagnostic\.(?:json|png)|body\.liquid|subject\.txt)$/.test(n))) records.push({store:store.id,file});
    }
    runs.push({run,records});
   }
   json(res,200,runs);return;
  }
  if(method==='GET' && url.pathname==='/api/artifact') {
   const run=url.searchParams.get('run')??'',store=url.searchParams.get('store')??'',file=url.searchParams.get('file')??'';
   if(!/^\d{4}-[\w-]+$/.test(run) || !o.worker.stores().some(s=>s.id===store) || !/^[a-z0-9-]+\.(?:calibration\.json|diagnostic\.(?:json|png)|body\.liquid|subject\.txt)$/.test(file)){json(res,400,{error:'Invalid record'});return;}
   const root=await realpath(resolve(o.dataDir,'artifacts'));
   const path=await realpath(resolve(root,run,store,file));
   if(!path.startsWith(root+sep) || !(await stat(path)).isFile()){json(res,403,{error:'Invalid record'});return;}
   res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Disposition':`attachment; filename="${store}-${file}"`});res.end(await readFile(path));return;
  }
  if(method==='GET' && url.pathname.startsWith('/desktop/')) {
   if(o.worker.status().phase!=='login'){json(res,409,{error:'Start a Shopify login first'});return;}
   const upstream=proxyRequest({hostname:'127.0.0.1',port:o.desktopPort??6080,path:url.pathname.slice('/desktop'.length)+url.search,method:'GET'},r=>{
    res.writeHead(r.statusCode??502,{'Content-Type':r.headers['content-type']??'application/octet-stream'});r.pipe(res);
   });upstream.on('error',()=>{if(!res.headersSent)json(res,502,{error:'Remote desktop unavailable'});else res.end();});upstream.end();return;
  }
  if(method==='POST') {
   if(req.headers['x-csrf-token']!==session.csrf){json(res,403,{error:'CSRF token rejected'});return;}
   if(url.pathname==='/api/logout'){auth.logout(req);closeDesktop();res.setHeader('Set-Cookie',cookie(''));json(res,200,{ok:true});return;}
   const routes=['/api/login/start','/api/login/save','/api/login/cancel','/api/read','/api/session/import'];
   if(!routes.includes(url.pathname)){json(res,404,{error:'No such action. Hosted writes are disabled.'});return;}
   if(mutationActive){json(res,409,{error:'An operation is starting; wait'});return;}
   mutationActive=true;
   try {
    const importing=url.pathname==='/api/session/import';
    if(importing && o.worker.status().phase!=='idle'){json(res,409,{error:'Cancel the active login or wait for the current read before importing a session.'});return;}
    const raw=await body(req,importing?MAX_SESSION_BYTES:8192);
    let data;try {data=JSON.parse(raw||'{}');}catch{json(res,400,{error:'Invalid JSON request. No session contents were saved.'});return;}
    if(!data || typeof data!=='object' || Array.isArray(data)){json(res,400,{error:'Invalid request object'});return;}
    if(importing) {
     let state;try {state=parseSession(data.session);}catch(error){json(res,400,{error:error instanceof Error?error.message:'Invalid session file'});return;}
     await o.worker.importSession(state);
    }
    if(['/api/login/start','/api/read'].includes(url.pathname) && (typeof data.store!=='string' || !o.worker.stores().some(s=>s.id===data.store))) {json(res,400,{error:'Unknown configured store'});return;}
    if(url.pathname==='/api/login/start')await o.worker.startLogin(data.store);
    if(url.pathname==='/api/login/save'){closeDesktop();await o.worker.saveLogin();}
    if(url.pathname==='/api/login/cancel'){closeDesktop();await o.worker.cancelLogin();}
    if(url.pathname==='/api/read'){closeDesktop();await o.worker.startRead(data.store);}
    json(res,200,{ok:true});
   } catch(error) {
    const tooLarge=error instanceof Error && error.message==='Request too large';
    json(res,tooLarge?413:409,{error:tooLarge?'Request too large':url.pathname==='/api/session/import'?'Session import failed. Check the operation status and storage permissions.':error instanceof Error?error.message:'Operation failed'});
   } finally {mutationActive=false;}
   return;
  }
  json(res,404,{error:'Not found'});
 }
 server.on('upgrade',(req,socket,head)=>{
  const session=auth.session(req),token=auth.token(req);
  if(!session || !token || req.headers.origin!==origin || req.url!=='/desktop/websockify' || o.worker.status().phase!=='login' || connections.size>=2) {socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');return;}
  wss.handleUpgrade(req,socket,head,ws=>{
   connections.set(ws,token);
   const remote=new WebSocket(`ws://127.0.0.1:${o.desktopPort??6080}/websockify`,['binary'],{maxPayload:16*1024*1024});
   const expiry=setInterval(()=>{if(!auth.session(req) || o.worker.status().phase!=='login')ws.close();},1000);expiry.unref();
   ws.on('message',(data,binary)=>{if(remote.readyState===WebSocket.OPEN)remote.send(data,{binary});else ws.close();});
   remote.on('message',(data,binary)=>{if(ws.readyState===WebSocket.OPEN)ws.send(data,{binary});});
   const close=()=>{clearInterval(expiry);connections.delete(ws);remote.close();ws.close();};
   ws.on('close',close);ws.on('error',()=>remote.close());remote.on('close',()=>ws.close());remote.on('error',()=>ws.close());
  });
 });
 return {server,closeDesktop};
}
