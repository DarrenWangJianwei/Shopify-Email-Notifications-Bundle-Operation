import { build } from 'esbuild';
import { cp, mkdir } from 'node:fs/promises';
await mkdir('desktop-dist',{recursive:true});
await build({entryPoints:['desktop/main.ts'],outfile:'desktop-dist/main.cjs',bundle:true,platform:'node',target:'node22',format:'cjs',external:['electron','playwright'],define:{'import.meta.url':'""'}});
await cp('desktop/preload.cjs','desktop-dist/preload.cjs');await cp('desktop/public','desktop-dist/public',{recursive:true});
