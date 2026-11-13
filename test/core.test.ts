import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decision, hash, durable, configSchema, requireValidated, validRoute, validateTemplateSource } from '../src/core.js';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const a={subject:'Old',body:'{{ order.name }}\n'},b={subject:'New',body:'<p>{{ order.name }}</p>'};
test('starter placeholder validation allows real words such as REPLACES',()=>{
 assert.doesNotThrow(()=>validateTemplateSource({subject:'Replacement shipment',body:'{% comment %}The SOFTWARE ACCESS message REPLACES the shipment{% endcomment %}'},'shipping-confirmation'));
 assert.throws(()=>validateTemplateSource({subject:'REPLACE WITH YOUR APPROVED SUBJECT\n',body:'Real body'},'order-confirmation'),/order-confirmation subject/);
 assert.throws(()=>validateTemplateSource({subject:'Real subject',body:'REPLACE WITH YOUR COMPLETE APPROVED SHOPIFY LIQUID / HTML TEMPLATE\n'},'shipping-confirmation'),/shipping-confirmation body/);
});
test('write only from approved baseline, resume after persisted save, reject drift',()=>{
 assert.equal(decision(a,a,b),'write');assert.equal(decision(b,a,b),'noop');
 assert.throws(()=>decision({...a,subject:'Human edit'},a,b),/conflict/);
 assert.equal(decision(b,b,a),'write');
});
test('exact hashing preserves Liquid, whitespace and subject',()=>{
 assert.notEqual(hash(a),hash({...a,body:a.body.trim()}));assert.notEqual(hash(a),hash({...a,subject:'x'}));
});
test('backup cannot overwrite earlier recovery data',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'notification-test-'));const file=join(dir,'backup.json');
 try {await durable(file,a);await assert.rejects(durable(file,b));assert.deepEqual(JSON.parse(await readFile(file,'utf8')),a);} finally {await rm(dir,{recursive:true});}
});
test('configuration refuses uncalibrated adapters, cross-store routes and excessive concurrency',()=>{
 const valid={adapterValidated:true,operator:'Operator',version:'v1',concurrency:1,intervalMs:5000,
 stores:[{id:'store-a',wave:'pilot',templates:{order:'/store/store-a/settings/notifications/order'}}],templates:[{id:'order',subject:'s.txt',body:'b.liquid'}],
 adapter:{identity:'.identity',identityText:'{store}',title:'h1',titles:{order:'Order'},subject:'input',body:'textarea',save:'button'}};
 assert.equal(configSchema.safeParse(valid).success,true);
 const {identityText:legacyFallback,...adapterWithoutFallback}=valid.adapter;
 const perStore={...valid,adapter:adapterWithoutFallback,stores:[{...valid.stores[0],identityText:'store-a.myshopify.com'}]};
 assert.equal(configSchema.safeParse(perStore).success,true);
 assert.equal(configSchema.safeParse({...valid,adapter:adapterWithoutFallback}).success,false,'a missing store identity must still fail validation');

 const short=configSchema.parse({...valid,stores:[{id:'store-a',wave:'pilot',templates:{order:'/email_templates/order_confirmation/edit'}},{id:'store-b',wave:'pilot',templates:{order:'/email_templates/order_confirmation/edit'}}]});
 assert.equal(short.stores[0].templates.order,'/store/store-a/email_templates/order_confirmation/edit');
 assert.equal(short.stores[1].templates.order,'/store/store-b/email_templates/order_confirmation/edit');
 const full=configSchema.parse({...valid,stores:short.stores});
 assert.equal(hash(full),hash(short),'full and short routes must produce identical effective config hashes');
 for(const path of ['/email_templates/../edit','/email_templates/%2e%2e/edit','/email_templates/order_confirmation/edit?x=1','//evil.example/email_templates/order/edit']) {
  assert.equal(configSchema.safeParse({...valid,stores:[{id:'store-a',wave:'pilot',templates:{order:path}}]}).success,false);
 }
 const unvalidated=configSchema.parse({...valid,adapterValidated:false});
 assert.doesNotThrow(()=>requireValidated(unvalidated,'login'));
 assert.doesNotThrow(()=>requireValidated(unvalidated,'calibrate'));
 for(const cmd of ['plan','deploy','verify','rollback-plan']) assert.throws(()=>requireValidated(unvalidated,cmd),/unvalidated/);
 assert.equal(configSchema.safeParse({...valid,concurrency:10}).success,false);
 assert.equal(configSchema.safeParse({...valid,stores:[{id:'store-a',wave:'pilot',templates:{order:'/store/store-b/settings/notifications/order'}}]}).success,false);
});
test('direct editor routes are allowed only inside the configured store',()=>{
 assert.equal(validRoute('bkstr-9975','/store/bkstr-9975/email_templates/order_confirmation/edit'),true);
 for(const path of ['/store/other/email_templates/order_confirmation/edit','/store/bkstr-9975/email_templates/../edit','/store/bkstr-9975/email_templates/%2e%2e/edit','/store/bkstr-9975/email_templates/order_confirmation/edit?x=1','https://admin.shopify.com/store/bkstr-9975/email_templates/order_confirmation/edit','/store/bkstr-9975/email_templates/order_confirmation/edit#x']) assert.equal(validRoute('bkstr-9975',path),false);
});
