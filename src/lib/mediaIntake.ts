export const MEDIA_READ_TIMEOUT = 'The selected file took too long to read. Your selected file remains available. Please try again.';
export const SERVER_BUSY='Many people are transcribing right now. Your selected file remains available. Please try again in a minute.';
// Base64 adds a third; 23 MiB keeps the request under Cloud Run's 32 MiB limit.
export const MAX_MEDIA_BYTES=23*1024*1024;
export const MAX_MEDIA_BASE64=Math.ceil(MAX_MEDIA_BYTES/3)*4;
/** Only controlled validation guidance may be shown; platform errors can contain private paths. */
export function mediaIntakeError(error:unknown){
 let message:unknown;try{message=(error as {message?:unknown})?.message;}catch{}
 const safe=[MEDIA_READ_TIMEOUT,SERVER_BUSY,'Use a media filename without folders, up to 255 characters.','Choose a nonempty media file up to 23 MB.','Choose an MP3, MP4, M4A, WAV or WebM file.','The media file type could not be verified.','The filename and media type do not match.','The media file could not be read completely.','The file does not have a supported media header. Choose an original MP3, MP4, M4A, WAV or WebM file.'];
 return typeof message==='string'&&safe.includes(message)?message:'File transcription could not finish. Your selected file remains available. Please try again.';
}
type Kind='mp3'|'mp4'|'m4a'|'wav'|'webm';
const types:Record<Kind,string>={mp3:'audio/mpeg',mp4:'video/mp4',m4a:'audio/mp4',wav:'audio/wav',webm:'video/webm'};
export function mediaMetadata(name:unknown,mime:unknown,size:number){
 if(typeof name!=='string'||!name.trim()||name.length>255||/[\\/\u0000-\u001f\u007f]/.test(name))throw Error('Use a media filename without folders, up to 255 characters.');
 if(!Number.isSafeInteger(size)||size<=0||size>MAX_MEDIA_BYTES)throw Error('Choose a nonempty media file up to 23 MB.');
 const kind=name.toLowerCase().split('.').pop() as Kind;if(!Object.hasOwn(types,kind))throw Error('Choose an MP3, MP4, M4A, WAV or WebM file.');
 if(typeof mime!=='string'||mime.length>100)throw Error('The media file type could not be verified.');
 const aliases:Record<string,string>={'audio/mp3':'audio/mpeg','audio/x-wav':'audio/wav','audio/wave':'audio/wav','audio/x-m4a':'audio/mp4','video/x-m4v':'video/mp4'};
 const declared=mime.split(';')[0].trim().toLowerCase(),normalized=aliases[declared]??declared;
 const permitted=kind==='webm'?['audio/webm','video/webm']:[types[kind]];
 if(declared && declared!=='application/octet-stream'&&!permitted.includes(normalized))throw Error('The filename and media type do not match.');
 return{filename:name,mimeType:permitted.includes(normalized)?normalized:types[kind],kind,size};
}
export function validateMediaBytes(meta:ReturnType<typeof mediaMetadata>,bytes:Uint8Array){
 if(bytes.length!==meta.size)throw Error('The media file could not be read completely.');
 const ascii=(start:number,length:number)=>String.fromCharCode(...bytes.subarray(start,start+length));
 let valid=false;
 if(meta.kind==='wav')valid=bytes.length>=44&&ascii(0,4)==='RIFF'&&ascii(8,4)==='WAVE';
 if(meta.kind==='mp3')valid=bytes.length>=10&&(ascii(0,3)==='ID3'||(bytes[0]===255&&(bytes[1]&224)===224&&(bytes[1]&6)!==0&&(bytes[1]&24)!==8));
 if(meta.kind==='mp4'||meta.kind==='m4a')valid=bytes.length>=12&&ascii(4,4)==='ftyp'&&['isom','iso2','iso5','iso6','mp41','mp42','avc1','M4A ','M4B ','dash','qt  '].includes(ascii(8,4));
 if(meta.kind==='webm')valid=bytes.length>=8&&[26,69,223,163].every((b,i)=>bytes[i]===b)&&ascii(0,Math.min(4096,bytes.length)).includes('webm');
 if(!valid)throw Error('The file does not have a supported media header. Choose an original MP3, MP4, M4A, WAV or WebM file.');
}
export async function prepareMediaFile(file:Pick<File,'name'|'type'|'size'|'arrayBuffer'>){
 const meta=mediaMetadata(file.name,file.type,file.size),bytes=new Uint8Array(await file.arrayBuffer());validateMediaBytes(meta,bytes);
 let binary='';for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768));
 return{filename:meta.filename,mimeType:meta.mimeType,fileBytes:btoa(binary)};
}
