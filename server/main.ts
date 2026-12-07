import { resolve } from 'node:path';
import { LocalHub } from './local-hub.js';
import { createLocalDashboard } from './local-app.js';

const password=process.env.DASHBOARD_PASSWORD??'',origin=process.env.APP_ORIGIN??'';
if(!origin || password.length<24) throw Error('Set APP_ORIGIN and a DASHBOARD_PASSWORD of at least 24 characters');
if(process.env.HOSTED_WRITE_ENABLED==='true') throw Error('Hosted writes are disabled. Enable updates only on a paired local helper.');
const dataDir=resolve(process.env.DATA_DIR??'/data');
const hub=await LocalHub.create(dataDir);
const {server}=createLocalDashboard({password,origin,hub,publicDir:resolve('server/public'),secureCookies:new URL(origin).protocol==='https:'});
const port=Number(process.env.PORT??3000);
server.listen(port,'0.0.0.0',()=>console.log(`Notification console listening on ${port}; Shopify browsers run on paired local computers`));
let stopping=false;
for(const signal of ['SIGTERM','SIGINT'] as const) process.on(signal,()=>{
 if(stopping)return;stopping=true;
 const deadline=setTimeout(()=>process.exit(1),20000);deadline.unref();
 server.close(()=>{clearTimeout(deadline);process.exit(0);});
});
