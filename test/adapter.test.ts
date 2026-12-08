import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { build } from 'esbuild';
import { Editor } from '../src/adapter.js';
import { configSchema } from '../src/core.js';

test('real virtualized CodeMirror: full reads, direct navigation, save/reload and rollback',async()=>{
 const initial={subject:'Order {{name}} confirmed',body:Array.from({length:4000},(_,i)=>`  line ${i}: {{ order.name }} — 日本語`).join('\n')+'\n\n'};
 const c=configSchema.parse({adapterValidated:true,operator:'Test',version:'test-v1',concurrency:1,intervalMs:5000,
  stores:[{id:'bkstr-9975',wave:'pilot',templates:{'order-confirmation':'/store/bkstr-9975/email_templates/order_confirmation/edit'}}],
  templates:[{id:'order-confirmation',subject:'subject.txt',body:'body.liquid'}],
  adapter:{bodyType:'codemirror',title:'role=heading[level=1]',titles:{'order-confirmation':'Edit Order confirmation'},subject:'#subject',body:'.cm-editor .cm-content[contenteditable="true"]',save:'button[data-save-bar-action="save"]'}});
 const bundle=await build({stdin:{contents:`
 import {EditorView,keymap} from '@codemirror/view';
 import {EditorState} from '@codemirror/state';
 import {defaultKeymap} from '@codemirror/commands';
 const original=${JSON.stringify(initial)};
 const value=JSON.parse(localStorage.getItem('saved') || 'null') || original;
 const heading=document.querySelector('#heading').attachShadow({mode:'open'});
 heading.innerHTML='<h1>Edit Order confirmation</h1>';
 const subject=document.querySelector('#subject'),save=document.querySelector('button');
 subject.value=value.subject;
 const changed=()=>save.hidden=false;
 const view=new EditorView({parent:document.querySelector('#editor'),state:EditorState.create({doc:value.body,extensions:[keymap.of(defaultKeymap),EditorView.theme({'&':{height:'220px'},'.cm-scroller':{overflow:'auto'}}),EditorView.updateListener.of(u=>{if(u.docChanged)changed()})]})});
 subject.addEventListener('input',changed);
 save.onclick=()=>{localStorage.setItem('saved',JSON.stringify({subject:subject.value,body:view.state.doc.toString()}));save.hidden=true;document.body.dataset.saves=String(Number(document.body.dataset.saves||0)+1)};
 `,resolveDir:process.cwd(),loader:'js'},bundle:true,write:false,format:'iife'});
 const browser=await chromium.launch({headless:true});
 try {
  const context=await browser.newContext();
  const page=await context.newPage();page.setDefaultTimeout(5000);
  // Every request is fulfilled locally or aborted; this test never contacts Shopify.
  await context.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.origin!=='https://admin.shopify.com') return route.abort();
   if(url.pathname==='/fixture.js') return route.fulfill({contentType:'text/javascript',body:bundle.outputFiles[0].text});
   if(url.pathname===c.stores[0].templates['order-confirmation']) return route.fulfill({contentType:'text/html',body:'<div id="heading"></div><input id="subject"><div id="editor"></div><button hidden data-save-bar-action="save">Save</button><script src="/fixture.js"></script>'});
   return route.abort();
  });
  const editor=new Editor(page,c);
  assert.deepEqual(await editor.load('bkstr-9975','order-confirmation'),initial);
  assert.ok(await page.locator('.cm-line').count()<4000,'fixture must virtualize offscreen lines');
  assert.equal(await page.locator('[data-save-bar-action]').isVisible(),false,'read must not dirty editor');
  assert.deepEqual(await editor.read(),initial);
  const target={subject:'Updated {{name}}',body:'{% comment %}\n  full replacement 😀\n{% endcomment %}\n'+initial.body+'FINAL SENTINEL\n\n'};
  await editor.write('bkstr-9975','order-confirmation',target);
  assert.deepEqual(await editor.load('bkstr-9975','order-confirmation'),target);
  await editor.write('bkstr-9975','order-confirmation',initial);
  assert.deepEqual(await editor.load('bkstr-9975','order-confirmation'),initial);
  await page.locator('#subject').evaluate(e=>e.setAttribute('maxlength','1'));
  await assert.rejects(editor.write('bkstr-9975','order-confirmation',target),/readback mismatch/);
  assert.equal(await page.locator('body').getAttribute('data-saves'),null,'mismatched content must not save');
  assert.deepEqual(await editor.load('bkstr-9975','order-confirmation'),initial,'unsaved changes must not persist');
  const correctPath=c.stores[0].templates['order-confirmation'];
  await page.evaluate(()=>history.replaceState({},'', '/store/wrong-store/email_templates/order_confirmation/edit'));
  await assert.rejects(editor.write('bkstr-9975','order-confirmation',target),/Wrong store/);
  await page.evaluate(path=>history.replaceState({},'',path),correctPath);
  await page.getByRole('heading',{level:1}).evaluate(e=>e.textContent='Edit Wrong notification');
  await assert.rejects(editor.write('bkstr-9975','order-confirmation',target),/Notification title mismatch/);
  await page.getByRole('heading',{level:1}).evaluate(e=>e.textContent='Edit Order confirmation');
  const receiptPath='/store/bkstr-9975/email_templates/in_store_receipts/edit?receipt=order';
  c.stores[0].templates['order-confirmation']=receiptPath;
  await page.evaluate(path=>history.replaceState({},'',path),receiptPath);
  await editor.guard('bkstr-9975','order-confirmation');
  for(const suffix of ['?receipt=refund','?receipt=order&x=1','?receipt=order#changed']){
   await page.evaluate(path=>history.replaceState({},'',path),receiptPath.split('?')[0]+suffix);
   await assert.rejects(editor.guard('bkstr-9975','order-confirmation'),/Wrong store/);
  }
  await page.locator('.cm-content').evaluate(e=>e.addEventListener('copy',event=>event.stopImmediatePropagation(),{capture:true}));
  await assert.rejects(editor.read(),/did not handle full-document copy/);
 } finally {await browser.close();}
});
