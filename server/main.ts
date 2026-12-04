import { resolve } from 'node:path';
import { Worker } from './worker.js';
import { createDashboard } from './app.js';

const password=process.env.DASHBOARD_PASSWORD??'',origin=process.env.APP_ORIGIN??'';
if(!origin || password.length<24) throw Error('Set APP_ORIGIN and a DASHBOARD_PASSWORD of at least 24 characters');
if(process.env.HOSTED_WRITE_ENABLED==='true') throw Error('This hosted proof of concept does not implement writes');
const dataDir=resolve(process.env.DATA_DIR??'/data');
const worker=await Worker.create(resolve(process.env.CONFIG_PATH??'config/railway.json'),dataDir,process.env.BROWSER_HEADLESS==='true');
const {server,closeDesktop}=createDashboard({password,origin,dataDir,worker,publicDir:resolve('server/public'),secureCookies:!origin.startsWith('http://localhost') && !origin.startsWith('http://127.0.0.1')});
const port=Number(process.env.PORT??3000);
server.listen(port,'0.0.0.0',()=>console.log(`Notification console listening on ${port}; automated writes disabled`));
let stopping=false;
for(const signal of ['SIGTERM','SIGINT'] as const) process.on(signal,()=>{
 if(stopping)return;stopping=true;closeDesktop();
 const deadline=setTimeout(()=>process.exit(1),20000);deadline.unref();
 server.close();void worker.shutdown().finally(()=>{clearTimeout(deadline);process.exit(0);});
});
