import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { notifications, notificationRoute, notificationId, notificationTiers } from '../desktop/catalog.js';
import { defaults, saveSettings, saveForm, source } from '../desktop/model.js';
import { validRoute } from '../src/core.js';

test('all supplied notifications generate store-specific guarded routes; subject edits preserve other subjects',async()=>{
 const root=await mkdtemp(resolve(tmpdir(),'notification-catalog-'));
 try{
  assert.equal(notifications.length,62);assert.equal(new Set(notifications.map(n=>n.id)).size,62);
  assert.equal(notifications.filter(n=>n.group==='Returns and cancellations').length,6);
  assert.equal(notifications.filter(n=>n.group==='Accounts and outreach').length,10);
  assert.equal(notifications.filter(n=>n.group==='Subscriptions').length,10);
  assert.equal(notificationRoute(notifications.find(n=>n.id==='payment-reminder')!),'/email_templates/payment_reminder/edit');
  assert.equal(notificationRoute(notifications.find(n=>n.id==='subscription-payment-reminder')!),'/email_templates/subscription_payment_reminder/edit');
  assert.equal(notifications.filter(n=>n.tier==='customer').length,54);
  assert.equal(notifications.filter(n=>n.tier==='staff').length,7);
  assert.equal(notifications.filter(n=>n.tier==='fulfillment-request').length,1);
  assert.equal(notificationRoute(notifications.find(n=>n.id==='fulfillment-request')!),'/email_templates/fulfillment_request/edit');
  assert.deepEqual(notificationTiers.find(t=>t.id==='staff')!.unavailable,['New change request']);
  assert.equal(notificationId.safeParse('new-change-request').success,false);
  assert.equal(notificationRoute(notifications.find(n=>n.id==='subscription-new-merchant')!),'/email_templates/subscription_new_merchant/edit');
  assert.equal(notificationRoute(notifications.find(n=>n.id==='subscription-new')!),'/email_templates/subscription_new/edit');
  const initial={...defaults,operator:'Catalog test',stores:['store-a','store-b']};
  await saveSettings(root,initial);
  await saveForm(root,{...initial,subjects:{'order-confirmation':'Existing {{name}} subject'}});
  const selected=notifications.map(n=>n.id);
  await saveSettings(root,{...initial,selected});
  const config=JSON.parse(await readFile(resolve(root,'config/local.json'),'utf8'));
  for(const store of config.stores)for(const n of notifications){const route=store.templates[n.id];assert.equal(route,`/store/${store.id}${notificationRoute(n)}`);assert.equal(validRoute(store.id,route),true);assert.equal(config.adapter.titles[n.id],`Edit ${n.name}`);}
  await saveForm(root,{...initial,selected,subjects:{'draft-order-invoice':'Invoice {{name}}'}});
  assert.equal((await source(root,'draft-order-invoice'))?.subject,'Invoice {{name}}');
  assert.equal((await source(root,'order-confirmation'))?.subject,'Existing {{name}} subject');
  await saveForm(root,{...initial,selected,subjects:{'payment-reminder':'Order balance due','subscription-payment-reminder':'Subscription due'}});
  assert.equal((await source(root,'payment-reminder'))?.subject,'Order balance due');
  assert.equal((await source(root,'subscription-payment-reminder'))?.subject,'Subscription due');
  await saveForm(root,{...initial,selected,subjects:{'subscription-new':'Customer subscription','subscription-new-merchant':'Staff subscription'}});
  assert.equal((await source(root,'subscription-new'))?.subject,'Customer subscription');
  assert.equal((await source(root,'subscription-new-merchant'))?.subject,'Staff subscription');
  await assert.rejects(saveForm(root,{...initial,selected,validated:true,allowUpdates:true,subjects:{'draft-order-invoice':'Invoice'}}),/body file/);
  await assert.rejects(saveForm(root,{...initial,subjects:{'unknown-template':'x'}}));
 }finally{await rm(root,{recursive:true,force:true});}
});

test('POS receipt query is allowlisted without allowing other query strings',()=>{
 const route='/store/store-a/email_templates/in_store_receipts/edit';
 assert.equal(validRoute('store-a',route+'?receipt=order'),true);
 for(const invalid of [route+'?receipt=refund',route+'?receipt=order&x=1',route+'?x=1',route+'?receipt=order#x',route+'?receipt=order&receipt=order','/store/store-b/email_templates/in_store_receipts/edit?receipt=order'])assert.equal(validRoute('store-a',invalid),false);
});
