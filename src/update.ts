import { content, same, type Content } from './core.js';
import { saveAndVerify } from './save.js';

type Editor={load(store:string,template:string):Promise<Content>;read():Promise<Content>;write(store:string,template:string,value:Content):Promise<void>};
export type UpdateEntry={store:string;template:string;before:Content;target:Content};

export async function updateEntry(editor:Editor,store:string,template:string,target:Content,
 backup:(entry:UpdateEntry)=>Promise<void>,skipVerify:boolean,throttle:()=>Promise<void>,check:()=>void) {
 content.parse(target);
 check();
 const before=await editor.load(store,template);
 const entry={store,template,before,target};
 check();
 // A failed durable backup aborts before touching either field.
 await backup(entry);
 if(same(before,target)) return {entry,status:'already_current' as const,verified:true};
 if(!same(await editor.read(),before)) throw Error('Editor changed after backup; update stopped');
 check();
 await saveAndVerify(editor,entry,skipVerify,throttle);
 check();
 return {entry,status:'saved' as const,verified:!skipVerify};
}
