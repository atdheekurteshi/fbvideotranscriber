import type {UsageLimits,UsageReservation} from './providerUsage';
import type {RequestHandler} from 'express';
export const AI_PATHS=['/api/transcribe','/api/transcribe-file','/api/summarize','/api/ai'];
export function providerEnabled(env:Record<string,string|undefined>){return env.TRANSCRIBER_AI_ENABLED==='true' && !!env.GEMINI_API_KEY?.trim();}
export type ProviderAccessDependencies={verifyIdentity?:(token:string)=>Promise<{uid:string}>;reserveUsage?:UsageReservation;limits?:()=>UsageLimits|null};
export function requireProviderAccess(enabled:()=>boolean,deps:ProviderAccessDependencies={}):RequestHandler {
 return async(req,res,next)=>{
  res.setHeader('Cache-Control','no-store');
  if(!enabled())return res.status(503).json({success:false,error:'AI transcription and tools are currently unavailable. Your saved transcripts have not changed.'});
  if(!deps.verifyIdentity)return res.status(503).json({success:false,code:'AUTH_UNAVAILABLE',error:'Verified sign-in is not available yet. Your saved transcripts have not changed.'});
  const limits=deps.limits?.();if(!limits||!deps.reserveUsage)return res.status(503).json({success:false,code:'USAGE_UNAVAILABLE',error:'AI usage could not be safely limited. Your saved transcripts have not changed.'});
  const header=req.get('Authorization');const token=typeof header==='string'&&/^Bearer [^\s]{1,8192}$/i.test(header)?header.slice(7):null;
  if(!token)return res.status(401).json({success:false,error:'Verified sign-in is required before transcription or AI tools.'});
  let uid:string;try{uid=(await deps.verifyIdentity(token)).uid;if(typeof uid!=='string'||!uid||uid.length>128||/[\s/\u0000-\u001f]/.test(uid))throw Error();}catch{return res.status(401).json({success:false,error:'Your session could not be verified. Please sign in again.'});}
  try{if(!await deps.reserveUsage(uid,limits))return res.status(429).json({success:false,code:'USAGE_LIMIT',error:'The daily AI request limit has been reached. Your input is kept. Please retry after midnight UTC.'});}catch{return res.status(503).json({success:false,code:'USAGE_UNAVAILABLE',error:'AI usage could not be verified. Your input is kept.'});}
  res.locals.identity={uid};next();
 };
}
/** One application call; installed SDK is separately configured for one attempt. */
export function callProviderOnce(send:(params:any)=>Promise<any>,params:any){
 const requested=params.config?.maxOutputTokens;
 const maxOutputTokens=Number.isSafeInteger(requested)&&requested>0?Math.min(requested,8192):8192;
 return send({...params,config:{...params.config,maxOutputTokens}});
}
export function parsedTranscript(text:unknown,finishReason?:string){
 if(finishReason && finishReason!=='STOP')throw Error('A complete transcript was not returned. Please try again.');
 if(typeof text!=='string' || !text.trim() || text.length>1_000_000)throw Error('A readable transcript was not returned. Please try again.');
 let transcription=text.trim(),detectedLanguage='Unknown';
 if(transcription.startsWith('LANGUAGE: ')){
  const newline=transcription.indexOf('\n');if(newline<0)throw Error('A readable transcript was not returned. Please try again.');
  detectedLanguage=transcription.slice(10,newline).trim();transcription=transcription.slice(newline).trim();
  if(!detectedLanguage || detectedLanguage.length>100)throw Error('Transcript language could not be verified.');
 }
 if(!transcription)throw Error('A readable transcript was not returned. Please try again.');
 return{transcription,detectedLanguage};
}
