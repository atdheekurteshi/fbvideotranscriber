export const TOOL_FIELDS={summary:'summary',social:'content',translate:'translation',chat:'answer',insights:'insights',chapters:'chapters'} as const;
export type TextTool=keyof typeof TOOL_FIELDS;
export function boundedText(value:unknown,max:number):string{if(typeof value!=='string'||!value.trim()||value.length>max)throw Error('Use nonempty text within the supported limit.');return value.trim();}
export function validateToolValue(tool:TextTool,value:any):any{
 if(tool!=='insights')return boundedText(value,tool==='chat'?4000:100000);
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Unreadable insights.');
 const out:any={sentiment:boundedText(value.sentiment,300),targetAudience:boundedText(value.targetAudience,2000)};
 for(const key of ['keyTopics','keyQuotes','actionableTakeaways']){if(!Array.isArray(value[key])||!value[key].length||value[key].length>20)throw Error('Unreadable insights.');out[key]=value[key].map((s:unknown)=>boundedText(s,2000));}
 return out;
}
export async function readToolResponse(response:Response,tool:TextTool):Promise<any>{
 if(!response.ok)throw Error(response.status===400?'Check the text and options before retrying.':'This tool is currently unavailable. Your previous result and question are kept. Try again later.');
 try{const data=await response.json();if(data?.success!==true)throw Error();return validateToolValue(tool,data[TOOL_FIELDS[tool]]);}catch{throw Error('The tool returned an unreadable result. Your previous result is kept. Please try again.');}
}
