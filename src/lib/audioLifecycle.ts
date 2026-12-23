// Cancellation stops client ownership; it cannot recall provider work already accepted.
export function createAudioAttempt(){
 let generation=0,controller:AbortController|undefined;
 return {cancel(){generation++;controller?.abort();},begin(){controller?.abort();controller=new AbortController();const own=++generation,signal=controller.signal;return{signal,current:()=>generation===own&&!signal.aborted};}};
}
export function releaseAudio(player:{pause:()=>void;removeAttribute:(name:string)=>void;load:()=>void}){
 // Unload this detached source without autoplaying its replacement.
 try{player.pause();}catch{}
 try{player.removeAttribute('src');player.load();}catch{}
}
