import { randomUUID } from 'node:crypto';
import type { Page, Locator } from 'playwright';
import { same, type Config, type Content } from './core.js';

export class Editor {
 constructor(private page:Page,private c:Config) {}
 async one(selector:string):Promise<Locator> {
  const l=this.page.locator(selector); await l.first().waitFor({state:'visible'});
  if(await l.count()!==1) throw Error('Ambiguous UI selector'); return l;
 }
 async guard(store:string,template:string) {
  const s=this.c.stores.find(s=>s.id===store);
  const url=new URL(this.page.url());
  if(url.origin!=='https://admin.shopify.com') throw Error('Saved session is not signed into Shopify admin (redirected away from admin). Run login again in the browser opened by this project.');
  if(!s || url.origin!=='https://admin.shopify.com' || url.pathname!==s.templates[template] || url.search || url.hash) throw Error('Wrong store, route, login or challenge');
  const expected=s.identityText ?? this.c.adapter.identityText.replace('{store}',store);
  const selector=this.c.adapter.identity.replace('{identity}',expected).replace('{store}',store);
  if((await (await this.one(selector)).innerText()).trim()!==expected) throw Error('Store identity mismatch');
  const actualTitle=(await (await this.one(this.c.adapter.title)).innerText()).trim();
  const expectedTitle=this.c.adapter.titles[template];
  if(actualTitle!==expectedTitle) throw Error(`Notification title mismatch for ${store}/${template}: expected ${JSON.stringify(expectedTitle)}, found ${JSON.stringify(actualTitle)}. Check the configured notification route and title together.`);
 }
 async load(store:string,template:string) {
  const route=this.c.stores.find(s=>s.id===store)!.templates[template];
  const response=await this.page.goto('https://admin.shopify.com'+route,{waitUntil:'domcontentloaded'});
  if(!response?.ok()) throw Error('Navigation failed; stop rather than retry');
  await this.guard(store,template);
  if(this.c.adapter.edit!==null) {
   await (await this.one(this.c.adapter.edit)).click();
   await this.guard(store,template);
  }
  return this.read();
 }
 private async body() {
  const body=await this.one(this.c.adapter.body);
  const supported=await body.evaluate((e,kind)=>kind==='textarea' ? e.tagName==='TEXTAREA' :
   e.matches('.cm-content[contenteditable="true"]') && !!e.closest('.cm-editor'),this.c.adapter.bodyType);
  if(!supported) throw Error('Unsupported editor: bodyType/selector does not match');
  return body;
 }
 private async selectDocument(body:Locator) {
  await this.page.bringToFront();
  await body.focus();
  await body.press('ControlOrMeta+A');
 }
 private async readBody(body:Locator):Promise<string> {
  if(this.c.adapter.bodyType==='textarea') return body.inputValue();
  await this.selectDocument(body);
  // CodeMirror serializes its full selection, not just virtualized DOM lines.
  // Synthetic clipboard events never read or overwrite the OS clipboard.
  const marker=randomUUID();
  const text=await body.evaluate((element,marker)=>{
   const data=new DataTransfer(); data.setData('text/plain',marker);
   const event=new ClipboardEvent('copy',{clipboardData:data,bubbles:true,cancelable:true,composed:true});
   element.dispatchEvent(event);
   const text=data.getData('text/plain');
   if(!event.defaultPrevented || text===marker) throw Error('CodeMirror did not handle full-document copy');
   return text;
  },marker);
  await body.press('ArrowLeft');
  return text;
 }
 async read():Promise<Content> {
  const subject=await this.one(this.c.adapter.subject), body=await this.body();
  if(await subject.evaluate(e=>e.tagName)!=='INPUT') throw Error('Unsupported subject input');
  return {subject:await subject.inputValue(),body:await this.readBody(body)};
 }
 private async replaceBody(body:Locator,text:string) {
  if(this.c.adapter.bodyType==='textarea') {await body.fill(text);return;}
  await this.selectDocument(body);
  await body.evaluate((element,text)=>{
   const data=new DataTransfer();data.setData('text/plain',text);
   const event=new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true,composed:true});
   element.dispatchEvent(event);
   if(!event.defaultPrevented) throw Error('CodeMirror did not handle document paste');
  },text);
 }
 async write(store:string,template:string,value:Content) {
  await this.guard(store,template);
  await (await this.one(this.c.adapter.subject)).fill(value.subject);
  await this.replaceBody(await this.body(),value.body);
  const readback=await this.read();
  if(!same(readback,value)) {
   const fields=(['subject','body'] as const).filter(field=>readback[field]!==value[field]).map(field=>{
    const lineEndingsOnly=readback[field].replace(/\r\n/g,'\n')===value[field].replace(/\r\n/g,'\n');
    return `${field}: expected ${value[field].length} characters, read ${readback[field].length}${lineEndingsOnly?' (CRLF/LF difference; save the local file with LF line endings)':''}`;
   });
   throw Error(`Editor readback mismatch; changes were not saved. ${fields.join('; ')}`);
  }
  await this.guard(store,template);
  const save=await this.one(this.c.adapter.save);
  await save.click();
  // Observed Shopify save bar disappears on completion. Timeout means uncertain save.
  await save.waitFor({state:'hidden',timeout:30000});
 }
}
