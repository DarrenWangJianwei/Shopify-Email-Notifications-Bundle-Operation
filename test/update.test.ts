import { test } from 'node:test';
import assert from 'node:assert/strict';
import { updateEntry } from '../src/update.js';
import { skipPostSaveCheck } from '../src/save.js';

const before={subject:'Old subject',body:'Old body'},target={subject:'Local file subject',body:'Local file body'};
test('one-step update backs up original before any write and defaults to no post-save verification',async()=>{
 const events:string[]=[];
 const editor={async load(){events.push('load');return before;},async read(){events.push('read');return before;},async write(_s:string,_t:string,value:typeof target){events.push('write');assert.deepEqual(value,target);}};
 const skip=skipPostSaveCheck('update',[]);
 assert.equal(skip,true);
 const result=await updateEntry(editor,'store','order',target,async entry=>{events.push('backup');assert.deepEqual(entry.before,before);assert.deepEqual(entry.target,target);},skip,async()=>{events.push('wait');},()=>{});
 assert.deepEqual(events,['load','backup','read','write']);assert.equal(result.verified,false);
 assert.equal(skipPostSaveCheck('update',['--verify']),false);
});
test('failed backup or concurrent edit blocks writing',async()=>{
 let writes=0;
 const editor={async load(){return before;},async read(){return target;},async write(){writes++;}};
 await assert.rejects(updateEntry(editor,'store','order',target,async()=>{throw Error('Disk full');},true,async()=>{},()=>{}),/Disk full/);
 await assert.rejects(updateEntry(editor,'store','order',target,async()=>{},true,async()=>{},()=>{}),/changed after backup/);
 assert.equal(writes,0);
});
test('already-current template still has a backup and is not saved again',async()=>{
 let backups=0,writes=0;
 const editor={async load(){return target;},async read(){return target;},async write(){writes++;}};
 const result=await updateEntry(editor,'store','order',target,async()=>{backups++;},true,async()=>{},()=>{});
 assert.equal(backups,1);assert.equal(writes,0);assert.equal(result.status,'already_current');
});
