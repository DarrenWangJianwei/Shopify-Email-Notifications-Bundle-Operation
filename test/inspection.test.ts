import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { inspectFailedPage, captureFailureScreenshot } from '../server/inspection.js';
import { diagnoseRead } from '../server/diagnostics.js';

test('failed-page inspection reports structure without raw page text and saves a private masked screenshot',async()=>{
 const dir=await mkdtemp(resolve(tmpdir(),'page-inspection-'));
 const browser=await chromium.launch({headless:true});
 try {
  const page=await browser.newPage();
  await page.setContent('<p>Checking your browser. Please wait.</p><input value="FAKE-SECRET"><textarea>PRIVATE-CONTENT</textarea><div contenteditable="true">PRIVATE-EDITOR</div>');
  const result=await inspectFailedPage(page,{title:'role=heading[level=1]',subject:'#missing',body:'.missing-editor'});
  assert.equal(result.verification,true);assert.equal(result.loading,true);
  assert.deepEqual(result.selectorCounts,{heading:0,subject:0,body:0});
  assert.ok(!JSON.stringify(result).includes('FAKE-SECRET'));assert.ok(!JSON.stringify(result).includes('PRIVATE-'));
  assert.equal(diagnoseRead({stage:'navigation',verification:result.verification,selector:'heading'}).code,'verification_required');
  const path=resolve(dir,'template.diagnostic.png');
  assert.equal(await captureFailureScreenshot(page,path),true);
  assert.equal((await readFile(path)).subarray(1,4).toString(),'PNG');
  if(process.platform!=='win32')assert.equal((await stat(path)).mode&0o777,0o600);
 } finally {await browser.close();await rm(dir,{recursive:true,force:true});}
});
