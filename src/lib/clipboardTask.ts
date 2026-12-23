export type ClipboardState={kind:'idle'|'pending'|'success'|'error';message:string};
export const CLIPBOARD_ERROR='Copy was not confirmed. Try again or select this text to copy it.';
export function createClipboardTask(acknowledgmentMs=10_000){let busy=false,generation=0;return{
 invalidate(){generation++;}, // Physical writes cannot be cancelled: keep the lock until settlement.
 async copy(text:string,write:((text:string)=>Promise<void>)|undefined,current:()=>boolean,publish:(state:ClipboardState)=>void){
  if(!current())return;
  if(busy){publish({kind:'error',message:'An earlier clipboard request is still finishing. Wait, then try again or select the text.'});return;}
  if(typeof text!=='string'||!text.trim()||!write){publish({kind:'error',message:CLIPBOARD_ERROR});return;}
  const mine=generation;busy=true;const valid=()=>mine===generation&&current();
  publish({kind:'pending',message:'Copying…'});
  // A timed-out request may still write to the clipboard. Hold the shared lock until it settles.
  const writing=(async()=>{
   try{await write(text);}
   finally{busy=false;}
  })();
  let timer:ReturnType<typeof setTimeout>|undefined;
  const deadline=new Promise<never>((_,reject)=>{
   timer=setTimeout(()=>reject(Error('Clipboard acknowledgment timed out')),acknowledgmentMs);
  });
  try{await Promise.race([writing,deadline]);if(valid())publish({kind:'success',message:'Copied to clipboard.'});}
  catch{if(valid())publish({kind:'error',message:CLIPBOARD_ERROR});}
  finally{clearTimeout(timer);}
 }
};}
