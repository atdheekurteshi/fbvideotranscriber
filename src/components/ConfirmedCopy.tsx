import React,{useEffect,useRef,useState} from 'react';
import {createClipboardTask,type ClipboardState} from '../lib/clipboardTask';
const idle:ClipboardState={kind:'idle',message:''};
export function ConfirmedCopy({text,scope,label,task,className}:{text:string;scope:unknown;label:string;task:ReturnType<typeof createClipboardTask>;className?:string}){
 const alive=useRef(true),source=useRef({text,scope});source.current={text,scope};
 const [outcome,setOutcome]=useState<{text:string;scope:unknown;state:ClipboardState}|null>(null);
 const state=outcome?.text===text&&outcome.scope===scope?outcome.state:idle;
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 const copy=()=>{const mine={text,scope};void task.copy(text,typeof navigator!=='undefined'&&navigator.clipboard?.writeText?value=>navigator.clipboard.writeText(value):undefined,
  ()=>alive.current&&source.current.text===mine.text&&source.current.scope===mine.scope,
  value=>setOutcome({...mine,state:value}));};
 return <div className="flex flex-col gap-1"><button type="button" aria-label={label} disabled={state.kind==='pending'} onClick={copy} className={className??'px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold'}>{state.kind==='pending'?'Copying…':state.kind==='success'?'Copied!':label}</button>
 {state.message&&<span className="text-xs" role={state.kind==='error'?'alert':'status'}>{state.message}</span>}</div>;
}
