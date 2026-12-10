import {_electron as electron} from 'playwright';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {defaults,saveSettings} from '../desktop/model.js';

await mkdir(resolve('work'),{recursive:true});
const profile=await mkdtemp(resolve('work','template-import-')),root=resolve(profile,'worker-data');
await mkdir(resolve(root,'templates'),{recursive:true});
await writeFile(resolve(root,'templates/order-confirmation.subject.txt'),'Original subject');
await writeFile(resolve(root,'templates/order-confirmation.liquid'),'<p>Original body</p>');
await saveSettings(root,{...defaults,operator:'Import regression',stores:['synthetic-a'],selected:['order-confirmation'],validated:true,allowUpdates:true});
const body=resolve(profile,'approved.liquid'),empty=resolve(profile,'empty.liquid');
await writeFile(body,'<p>Approved {{ order.name }} ✓</p>\r\n');await writeFile(empty,'');
const packaged=!!process.env.DESKTOP_SMOKE_EXE;
const executablePath=process.env.DESKTOP_SMOKE_EXE||resolve(process.platform==='darwin'?'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron':'node_modules/electron/dist/electron.exe');
const env={...process.env,...(packaged?{PLAYWRIGHT_BROWSERS_PATH:resolve(profile,'empty-browser-cache')}:{DESKTOP_TEST_DATA_DIR:profile})};delete env.ELECTRON_RUN_AS_NODE;
const app=await electron.launch({executablePath,args:packaged?[`--user-data-dir=${profile}`]:['.',`--user-data-dir=${profile}`],env});
try{
 const page=await app.firstWindow();await page.locator('#save-stores').waitFor();
 const invoke=async(name:string)=>page.evaluate(async name=>{const r=await (window as any).desktop.call(name);if(!r.ok)throw Error(r.error);return r.value;},name);
 await app.evaluate(({dialog},body)=>{(dialog as any).showOpenDialog=async()=>({canceled:false,filePaths:[body]});},body);
 await page.locator('#next-stores').click();assert.equal(await page.locator('#allowUpdates').isChecked(),true);
 await page.locator('#select-draft-order-invoice').check();await page.locator('#subject-draft-order-invoice').fill('Unsaved invoice {{name}}');await page.locator('#subject-order-confirmation').fill('Unsaved order {{name}}');
 await page.locator('[data-template="draft-order-invoice"]').click();
 await page.locator('#source-draft-order-invoice').filter({hasText:'body characters'}).waitFor({timeout:5000});
 assert.equal(await page.locator('#subject-draft-order-invoice').inputValue(),'Unsaved invoice {{name}}');
 assert.equal(await page.locator('#subject-order-confirmation').inputValue(),'Unsaved order {{name}}');
 assert.equal(await page.locator('#select-draft-order-invoice').isChecked(),true);assert.equal(await page.locator('#allowUpdates').isChecked(),false);
 assert.equal((await invoke('status')).settings.allowUpdates,false);
 await page.locator('#save').click();await page.getByText('Templates saved.',{exact:true}).waitFor();
 const saved=await invoke('status');assert.deepEqual(saved.settings.selected,['order-confirmation','draft-order-invoice']);assert.equal(saved.settings.allowUpdates,false);assert.equal(saved.settings.validated,false);
 assert.equal(await readFile(resolve(root,'templates/draft-order-invoice.liquid'),'utf8'),'<p>Approved {{ order.name }} ✓</p>\n');
 // Cancel and invalid files preserve unsaved subjects and selection.
 await app.evaluate(({dialog})=>{(dialog as any).showOpenDialog=async()=>({canceled:true,filePaths:[]});});
 await page.locator('#subject-draft-order-invoice').fill('Draft after cancel');await page.locator('[data-template="draft-order-invoice"]').click();await page.locator('[data-template="draft-order-invoice"]').waitFor({state:'visible'});await page.waitForFunction(()=>!(document.querySelector('#save') as HTMLButtonElement).disabled);
 assert.equal(await page.locator('#subject-draft-order-invoice').inputValue(),'Draft after cancel');
 await app.evaluate(({dialog},empty)=>{(dialog as any).showOpenDialog=async()=>({canceled:false,filePaths:[empty]});},empty);
 await page.locator('[data-template="draft-order-invoice"]').click();await page.getByText('The selected file is empty',{exact:true}).waitFor();assert.equal(await page.locator('#subject-draft-order-invoice').inputValue(),'Draft after cancel');
 // Incomplete template drafts can be saved, but cannot retain update approval.
 await page.locator('#select-shipping-confirmation').check();await page.locator('#save').click();await page.getByText('Templates saved.',{exact:true}).waitFor();assert.equal((await invoke('status')).settings.allowUpdates,false);
 await page.screenshot({path:resolve('work','template-import-fixed.png'),fullPage:true});
 console.log('Body-file selection works with approved settings and dirty template drafts; cancellation, invalid files and incomplete drafts preserve edits and revoke update approval.');
}finally{await app.close();}
