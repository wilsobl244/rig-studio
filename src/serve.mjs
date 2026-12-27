import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const mime={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".mjs":"text/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".json":"application/json",".png":"image/png"};
const server=http.createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,"http://localhost");
    const raw=decodeURIComponent(url.pathname);
    const isOutput=raw.startsWith("/output/");
    const base=path.join(root,isOutput?"output":"web");
    const rel=isOutput?raw.slice(8):raw==="/"?"index.html":raw.slice(1);
    const file=path.resolve(base,rel);
    if(!file.startsWith(base+path.sep)){res.writeHead(403).end("Forbidden");return}
    const data=await fs.readFile(file);
    res.writeHead(200,{"Content-Type":mime[path.extname(file)]||"application/octet-stream","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"});res.end(data);
  }catch{res.writeHead(404).end("Not found")}
});
server.listen(5173,"127.0.0.1",()=>console.log("Rig Studio: http://localhost:5173"));
