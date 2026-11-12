import { same, type Content } from './core.js';

type Entry={store:string;template:string;target:Content};
type Writer={write(store:string,template:string,value:Content):Promise<void>;load(store:string,template:string):Promise<Content>};

export function skipPostSaveCheck(command:string,flags:string[]):boolean {
 if(command==='update') {
  if(flags.some(f=>!['--verify','--skip-post-save-verify'].includes(f)) || (flags.includes('--verify') && flags.includes('--skip-post-save-verify'))) throw Error('Use update with no options or --verify');
  return !flags.includes('--verify');
 }
 if(flags.some(f=>f!=='--skip-post-save-verify')) throw Error('Unknown command option');
 if(flags.length && command!=='deploy') throw Error('--skip-post-save-verify is only supported for deploy');
 return flags.includes('--skip-post-save-verify');
}

export async function saveAndVerify(editor:Writer,e:Entry,skip:boolean,throttle:()=>Promise<void>) {
 await editor.write(e.store,e.template,e.target);
 if(skip) return;
 await throttle();
 if(!same(await editor.load(e.store,e.template),e.target)) throw Error('Save outcome uncertain: stop and reconcile');
}
