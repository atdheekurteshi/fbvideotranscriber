import {SERVER_BUSY} from './mediaIntake';
export async function readTranscriptionResponse(response:Response):Promise<{title?:string;transcription:string;detectedLanguage?:string}>{
 if(!response.ok){
  if(response.status===503)throw Error('Transcription is currently unavailable. Your previous transcript is kept. Please try again later.');
  // The hosting platform also answers 429, without our JSON, when every server is full.
  if(response.status===429&&(await response.json().catch(()=>null))?.code!=='USAGE_LIMIT')throw Error(SERVER_BUSY);
  if(response.status===400)throw Error('Check your public media URL or selected file and try again.');
  throw Error('Transcription could not be completed. Your previous transcript is kept. Please try again.');
 }
 let data:any;try{data=await response.json();}catch{throw Error('The service returned an unreadable transcript. Please try again.');}
 if(!data || data.success!==true || typeof data.transcription!=='string' || !data.transcription.trim() || data.transcription.length>1_000_000 || (data.title!==undefined&&(typeof data.title!=='string'||data.title.length>2000)) || (data.detectedLanguage!==undefined&&(typeof data.detectedLanguage!=='string'||data.detectedLanguage.length>100)))throw Error('The service returned an unreadable transcript. Please try again.');
 return{title:data.title,transcription:data.transcription,detectedLanguage:data.detectedLanguage};
}
