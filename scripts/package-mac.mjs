import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const signed=process.argv.includes('--signed');
const arch=process.argv.slice(2).find(arg=>!arg.startsWith('--'))||process.arch;
if(signed)for(const key of ['CSC_LINK','CSC_KEY_PASSWORD','APPLE_ID','APPLE_APP_SPECIFIC_PASSWORD','APPLE_TEAM_ID'])if(!process.env[key])throw Error(`Missing ${key}: signed builds require signing and notarization credentials`);
if(process.platform!=='darwin')throw Error('Build a Mac installer on a Mac or the macOS GitHub Actions runner. This command cannot produce a DMG on Windows.');
if(!['arm64','x64'].includes(arch)||arch!==process.arch)throw Error('Use native Node and Chromium for the target Mac architecture. Build arm64 on Apple Silicon or x64 on Intel.');
const {chromium}=await import('playwright');
const binaryArch=spawnSync('lipo',['-archs',chromium.executablePath()],{encoding:'utf8'});
if(binaryArch.status!==0||!binaryArch.stdout.split(/\s+/).includes(arch==='x64'?'x86_64':'arm64'))throw Error('Installed Chromium does not match the target Mac architecture. Reinstall it with native Node.');
await import('./prepare-browser.mjs');
await import('./build-desktop.mjs');
const prepared=signed?await (await import('./mac-signing.mjs')).signingEnvironment():undefined;
try{
 const result=spawnSync(process.execPath,[resolve('node_modules/electron-builder/cli.js'),'--mac','dmg',`--${arch}`,'--publish','never',...(signed?['--config','electron-builder.signed.cjs']:[])],{stdio:'inherit',env:{...(prepared?.env??process.env),CSC_IDENTITY_AUTO_DISCOVERY:signed?'true':'false'}});
 if(result.error)throw result.error;
 process.exitCode=result.status??1;
}finally{await prepared?.cleanup();}
