import { chromium } from 'playwright';
import { dirname, basename, resolve, relative, sep } from 'node:path';
import { cp, access, mkdir, rm, lstat, writeFile } from 'node:fs/promises';
const executable=chromium.executablePath();let folder=dirname(executable);
while(!/^chromium-\d+$/.test(basename(folder))){const parent=dirname(folder);if(parent===folder)throw Error('Install the Playwright Chromium browser before packaging');folder=parent;}
await access(executable);
const workspace=resolve(process.cwd()),staging=resolve(workspace,'.desktop-browsers');
if(dirname(staging)!==workspace||folder===staging||folder.startsWith(staging+sep))throw Error('Unsafe browser staging path');
try{if((await lstat(staging)).isSymbolicLink())throw Error('Browser staging must not be a symlink');}catch(e){if(e.code!=='ENOENT')throw e;}
// Only this fixed generated directory is cleared, so a previous Windows/Mac build cannot leak the wrong browser into a package.
await rm(staging,{recursive:true,force:true});await mkdir(staging,{recursive:true});
await cp(folder,resolve(staging,basename(folder)),{recursive:true,dereference:false,verbatimSymlinks:true});
await writeFile(resolve(staging,'build.json'),JSON.stringify({platform:process.platform,arch:process.arch,revision:basename(folder),executable:relative(staging,resolve(staging,basename(folder),relative(folder,executable)))},null,2));
