import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';

export class Auth {
 private sessions=new Map<string,{csrf:string;expires:number;owner:string}>();
 private attempts:{at:number;count:number}={at:0,count:0};
 constructor(private password:string,private now=()=>Date.now()) {
  if(password.length<24) throw Error('DASHBOARD_PASSWORD must contain at least 24 characters');
 }
 login(password:string,owner=randomBytes(32).toString('hex')) {
  if(this.now()-this.attempts.at>60000) this.attempts={at:this.now(),count:0};
  if(++this.attempts.count>10) throw Error('Too many sign-in attempts. Wait one minute.');
  const digest=(s:string)=>createHash('sha256').update(s).digest();
  if(!timingSafeEqual(digest(password),digest(this.password))) return null;
  for(const [key,s] of this.sessions) if(s.expires<=this.now()) this.sessions.delete(key);
  if(this.sessions.size>=20) this.sessions.delete(this.sessions.keys().next().value!);
  const token=randomBytes(32).toString('hex');
  const session={csrf:randomBytes(32).toString('hex'),expires:this.now()+60*60*1000,owner};
  this.sessions.set(token,session);return {token,...session};
 }
 token(req:IncomingMessage) {return /(?:^|;\s*)dashboard=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie??'')?.[1];}
 session(req:IncomingMessage) {
  const token=this.token(req),s=token?this.sessions.get(token):undefined;
  if(s && s.expires>this.now()) return s;
  if(token) this.sessions.delete(token);return undefined;
 }
 logout(req:IncomingMessage) {const token=this.token(req);if(token)this.sessions.delete(token);}
 ownerCookie(req:IncomingMessage) {
  const sign=(id:string)=>createHmac('sha256',this.password).update('dashboard-owner:'+id).digest('hex');
  const match=/(?:^|;\s*)console_owner=([a-f0-9]{64})\.([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie??'');
  const owner=match && timingSafeEqual(Buffer.from(match[2],'hex'),Buffer.from(sign(match[1]),'hex'))?match[1]:randomBytes(32).toString('hex');
  return {owner,value:owner+'.'+sign(owner)};
 }
}
