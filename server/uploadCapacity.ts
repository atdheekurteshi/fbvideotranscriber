import type {RequestHandler,Response} from 'express';
import {MAX_MEDIA_BASE64} from '../src/lib/mediaIntake';
const MAX_BODY_BYTES=MAX_MEDIA_BASE64+4096;
/**
 * Uploads are held in memory until the provider answers. A 1 GiB instance survived about 180 MB of
 * simultaneous request bodies in load tests and was killed near 280 MB, so the default stays below that.
 */
export function uploadBudgetBytes(env:Record<string,string|undefined>){
 const mb=Number(env.UPLOAD_MEMORY_BUDGET_MB);
 return Math.max(Number.isSafeInteger(mb)&&mb>0?mb*1_000_000:150_000_000,MAX_BODY_BYTES);
}
/** Refuses an upload before its body is read when this instance has no room for it. */
export function uploadCapacity(budget:number):RequestHandler{
 let used=0;
 return(req,res,next)=>{
  if(req.method!=='POST')return next();
  const declared=Number(req.get('content-length'));
  // Unknown lengths reserve the maximum; oversized bodies are rejected by the parser without being kept.
  const size=Number.isSafeInteger(declared)&&declared>0?Math.min(declared,MAX_BODY_BYTES):MAX_BODY_BYTES;
  if(used+size>budget)return res.set({'Cache-Control':'no-store','Retry-After':'30'}).status(429).json({success:false,code:'SERVER_BUSY',error:'Many people are transcribing right now. Your file was not processed. Please try again in a minute.'});
  used+=size;let held=true;
  const release=()=>{if(held){held=false;used-=size;}};
  res.locals.releaseUpload=release;
  res.once('close',()=>{if(!res.locals.uploadInUse)release();});
  next();
 };
}
/** Keeps the reservation while work continues, even if the browser disconnects first. */
export async function holdUpload<T>(res:Response,work:()=>Promise<T>):Promise<T>{
 res.locals.uploadInUse=true;
 try{return await work();}finally{res.locals.releaseUpload?.();}
}
