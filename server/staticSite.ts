import express from 'express';
import path from 'path';
import {existsSync,readdirSync} from 'fs';
import type {RequestHandler} from 'express';
/** Serves the built site. Files in /assets have content hashes in their names, so browsers may keep them. */
export function staticSite(distPath:string):RequestHandler[]{
 const assets=path.join(distPath,'assets');
 const compressed=new Set(existsSync(assets)?readdirSync(assets).filter(f=>f.endsWith('.gz')).map(f=>`/assets/${f.slice(0,-3)}`):[]);
 const preferGzip:RequestHandler=(req,res,next)=>{
  if((req.method==='GET'||req.method==='HEAD')&&compressed.has(req.path)){
   res.vary('Accept-Encoding');
   if(req.acceptsEncodings('gzip')){
    res.type(path.extname(req.path));
    res.set('Content-Encoding','gzip');
    req.url=req.url.replace(req.path,`${req.path}.gz`);
   }
  }
  next();
 };
 return[preferGzip,express.static(distPath,{setHeaders:(res,file)=>{if(path.dirname(file)===assets)res.setHeader('Cache-Control','public, max-age=31536000, immutable');}})];
}
