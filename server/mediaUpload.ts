import express from 'express';
import type {RequestHandler,ErrorRequestHandler} from 'express';
import {MAX_MEDIA_BASE64,mediaMetadata,validateMediaBytes} from '../src/lib/mediaIntake';
export function parseMediaUpload(body:any){
 if(!body||typeof body!=='object'||Array.isArray(body))throw Error('Use a valid media upload.');
 const encoded=body.fileBytes;
 if(typeof encoded!=='string'||!encoded.length||encoded.length>MAX_MEDIA_BASE64||encoded.length%4!==0||!/^[A-Za-z0-9+/]*={0,2}$/.test(encoded))throw Error('Use a complete base64 media upload up to 25 MiB.');
 const bytes=Buffer.from(encoded,'base64');if(bytes.toString('base64')!==encoded)throw Error('The media encoding could not be verified.');
 const meta=mediaMetadata(body.filename,body.mimeType,bytes.length);validateMediaBytes(meta,bytes);
 const language=body.language??'auto';if(typeof language!=='string'||!language.trim()||language.length>80||!/^\p{L}[\p{L} .()\-]*$/u.test(language))throw Error('Choose a language name up to 80 characters.');
 if(body.includeTimestamps!==undefined&&typeof body.includeTimestamps!=='boolean')throw Error('Choose a valid timestamp option.');
 return{filename:meta.filename,mimeType:meta.mimeType,fileBytes:encoded,language,includeTimestamps:body.includeTimestamps??false};
}
export function mediaUploadMiddleware():Array<RequestHandler|ErrorRequestHandler>{
 const errors:ErrorRequestHandler=(error,_req,res,_next)=>res.status(error.status===413?413:400).json({success:false,error:error.status===413?'Media upload exceeds the 25 MiB limit.':'Use a readable JSON media upload.'});
 const validate:RequestHandler=(req,res,next)=>{try{req.body=parseMediaUpload(req.body);next();}catch(e){res.status(400).json({success:false,error:(e as Error).message});}};
 return[express.json({limit:MAX_MEDIA_BASE64+4096}),errors,validate];
}
