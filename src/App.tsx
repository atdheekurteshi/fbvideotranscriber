import {donationReturn} from './lib/donationReturn';
import {ConfirmedCopy} from './components/ConfirmedCopy';
import {createClipboardTask} from './lib/clipboardTask';
import {createExportAttempt} from './lib/exportAttempt';
import {exportFailure} from './lib/transcriptExport';
import {createTranscriptionAttempts,readTranscriptionAttempt,TranscriptionResponseTimeout} from './lib/transcriptionAttempt';
import {readToolResponse} from './lib/textTools';
import {MAX_MEDIA_BYTES,mediaMetadata,prepareMediaFile,mediaIntakeError} from './lib/mediaIntake';
import {readTranscriptionResponse} from './lib/transcriptionResponse';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from "react";
import { TranscriptionHistoryItem } from "./types";
import {transcriptPdf,pdfFont,exportFilename,downloadText} from "./lib/transcriptExport";
import { createHistoryStore, editHistoryDraft, confirmedHistoryEdit, recoverHistoryItem, reconcileOpenTranscript, transcriptText } from "./lib/transcriptHistory";
import AiStudioHub from "./components/AiStudioHub";
import AdSlot from "./components/AdSlot";

// Build-time switch. The Dockerfile builds with VITE_ENABLE_URL_IMPORT=false (upload-only launch).
const BUILD_ENV: Record<string, string | undefined> = (import.meta as any).env ?? {};
const URL_IMPORT_ENABLED = BUILD_ENV.VITE_ENABLE_URL_IMPORT !== "false";

const NO_SPEECH = "No voice activity detected in this recording.";
const fileSize = (bytes: number) => bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
/** Drops list markers but keeps a leading **bold** phrase intact. */
const summaryLines = (summary: string) => summary.split("\n").map(line => line.replace(/^\s*(?:[-•]|\*(?!\*))\s*/, "").trim()).filter(Boolean);

export default function App() {
  const intakeView=useRef<object|null>(null);
  const [urlInput, commitUrlInput] = useState("");
  const setUrlInput=(value:string)=>{intakeView.current=null;commitUrlInput(value);};
  const [activeTab, commitActiveTab] = useState<"url" | "upload">(URL_IMPORT_ENABLED ? "url" : "upload");
  const setActiveTab=(value:typeof activeTab)=>{intakeView.current=null;commitActiveTab(value);};
  const urlImportEnabled = URL_IMPORT_ENABLED;
  const [mobileActiveTab, setMobileActiveTab] = useState<"workspace" | "history">("workspace");

  const [donationMessage,setDonationMessage]=useState<string|null>(null);
  useEffect(()=>{const result=donationReturn(window.location.href);if(result){setDonationMessage(result.message);window.history.replaceState(window.history.state,document.title,result.relativeUrl);}},[]);

  const [historySearch, setHistorySearch] = useState<string>("");
  
  // File upload state
  const [uploadedFile, commitUploadedFile] = useState<File | null>(null);
  const setUploadedFile=(value:File|null)=>{intakeView.current=null;commitUploadedFile(value);};
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Core app state
  const [isLoading, setIsLoading] = useState(false);
  const [transcriptionNotice,setTranscriptionNotice]=useState<string|null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [currentResult, commitCurrentResult] = useState<{
    id: string;
    title: string;
    transcription: string;
    urlUsed?: string;
    detectedLanguage?: string;
  } | null>(null);

  const clipboardTask=useRef(createClipboardTask());
  const exportGuard=useRef(createExportAttempt());
  const [exportError,setExportError]=useState<string|null>(null);
  const [exportPending,setExportPending]=useState(false);
  const exportAlive=useRef(true);
  const renderedPdf=exportGuard.current.signal();
  const cancelPdf=()=>{if(!exportAlive.current||!renderedPdf||!exportGuard.current.cancel(renderedPdf))return;setExportPending(false);};
  const setCurrentResult=(value:typeof currentResult)=>{summarySource.current=value;summaryAbort.current?.abort();summaryBusy.current=false;setIsSummarizing(false);clipboardTask.current.invalidate();setCurrentSummary(null);setSummaryError(null);exportGuard.current.cancel();setExportPending(false);setExportError(null);commitCurrentResult(value);};
  useEffect(()=>{exportAlive.current=true;return()=>{exportAlive.current=false;summarySource.current=null;summaryAbort.current?.abort();clipboardTask.current.invalidate();exportGuard.current.cancel();};},[]);

  // History cache
  const [history, commitHistory] = useState<TranscriptionHistoryItem[]>([]);
  const latestHistory=useRef(history);
  const setHistory=(value:TranscriptionHistoryItem[])=>{latestHistory.current=value;commitHistory(value);};
  const historyStore = useRef<ReturnType<typeof createHistoryStore> | null>(null);
  const [historyError, commitHistoryError] = useState<string | null>(null);
  const liveHistoryError=useRef(historyError);
  const setHistoryError=(value:string|null)=>{liveHistoryError.current=value;commitHistoryError(value);};
  const [editDraft, commitEditDraft] = useState<string | null>(null);
  const editVisit=useRef<symbol|null>(null),renderedEditVisit=editVisit.current;
  const liveEditDraft=useRef(editDraft);
  const setEditDraft=(value:string|null)=>{if(value===null)editVisit.current=null;liveEditDraft.current=value;commitEditDraft(value);};
  const [editError, setEditError] = useState<string | null>(null);
  const editBase=useRef<TranscriptionHistoryItem|null>(null);
  const uncertainEdit=useRef<TranscriptionHistoryItem|null>(null);
  const [pendingHistoryItem,commitPendingHistoryItem]=useState<TranscriptionHistoryItem|null>(null);
  const pendingHistoryRef=useRef<TranscriptionHistoryItem|null>(null);
  const setPendingHistoryItem=(item:TranscriptionHistoryItem|null)=>{pendingHistoryRef.current=item;commitPendingHistoryItem(item);};
  const hasSavedTranscript=history.some(item=>item.id===currentResult?.id);
  const openCopyOnly=!!currentResult&&!historyError&&!pendingHistoryItem&&!hasSavedTranscript;
  const hasDetachedOpenCopy = () => {
    const open = summarySource.current;
    return !!open && !latestHistory.current.some(item => item.id === open.id);
  };
  const reloadHistory = () => {
    if(!exportAlive.current||transcriptionBusy.current)return;
    try {
      historyStore.current ??= createHistoryStore(window.localStorage,{kind:'local-demo'});
      const loaded=historyStore.current.load();
      setHistory(loaded);
      const pending=pendingHistoryRef.current;
      const source=summarySource.current,draft=liveEditDraft.current;
      const refreshed = pending ? source : reconcileOpenTranscript(source, loaded);
      // An unchanged refresh keeps the open tools. Recovering an uncertain edit
      // still closes outputs prepared against its pre-recovery snapshot.
      if (refreshed !== source || uncertainEdit.current) setCurrentResult(refreshed);
      if(pending && loaded.some(item=>item.id===pending.id&&JSON.stringify(item)===JSON.stringify(pending))){
        setPendingHistoryItem(null);setTranscriptionNotice('Reload confirmed this transcript is already saved. No transcription was requested again.');
      }
      const confirmed=draft!==null&&source?.id===uncertainEdit.current?.id?confirmedHistoryEdit(loaded,uncertainEdit.current,draft):null;
      if(confirmed){
        uncertainEdit.current=null;editBase.current=null;setEditDraft(null);setEditError(null);
        setTranscriptionNotice('Reload confirmed the saved transcript matches your edit. No rewrite was requested.');
      }else if(draft!==null){
        setEditError(loaded.some(item=>item.id===source?.id)
          ?'History reloaded. Your draft is retained; save checks whether its original transcript changed.'
          :null);
      }
      setHistoryError(null);
    } catch {
      setHistoryError("Saved history could not be read. Your stored data is unchanged. Reload history to try again.");
    }
  };

  // Filter history log items reactively
  const filteredHistory = history.filter(item => {
    if (!historySearch.trim()) return true;
    const query = historySearch.trim().toLowerCase();
    return (
      (item.title && item.title.toLowerCase().includes(query)) ||
      (item.transcription && item.transcription.toLowerCase().includes(query)) ||
      (item.url && item.url.toLowerCase().includes(query))
    );
  });

  // AI Summary state
  const [currentSummary, setCurrentSummary] = useState<string | null>(null);
  const [isSummarizing, setIsSummarizing] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);

  const summarySource=useRef(currentResult);summarySource.current=currentResult;
  const summaryBusy=useRef(false);
  const summaryAbort=useRef<AbortController|null>(null);
  const renderedSummary=summaryAbort.current;
  const cancelSummary=()=>{
    if(!exportAlive.current||!renderedSummary||summaryAbort.current!==renderedSummary||!summaryBusy.current||currentResult!==summarySource.current)return;
    summaryAbort.current=null;renderedSummary.abort();summaryBusy.current=false;setIsSummarizing(false);
    setSummaryError('Stopped waiting for this summary. Your transcript and previous summary are kept.');
  };
  useEffect(()=>{summaryBusy.current=false;setIsSummarizing(false);},[currentResult]);
  const handleSummarize = async () => {
    if (!exportAlive.current || !currentResult || currentResult!==summarySource.current || !currentResult.transcription || currentResult.transcription === NO_SPEECH) return;
    if(summaryBusy.current)return;summaryBusy.current=true;
    const source=currentResult;
    const controller=new AbortController();summaryAbort.current=controller;
    setIsSummarizing(true);
    setSummaryError(null);
    const current=()=>!controller.signal.aborted&&summaryAbort.current===controller&&exportAlive.current&&summarySource.current===source;
    let timedOut=false,timer:ReturnType<typeof setTimeout>|undefined,onAbort=()=>{};
    const cancelled=new Promise<never>((_,reject)=>{onAbort=()=>reject(new DOMException('Cancelled','AbortError'));controller.signal.addEventListener('abort',onAbort,{once:true});});
    const deadline=new Promise<never>((_,reject)=>{timer=setTimeout(()=>{timedOut=true;reject(Error('Summary deadline'));},45_000);});
    try {
      const work=async()=>{const response = await fetch("/api/summarize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: currentResult.transcription }),signal:controller.signal
      });
      if(!current())return;
      return readToolResponse(response,'summary');};
      const value=await Promise.race([work(),deadline,cancelled]);
      if(current())setCurrentSummary(value);
    } catch {
      if(current())setSummaryError(timedOut?'Summary took too long. Your transcript and previous summary are kept. Try again when ready. Server processing may continue.':'Summary was not completed. Your transcript and previous summary are kept. Try again.');
    } finally {
      clearTimeout(timer);controller.signal.removeEventListener('abort',onAbort);
      if(current()){summaryAbort.current=null;summaryBusy.current=false;setIsSummarizing(false);}
      if(timedOut)controller.abort();
    }
  };

  useEffect(reloadHistory, []);

  const saveHistory = (updated: TranscriptionHistoryItem[]) => {
    try {
      if (!historyStore.current) throw new Error('History not ready');
      historyStore.current.save(updated);
      setHistory(updated);
      setHistoryError(null);
      return true;
    } catch {
      setHistoryError("History was not confirmed saved. Keep or export the open transcript, then reload history before trying again.");
      return false;
    }
  };

  const ownsEditor=()=>exportAlive.current&&renderedEditVisit!==null&&renderedEditVisit===editVisit.current&&currentResult===summarySource.current&&liveEditDraft.current!==null;
  const editorInputOwner=useRef<object|null>(null),renderedEditorInput={};
  // Claim ownership on commit, not during render: React can render and discard, and a discarded
  // render would otherwise make the buttons on screen look stale and silently do nothing.
  useEffect(()=>{editorInputOwner.current=renderedEditorInput;},[renderedEditorInput]);
  const changeEditDraft=(value:string)=>{
    if(!ownsEditor()||editorInputOwner.current!==renderedEditorInput)return;
    setEditDraft(value);
  };
  const startEdit=()=>{
    if(!exportAlive.current||transcriptionBusy.current||liveHistoryError.current||liveEditDraft.current!==null||pendingHistoryRef.current||!currentResult||currentResult!==summarySource.current)return;
    const baseline=latestHistory.current.find(item=>item.id===currentResult.id);if(!baseline)return;
    uncertainEdit.current=null;editBase.current=baseline;editVisit.current=Symbol('transcript editor');setEditDraft(currentResult.transcription);setEditError(null);
  };
  const cancelEdit=()=>{
    if(!ownsEditor())return;
    uncertainEdit.current=null;editBase.current=null;setEditDraft(null);setEditError(null);
  };
  const saveEdit = () => {
    if (!ownsEditor()||!currentResult||editDraft===null||editDraft!==liveEditDraft.current||history!==latestHistory.current||!hasSavedTranscript||liveHistoryError.current||transcriptionBusy.current) return;
    try {
      const updated = editHistoryDraft(history, editBase.current, editDraft);
      uncertainEdit.current={...updated.find(item=>item.id===editBase.current!.id)!};
      if (!saveHistory(updated)) return;
      uncertainEdit.current=null;
      setCurrentResult({...currentResult, transcription: editDraft});
      setEditDraft(null);
      setEditError(null);
      setCurrentSummary(null);
      setSummaryError(null);
    } catch (error) {
      setEditError(error instanceof Error ? error.message : 'Could not save edits.');
    }
  };

  const clearView=useRef<object|null>(null),renderedClearView={};
  useEffect(()=>{clearView.current=renderedClearView;},[renderedClearView]);
  const ownsClear=()=>exportAlive.current&&clearView.current===renderedClearView&&history===latestHistory.current&&!transcriptionBusy.current&&liveEditDraft.current===null&&!pendingHistoryRef.current&&!liveHistoryError.current;
  const handleClearHistory = () => {
    if(!ownsClear())return;
    if (window.confirm("Delete every transcript saved in this browser and close the open one? Files you already downloaded are not affected.")) {
      if(!ownsClear())return;
      clearView.current=null;
      if(!saveHistory([]))return;
      setCurrentResult(null);editBase.current=null;setEditError(null);
      setUrlInput('');setUploadedFile(null);setDragActive(false);setErrorText(null);
      setHistorySearch('');
      setTranscriptionNotice('History cleared. Downloads, clipboard copies and previously sent data are unchanged.');
    }
  };

  const retryHistorySave=()=>{
    const pending=pendingHistoryRef.current;if(!exportAlive.current||!pending||pending!==pendingHistoryItem||history!==latestHistory.current||transcriptionBusy.current||liveHistoryError.current)return;
    try{
      if(!saveHistory(recoverHistoryItem(history,pending)))return;
      setPendingHistoryItem(null);setTranscriptionNotice('Transcript saved. No transcription was requested again.');
    }catch{setHistoryError('The open transcript could not be saved without replacing saved history. Keep or export it, then reload history. No saved transcript was removed.');}
  };
  const ownsUnsavedDiscard=()=>exportAlive.current&&!transcriptionBusy.current&&pendingHistoryItem!==null&&pendingHistoryRef.current===pendingHistoryItem&&currentResult!==null&&summarySource.current===currentResult;
  const discardUnsavedTranscript=()=>{
    if(!ownsUnsavedDiscard())return;
    if(!window.confirm('Discard this unsaved transcript? Your saved history and downloads stay as they are.'))return;
    if(!ownsUnsavedDiscard())return;
    setPendingHistoryItem(null);setCurrentResult(null);editBase.current=null;setEditDraft(null);setEditError(null);
    setTranscriptionNotice('Unsaved transcript discarded. Your saved history and downloads are unchanged.');
  };
  const closeOpenCopy = () => {
    if (!exportAlive.current || !openCopyOnly || currentResult !== summarySource.current ||
        history !== latestHistory.current || liveHistoryError.current || liveEditDraft.current !== null ||
        pendingHistoryRef.current || transcriptionBusy.current || !hasDetachedOpenCopy()) return;
    setCurrentResult(null);
    setEditError(null);
    setTranscriptionNotice('Open copy closed. Your saved history is unchanged.');
  };
  const canReplaceTranscript=()=>{
    if(pendingHistoryRef.current){setTranscriptionNotice('Save the open transcript or explicitly discard it before opening or starting another. You can also export or copy it.');return false;}
    if(liveHistoryError.current){setTranscriptionNotice('Reload history before starting another transcript. The open result remains available to export or copy.');return false;}
    if (liveEditDraft.current === null && hasDetachedOpenCopy()) {
      setTranscriptionNotice('Close the open copy before opening or starting another transcript. You can copy or export it first.');
      return false;
    }
    return true;
  };

  const transcriptionBusy=useRef(false);
  const transcriptionAttempts=useRef(createTranscriptionAttempts());
  useEffect(()=>()=>transcriptionAttempts.current.cancel(),[]);
  const renderedTranscription=transcriptionAttempts.current.current();
  const cancelTranscription=()=>{if(!exportAlive.current||!transcriptionAttempts.current.cancel(renderedTranscription))return;transcriptionBusy.current=false;setIsLoading(false);setTranscriptionNotice('Transcription cancelled. Your file or link is still here if you want to try again. Anything already sent cannot be recalled.');};
  // Retire submits immediately on input/tab changes, on replacement render and once started.
  const renderedIntake={};useEffect(()=>{intakeView.current=renderedIntake;},[renderedIntake]);
  const ownsIntake=()=>exportAlive.current&&intakeView.current===renderedIntake;
  const canEditIntake=()=>ownsIntake()&&!transcriptionBusy.current;
  // Handle URL Form transcription
  const handleUrlSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if(!ownsIntake()||transcriptionBusy.current)return;
    if(!canReplaceTranscript())return;
    if (liveEditDraft.current !== null) { setEditError("Save or cancel your edits before starting another transcript."); return; }
    if (!urlInput.trim()) return;

    intakeView.current=null;
    setEditDraft(null);
    setEditError(null);
    const operation=transcriptionAttempts.current.begin();
    transcriptionBusy.current=true;
    setTranscriptionNotice(null);
    setIsLoading(true);
    setErrorText(null);

    const inputUrl=urlInput.trim();
    try {
      const data = await readTranscriptionAttempt(operation,{request:signal=>fetch("/api/transcribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: inputUrl }),
        signal
      }),read:readTranscriptionResponse});
      operation.check();
      const outcome = {
        id: crypto.randomUUID(),
        title: data.title || "Untitled video",
        transcription: data.transcription,
        detectedLanguage:data.detectedLanguage,
        urlUsed: inputUrl
      };

      setCurrentResult(outcome);
      setCurrentSummary(null);
      setSummaryError(null);

      // Add to session list
      const newItem: TranscriptionHistoryItem = {
        id: outcome.id,
        url: inputUrl,
        title: outcome.title,
        transcription: outcome.transcription,
        detectedLanguage:outcome.detectedLanguage,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      };
      setPendingHistoryItem(newItem);
      if(saveHistory([newItem, ...history]))setPendingHistoryItem(null);

    } catch (err: any) {
      if(operation.current())setErrorText(err.message || "The link could not be transcribed. Please try again.");
    } finally {
      if(operation.finish()){transcriptionBusy.current=false;setIsLoading(false);}
    }
  };

  // Handle direct file transcription 
  const handleFileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if(!ownsIntake()||transcriptionBusy.current)return;
    if(!canReplaceTranscript())return;
    if (liveEditDraft.current !== null) { setEditError("Save or cancel your edits before starting another transcript."); return; }
    if (!uploadedFile) return;

    intakeView.current=null;
    setEditDraft(null);
    setEditError(null);
    const operation=transcriptionAttempts.current.begin();
    transcriptionBusy.current=true;
    setTranscriptionNotice(null);
    setIsLoading(true);
    setErrorText(null);

    const inputFile=uploadedFile;
    try {
      const data = await readTranscriptionAttempt(operation,{prepare:()=>prepareMediaFile(inputFile),request:(signal,payload)=>fetch("/api/transcribe-file", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),signal
      }),read:readTranscriptionResponse});
      operation.check();
      const outcome = {
        id: crypto.randomUUID(),
        title: data.title || inputFile.name,
        transcription: data.transcription,
        detectedLanguage:data.detectedLanguage,
        urlUsed: "Manual upload"
      };

      setCurrentResult(outcome);
      setCurrentSummary(null);
      setSummaryError(null);

      const newItem: TranscriptionHistoryItem = {
        id: outcome.id,
        url: "Uploaded File: " + inputFile.name,
        title: outcome.title,
        transcription: outcome.transcription,
        detectedLanguage:outcome.detectedLanguage,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      };
      setPendingHistoryItem(newItem);
      if(saveHistory([newItem, ...history])){setPendingHistoryItem(null);setUploadedFile(null);}

    } catch (err: any) {
      if(operation.current())setErrorText(err instanceof TranscriptionResponseTimeout ? err.message : mediaIntakeError(err));
    } finally {
      if(operation.finish()){transcriptionBusy.current=false;setIsLoading(false);}
    }
  };

  // Drag-and-Drop Handlers
  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if(!canEditIntake())return;
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  };

  const selectMedia=(file:File)=>{
    try{mediaMetadata(file.name,file.type,file.size);setUploadedFile(file);setErrorText(null);}
    catch(error){
      const retained = uploadedFile ? ' The previously selected file is still selected.' : '';
      setErrorText(mediaIntakeError(error) + retained);
    }
  };
  const handleDrop = (e:React.DragEvent)=>{
    e.preventDefault();e.stopPropagation();
    if(!canEditIntake())return;
    setDragActive(false);
    if(e.dataTransfer.files?.[0])selectMedia(e.dataTransfer.files[0]);
  };
  const handleFileSelect = (e:React.ChangeEvent<HTMLInputElement>)=>{
    if(canEditIntake()&&e.target.files?.[0])selectMedia(e.target.files[0]);
    e.target.value=""; // Allows explicit retry with the same original file.
  };

  const resetFile=()=>{
    if(!canEditIntake())return;
    setUploadedFile(null);
    setDragActive(false);
    setErrorText(null);
  };

  const ownsExportSource=()=>exportAlive.current&&!!currentResult&&currentResult===summarySource.current;
  const handleDownloadTxt=(result:{title:string;transcription:string})=>{
    if(!ownsExportSource())return;
    setExportError(null);
    try{downloadText(transcriptText(result),exportFilename(result.title,'txt'),{document,url:URL,later:callback=>setTimeout(callback,1000)});}
    catch{setExportError('TXT download could not be started. Your saved transcript is unchanged. Try again or copy the text.');}
  };
  const handleDownloadDraft = () => {
    if (!ownsEditor() || !currentResult || !editDraft || editDraft !== liveEditDraft.current) return;
    setExportError(null);
    try {
      downloadText(editDraft, exportFilename(currentResult.title, 'txt', 'draft'), {
        document, url: URL, later: callback => setTimeout(callback, 1000),
      });
    } catch {
      setExportError('Draft download could not be started. Your edits are still open. Try again or select the draft text to copy it.');
    }
  };
  const handleDownloadPdf=async(result:{title:string;transcription:string;urlUsed?:string;detectedLanguage?:string})=>{
    if(!ownsExportSource())return;
    const attempt=exportGuard.current.begin();if(!attempt)return;setExportPending(true);setExportError(null);
    const snapshot={...result};
    try{const font=await pdfFont(new URL('./assets/DejaVuSans.ttf',import.meta.url).href,fetch,{signal:attempt.signal});if(!attempt.current()||!exportAlive.current)return;
      const doc=transcriptPdf(snapshot,font);if(!attempt.current())return;
      await doc.save(exportFilename(snapshot.title,'pdf'),{returnPromise:true});
    }catch(error){if(attempt.current()&&exportAlive.current)setExportError(exportFailure(error));}
    finally{if(attempt.finish()&&exportAlive.current)setExportPending(false);}
  };

  const urlMode = activeTab === "url";
  const silent = currentResult?.transcription === NO_SPEECH;
  const maxMb = MAX_MEDIA_BYTES / (1024 * 1024);

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-line">
        <div className="mx-auto flex min-h-16 max-w-6xl items-center px-4 sm:px-6">
          <a href="/" onClick={e => { e.preventDefault(); setMobileActiveTab("workspace"); }} className="text-lg font-bold">
            Universal AI Transcriber
          </a>
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-6xl flex-grow grid-cols-1 items-start gap-x-14 px-4 pt-8 pb-16 sm:px-6 md:pt-12 lg:grid-cols-[minmax(0,1fr)_19rem]">
        <div className={`min-w-0 space-y-8 ${mobileActiveTab === "workspace" ? "block" : "hidden lg:block"}`}>
          {donationMessage && (
            <div role="status" className="notice flex items-center gap-3">
              <p className="flex-1">{donationMessage}</p>
              <button type="button" aria-label="Dismiss payment notice" className="link" onClick={() => setDonationMessage(null)}>Dismiss</button>
            </div>
          )}

          {!currentResult && (
            <div className="max-w-2xl">
              <h1 className="text-4xl leading-[1.1] font-bold tracking-tight text-balance sm:text-5xl">Turn a recording into text</h1>
              <p className="mt-4 text-lg text-pretty text-muted">
                {urlImportEnabled ? "Upload audio or video, or paste a link." : "Upload audio or video."} You get a transcript you can edit, translate, summarize and export.
              </p>
            </div>
          )}

          <section aria-label="New transcript">
            {urlImportEnabled && !isLoading && (
              <div className="mb-4 flex gap-6 border-b border-line">
                <button type="button" aria-pressed={urlMode} onClick={() => { setActiveTab("url"); setErrorText(null); }} className={`tab ${urlMode ? "tab-active" : ""}`}>Paste a link</button>
                <button type="button" aria-pressed={!urlMode} onClick={() => { setActiveTab("upload"); setErrorText(null); }} className={`tab ${urlMode ? "" : "tab-active"}`}>Upload a file</button>
              </div>
            )}

            {errorText && (
              <div id="transcription-error" role="alert" className="notice-error mb-4">
                <p className="font-bold">That did not work</p>
                <p className="mt-1">{errorText}</p>
              </div>
            )}
            {urlMode ? (
              <form onSubmit={handleUrlSubmit} className={isLoading ? "hidden" : ""}>
                <label htmlFor="media-url-input" className="mb-2 block font-semibold">Link to a public video or audio page</label>
                <div className="flex flex-col gap-3 sm:flex-row">
                  <input
                    type="url"
                    id="media-url-input"
                    name="url"
                    required
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    disabled={isLoading}
                    placeholder="https://"
                    className="field min-w-0 flex-1"
                  />
                  <button type="submit" disabled={isLoading || !urlInput.trim()} className="btn btn-primary px-6">Transcribe</button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleFileSubmit} onDragEnter={handleDrag} className={isLoading ? "hidden" : ""}>
                <div
                  onDragEnter={handleDrag}
                  onDragOver={handleDrag}
                  onDragLeave={handleDrag}
                  onDrop={handleDrop}
                  className={`rounded-lg border-2 border-dashed px-5 ${currentResult ? "py-5" : "py-8 sm:px-8 sm:py-12"} ${dragActive ? "border-ink bg-mark" : "border-muted bg-wash"}`}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".mp3,.mp4,.m4a,.wav,.webm"
                    onChange={handleFileSelect}
                    className="hidden"
                    disabled={isLoading}
                  />
                  <div role="status" className="break-words">
                    {uploadedFile && (
                      <p className="mb-4 text-lg">
                        <span className="sr-only">Selected file: </span>
                        <span className="font-bold">{uploadedFile.name}</span>{" "}
                        <span className="whitespace-nowrap text-muted">{fileSize(uploadedFile.size)}</span>
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    {uploadedFile && <button type="submit" disabled={isLoading} className="btn btn-primary px-6">Transcribe</button>}
                    <button
                      type="button"
                      aria-describedby="media-file-help"
                      disabled={isLoading}
                      onClick={() => {
                        if (canEditIntake()) fileInputRef.current?.click();
                      }}
                      className={uploadedFile || currentResult ? "btn" : "btn btn-primary px-6"}
                    >
                      {uploadedFile ? "Choose another file" : currentResult ? "Transcribe another file" : "Choose a file"}
                    </button>
                    {uploadedFile && <button type="button" onClick={resetFile} disabled={isLoading} className="link px-1">Remove file</button>}
                    {!uploadedFile && <span className="hidden text-muted sm:inline">or drop it here</span>}
                  </div>
                  <p id="media-file-help" className="mt-4 text-muted">MP3, MP4, M4A, WAV or WebM, up to {maxMb} MB</p>
                </div>
              </form>
            )}

            {isLoading && (
              <div role="region" aria-label="Pending transcription" className="rounded-lg border border-line px-5 py-8 sm:px-8">
                <p role="status" className="text-lg break-words">
                  Transcribing <span className="font-bold">{urlMode ? "your link" : uploadedFile?.name}</span>
                </p>
                <div aria-hidden="true" className="mt-4 h-1.5 overflow-hidden rounded-full bg-line"><div className="working-bar h-full rounded-full bg-ink" /></div>
                <p className="mt-4 text-muted">Longer recordings can take a few minutes. Keep this page open.</p>
                <button type="button" onClick={cancelTranscription} className="btn mt-5">Cancel transcription</button>
              </div>
            )}

            {transcriptionNotice && <p role="status" className="notice mt-4">{transcriptionNotice}</p>}
          </section>

          {exportError && <p role="alert" className="notice-error">{exportError}</p>}
          {pendingHistoryItem && (
            <section aria-label="Unsaved transcript recovery" className="notice space-y-4">
              <p role="status">This transcript is open but saving is not confirmed. Keep this page open, or export or copy the result. Reload history to check for a saved version before retrying.</p>
              <div className="flex flex-wrap gap-3">
                <button type="button" onClick={reloadHistory} disabled={isLoading} className="btn">Reload history</button>
                <button type="button" onClick={retryHistorySave} disabled={isLoading || !!historyError} className="btn">Save open transcript</button>
                <button type="button" onClick={discardUnsavedTranscript} disabled={isLoading} className="btn">Discard unsaved transcript</button>
              </div>
            </section>
          )}

          {currentResult && (
            <article className="space-y-6">
              <div>
                <h1 className="text-2xl leading-tight font-bold break-words sm:text-3xl">{currentResult.title}</h1>
                {(currentResult.detectedLanguage || currentResult.urlUsed?.startsWith("http")) && (
                  <p className="mt-1 text-muted">
                    {currentResult.detectedLanguage}
                    {currentResult.urlUsed?.startsWith("http") && (
                      <>{currentResult.detectedLanguage && " · "}<a href={currentResult.urlUsed} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">Open the original</a></>
                    )}
                  </p>
                )}
                <div className="mt-4 flex flex-wrap items-start gap-3">
                  <ConfirmedCopy text={currentResult.transcription} scope={currentResult} label="Copy text" task={clipboardTask.current} className="btn btn-primary" />
                  <button type="button" onClick={() => handleDownloadTxt(currentResult)} className="btn">Export TXT</button>
                  <button
                    type="button"
                    disabled={exportPending}
                    onClick={() => handleDownloadPdf({
                      title: currentResult.title,
                      transcription: currentResult.transcription,
                      urlUsed: currentResult.urlUsed,
                      detectedLanguage: currentResult.detectedLanguage
                    })}
                    className="btn"
                  >Export PDF</button>
                  {editDraft === null && <button type="button" disabled={isLoading || !!historyError || !hasSavedTranscript} onClick={startEdit} className="btn">Edit transcript</button>}
                  <button type="button" id="ai-summary-trigger" onClick={handleSummarize} disabled={isSummarizing || silent} className="btn">Summarize</button>
                </div>
              </div>

              {exportPending && (
                <div className="notice flex flex-wrap items-center justify-between gap-3">
                  <p role="status">Preparing PDF…</p>
                  <button type="button" onClick={cancelPdf} className="btn">Cancel PDF preparation</button>
                </div>
              )}

              {openCopyOnly && (
                <div className="notice space-y-3">
                  <p role="status">This transcript is no longer in saved history. Copy or export it before closing this copy or leaving the page.</p>
                  {editDraft === null && <button type="button" onClick={closeOpenCopy} disabled={isLoading} className="btn">Close open copy</button>}
                </div>
              )}

              {(isSummarizing || currentSummary || summaryError) && (
                <section aria-labelledby="summary-heading" className="space-y-3 border-t border-line pt-6">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 id="summary-heading" className="text-xl font-bold">Summary</h2>
                    {currentSummary && <ConfirmedCopy text={currentSummary} scope={currentResult} label="Copy summary" task={clipboardTask.current} className="link" />}
                  </div>
                  {isSummarizing && (
                    <div className="notice flex flex-wrap items-center justify-between gap-3">
                      <p role="status">Writing the summary…</p>
                      <button type="button" onClick={cancelSummary} className="btn">Stop summary</button>
                    </div>
                  )}
                  {summaryError && <p role="alert" className="notice-error">{summaryError}</p>}
                  {currentSummary && (
                    <ul className="max-w-[68ch] list-disc space-y-2 pl-5">
                      {summaryLines(currentSummary).map((line, idx) => (
                        <li key={idx}>
                          {line.split(/(\*\*.*?\*\*)/g).map((part, partIdx) =>
                            part.length > 4 && part.startsWith("**") && part.endsWith("**") ? <strong key={partIdx}>{part.slice(2, -2)}</strong> : part)}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              )}

              <div className="border-t border-line pt-6">
                {editDraft !== null ? (
                  <div className="space-y-3">
                    <label htmlFor="transcript-edit" className="block text-xl font-bold">Edit transcript</label>
                    <textarea id="transcript-edit" value={editDraft} maxLength={1_000_000} onChange={e => changeEditDraft(e.target.value)} className="field min-h-[50vh] w-full text-lg leading-relaxed" />
                    <div className="flex flex-wrap gap-3">
                      <button type="button" onClick={saveEdit} disabled={!!historyError || !hasSavedTranscript || !editDraft.trim()} className="btn btn-primary">Save edits</button>
                      <button type="button" onClick={cancelEdit} className="btn">Cancel edits</button>
                      <button type="button" onClick={handleDownloadDraft} disabled={!editDraft} className="btn">Download draft TXT</button>
                    </div>
                    <p className="text-muted">{openCopyOnly
                      ? "Download your draft before cancelling or leaving the page. The main export buttons use the open transcript."
                      : "The main export buttons use the saved transcript. Download the draft to keep unsaved edits."}</p>
                    <details>
                      <summary className="link w-fit cursor-pointer py-2">Show the text before your edits</summary>
                      <p className="mt-2 max-w-[68ch] leading-relaxed break-words whitespace-pre-wrap">{currentResult.transcription}</p>
                    </details>
                  </div>
                ) : silent ? (
                  <div>
                    <p className="text-lg font-bold">No speech found</p>
                    <p className="mt-1 text-muted">This recording seems to be music, background sound or silence. If someone does speak, try a louder or cleaner copy.</p>
                  </div>
                ) : (
                  <p className="max-w-[68ch] text-lg leading-relaxed break-words whitespace-pre-wrap">{currentResult.transcription}</p>
                )}
                {editError && <p role="alert" className="notice-error mt-3">{editError}</p>}
              </div>

              {!silent && (
                <AiStudioHub key={currentResult.id+currentResult.transcription} transcription={currentResult.transcription} title={currentResult.title} clipboardTask={clipboardTask.current} copyScope={currentResult} />
              )}
            </article>
          )}

          {!currentResult && !isLoading && (
            <dl className="grid max-w-2xl gap-x-8 gap-y-1 sm:grid-cols-[10rem_1fr] sm:gap-y-4">
              <dt className="font-bold">Your file</dt>
              <dd className="mb-4 text-muted sm:mb-0">It goes to Google's Gemini service to be transcribed. This site doesn't keep a copy.</dd>
              <dt className="font-bold">Your transcripts</dt>
              <dd className="mb-4 text-muted sm:mb-0">They are saved in this browser. Clearing your browser data removes them.</dd>
              <dt className="font-bold">Accuracy</dt>
              <dd className="text-muted">Clear speech with little background noise works best. Check names and numbers before you rely on them.</dd>
            </dl>
          )}
        </div>

        <aside aria-labelledby="history-heading" className={`min-w-0 lg:border-l lg:border-line lg:pl-8 ${mobileActiveTab === "history" ? "block" : "hidden lg:block"}`}>
          <h2 id="history-heading" className="text-xl font-bold">History</h2>
          <p className="mt-1 text-muted">Saved only in this browser. Anyone who uses it can read these transcripts.</p>

          {history.length > 0 && (
            <input
              type="search"
              aria-label="Search history"
              value={historySearch}
              onChange={(e) => setHistorySearch(e.target.value)}
              placeholder="Search"
              className="field mt-4 w-full"
            />
          )}

          {history.length === 0 ? (
            <p className="mt-6">Nothing here yet. Your first transcript will show up in this list.</p>
          ) : filteredHistory.length === 0 ? (
            <p className="mt-6 break-words">Nothing matches &quot;{historySearch}&quot;.</p>
          ) : (
            <div className="mt-4 divide-y divide-line border-y border-line lg:max-h-[60vh] lg:overflow-y-auto">
              {filteredHistory.map((item) => (
                <div
                  key={item.id}
                  role="button"
                  aria-label={'Open '+item.title}
                  aria-current={currentResult?.id === item.id ? "true" : undefined}
                  aria-disabled={isLoading}
                  tabIndex={isLoading?-1:0}
                  onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();e.currentTarget.click();}}}
                  onClick={() => {
                    if(!exportAlive.current||transcriptionBusy.current)return;
                    if(!canReplaceTranscript()){setMobileActiveTab('workspace');return;}
                    if (liveEditDraft.current !== null) { setEditError("Save or cancel your edits before opening another transcript."); setMobileActiveTab("workspace"); return; }
                    const selected=latestHistory.current.find(row=>row.id===item.id);
                    if(!selected){setTranscriptionNotice('This transcript is no longer in confirmed history. Reload history to review current records.');return;}
                    setEditDraft(null);
                    setEditError(null);
                    setCurrentResult({
                      id: selected.id,
                      title: selected.title,
                      transcription: selected.transcription,
                      urlUsed: selected.url,
                      detectedLanguage: selected.detectedLanguage
                    });
                    setCurrentSummary(null);
                    setSummaryError(null);
                    setMobileActiveTab("workspace");
                  }}
                  className={`px-3 py-3 -outline-offset-2 ${currentResult?.id === item.id ? "bg-mark" : "hover:bg-wash"}`}
                >
                  <h3 className="truncate font-semibold">{item.title}</h3>
                  <p className={`truncate text-sm ${currentResult?.id === item.id ? "" : "text-muted"}`}>
                    {item.timestamp}{item.detectedLanguage && ` · ${item.detectedLanguage}`}
                  </p>
                </div>
              ))}
            </div>
          )}

          <div className="mt-3 flex flex-wrap gap-x-5">
            <button type="button" onClick={reloadHistory} disabled={isLoading} className="link">Refresh history</button>
            {(history.length > 0 || currentResult) && (
              <button type="button" disabled={!!historyError || isLoading || editDraft!==null || !!pendingHistoryItem} onClick={handleClearHistory} className="link">Clear history</button>
            )}
          </div>
        </aside>
      </main>

      <div className="mx-auto w-full max-w-6xl px-4 pb-8 sm:px-6">
        <AdSlot slot={BUILD_ENV.VITE_ADSENSE_SLOT} />
      </div>

      {historyError && (
        <div role="alert" className="notice-error fixed inset-x-4 top-4 z-50 mx-auto max-w-2xl shadow-lg">
          <p>{historyError}</p>
          <button type="button" className="link" onClick={reloadHistory}>Reload history</button>
        </div>
      )}

      <footer className="border-t border-line pb-24 lg:pb-0">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-6 text-sm text-muted sm:px-6 md:flex-row md:items-center md:justify-between">
          <p>Only transcribe recordings you own or have permission to use.</p>
          <nav aria-label="Legal" className="flex flex-wrap gap-x-5 gap-y-2">
            <a href="/privacy.html" className="py-1 underline underline-offset-4 hover:text-ink">Privacy</a>
            <a href="/terms.html" className="py-1 underline underline-offset-4 hover:text-ink">Terms</a>
            <a href="/imprint.html" className="py-1 underline underline-offset-4 hover:text-ink">Impressum</a>
            <a href={new URL('./assets/DejaVu-LICENSE.txt',import.meta.url).href} target="_blank" rel="noreferrer" className="py-1 underline underline-offset-4 hover:text-ink">PDF font license</a>
          </nav>
        </div>
      </footer>

      <nav aria-label="Views" className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-2 border-t border-line bg-white pb-[env(safe-area-inset-bottom)] lg:hidden">
        {(["workspace", "history"] as const).map(view => (
          <button
            key={view}
            type="button"
            aria-current={mobileActiveTab === view ? "page" : undefined}
            onClick={() => { setMobileActiveTab(view); }}
            className={`min-h-14 border-t-4 font-semibold ${mobileActiveTab === view ? "border-mark" : "border-transparent text-muted"}`}
          >{view === "workspace" ? "Transcript" : "History"}</button>
        ))}
      </nav>
    </div>
  );
}
