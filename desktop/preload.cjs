const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('desktop', Object.freeze({
 call:(action,data)=>ipcRenderer.invoke('desktop-action',action,data)
}));
