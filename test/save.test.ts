import { test } from 'node:test';
import assert from 'node:assert/strict';
import { saveAndVerify, skipPostSaveCheck } from '../src/save.js';

test('skip flag is explicit and restricted to deployment',()=>{
 assert.equal(skipPostSaveCheck('deploy',[]),false);
 assert.equal(skipPostSaveCheck('deploy',['--skip-post-save-verify']),true);
 assert.throws(()=>skipPostSaveCheck('verify',['--skip-post-save-verify']));
 assert.throws(()=>skipPostSaveCheck('deploy',['--typo']));
});
test('write-only mode saves once without a persisted read; default checks persistence',async()=>{
 const e={store:'pilot',template:'order',target:{subject:'new',body:'new body'}};
 let writes=0,reads=0,waits=0;
 const editor={async write(){writes++;},async load(){reads++;return {subject:'old',body:'old body'};}};
 const throttle=async()=>{waits++;};
 await saveAndVerify(editor,e,true,throttle);
 assert.deepEqual({writes,reads,waits},{writes:1,reads:0,waits:0});
 await assert.rejects(saveAndVerify(editor,e,false,throttle),/Save outcome uncertain/);
 assert.deepEqual({writes,reads,waits},{writes:2,reads:1,waits:1});
});
