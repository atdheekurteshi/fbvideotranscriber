import {MEDIA_READ_TIMEOUT} from './mediaIntake';

export function createTranscriptionAttempts(){let owner:object|null=null,controller:AbortController|null=null;return{
 current:()=>owner,
 begin(){if(owner)throw Error('A transcription is already pending.');const token={};const abort=new AbortController();owner=token;controller=abort;return{signal:abort.signal,current:()=>owner===token&&!abort.signal.aborted,check(){if(owner!==token||abort.signal.aborted)throw Error('Transcription attempt is no longer current.');},finish(){if(owner!==token)return false;owner=null;controller=null;return true;}};},
 cancel(expected:object|null=owner){if(owner===null||owner!==expected)return false;const abort=controller;owner=null;controller=null;abort?.abort();return true;}
};}
export type TranscriptionAttempt=ReturnType<ReturnType<typeof createTranscriptionAttempts>['begin']>;
const RESPONSE_DEADLINE_MS = 180_000;
export class TranscriptionResponseTimeout extends Error {
 constructor() {
  super('Transcription took too long to respond. Your input and previous transcript are kept. Server processing may continue. Retry when ready.');
  this.name = 'TranscriptionResponseTimeout';
 }
}

export async function readTranscriptionAttempt<T,P=undefined>(
 operation: TranscriptionAttempt,
 deps: {
  prepare?: () => Promise<P>;
  prepareTimeoutMs?: number;
  requestTimeoutMs?: number;
  request: (signal: AbortSignal, payload: P | undefined) => Promise<Response>;
  read: (response: Response) => Promise<T>;
 },
) {
 operation.check();
 const payload = deps.prepare
  ? await waitForStage(operation.signal, deps.prepare, deps.prepareTimeoutMs ?? 30_000, () => Error(MEDIA_READ_TIMEOUT))
  : undefined;
 operation.check();

 const result = await waitForStage(operation.signal, async signal => {
  const response = await deps.request(signal, payload);
  if (signal.aborted) {
   // A transport may return headers after the UI has released this attempt.
   void response.body?.cancel().catch(() => {});
   throw Error('Transcription attempt is no longer current.');
  }
  operation.check();
  return deps.read(response);
 }, deps.requestTimeoutMs ?? RESPONSE_DEADLINE_MS, () => new TranscriptionResponseTimeout());
 operation.check();
 return result;
}

async function waitForStage<T>(
 owner: AbortSignal,
 run: (signal: AbortSignal) => Promise<T>,
 timeoutMs: number,
 timeoutError: () => Error,
): Promise<T> {
 const controller = new AbortController();
 let timer: ReturnType<typeof setTimeout> | undefined;
 let onAbort = () => {};
 const interrupted = new Promise<never>((_, reject) => {
  const interrupt = (error: Error) => {
   reject(error);
   controller.abort();
  };
  onAbort = () => interrupt(Error('Transcription attempt is no longer current.'));
  if (owner.aborted) onAbort();
  else {
   owner.addEventListener('abort', onAbort, {once:true});
   timer = setTimeout(() => interrupt(timeoutError()), timeoutMs);
  }
 });
 try {
  return await Promise.race([interrupted, Promise.resolve().then(() => {
   if (controller.signal.aborted) throw Error('Transcription attempt is no longer current.');
   return run(controller.signal);
  })]);
 } finally {
  clearTimeout(timer);
  owner.removeEventListener('abort', onAbort);
 }
}
