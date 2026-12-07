import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diagnoseRead } from '../server/diagnostics.js';

test('read diagnostics distinguish login, verification, selectors, rates and storage without leaking raw data',()=>{
 const expectedPath='/store/test/email_templates/order_confirmation/edit';
 const url='https://admin.shopify.com'+expectedPath;
 const examples=[
  [{stage:'navigation',url:'https://accounts.shopify.com/lookup?token=SECRET'},'login_redirect'],
  [{stage:'navigation',url,expectedPath,headings:'Your connection needs to be verified before you can proceed SECRET'},'verification_required'],
  [{stage:'navigation',url,expectedPath,selector:'subject'},'selector_unavailable'],
  [{stage:'navigation',url,blockedStatus:429},'rate_limited'],
  [{stage:'navigation',url,blockedStatus:403},'access_rejected'],
  [{stage:'navigation',url:'https://admin.shopify.com/store/wrong',expectedPath},'route_mismatch'],
  [{stage:'storage',url,expectedPath},'storage_error'],
  [{stage:'browser'},'browser_startup'],
  [{stage:'readback',url,expectedPath},'editor_read_failed']
 ] as const;
 for(const [context,code] of examples) {
  const result=diagnoseRead(context);assert.equal(result.code,code);
  assert.ok(!JSON.stringify(result).includes('SECRET'));assert.ok(!JSON.stringify(result).includes('/lookup'));
 }
});
