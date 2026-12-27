const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("rigStudio", {
  output:(action,options)=>ipcRenderer.invoke('studio:output',action,options),
  out:(type,data)=>ipcRenderer.send('studio:out',type,data),
  onKey:fn=>ipcRenderer.on('studio:key',(_,key)=>fn(key)),
  onTick:fn=>{ipcRenderer.removeAllListeners('studio:tick');ipcRenderer.on('studio:tick',()=>fn())},
  projects:index=>ipcRenderer.invoke('studio:projects',index),
  load: () => ipcRenderer.invoke("rig:load"),
  importPSD: order => ipcRenderer.invoke("rig:import", order),
  openProject: () => ipcRenderer.invoke("rig:open"),
  loadSample: () => ipcRenderer.invoke("rig:sample"),
  save: (model, saveAs) => ipcRenderer.invoke("rig:save", model, saveAs),
  autosave: model => ipcRenderer.invoke("rig:autosave", model),
  recover: () => ipcRenderer.invoke("rig:recover"),
  discardAutosave: () => ipcRenderer.invoke("rig:discard-autosave"),
  reveal: () => ipcRenderer.invoke("rig:reveal"),
  setDirty: value => ipcRenderer.send("rig:dirty", value),
});
