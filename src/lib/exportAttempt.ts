export function createExportAttempt(){let owner:{controller:AbortController}|null=null;return{
 begin(){if(owner)return null;const token={controller:new AbortController()};owner=token;return{
  signal:token.controller.signal,current:()=>owner===token&&!token.controller.signal.aborted,
  finish(){if(owner!==token)return false;owner=null;return true;}
 };},
 signal:()=>owner?.controller.signal??null,
 cancel(expected?:AbortSignal){if(expected&&owner?.controller.signal!==expected)return false;const previous=owner;owner=null;previous?.controller.abort();return !!previous;}
};}
