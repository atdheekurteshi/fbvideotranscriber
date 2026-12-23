import React,{useEffect,useRef,useState} from 'react';
import {releaseAudio} from '../lib/audioLifecycle';
export default function NarrationPlayer({url}:{url:string;key?:string}){
 const ref=useRef<HTMLAudioElement>(null);const [error,setError]=useState(false);
 useEffect(()=>{const player=ref.current;if(player&&player.getAttribute('src')!==url){player.setAttribute('src',url);player.load();}return()=>{if(player)releaseAudio(player);};},[]);
 return <div><audio ref={ref} controls preload="metadata" aria-label="Generated narration" src={url} className="w-full max-w-md mx-auto" onError={()=>setError(true)} onLoadedData={()=>setError(false)} />
 {error&&<p role="alert">This browser could not play this audio. Try its Play control again or generate a replacement.</p>}
 <p className="text-xs">Audio is temporary. Reopening a transcript does not restore narration. Browser download support varies.</p></div>;
}
