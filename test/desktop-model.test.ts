import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { defaults, saveSettings, storeId } from '../desktop/model.js';

test('desktop settings generate guarded routes and require source files before enabling saves',async()=>{
 const root=await mkdtemp(resolve(tmpdir(),'desktop-config-'));
 try{
  assert.equal(storeId('https://admin.shopify.com/store/bkstr-9975/settings'),'bkstr-9975');
  assert.throws(()=>storeId('https://admin.shopify.com.evil.test/store/bkstr-9975'));
  assert.throws(()=>storeId('../other-store'));
  const initial={...defaults,operator:'Demo Operator',stores:['bkstr-9975'],selected:['order-confirmation']};
  await saveSettings(root,initial);
  const config=JSON.parse(await readFile(resolve(root,'config/local.json'),'utf8'));
  assert.equal(config.stores[0].templates['order-confirmation'],'/store/bkstr-9975/email_templates/order_confirmation/edit');
  await assert.rejects(saveSettings(root,{...initial,validated:true,allowUpdates:true}),/Choose a subject/);
  await mkdir(resolve(root,'templates'));await writeFile(resolve(root,'templates/order-confirmation.subject.txt'),'Order {{name}} confirmed');await writeFile(resolve(root,'templates/order-confirmation.liquid'),'<p>{{ order.name }}</p>');
  assert.equal((await saveSettings(root,{...initial,validated:true,allowUpdates:true})).allowUpdates,true);
  const changed=await saveSettings(root,{...initial,stores:['bkstr-9975','bkstr-9916'],validated:true,allowUpdates:true});
  assert.equal(changed.validated,false);assert.equal(changed.allowUpdates,false);
 }finally{await rm(root,{recursive:true,force:true});}
});
