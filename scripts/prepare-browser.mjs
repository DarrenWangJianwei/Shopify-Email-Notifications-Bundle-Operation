import { chromium } from 'playwright';
import { dirname, basename, resolve } from 'node:path';
import { cp, access, mkdir } from 'node:fs/promises';
let folder=dirname(chromium.executablePath());
while(!/^chromium-\d+$/.test(basename(folder))){const parent=dirname(folder);if(parent===folder)throw Error('Install the Playwright Chromium browser before packaging');folder=parent;}
await access(chromium.executablePath());await mkdir('.desktop-browsers',{recursive:true});
await cp(folder,resolve('.desktop-browsers',basename(folder)),{recursive:true});
