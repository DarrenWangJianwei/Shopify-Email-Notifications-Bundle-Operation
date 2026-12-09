import {spawnSync} from 'node:child_process';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomBytes} from 'node:crypto';

// Convert only the import container. The signing identity and key are unchanged.
// Keep extracted key material in process memory, never in logs or plaintext files. Temporary PEM keys remain encrypted.
export async function signingEnvironment(env=process.env){
 const dir=await mkdtemp(join(tmpdir(),'notification-signing-'));
 try{
  let source;
  try{source=await readFile(env.CSC_LINK);}catch(error){if(error.code!=='ENOENT'&&error.code!=='ENAMETOOLONG')throw error;source=Buffer.from(env.CSC_LINK.replace(/\s/g,''),'base64');}
  const original=join(dir,'original.p12'),compatible=join(dir,'compatible.p12');
  await writeFile(original,source,{mode:0o600});source.fill(0);
  const secretEnv={...env,IMPORT_PASSWORD:env.CSC_KEY_PASSWORD,EXPORT_PASSWORD:randomBytes(32).toString('base64url')};
  secretEnv.REPACK_INPUT_PASSWORD=secretEnv.EXPORT_PASSWORD;
  const extracted=spawnSync('openssl',['pkcs12','-in',original,'-nocerts','-passin','env:IMPORT_PASSWORD','-passout','env:EXPORT_PASSWORD'],{env:secretEnv,maxBuffer:4*1024*1024});
  if(extracted.status!==0)throw Error('Unable to decode signing archive; no key material was logged.');
  const pem=join(dir,'encrypted-key.pem'),cert=join(dir,'certificate.pem');
  const certificate=spawnSync('openssl',['pkcs12','-in',original,'-clcerts','-nokeys','-passin','env:IMPORT_PASSWORD'],{env:secretEnv,maxBuffer:4*1024*1024});
  if(certificate.status!==0)throw Error('Unable to extract signing certificate.');
  await writeFile(cert,certificate.stdout,{mode:0o600});
  await writeFile(pem,extracted.stdout,{mode:0o600});
  let converted;
  try{converted=spawnSync('openssl',['pkcs12','-export','-inkey',pem,'-in',cert,'-passin','env:REPACK_INPUT_PASSWORD','-out',compatible,'-passout','env:EXPORT_PASSWORD','-keypbe','PBE-SHA1-3DES','-certpbe','PBE-SHA1-3DES','-macalg','sha1'],{env:secretEnv,maxBuffer:4*1024*1024});}
  finally{extracted.stdout.fill(0);}
  if(converted.status!==0){
   const detail=converted.stderr?.toString()||'';
   const reasons=[...detail.matchAll(/error:[0-9A-Fa-f]+:([^:\r\n]*):([^:\r\n]*):([^:\r\n]*)/g)].map(m=>m.slice(1).join(':'));
   throw Error('Keychain archive conversion failed. OpenSSL reasons: '+(reasons.join('; ')||'certificate/private-key input could not be read'));
  }
  await rm(original);
  return {env:{...env,CSC_LINK:compatible,CSC_KEY_PASSWORD:secretEnv.EXPORT_PASSWORD},cleanup:()=>rm(dir,{recursive:true,force:true})};
 }catch(error){await rm(dir,{recursive:true,force:true});throw error;}
}
