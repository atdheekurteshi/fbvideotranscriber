import {jsPDF} from 'jspdf';
export type ExportTranscript={title:string;transcription:string;urlUsed?:string;detectedLanguage?:string};
export const PDF_FALLBACK='PDF could not preserve every character. Export TXT to keep the complete text.';
export function exportFilename(title:string,extension:'txt'|'pdf',kind:'transcript'|'draft'='transcript'){
 const base=title.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/gi,'_').replace(/^_+|_+$/g,'').slice(0,100)||'transcript';
 return `${base.toLowerCase()}_${kind}.${extension}`;
}
export const PDF_FONT_MAX=2*1024*1024;
export const PDF_TEXT_MAX=100000;
export const PDF_PAGE_MAX=200;
export async function pdfFont(url:string,request:typeof fetch=fetch,options:{signal?:AbortSignal;timeoutMs?:number}={}){
 const controller=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined,reader:ReadableStreamDefaultReader<Uint8Array>|undefined,body:ReadableStream<Uint8Array>|null|undefined,rejectAbort:((error:Error)=>void)|undefined;
 const fail=()=>Error('PDF font could not be loaded within its limits. Try again or export TXT.');
 const abort=()=>{controller.abort();rejectAbort?.(fail());};
 const stop=new Promise<never>((_,reject)=>{rejectAbort=reject;timer=setTimeout(abort,Math.max(1,Math.min(options.timeoutMs??8000,8000)));});
 options.signal?.addEventListener('abort',abort,{once:true});
 try{
  if(options.signal?.aborted)throw fail();
  const pendingResponse=request(url,{signal:controller.signal}).then(response=>{
   // An abort-ignoring transport may deliver a body after the race has ended.
   if(controller.signal.aborted){void response.body?.cancel().catch(()=>{});throw fail();}
   return response;
  });
  const response=await Promise.race([pendingResponse,stop]);
  body=response.body;if(!response.ok||!response.body)throw fail();const length=response.headers.get('Content-Length');
  if(length!==null&&(!/^\d+$/.test(length)||Number(length)>PDF_FONT_MAX))throw fail();
  reader=response.body.getReader();let total=0;const chunks:Uint8Array[]=[];
  while(true){const {done,value}=await Promise.race([reader.read(),stop]);if(done)break;total+=value.byteLength;if(total>PDF_FONT_MAX)throw fail();chunks.push(value);}
  const bytes=new Uint8Array(total);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
  if(bytes.length<1000||bytes[0]!==0||bytes[1]!==1||bytes[2]!==0||bytes[3]!==0)throw fail();
  let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(binary);
 }finally{if(timer!==undefined)clearTimeout(timer);options.signal?.removeEventListener('abort',abort);controller.abort();if(reader){void reader.cancel().catch(()=>{});reader.releaseLock();}else{void body?.cancel().catch(()=>{});}}
}
export function transcriptPdf(result:ExportTranscript,font:string){
 if([result.title,result.transcription,result.urlUsed??'',result.detectedLanguage??''].reduce((n,v)=>n+v.length,0)>PDF_TEXT_MAX)throw Error('This transcript is too large for PDF preparation. Export TXT to keep the complete text.');
 const doc=new jsPDF();doc.addFileToVFS('DejaVuSans.ttf',font);doc.addFont('DejaVuSans.ttf','Transcript','normal');doc.setFont('Transcript','normal');
 const metadata=(doc.getFont() as any).metadata;
 const fields=[result.title,result.transcription,result.urlUsed??'Not provided',result.detectedLanguage??'Not provided'];
 for(const value of fields)for(const ch of value){const cp=ch.codePointAt(0)!;if('\n\r\t'.includes(ch))continue;
  // Latin/Greek/Cyrillic and common punctuation only until complex-script shaping is accepted.
  if((cp>0x052f&&!(cp>=0x2000&&cp<=0x206f)&&cp!==0x20ac)||!metadata.characterToGlyph(cp))throw Error(PDF_FALLBACK);
 }
 let y=23;const bottom=277,margin=16,width=178;
 const line=(text:string,size=10)=>{doc.setFontSize(size);for(const row of doc.splitTextToSize(text.replace(/\t/g,'    ').replace(/\r\n?/g,'\n'),width) as string[]){if(y>bottom){if(doc.getNumberOfPages()>=PDF_PAGE_MAX)throw Error('This transcript needs too many PDF pages. Export TXT to keep the complete text.');doc.addPage();y=22;}doc.text(row,margin,y);y+=size===16?9:6;}};
 doc.setTextColor(15,23,42);line('Transcript export',16);y+=3;
 line(`Title: ${result.title}`);line(`Language: ${result.detectedLanguage||'Not provided'}`);line(`Source: ${result.urlUsed||'Not provided'}`);y+=5;line('Transcript',12);y+=2;line(result.transcription);
 const pages=doc.getNumberOfPages();for(let page=1;page<=pages;page++){doc.setPage(page);doc.setFontSize(8);doc.setTextColor(100);doc.text(`Page ${page} of ${pages}`,margin,289);}
 return doc;
}
export function downloadText(text:string,filename:string,env:{document:Document;url:Pick<typeof URL,'createObjectURL'|'revokeObjectURL'>;later:(callback:()=>void)=>unknown}){
 const blob=new Blob([text],{type:'text/plain;charset=utf-8'});const url=env.url.createObjectURL(blob);let link:HTMLAnchorElement|undefined;
 try{link=env.document.createElement('a');link.href=url;link.download=filename;env.document.body.appendChild(link);link.click();}
 finally{try{link?.remove();}finally{try{env.later(()=>env.url.revokeObjectURL(url));}catch{env.url.revokeObjectURL(url);}}}
}

export function exportFailure(error:unknown){
 const message=error instanceof Error?error.message:'';
 return [PDF_FALLBACK,'PDF font could not be loaded within its limits. Try again or export TXT.',
 'This transcript is too large for PDF preparation. Export TXT to keep the complete text.',
 'This transcript needs too many PDF pages. Export TXT to keep the complete text.'].includes(message)
 ?message:'PDF export could not be prepared. Export TXT or try again.';
}
