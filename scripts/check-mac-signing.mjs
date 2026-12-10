import {spawnSync} from 'node:child_process';import {mkdtemp,readFile,rm,stat} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';import assert from 'node:assert/strict';
import {signingEnvironment} from './mac-signing.mjs';
const dir=await mkdtemp(join(tmpdir(),'signing-fixture-'));
function run(args,env={},input){const r=spawnSync('openssl',args,{env:{...process.env,...env},input});assert.equal(r.status,0,r.stderr?.toString());return r.stdout;}
try{
 const cert=join(dir,'fixture.crt'),key=join(dir,'fixture.key'),p12=join(dir,'fixture.p12');
 run(['req','-x509','-newkey','rsa:2048','-nodes','-keyout',key,'-out',cert,'-days','1','-subj','/CN=Synthetic Signing Fixture']);
 run(['pkcs12','-export','-inkey',key,'-in',cert,'-out',p12,'-passout','env:FIXTURE_PASSWORD'],{FIXTURE_PASSWORD:' fixture pass '});
 const prepared=await signingEnvironment({...process.env,CSC_LINK:(await readFile(p12)).toString('base64'),CSC_KEY_PASSWORD:' fixture pass '});
 try{run(['pkcs12','-in',prepared.env.CSC_LINK,'-noout','-passin','env:CSC_KEY_PASSWORD'],prepared.env);const actual=run(['pkcs12','-in',prepared.env.CSC_LINK,'-clcerts','-nokeys','-passin','env:CSC_KEY_PASSWORD'],prepared.env);const fingerprint=run(['x509','-noout','-fingerprint','-sha256'],{},actual);const original=run(['x509','-in',cert,'-noout','-fingerprint','-sha256']);assert.deepEqual(fingerprint,original);}finally{await prepared.cleanup();}await assert.rejects(stat(prepared.env.CSC_LINK));console.log('Signing archive conversion preserved the certificate, accepted the source password, and removed temporary files.');
}finally{await rm(dir,{recursive:true,force:true});}
