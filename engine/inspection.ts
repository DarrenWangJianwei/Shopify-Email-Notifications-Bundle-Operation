import type { Page } from 'playwright';
import { mkdir, open } from 'node:fs/promises';
import { dirname } from 'node:path';

export async function inspectFailedPage(page:Page,selectors:{title:string;subject:string;body:string}) {
 const summary=await page.evaluate(()=>{
  const text=document.body?.innerText??'';
  return {readyState:document.readyState,frameCount:document.querySelectorAll('iframe').length,
   verification:/connection needs to be verified|captcha|verify (?:you|your)|security check|are you human|checking your browser/i.test(text),
   signIn:/log in|sign in|continue with email/i.test(text),
   accessDenied:/access denied|permission denied|don't have (?:access|permission)|do not have (?:access|permission)/i.test(text),
   loading:/loading|please wait/i.test(text),textPresent:text.trim().length>0};
 });
 const counts={heading:await page.locator(selectors.title).count(),subject:await page.locator(selectors.subject).count(),body:await page.locator(selectors.body).count()};
 return {...summary,selectorCounts:counts};
}
export async function captureFailureScreenshot(page:Page,path:string) {
 try {
  const image=await page.screenshot({fullPage:false,animations:'disabled',mask:[page.locator('input, textarea, [contenteditable="true"]')],timeout:5000});
  await mkdir(dirname(path),{recursive:true,mode:0o700});
  const file=await open(path,'wx',0o600);try {await file.writeFile(image);await file.sync();} finally {await file.close();}
  return true;
 } catch {return false;}
}
