import { app, BrowserWindow, dialog, ipcMain, safeStorage, shell } from 'electron';
import { readFile, mkdir, unlink } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { z } from 'zod';
import { defaults, notifications, settingsSchema, saveSettings, saveForm, source, type Settings } from './model.js';
import { atomicFile, atomicJson } from './storage.js';
import { notificationId, notificationTiers } from './catalog.js';
import type { DesktopController } from './controller.js';

if(!app.isPackaged && process.env.DESKTOP_TEST_DATA_DIR)app.setPath('userData',resolve(process.env.DESKTOP_TEST_DATA_DIR));
if(app.isPackaged)process.env.PLAYWRIGHT_BROWSERS_PATH=resolve(process.resourcesPath,'playwright');
const root=resolve(app.getPath('userData'),'worker-data'),privateDir=resolve(root,'.private');
const here=typeof __dirname==='string'?__dirname:dirname(fileURLToPath(import.meta.url));
const page=pathToFileURL(resolve(here,'public/index.html')).href;
let window:BrowserWindow,controller:DesktopController,settings:Settings={...defaults},busy=false,closing=false;
async function exists(path:string){try{await readFile(path);return true;}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return false;throw e;}}
async function protectSession(){const path=resolve(privateDir,'session.json');if(await exists(path)){if(!safeStorage.isEncryptionAvailable())throw Error('Secure credential storage is unavailable on this computer');await atomicFile(resolve(privateDir,'desktop-session.bin'),safeStorage.encryptString(await readFile(path,'utf8')));await unlink(path);}}
async function restoreSession(){if(!safeStorage.isEncryptionAvailable())throw Error('Secure credential storage is unavailable on this computer');const path=resolve(privateDir,'session.json');if(!await exists(path)&&await exists(resolve(privateDir,'desktop-session.bin')))await atomicFile(path,safeStorage.decryptString(await readFile(resolve(privateDir,'desktop-session.bin'))));}
async function status(){return {catalog:notifications,tiers:notificationTiers,settings,operation:controller.status(),hasSession:await exists(resolve(privateDir,'desktop-session.bin'))||await exists(resolve(privateDir,'session.json')),sources:await Promise.all(notifications.map(async n=>{const s=await source(root,n.id);return {id:n.id,name:n.name,subject:s?.subject??'',bodyCharacters:s?.body.length??0};}))};}
async function action(name:string,data:any){
 if(name==='status')return status();
 if(name==='backups'){await mkdir(resolve(root,'artifacts'),{recursive:true});await shell.openPath(resolve(root,'artifacts'));return status();}
 if(name==='stop'){controller.stopAfterCurrent();return status();}
 if(busy)throw Error('Wait for the current action to finish');busy=true;
 try{
  if(['login','save-login','cancel-login','read','update','acknowledge'].includes(name)){
   if(!settings.stores.length)throw Error('Save at least one store first');
   if(name==='login')await controller.login(settings,data?.stores);
   if(name==='save-login')await controller.saveLogin();
   if(name==='cancel-login')await controller.cancelLogin();
   if(name==='read')await controller.start('read',settings,data?.stores);
   if(name==='update'){
    if(controller.busy)throw Error('Finish the current operation first');
    const stores=z.array(z.string()).min(1).parse(data?.stores);if(stores.some(s=>!settings.stores.includes(s)))throw Error('Select configured stores');
    const answer=await dialog.showMessageBox(window,{type:'question',buttons:['Cancel','Update selected stores'],defaultId:0,cancelId:0,message:`Replace ${settings.selected.length} notification template(s) in ${stores.length} store(s)?`,detail:`Stores: ${stores.join(', ')}. Originals will be backed up locally before editing. Saves are not automatically retried. Persisted content is not verified after saving.`});
    if(answer.response===1)await controller.start('update',settings,stores);
   }
   if(name==='acknowledge'){
    const answer=await dialog.showMessageBox(window,{type:'warning',buttons:['Cancel','I reviewed the results'],defaultId:0,cancelId:0,message:'Have you checked Shopify and the local records for the interrupted or failed update?',detail:'This only clears the review block. It does not repeat or undo an update.'});
    if(answer.response===1)await controller.acknowledge();
   }
  } else {
   if(controller.busy)throw Error('Finish the current operation before changing settings');
   if(name==='save-stores'){const values=z.object({operator:z.string(),stores:z.array(z.string())}).strict().parse(data);settings=await saveSettings(root,{...settings,...values});}
   else if(name==='save')settings=await saveForm(root,data);
   else if(name==='import'){
    const id=notificationId.parse(data?.id),field=z.literal('body').parse(data?.field);
    const picked=await dialog.showOpenDialog(window,{title:'Choose the complete approved Liquid / HTML file',properties:['openFile'],filters:[{name:'Notification source',extensions:['liquid','html','txt']}]});
    if(!picked.canceled){const bytes=await readFile(picked.filePaths[0]);if(bytes.length>5*1024*1024)throw Error('Choose a file smaller than 5 MB');let text=new TextDecoder('utf-8',{fatal:true}).decode(bytes).replace(/^\uFEFF/,'');text=text.replace(/\r\n/g,'\n');if(!text.trim())throw Error('The selected file is empty');await atomicFile(resolve(root,'templates',id+'.liquid'),text);settings=await saveSettings(root,{...settings,allowUpdates:false});}
   }else throw Error('Unknown action');
  }
  return status();
 }finally{busy=false;}
}
if(!app.requestSingleInstanceLock())app.quit();else {
 app.on('second-instance',()=>{window?.show();window?.focus();});
 app.whenReady().then(async()=>{
  await mkdir(privateDir,{recursive:true,mode:0o700});
  try{
   const raw=JSON.parse(await readFile(resolve(root,'settings.json'),'utf8'));
   // Preserve settings from the paired pilot while discarding its cloud-only fields.
   if('server' in raw || 'name' in raw){await atomicJson(resolve(root,'settings-before-standalone.json'),raw);delete raw.server;delete raw.name;raw.validated=false;raw.allowUpdates=false;await atomicJson(resolve(root,'settings.json'),settingsSchema.parse(raw));}
   settings=await saveSettings(root,settingsSchema.parse(raw));
  }catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw Error('Saved settings could not be read. Keep local records and contact your administrator.');}
  for(const lock of ['worker-runner.lock','operator.lock'])if(await exists(resolve(privateDir,lock))){
   const path=resolve(privateDir,lock);let pid:number;
   try{pid=z.number().int().positive().parse(JSON.parse(await readFile(path,'utf8')).pid);}catch{throw Error('An old operation lock has no valid process ID. Ask your administrator to review it before restarting.');}
   try{process.kill(pid,0);throw Error('A previous helper or operation is still running. Close it before opening the standalone app.');}catch(e){if((e as NodeJS.ErrnoException).code!=='ESRCH')throw e;}
   await unlink(path);
  }
  await protectSession();
  const { DesktopController }=await import('./controller.js');
  controller=await DesktopController.create(root,{before:restoreSession,after:protectSession});
  window=new BrowserWindow({width:1100,height:880,minWidth:780,minHeight:650,title:'Shopify Notification Manager',webPreferences:{preload:resolve(here,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true}});
  window.webContents.setWindowOpenHandler(()=>({action:'deny'}));window.webContents.on('will-navigate',(e,url)=>{if(url!==page)e.preventDefault();});
  ipcMain.handle('desktop-action',async(event,name,data)=>{if(event.senderFrame?.url!==page)throw Error('Unknown page');try{return {ok:true,value:await action(name,data)};}catch(e){return {ok:false,error:e instanceof z.ZodError?e.issues.map(x=>x.message).join('; '):e instanceof Error?e.message:'Action failed'};}});
  window.on('close',event=>{if(!closing){event.preventDefault();if(busy)return;if(!controller.busy){busy=true;void controller.shutdown().then(()=>protectSession()).then(()=>{closing=true;window.close();}).catch(e=>dialog.showErrorBox('Cannot close safely',String(e))).finally(()=>{busy=false;});return;}void(async()=>{const answer=await dialog.showMessageBox(window,{type:'question',buttons:['Keep app open','Finish current store and close'],defaultId:0,cancelId:0,message:'An operation is active.',detail:'Closing waits for the current store and skips remaining stores. An open login browser will be closed.'});if(answer.response===1){busy=true;try{await controller.shutdown();await protectSession();closing=true;window.close();}catch(e){await dialog.showMessageBox(window,{message:String(e)});}finally{busy=false;}}})();}});
  await window.loadURL(page);
 }).catch(e=>{dialog.showErrorBox('Cannot start Notification Manager',String(e));app.quit();});
 app.on('window-all-closed',()=>app.quit());
 app.on('before-quit',event=>{if(controller?.busy){event.preventDefault();window?.show();window?.close();}});
}
