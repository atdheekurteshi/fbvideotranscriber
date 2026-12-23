import type { TranscriptionHistoryItem } from '../types';
export const HISTORY_KEY = 'universal_transcription_history_v2';
const LEGACY_KEY = 'fb_transcription_history_v2';
type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;
export function validateHistory(value: unknown): TranscriptionHistoryItem[] {
  if (!Array.isArray(value) || value.length > 500) throw new Error('Invalid history');
  const ids = new Set<string>();
  for (const item of value) {
    if (!item || ['id', 'url', 'title', 'transcription', 'timestamp'].some(k => typeof item[k] !== 'string') ||
      !item.id || !item.transcription.trim() || item.transcription.length > 1_000_000 || ids.has(item.id) ||
      (item.detectedLanguage !== undefined && typeof item.detectedLanguage !== 'string')) throw new Error('Invalid history');
    ids.add(item.id);
  }
  return value;
}
export type HistoryScope={kind:'local-demo'}|{kind:'verified';subject:string;isCurrent:()=>boolean};
export function createHistoryStore(storage: Storage, scope:HistoryScope={kind:'local-demo'}) {
  if(!scope||!['local-demo','verified'].includes(scope.kind))throw Error('History scope unavailable.');
  const subject=scope.kind==='verified'?scope.subject:null;
  if(scope.kind==='verified'&&(typeof subject!=='string'||!subject||subject.length>128||/[\s/\u0000-\u001f]/.test(subject)||typeof scope.isCurrent!=='function'))throw Error('Verified history scope unavailable.');
  const current=scope.kind==='verified'?scope.isCurrent:()=>true;
  const key=subject===null?HISTORY_KEY:'universal_transcription_history_v3:user:'+encodeURIComponent(subject);
  let revoked=false;
  function revoke(){revoked=true;ready=false;baseline=null;legacy=null;}
  function assertScope(){let allowed=false;try{allowed=current()===true;}catch{}if(revoked||!allowed){revoke();throw Error('History session changed. Reopen history for the current session.');}}

  let baseline: string | null = null;
  let legacy: string | null = null;
  let ready = false;
  return {
    revoke,
    load() {
      ready = false;assertScope();
      baseline = storage.getItem(key);
      legacy = subject===null&&baseline === null ? storage.getItem(LEGACY_KEY) : null;
      assertScope();
      let value:unknown=JSON.parse(baseline ?? legacy ?? '[]');
      if(subject!==null&&baseline!==null){const record=value as {version?:unknown;ownerUid?:unknown;items?:unknown};if(!record||Array.isArray(record)||record.version!==1||record.ownerUid!==subject)throw Error('Saved history owner could not be verified.');value=record.items;}
      const items = validateHistory(value);
      assertScope();ready = true;
      return items;
    },
    save(items: TranscriptionHistoryItem[]) {
      assertScope();if (!ready) throw new Error('Reload history before saving.');
      validateHistory(items);
      try {
        if (storage.getItem(key) !== baseline || (subject===null&&baseline === null && storage.getItem(LEGACY_KEY) !== legacy)) {
          throw new Error('History changed in another tab. Reload before saving.');
        }
        assertScope();
        const next = JSON.stringify(subject===null?items:{version:1,ownerUid:subject,items});
        storage.setItem(key, next);assertScope();
        if(storage.getItem(key)!==next)throw Error('History save could not be confirmed. Reload before saving.');
        assertScope();baseline = next;
      } catch (error) {
        ready = false;
        throw error;
      }
      return items;
    }
  };
}
export function editHistory(items: TranscriptionHistoryItem[], id: string, text: string) {
  if (!text.trim() || text.length > 1_000_000) throw new Error('Enter transcript text (up to 1,000,000 characters).');
  if (!items.some(item => item.id === id)) throw new Error('Reload and reopen a saved transcript before editing.');
  return items.map(item => item.id === id ? {...item, transcription: text} : item);
}
export function transcriptText(result: {title: string; transcription: string}) {
  return `Title: ${result.title}\n\n${result.transcription}`;
}

/** A failed acknowledgement may already have committed. Never duplicate or replace it. */
export function recoverHistoryItem(items:TranscriptionHistoryItem[],pending:TranscriptionHistoryItem){
 validateHistory(items);validateHistory([pending]);
 const existing=items.find(item=>item.id===pending.id);
 if(existing){
  if(JSON.stringify(existing)!==JSON.stringify(pending))throw Error('The saved transcript changed. Keep or export the open result; recovery will not overwrite the saved version.');
  return items;
 }
 const updated=[pending,...items];validateHistory(updated);return updated;
}

/** Preserve draft provenance across a history reload; never rebase silently. */
export function editHistoryDraft(items:TranscriptionHistoryItem[],base:TranscriptionHistoryItem|null,text:string){
 if(!base)throw Error('Cancel and reopen the saved transcript before editing.');
 const latest=items.find(item=>item.id===base.id);
 if(!latest || JSON.stringify(latest)!==JSON.stringify(base))throw Error('The saved transcript changed. Your draft is retained. Copy it if needed, then cancel and reopen the saved version before editing.');
 return editHistory(items,base.id,text);
}
/** Confirm only the exact intended edit after uncertain acknowledgement. No writes. */
export function confirmedHistoryEdit(items:TranscriptionHistoryItem[],intended:TranscriptionHistoryItem|null,currentDraft:string|null){
 if(!intended||currentDraft!==intended.transcription)return null;
 validateHistory(items);validateHistory([intended]);
 const saved=items.find(item=>item.id===intended.id);
 return saved&&JSON.stringify(saved)===JSON.stringify(intended)?saved:null;
}
export function reconcileOpenTranscript<T extends {id:string;title:string;transcription:string;urlUsed?:string;detectedLanguage?:string}>(open:T|null,items:TranscriptionHistoryItem[]):T|null{
  if (!open) return null;
  const saved = items.find(item => item.id === open.id);
  if (!saved) return open;
  // An open upload uses a generic source label before it is reopened from history.
  const urlUsed = open.urlUsed === 'Manual upload' && saved.url.startsWith('Uploaded File: ')
    ? open.urlUsed
    : saved.url;
  if (
    saved.title === open.title &&
    saved.transcription === open.transcription &&
    urlUsed === open.urlUsed &&
    saved.detectedLanguage === open.detectedLanguage
  ) return open;
  return {...open, title:saved.title, transcription:saved.transcription, urlUsed, detectedLanguage:saved.detectedLanguage};
}
