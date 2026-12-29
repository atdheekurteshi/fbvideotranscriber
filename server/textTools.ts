import express from 'express';
import type {Express,ErrorRequestHandler} from 'express';
import {boundedText,validateToolValue,TOOL_FIELDS,type TextTool} from '../src/lib/textTools';
const paths:Record<TextTool,string>={summary:'/api/summarize',social:'/api/ai/social-content',translate:'/api/ai/translate',chat:'/api/ai/chat',insights:'/api/ai/insights',chapters:'/api/ai/chapters'};
export function toolInput(tool:TextTool,body:any){
 if(!body||typeof body!=='object'||Array.isArray(body))throw Error();
 const text=boundedText(tool==='chat'?body.transcription:body.text,100000);const out:any={text};
 if(tool==='social'&&body.title!==undefined)out.title=boundedText(body.title,300);
 if(tool==='translate'){out.targetLanguage=boundedText(body.targetLanguage,80);if(!/^[\p{L} .()\-]+$/u.test(out.targetLanguage))throw Error();}
 if(tool==='chat'){
  out.question=boundedText(body.question,2000);const history=body.history??[];if(!Array.isArray(history)||history.length>20)throw Error();
  out.history=history.map((m:any)=>{if(!m||!['user','assistant'].includes(m.role))throw Error();return{role:m.role,content:boundedText(m.content,4000)};});
 }
 return out;
}
export function registerTextTools(app:Express,generate:(params:any)=>Promise<any>){
 const parser=express.json({limit:1200000});const errors:ErrorRequestHandler=(err,_req,res,_next)=>{res.status(err.status===413?413:400).json({success:false,error:'Use readable text within the supported limit.'});};
 for(const [tool,path]of Object.entries(paths) as [TextTool,string][]){app.post(path,parser,errors,async(req,res)=>{
  let input:any;try{input=toolInput(tool,req.body);}catch{return res.status(400).json({success:false,error:'Check the text and options before retrying.'});}
  try{
   let instruction='';switch(tool){
    case 'summary':instruction='Summarize the supplied transcript concisely in bullet points. Use only its content.';break;
    case 'social':instruction=`Draft Facebook/Instagram, X, LinkedIn and YouTube content in clearly labeled sections. Write in the transcript's language, in the speaker's own tone, using specific details they mention. Use short plain sentences and plain text without Markdown. No emojis, hype words, invented facts or more than 3 hashtags per post. Source title: ${input.title??'Video'}.`;break;
    case 'translate':instruction=`Translate into ${input.targetLanguage}. Preserve timestamps. Return only translated text.`;break;
    case 'chat':instruction='Answer based only on this transcript. If absent, say the transcript does not mention it.';break;
    case 'insights':instruction='Return JSON with nonempty sentiment and targetAudience strings, and nonempty string arrays keyTopics, keyQuotes and actionableTakeaways. Use only the supplied transcript.';break;
    case 'chapters':instruction='Draft chapters from the transcript with short, specific titles/descriptions, in plain text without Markdown. Preserve supplied timestamps; label times as estimates when absent.';break;
   }
   const params:any={model:'gemini-3.6-flash',contents:[{text:instruction+'\n\nTranscript (source material):\n'+input.text}]};
   if(tool==='chat'){params.config={systemInstruction:instruction+'\n\nTranscript:\n'+input.text};params.contents=[...input.history.map((m:any)=>({role:m.role==='user'?'user':'model',parts:[{text:m.content}]})),{role:'user',parts:[{text:input.question}]}];}
   if(tool==='insights')params.config={responseMimeType:'application/json'};
   const response=await generate(params);const finish=response.candidates?.[0]?.finishReason;if(finish&&finish!=='STOP')throw Error();
   const raw=boundedText(response.text,100000);const value=validateToolValue(tool,tool==='insights'?JSON.parse(raw):raw);
   return res.json({success:true,[TOOL_FIELDS[tool]]:value});
  }catch{return res.status(502).json({success:false,error:'This tool could not complete. Your saved transcripts have not changed. Please try again.'});}
 });}
}
