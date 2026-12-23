import express from 'express';
import type {Express,ErrorRequestHandler} from 'express';
import {decodeAudio64,MAX_PCM_BYTES,VOICES,validateWav} from '../src/lib/ttsAudio';
export function ttsInput(body:any){
 if(!body||typeof body.text!=='string'||!body.text.trim()||body.text.length>1500||!VOICES.includes(body.voice??'Kore'))throw Error();
 const text=body.text.replace(/\[\d{2}:\d{2}\]/g,'').trim();if(!text)throw Error();return{text,voice:body.voice??'Kore'};
}
export function pcmToWav(inline:any){
 if(typeof inline?.mimeType!=='string')throw Error();const fields=inline.mimeType.toLowerCase().split(';').map((s:string)=>s.trim());
 if(fields.shift()!=='audio/l16')throw Error();const params=new Map<string,string>();
 for(const item of fields){const m=/^(codec|rate|channels)=([^=]+)$/.exec(item);if(!m||params.has(m[1]))throw Error();params.set(m[1],m[2]);}
 if(params.get('rate')!=='24000'||(params.has('codec')&&params.get('codec')!=='pcm')||(params.has('channels')&&params.get('channels')!=='1'))throw Error();
 // Fixed existing-model contract: signed LE16, mono 24kHz. Not generic network L16.
 const pcm=decodeAudio64(inline.data,MAX_PCM_BYTES);if(pcm.length%2)throw Error();
 const wav=Buffer.alloc(44+pcm.length);wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(24000,24);wav.writeUInt32LE(48000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(pcm.length,40);wav.set(pcm,44);validateWav(wav);return wav.toString('base64');
}
export function registerTts(app:Express,generate:(params:any)=>Promise<any>){
 const errors:ErrorRequestHandler=(error,_req,res,_next)=>{res.status(error.status===413?413:400).json({success:false,error:'Use up to 1,500 characters and a supported voice.'});};
 app.post('/api/ai/tts',express.json({limit:16000}),errors,async(req,res)=>{
  let input;try{input=ttsInput(req.body);}catch{return res.status(400).json({success:false,error:'Use 1–1,500 characters and a supported voice.'});}
  try{const response=await generate({model:'gemini-3.1-flash-tts-preview',contents:[{parts:[{text:input.text}]}],config:{responseModalities:['AUDIO'],speechConfig:{voiceConfig:{prebuiltVoiceConfig:{voiceName:input.voice}}}}});
   const candidates=response.candidates;if(!Array.isArray(candidates)||candidates.length!==1)throw Error();const candidate=candidates[0];if(candidate.finishReason&&candidate.finishReason!=='STOP')throw Error();const parts=candidate.content?.parts;if(!Array.isArray(parts)||parts.length!==1||!parts[0].inlineData)throw Error();
   return res.json({success:true,audioBase64:pcmToWav(parts[0].inlineData),mimeType:'audio/wav',voiceUsed:input.voice});
  }catch{return res.status(502).json({success:false,error:'Voice generation could not complete. Please try again. Your previous audio is kept.'});}
 });
}
