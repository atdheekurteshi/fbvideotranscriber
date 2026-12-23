import {createHash} from 'node:crypto';
export type UsageLimits={user:number;global:number};
export type UsageReservation=(uid:string,limits:UsageLimits)=>Promise<boolean>;
type Counter={day:string;attempts:number};
/** The backing adapter MUST commit all reads/writes atomically and durably across instances. */
export interface AtomicUsageStore{transaction<T>(work:(tx:{readMany:(keys:string[])=>Promise<(Counter|undefined)[]>;write:(key:string,value:Counter)=>void})=>Promise<T>):Promise<T>}
export function usageLimits(env:Record<string,string|undefined>):UsageLimits|null{
 const count=(s:string|undefined,max:number)=>s&&/^[1-9]\d*$/.test(s)&&Number.isSafeInteger(Number(s))&&Number(s)<=max?Number(s):0;
 const user=count(env.TRANSCRIBER_AI_USER_DAILY_LIMIT,20),global=count(env.TRANSCRIBER_AI_GLOBAL_DAILY_LIMIT,1000);
 return user&&global?{user,global}:null;
}
export function reserveProviderUsage(store:AtomicUsageStore,now:()=>Date=()=>new Date()):UsageReservation{
 return async(uid,limits)=>{
  if(!uid||!Number.isSafeInteger(limits.user)||limits.user<1||limits.user>20||!Number.isSafeInteger(limits.global)||limits.global<1||limits.global>1000)throw Error('Invalid usage reservation');
  const day=now().toISOString().slice(0,10),hash=createHash('sha256').update(uid).digest('hex');
  const keys=[`transcriber_ai/${day}/user/${hash}`,`transcriber_ai/${day}/global`];
  return store.transaction(async tx=>{
   const records=await tx.readMany(keys);if(records.length!==2)throw Error('Incomplete usage records');
   const counts=records.map(v=>{if(v===undefined)return 0;if(v.day!==day||!Number.isSafeInteger(v.attempts)||v.attempts<0)throw Error('Unreadable usage records');return v.attempts;});
   if(counts[0]>=limits.user||counts[1]>=limits.global)return false;
   tx.write(keys[0],{day,attempts:counts[0]+1});tx.write(keys[1],{day,attempts:counts[1]+1});return true;
  });
 };
}
