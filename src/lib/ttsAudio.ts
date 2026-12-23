export const MAX_PCM_BYTES=24000*2*120;
export const VOICES=['Kore','Puck','Charon','Fenrir','Zephyr'];
export function decodeAudio64(encoded:unknown,maxBytes:number):Uint8Array{
 if(typeof encoded!=='string'||!encoded.length||encoded.length>4*Math.ceil(maxBytes/3)||encoded.length%4||!/^[A-Za-z0-9+/]*={0,2}$/.test(encoded))throw Error('Invalid audio encoding.');
 const raw=atob(encoded);if(!raw.length||raw.length>maxBytes||btoa(raw)!==encoded)throw Error('Invalid audio encoding.');return Uint8Array.from(raw,c=>c.charCodeAt(0));
}
export function validateWav(bytes:Uint8Array){
 if(bytes.length<46||bytes.length>MAX_PCM_BYTES+44)throw Error('Invalid audio size.');
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);const tag=(i:number)=>String.fromCharCode(...bytes.subarray(i,i+4));
 if(tag(0)!=='RIFF'||tag(8)!=='WAVE'||tag(12)!=='fmt '||tag(36)!=='data'||view.getUint32(4,true)!==bytes.length-8||view.getUint32(16,true)!==16||view.getUint16(20,true)!==1||view.getUint16(22,true)!==1||view.getUint32(24,true)!==24000||view.getUint32(28,true)!==48000||view.getUint16(32,true)!==2||view.getUint16(34,true)!==16||view.getUint32(40,true)!==bytes.length-44||(bytes.length-44)%2)throw Error('Unsupported audio format.');
}
export async function readTtsResponse(response:Response){
 if(!response.ok)throw Error(response.status===400?'Use 1–1,500 characters and a supported voice.':'Voice generation is unavailable. Your previous audio is kept. Please try again later.');
 try{const data=await response.json();if(data?.success!==true||data.mimeType!=='audio/wav'||!VOICES.includes(data.voiceUsed))throw Error();validateWav(decodeAudio64(data.audioBase64,MAX_PCM_BYTES+44));return{url:`data:audio/wav;base64,${data.audioBase64}`,voice:data.voiceUsed as string};}catch{throw Error('The service returned unreadable audio. Your previous audio is kept. Please try again.');}
}
