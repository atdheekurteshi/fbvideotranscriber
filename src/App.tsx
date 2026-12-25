import {donationReturn} from './lib/donationReturn';
import {ConfirmedCopy} from './components/ConfirmedCopy';
import {createClipboardTask} from './lib/clipboardTask';
import {createExportAttempt} from './lib/exportAttempt';
import {exportFailure} from './lib/transcriptExport';
import {createTranscriptionAttempts,readTranscriptionAttempt,TranscriptionResponseTimeout} from './lib/transcriptionAttempt';
import {readToolResponse} from './lib/textTools';
import {mediaMetadata,prepareMediaFile,mediaIntakeError} from './lib/mediaIntake';
import {readTranscriptionResponse} from './lib/transcriptionResponse';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "motion/react";
import { 
  Link, 
  UploadCloud, 
  Check, 
  Copy, 
  AlertTriangle, 
  Trash2, 
  History, 
  FileDown, 
  Sparkles, 
  Loader2, 
  Clock, 
  HelpCircle, 
  ArrowRight,
  Video,
  Music,
  ExternalLink,
  ChevronRight,
  Search,
  Globe,
  Languages,
  Bookmark,
  X,
  Heart,
  CreditCard,
  Youtube,
  Instagram,
  Facebook,
  Twitter,
  Share2,
  Pin,
  Play
} from "lucide-react";
import { TranscriptionHistoryItem } from "./types";
import {transcriptPdf,pdfFont,exportFilename,downloadText} from "./lib/transcriptExport";
import { createHistoryStore, editHistoryDraft, confirmedHistoryEdit, recoverHistoryItem, reconcileOpenTranscript, transcriptText } from "./lib/transcriptHistory";
import AiStudioHub from "./components/AiStudioHub";
import AdSlot from "./components/AdSlot";

// Build-time switch. The Dockerfile builds with VITE_ENABLE_URL_IMPORT=false (upload-only launch).
const BUILD_ENV: Record<string, string | undefined> = (import.meta as any).env ?? {};
const URL_IMPORT_ENABLED = BUILD_ENV.VITE_ENABLE_URL_IMPORT !== "false";

export default function App() {
  const intakeView=useRef<object|null>(null);
  const [urlInput, commitUrlInput] = useState("");
  const setUrlInput=(value:string)=>{intakeView.current=null;commitUrlInput(value);};
  const [activeTab, commitActiveTab] = useState<"url" | "upload">(URL_IMPORT_ENABLED ? "url" : "upload");
  const setActiveTab=(value:typeof activeTab)=>{intakeView.current=null;commitActiveTab(value);};
  const urlImportEnabled = URL_IMPORT_ENABLED;
  const [mobileActiveTab, setMobileActiveTab] = useState<"workspace" | "history" | "donate">("workspace");

  const [donationMessage,setDonationMessage]=useState<string|null>(null);
  useEffect(()=>{const result=donationReturn(window.location.href);if(result){setDonationMessage(result.message);window.history.replaceState(window.history.state,document.title,result.relativeUrl);}},[]);

  // Custom language recognition & search filters
  const [selectedLanguage, setSelectedLanguage] = useState<string>("auto");
  const [includeTimestamps, setIncludeTimestamps] = useState<boolean>(true);
  const [transcriptSearch, setTranscriptSearch] = useState<string>("");
  const [savedTranscriptSearches, setSavedTranscriptSearches] = useState<string[]>([]);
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
    setSummaryError('Stopped waiting for this summary. Your transcript and previous summary are kept. Data already sent cannot be recalled; server processing may continue.');
  };
  useEffect(()=>{summaryBusy.current=false;setIsSummarizing(false);},[currentResult]);
  const handleSummarize = async () => {
    if (!exportAlive.current || !currentResult || currentResult!==summarySource.current || !currentResult.transcription || currentResult.transcription === "No voice activity detected in this recording.") return;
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
  editorInputOwner.current=renderedEditorInput;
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
  clearView.current=renderedClearView;
  const ownsClear=()=>exportAlive.current&&clearView.current===renderedClearView&&history===latestHistory.current&&!transcriptionBusy.current&&liveEditDraft.current===null&&!pendingHistoryRef.current&&!liveHistoryError.current;
  const handleClearHistory = () => {
    if(!ownsClear())return;
    if (window.confirm("Clear all saved transcripts in this browser and close the workspace, including selected input? Downloads, clipboard copies and server processing are not deleted.")) {
      if(!ownsClear())return;
      clearView.current=null;
      if(!saveHistory([]))return;
      setCurrentResult(null);editBase.current=null;setEditError(null);
      setUrlInput('');setUploadedFile(null);setDragActive(false);setErrorText(null);
      setHistorySearch('');setTranscriptSearch('');setSavedTranscriptSearches([]);
      setTranscriptionNotice('Local demo history cleared and workspace closed. Downloads, clipboard copies and previously sent data are unchanged.');
    }
  };

  const retryHistorySave=()=>{
    const pending=pendingHistoryRef.current;if(!exportAlive.current||!pending||pending!==pendingHistoryItem||history!==latestHistory.current||transcriptionBusy.current||liveHistoryError.current)return;
    try{
      if(!saveHistory(recoverHistoryItem(history,pending)))return;
      setPendingHistoryItem(null);setTranscriptionNotice('Transcript saved to local demo history. No transcription was requested again.');
    }catch{setHistoryError('The open transcript could not be saved without replacing saved history. Keep or export it, then reload history. No saved transcript was removed.');}
  };
  const ownsUnsavedDiscard=()=>exportAlive.current&&!transcriptionBusy.current&&pendingHistoryItem!==null&&pendingHistoryRef.current===pendingHistoryItem&&currentResult!==null&&summarySource.current===currentResult;
  const discardUnsavedTranscript=()=>{
    if(!ownsUnsavedDiscard())return;
    if(!window.confirm('Discard this unsaved transcript from the workspace? This does not change saved history or delete downloads or clipboard copies.'))return;
    if(!ownsUnsavedDiscard())return;
    setPendingHistoryItem(null);setCurrentResult(null);editBase.current=null;setEditDraft(null);setEditError(null);
    setTranscriptionNotice('Unsaved transcript discarded from this workspace. Saved history, downloads and clipboard copies are unchanged.');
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
  const cancelTranscription=()=>{if(!exportAlive.current||!transcriptionAttempts.current.cancel(renderedTranscription))return;transcriptionBusy.current=false;setIsLoading(false);setTranscriptionNotice('Stopped waiting for this transcription. Your input and previous result remain available. Data already sent cannot be recalled; server processing may continue.');};
  // Retire submits immediately on input/tab changes, on replacement render and once started.
  const renderedIntake={};intakeView.current=renderedIntake;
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
        title: data.title || "Facebook Video/Reel",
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
      if(operation.current())setErrorText(err.message || "Something went wrong while connecting with Facebook servers.");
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

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-slate-50 text-slate-800 flex flex-col justify-between selection:bg-slate-900 selection:text-white font-sans antialiased">
      
      {/* Dynamic Navigation */}
      <nav id="fb-navbar" className="bg-white/80 backdrop-blur-md border-b border-slate-200/80 sticky top-0 z-50 transition-colors shadow-2xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between h-16 items-center">
            <div className="flex items-center space-x-3">
              <a href="#workspace" onClick={(e) => { e.preventDefault(); setMobileActiveTab("workspace"); }} className="bg-slate-900 text-white p-2.5 rounded-xl shadow-inner flex items-center justify-center min-h-[48px] min-w-[48px] focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:outline-none" aria-label="Universal AI Transcriber Home">
                <Video className="h-5 w-5" />
              </a>
              <div>
                <a href="#workspace" onClick={(e) => { e.preventDefault(); setMobileActiveTab("workspace"); }} className="font-display font-extrabold text-base sm:text-lg tracking-tight text-slate-900 focus-visible:ring-2 focus-visible:ring-slate-900 rounded">
                  Universal AI Transcriber
                </a>
                <span className="hidden xs:inline-block ml-2 text-[8px] sm:text-[9px] uppercase tracking-widest font-mono bg-slate-100 px-2 py-0.5 rounded text-slate-500 font-bold border border-slate-200">
                  v2.0 Active
                </span>
              </div>
            </div>

            <div className="flex items-center space-x-2 sm:space-x-3">
              <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                <span>AI Online</span>
              </span>

              <button
                onClick={() => {
                  setMobileActiveTab("donate");
                  const el = document.getElementById("donate-sidebar-widget");
                  if (el) el.scrollIntoView({ behavior: "smooth" });
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full text-xs font-extrabold bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 transition cursor-pointer shadow-3xs min-h-[48px] focus-visible:ring-2 focus-visible:ring-rose-500"
              >
                <Heart className="h-3.5 w-3.5 text-rose-500 fill-rose-500 animate-pulse" />
                <span className="hidden sm:inline">Donate</span>
              </button>
            </div>
          </div>
        </div>
      </nav>

      {/* Main Container Layout */}
      <main id="fb-main-container" className="max-w-6xl mx-auto px-4 sm:px-6 py-6 md:py-12 pb-24 md:pb-16 flex-grow w-full grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        
        {/* Left Side: Workspace Area */}
        <div className={`lg:col-span-8 space-y-6 h-full ${mobileActiveTab === "workspace" ? "block" : "hidden lg:block"}`}>
          {donationMessage&&<div role="status" className="p-4 rounded-2xl border border-amber-200 bg-amber-50 text-amber-950 flex items-center gap-3"><p className="text-sm flex-1">{donationMessage}</p><button type="button" aria-label="Dismiss payment notice" className="min-h-[44px] px-3" onClick={()=>setDonationMessage(null)}>Dismiss</button></div>}


          <div>
            {urlImportEnabled && (
            <div className="flex flex-wrap items-center gap-1.5 mb-2.5">
              <span className="inline-flex items-center gap-1 text-[10px] uppercase font-mono font-bold px-2 py-0.5 rounded-full bg-red-50 text-red-700 border border-red-200">
                <Youtube className="h-3 w-3" /> YouTube
              </span>
              <span className="inline-flex items-center gap-1 text-[10px] uppercase font-mono font-bold px-2 py-0.5 rounded-full bg-slate-900 text-white border border-slate-800">
                <Music className="h-3 w-3" /> TikTok
              </span>
              <span className="inline-flex items-center gap-1 text-[10px] uppercase font-mono font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300">
                <Share2 className="h-3 w-3" /> Snapchat
              </span>
              <span className="inline-flex items-center gap-1 text-[10px] uppercase font-mono font-bold px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200">
                <Pin className="h-3 w-3" /> Pinterest
              </span>
              <span className="inline-flex items-center gap-1 text-[10px] uppercase font-mono font-bold px-2 py-0.5 rounded-full bg-fuchsia-50 text-fuchsia-700 border border-fuchsia-200">
                <Instagram className="h-3 w-3" /> Instagram
              </span>
              <span className="inline-flex items-center gap-1 text-[10px] uppercase font-mono font-bold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                <Facebook className="h-3 w-3" /> Facebook
              </span>
              <span className="inline-flex items-center gap-1 text-[10px] uppercase font-mono font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-300">
                <Twitter className="h-3 w-3" /> X / Twitter
              </span>
            </div>
            )}
            <h1 className="text-2xl sm:text-3xl md:text-4xl font-display font-extrabold text-slate-900 tracking-tight sm:leading-none">
              Universal AI Media & Video Transcriber
            </h1>
            <p className="mt-2 text-xs sm:text-sm text-slate-500 max-w-2xl leading-relaxed">
              {urlImportEnabled ? (
                <>Transcribe public videos, reels, shorts, and audio links from <strong>YouTube, TikTok, Snapchat, Pinterest, Instagram, Facebook, X</strong> or your local files with Gemini AI speech recognition.</>
              ) : (
                <>Upload your own audio or video file (MP3, MP4, M4A, WAV, WebM up to 25MB) and get an accurate AI transcript, summary, translation and more in seconds.</>
              )}
            </p>
          </div>

          {/* Toggle Tab Selection */}
          <div className="bg-slate-200/50 p-1 rounded-xl flex space-x-1 border border-slate-200/80 max-w-sm">
            {urlImportEnabled && (
            <button
              onClick={() => { setActiveTab("url"); setErrorText(null); }}
              className={`flex-1 py-2 px-3 text-sm font-medium rounded-lg transition-all flex items-center justify-center gap-2 ${
                activeTab === "url"
                  ? "bg-white text-slate-900 shadow-sm font-bold"
                  : "text-slate-500 hover:text-slate-950"
              }`}
            >
              <Link className="h-4 w-4" />
              Paste Video URL
            </button>
            )}
            <button
              onClick={() => { setActiveTab("upload"); setErrorText(null); }}
              className={`flex-1 py-2 px-3 text-sm font-medium rounded-lg transition-all flex items-center justify-center gap-2 ${
                activeTab === "upload"
                  ? "bg-white text-slate-900 shadow-sm font-bold"
                  : "text-slate-500 hover:text-slate-950"
              }`}
            >
              <UploadCloud className="h-4 w-4" />
              Direct Upload File
            </button>
          </div>

          {/* Dynamic Switch Forms */}
          <div className="bg-white rounded-2xl shadow-sm border border-slate-200/80 p-6 sm:p-8 relative overflow-hidden">
            {activeTab === "url" ? (
              <form onSubmit={handleUrlSubmit} className="space-y-4">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label htmlFor="media-url-input" className="block text-xs font-bold uppercase tracking-wider text-slate-500">
                      Media or Video Page Address
                    </label>

                    {/* Live Platform Auto-Detection Indicator */}
                    {urlInput.trim() && (
                      <span className="text-[11px] font-semibold flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-slate-900 text-white animate-fade-in">
                        <Sparkles className="h-3 w-3 text-amber-400" />
                        Platform Detected: {
                          urlInput.toLowerCase().includes("youtube") || urlInput.toLowerCase().includes("youtu.be") ? "YouTube" :
                          urlInput.toLowerCase().includes("tiktok") ? "TikTok" :
                          urlInput.toLowerCase().includes("snapchat") ? "Snapchat" :
                          urlInput.toLowerCase().includes("pinterest") || urlInput.toLowerCase().includes("pin.it") ? "Pinterest" :
                          urlInput.toLowerCase().includes("instagram") ? "Instagram" :
                          urlInput.toLowerCase().includes("facebook") || urlInput.toLowerCase().includes("fb.watch") ? "Facebook" :
                          urlInput.toLowerCase().includes("twitter") || urlInput.toLowerCase().includes("x.com") ? "X / Twitter" : "Web Stream"
                        }
                      </span>
                    )}
                  </div>

                  <div className="relative rounded-xl shadow-xs">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                      <Link className="h-5 w-5 text-slate-400" />
                    </div>
                    <input
                      type="url"
                      id="media-url-input"
                      name="url"
                      required
                      value={urlInput}
                      onChange={(e) => setUrlInput(e.target.value)}
                      disabled={isLoading}
                      placeholder="Paste link from YouTube, TikTok, Snapchat, Pinterest, Facebook, Instagram..."
                      className="block w-full pl-11 pr-4 py-3.5 border border-slate-300 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-slate-900 focus:border-slate-900 text-sm placeholder-slate-400 bg-slate-50 border-dashed disabled:opacity-60 disabled:cursor-not-allowed"
                    />
                  </div>

                  {/* Sample Quick Preset Buttons */}
                  <div className="mt-3 pt-1 border-t border-slate-100 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                    <span className="text-[11px] font-bold text-slate-400">Quick Try:</span>
                    <button
                      type="button"
                      onClick={() => setUrlInput("https://www.youtube.com/watch?v=dQw4w9WgXcQ")}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-medium transition cursor-pointer flex items-center gap-1"
                    >
                      <Youtube className="h-3 w-3 text-red-600" /> YouTube Video
                    </button>
                    <button
                      type="button"
                      onClick={() => setUrlInput("https://www.tiktok.com/@scout2015/video/6718335390845095173")}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-medium transition cursor-pointer flex items-center gap-1"
                    >
                      <Music className="h-3 w-3 text-slate-900" /> TikTok Clip
                    </button>
                    <button
                      type="button"
                      onClick={() => setUrlInput("https://www.pinterest.com/pin/1083679222784561234")}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-medium transition cursor-pointer flex items-center gap-1"
                    >
                      <Pin className="h-3 w-3 text-rose-600" /> Pinterest Pin
                    </button>
                    <button
                      type="button"
                      onClick={() => setUrlInput("https://www.facebook.com/watch/?v=10153231379946729")}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-medium transition cursor-pointer flex items-center gap-1"
                    >
                      <Facebook className="h-3 w-3 text-blue-600" /> Facebook Reel
                    </button>
                  </div>
                </div>

                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={isLoading || !urlInput.trim()}
                    className="w-full bg-slate-900 hover:bg-slate-800 text-white font-medium py-3.5 px-4 rounded-xl transition duration-200 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed uppercase text-xs tracking-wider"
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Analyzing Pipeline...
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-4 w-4" />
                        Transcribe Stream
                      </>
                    )}
                  </button>
                </div>
              </form>
            ) : (
              /* File Drag and Drop form */
              <form onSubmit={handleFileSubmit} className="space-y-4" onDragEnter={handleDrag}>
                <div>
                  <span className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                    Upload Local Audio or Video File
                  </span>
                  
                  <div
                    onDragEnter={handleDrag}
                    onDragOver={handleDrag}
                    onDragLeave={handleDrag}
                    onDrop={handleDrop}
                    className={"border-2 border-dashed rounded-xl p-6 text-center transition " +
                      (dragActive ? "border-slate-900 bg-slate-50" : "border-slate-300")}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".mp3,.mp4,.m4a,.wav,.webm"
                      onChange={handleFileSelect}
                      className="hidden"
                      disabled={isLoading}
                    />
                    <button
                      type="button"
                      aria-describedby="media-file-help"
                      disabled={isLoading}
                      onClick={() => {
                        if (canEditIntake()) fileInputRef.current?.click();
                      }}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:opacity-50"
                    >
                      <UploadCloud aria-hidden="true" className="h-5 w-5" />
                      Choose media file
                    </button>
                    <p id="media-file-help" className="mt-2 text-xs text-slate-600">
                      You can also drag a file here. Supports MP3, MP4, M4A, WAV, or WebM (25 MiB maximum).
                    </p>
                    <div role="status" className="mt-2 break-words">
                      {uploadedFile && (
                        <>
                          <p className="text-sm font-semibold text-slate-900">Selected file: <span>{uploadedFile.name}</span></p>
                          <p className="text-xs text-slate-600">
                            {(uploadedFile.size / (1024 * 1024)).toFixed(2)} MB
                          </p>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="pt-2 flex gap-3">
                  {uploadedFile && (
                    <button
                      type="button"
                      onClick={resetFile}
                      disabled={isLoading}
                      className="px-4 py-3 border border-slate-300 rounded-xl text-slate-600 font-medium text-xs tracking-wider uppercase hover:bg-slate-50"
                    >
                      Reset File
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={isLoading || !uploadedFile}
                    className="flex-1 bg-slate-905 bg-slate-900 hover:bg-slate-800 text-white font-medium py-3.5 px-4 rounded-xl transition duration-200 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed uppercase text-xs tracking-wider"
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Reading Track...
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-4 w-4" />
                        Transcribe Audio File
                      </>
                    )}
                  </button>
                </div>
              </form>
            )}

            {/* Error notifications */}
            <AnimatePresence>
              {errorText && (
                <motion.div
                  id="transcription-error"
                  role="alert"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  className="mt-6 bg-red-50 border border-red-200 text-red-900 p-4 rounded-xl flex items-start gap-3"
                >
                  <AlertTriangle className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
                  <div>
                    <h4 className="font-bold text-sm text-red-950">Transcription Failed</h4>
                    <p className="text-xs text-red-800 leading-relaxed mt-1">{errorText}</p>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {transcriptionNotice && <p role="status" className="mt-4 text-sm text-slate-700">{transcriptionNotice}</p>}
            {/* In-app loader feedback progress */}
            <AnimatePresence>
              {isLoading && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  role="region" aria-label="Pending transcription" className="absolute inset-0 bg-white/95 flex flex-col items-center justify-center p-6 space-y-4 text-center z-20"
                >
                  <div className="relative">
                    <Loader2 className="h-10 w-10 animate-spin text-slate-950" />
                    <Sparkles className="h-4 w-4 text-amber-500 absolute -top-1 -right-1 animate-ping" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="font-display font-bold text-slate-900 text-md">Transcription requested</h3>
                    <div className="h-6 overflow-hidden max-w-sm">
                      <AnimatePresence mode="wait">
                        <motion.p
                          key="waiting"
                          initial={{ y: 20, opacity: 0 }}
                          animate={{ y: 0, opacity: 1 }}
                          exit={{ y: -20, opacity: 0 }}
                          transition={{ duration: 0.3 }}
                          className="text-xs text-slate-500 font-mono"
                        >
                          Waiting for a response. No result is confirmed yet.
                        </motion.p>
                      </AnimatePresence>
                    </div>
                  </div>
                  <button type="button" onClick={cancelTranscription} className="min-h-[44px] px-5 py-3 border rounded-xl font-semibold">Cancel transcription</button>
                  <p className="text-xs text-slate-600">Cancelling stops waiting here. It cannot recall uploaded data or guarantee server processing stops.</p>
                  {/* Subtle decorative progress loader */}
                  <div className="w-48 bg-slate-100 rounded-full h-1 overflow-hidden">
                    <motion.div 
                      className="bg-slate-900 h-1 rounded-full"
                      animate={{ x: [-100, 200] }}
                      transition={{ repeat: Infinity, duration: 1.5, ease: "easeInOut" }}
                    />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {exportError && <p role="alert" className="p-4 rounded-xl border border-amber-300 bg-amber-50 text-amber-950">{exportError}</p>}
          {pendingHistoryItem && <section aria-label="Unsaved transcript recovery" className="p-4 rounded-xl border border-amber-300 bg-amber-50 space-y-3">
            <p role="status">This transcript is open but saving is not confirmed. Keep this page open, or export or copy the result. Reload history to check for a saved version before retrying.</p>
            <button type="button" onClick={reloadHistory} disabled={isLoading} className="min-h-[44px] border rounded-xl px-4 py-2">Reload history</button>
            <button type="button" onClick={retryHistorySave} disabled={isLoading||!!historyError} className="min-h-[44px] border rounded-xl px-4 py-2 disabled:opacity-50">Save open transcript</button>
            <button type="button" onClick={discardUnsavedTranscript} disabled={isLoading} className="min-h-[44px] border rounded-xl px-4 py-2">Discard unsaved transcript</button>
          </section>}
          {exportPending && <div><p role="status">Preparing PDF from the open transcript…</p><button type="button" onClick={cancelPdf}>Cancel PDF preparation</button><p className="text-xs">Cancellation cannot recall a download already handed to your browser.</p></div>}
          <a className="text-xs text-slate-500 underline" href={new URL('./assets/DejaVu-LICENSE.txt',import.meta.url).href} target="_blank" rel="noreferrer">PDF font license</a>
          {/* Results Block */}
          <AnimatePresence>
            {currentResult && (
              <motion.div
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -15 }}
                className="bg-white rounded-2xl shadow-sm border border-slate-200/80 p-6 md:p-8 space-y-6"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-5">
                  <div className="space-y-1 max-w-[70%]">
                    <span className="text-[10px] bg-slate-100 text-slate-600 font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded border border-slate-200">
                      Transcription Completed
                    </span>
                    <h2 className="text-lg font-display font-extrabold text-slate-900 leading-tight line-clamp-1 truncate mt-1">
                      {currentResult.title}
                    </h2>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      onClick={handleSummarize}
                      disabled={isSummarizing || currentResult.transcription === "No voice activity detected in this recording."}
                      className="flex items-center gap-1.5 text-xs font-bold bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 px-3 py-2 rounded-xl transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      id="ai-summary-trigger"
                    >
                      {isSummarizing ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-600" />
                          <span>Summarizing...</span>
                        </>
                      ) : (
                        <>
                          <Sparkles className="h-3.5 w-3.5 text-amber-505 text-amber-500 fill-amber-500/20" />
                          <span>Summarize with AI</span>
                        </>
                      )}
                    </button>
                    <button
                      onClick={() => handleDownloadTxt(currentResult)}
                      title="Download transcription as a .txt document"
                      className="flex items-center gap-1.5 text-xs font-bold border border-slate-200 hover:bg-slate-50 text-slate-700 px-3 py-2 rounded-xl transition cursor-pointer"
                    >
                      <FileDown className="h-3.5 w-3.5" />
                      Export TXT
                    </button>
                    <button
                      disabled={exportPending} onClick={() => handleDownloadPdf({
                        title: currentResult.title,
                        transcription: currentResult.transcription,
                        urlUsed: currentResult.urlUsed,
                        detectedLanguage:currentResult.detectedLanguage
                      })}
                      title="Download transcription as a polished PDF document"
                      className="flex items-center gap-1.5 text-xs font-bold border border-slate-200 hover:bg-slate-50 text-slate-700 px-3 py-2 rounded-xl transition cursor-pointer"
                    >
                      <FileDown className="h-3.5 w-3.5" />
                      Export PDF
                    </button>
                    <ConfirmedCopy text={currentResult.transcription} scope={currentResult} label="Copy Text" task={clipboardTask.current} />
                  </div>
                </div>

                <div className="bg-slate-50/60 border border-slate-200 rounded-xl p-5 md:p-6 relative max-h-[500px] overflow-y-auto">
                  {currentResult.transcription === "No voice activity detected in this recording." ? (
                    <div className="text-center py-8 space-y-2">
                      <Music className="h-8 w-8 text-slate-400 mx-auto" />
                      <p className="text-sm font-semibold text-slate-900">Silent / Ambient Tracks</p>
                      <p className="text-xs text-slate-500">No core vocal dialogue contents were detected in this dynamic track.</p>
                    </div>
                  ) : (
                    <p className="text-slate-700 whitespace-pre-wrap leading-relaxed text-sm font-sans font-normal selection:bg-slate-900 selection:text-white">
                      {currentResult.transcription}
                    </p>
                  )}
                </div>

                {openCopyOnly && <div className="space-y-2">
                  <p role="status" className="text-sm text-slate-700">
                    This transcript is no longer in saved history. Copy or export it before closing this copy or leaving the page.
                  </p>
                  {editDraft === null && (
                    <button type="button" onClick={closeOpenCopy} disabled={isLoading}
                      className="min-h-[44px] border rounded-xl px-4 py-2 disabled:opacity-50">Close open copy</button>
                  )}
                </div>}
                <div className="space-y-3">
                  {editDraft === null ? <button type="button" disabled={isLoading || !!historyError || !hasSavedTranscript}
                    onClick={startEdit} className="min-h-[44px] border rounded-xl px-4 py-2 disabled:opacity-50">Edit transcript</button> : <>
                    <label htmlFor="transcript-edit" className="block font-semibold">Edit transcript</label>
                    <textarea id="transcript-edit" value={editDraft} maxLength={1_000_000} onChange={e => changeEditDraft(e.target.value)} className="w-full min-h-48 border rounded-xl p-3" />
                    <p className="text-sm">{openCopyOnly
                      ? 'Download your draft before cancelling or leaving the page. The main export buttons use the open transcript.'
                      : 'The main export buttons use the saved transcript. Download the draft to keep unsaved edits.'}</p>
                    <button type="button" onClick={handleDownloadDraft} disabled={!editDraft} className="min-h-[44px] border rounded-xl px-4 py-2 disabled:opacity-50">Download draft TXT</button>
                    <button type="button" onClick={saveEdit} disabled={!!historyError || !hasSavedTranscript || !editDraft.trim()} className="min-h-[44px] border rounded-xl px-4 py-2 disabled:opacity-50">Save edits</button>
                    <button type="button" onClick={cancelEdit} className="min-h-[44px] border rounded-xl px-4 py-2">Cancel edits</button>
                  </>}
                  {editError && <p role="alert">{editError}</p>}
                </div>
                {/* AI Summary Panel */}
                {(isSummarizing || currentSummary || summaryError) && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    className="border-t border-slate-200 pt-5 space-y-4"
                  >
                    <div className="flex items-center gap-2">
                      <Sparkles className="h-4 w-4 text-amber-500 fill-amber-500/20" />
                      <h3 className="font-display font-bold text-sm text-slate-900">
                        AI Executive Summary
                      </h3>
                    </div>

                    {isSummarizing && (
                      <div className="bg-amber-50/30 border border-amber-100 rounded-xl p-4 flex flex-wrap items-center gap-3">
                        <Loader2 className="h-4 w-4 animate-spin text-amber-600 shrink-0" />
                        <span role="status" className="text-xs text-amber-800 font-medium">
                          Preparing your summary. You can stop waiting.
                        </span>
                        <button type="button" onClick={cancelSummary} className="min-h-[44px] px-3 rounded-lg border border-amber-300 text-sm font-semibold text-amber-900">Stop summary</button>
                      </div>
                    )}

                    {summaryError && (
                      <div role="alert" className="bg-red-50 border border-red-200 text-red-900 p-4 rounded-xl flex items-start gap-3">
                        <AlertTriangle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
                        <div>
                          <h4 className="font-bold text-xs text-red-950">Summary not completed</h4>
                          <p className="text-[11px] text-red-800 leading-relaxed mt-1">{summaryError}</p>
                        </div>
                      </div>
                    )}

                    {currentSummary && (
                      <div className="bg-amber-50/10 border border-amber-100 rounded-xl p-5 relative">
                        {/* Copy Summary Button */}
                        <div className="absolute top-3 right-3 flex items-center gap-1.5">
                          <ConfirmedCopy text={currentSummary} scope={currentResult} label="Copy Summary" task={clipboardTask.current} />
                        </div>
                        
                        <div className="prose prose-sm text-slate-700 text-xs leading-relaxed max-h-[300px] overflow-y-auto pr-2 mt-4 space-y-2">
                          <ul className="space-y-2.5 list-none pl-0">
                            {currentSummary.split('\n').map((line, idx) => {
                              const cleanedLine = line.replace(/^[-\*\s•]+/, '').trim();
                              if (!cleanedLine) return null;
                              
                              const parts = cleanedLine.split(/(\*\*.*?\*\*)/g);
                              
                              return (
                                <li key={idx} className="flex items-start gap-2.5">
                                  <span className="text-amber-500 font-bold select-none shrink-0 mt-0.5">•</span>
                                  <span className="text-slate-700 font-sans leading-relaxed text-[13px]">
                                    {parts.map((part, pIdx) => {
                                      if (part.startsWith('**') && part.endsWith('**')) {
                                        return (
                                          <strong key={pIdx} className="font-extrabold text-slate-900">
                                            {part.slice(2, -2)}
                                          </strong>
                                        );
                                      }
                                      return part;
                                    })}
                                  </span>
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      </div>
                    )}
                  </motion.div>
                )}

                {currentResult.transcription !== "No voice activity detected in this recording." && (
                  <div className="pt-2">
                    <AiStudioHub key={currentResult.id+currentResult.transcription} transcription={currentResult.transcription} title={currentResult.title} clipboardTask={clipboardTask.current} copyScope={currentResult} />
                  </div>
                )}

                {currentResult.urlUsed && currentResult.urlUsed.startsWith("http") && (
                  <div className="flex items-center justify-between text-xs text-slate-400 pt-1">
                    <span className="truncate max-w-[80%]">Source: {currentResult.urlUsed}</span>
                    <a 
                      href={currentResult.urlUsed} 
                      target="_blank" 
                      rel="noopener noreferrer" 
                      className="hover:text-slate-800 inline-flex items-center gap-1 shrink-0"
                    >
                      View Original <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          {/* Quick FAQ info block */}
          <div className="bg-slate-100 border border-slate-200/50 rounded-2xl p-6 flex flex-col md:flex-row gap-4">
            <div className="bg-white p-3 rounded-xl shadow-xs self-start text-slate-600">
              <Sparkles className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <h4 className="font-display font-bold text-sm text-slate-900">Why Cloud AI instead of bulky local models?</h4>
              <p className="text-xs text-slate-500 leading-relaxed">
                Rather than forcing heavy, RAM-hungry local models that consume hundreds of megabytes on fragile runtime environments, this platform deploys high-speed pipeline streams powered by server-side audio intelligence. Translation capability, multi-dialect acoustics, and complex environmental audio filters are handled with massive concurrency.
              </p>
            </div>
          </div>
        </div>

        {/* Right Side: Active Workspace History & Stats Sidebar */}
        <div className="lg:col-span-4 space-y-6 w-full">
          
          {/* Donation / Voluntary Support Card */}
          <div id="donate-sidebar-widget" className={`bg-gradient-to-br from-white to-rose-50/30 rounded-2xl shadow-xs border border-rose-100 p-6 space-y-4 relative overflow-hidden ${mobileActiveTab === "donate" ? "block animate-fade-in" : "hidden lg:block"}`}>
            {/* Ambient visual glow */}
            <div className="absolute -top-12 -right-12 w-28 h-28 bg-rose-100/40 rounded-full blur-2xl pointer-events-none" />
            
            <div className="flex items-center gap-2.5">
              <div className="bg-rose-100 text-rose-600 p-2.5 rounded-xl shadow-inner">
                <Heart className="h-5 w-5 fill-rose-500 animate-pulse text-rose-600" />
              </div>
              <div>
                <h3 className="font-display font-extrabold text-slate-900 text-sm leading-tight text-left">
                  Support Free Transcribing
                </h3>
                <p className="text-[10px] font-bold text-rose-600 uppercase tracking-wider text-left">
                  Optional support
                </p>
              </div>
            </div>

            <p className="text-xs text-slate-500 leading-relaxed text-left">
              Thank you for using the transcriber. Payment confirmation must be available before donations can reopen.
            </p>

            <p role="status" className="text-sm text-slate-700">Donations are currently unavailable in this build. No checkout or card entry is offered.</p>
          </div>

          <div className={`bg-white rounded-2xl shadow-sm border border-slate-200/80 p-5 space-y-4 ${mobileActiveTab === "history" ? "block" : "hidden lg:block"}`}>
            <div className="flex flex-wrap gap-3 items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2 font-display font-extrabold text-sm text-slate-900">
                <History className="h-4 w-4" />
                <span>Local demo history</span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">History is stored in this browser and shared with anyone using it. No sign-in, private account history or account sync is connected.</p>
              <button type="button" onClick={reloadHistory} disabled={isLoading} className="min-h-[44px] px-3 py-2 border rounded-xl disabled:opacity-50">Refresh saved history</button>
             {(history.length > 0 || currentResult) && (
                <button
                  disabled={!!historyError || isLoading || editDraft!==null || !!pendingHistoryItem}
                  onClick={handleClearHistory}
                  className="text-[10px] uppercase font-bold text-slate-400 hover:text-red-600 tracking-wider flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                  Clear history and workspace
                </button>
              )}
            </div>

             {history.length > 0 && (
              <div className="relative pb-1">
                <div className="absolute inset-y-0 left-0 pl-2.5 flex items-center pointer-events-none">
                  <Search className="h-3.5 w-3.5 text-slate-400" />
                </div>
                <input
                  type="text"
                  aria-label="Search local history"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="Filter logged sessions..."
                  className="block w-full pl-8 pr-7 py-1.5 border border-slate-200 rounded-lg text-xs bg-slate-50 focus:outline-hidden focus:ring-1 focus:ring-slate-900 focus:border-slate-900"
                />
                {historySearch && (
                  <button
                    aria-label="Clear history search"
                    onClick={() => setHistorySearch("")}
                    className="absolute right-2 top-2 text-slate-404 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )}

            {history.length === 0 ? (
              <div className="text-center py-10 space-y-2 text-slate-405">
                <Clock className="h-8 w-8 text-slate-300 mx-auto animate-pulse" />
                <p className="text-xs font-semibold text-slate-700">No transcripts logged yet</p>
                <p className="text-[10px] text-slate-400">Complete standard pipeline requests to cache transcripts here.</p>
              </div>
            ) : filteredHistory.length === 0 ? (
              <div className="text-center py-8 text-slate-400 text-xs font-sans">
                No matching sessions found for &quot;{historySearch}&quot;.
              </div>
            ) : (
              <div className="space-y-3 max-h-[360px] overflow-y-auto pr-1">
                <AnimatePresence initial={false}>
                  {filteredHistory.map((item) => (
                    <motion.div
                      key={item.id}
                      role="button"
                      aria-label={'Open '+item.title}
                      aria-disabled={isLoading}
                      tabIndex={isLoading?-1:0}
                      onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();e.currentTarget.click();}}}
                      initial={{ opacity: 0, x: 20 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -20 }}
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
                        setMobileActiveTab("workspace"); // Jump back to workspace viewport to view chosen logs
                      }}
                      className="group p-3 rounded-xl bg-slate-50 border border-slate-200/60 hover:border-slate-400 hover:bg-white transition text-left cursor-pointer flex justify-between items-start"
                    >
                      <div className="space-y-1 max-w-[85%]">
                        <h4 className="text-xs font-bold text-slate-900 truncate group-hover:text-slate-950">
                          {item.title}
                        </h4>
                        <p className="text-[10px] text-slate-400 font-medium truncate">
                          {item.url}
                        </p>
                        <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                          <span className="inline-block text-[8px] font-mono font-bold text-slate-500 bg-slate-100 border border-slate-200 rounded px-1">
                            {item.timestamp}
                          </span>
                          {item.detectedLanguage && (
                            <span className="inline-block text-[8px] font-mono font-bold text-sky-600 bg-sky-50 border border-sky-200 rounded px-1 uppercase">
                              {item.detectedLanguage}
                            </span>
                          )}
                        </div>
                      </div>
                      <ChevronRight className="h-3.5 w-3.5 text-slate-400 mt-1 self-center group-hover:text-slate-900 group-hover:translate-x-0.5 transition-all" />
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>
            )}
          </div>

          {/* Quick instructions / Help Sidebar info */}
          <div className={`bg-slate-900 text-slate-300 rounded-2xl p-5 space-y-4 shadow-xl border border-slate-800 ${mobileActiveTab === "history" ? "block" : "hidden lg:block"}`}>
            <span className="text-[9px] uppercase tracking-wider font-mono font-bold bg-slate-800 border border-slate-700 text-slate-100 px-2 py-0.5 rounded">
              How It Works
            </span>
            <ul className="space-y-3 text-xs leading-relaxed text-slate-400">
              <li className="flex items-start gap-2">
                <span className="h-5 w-5 rounded-full bg-slate-800 text-slate-100 flex items-center justify-center font-mono font-bold shrink-0">1</span>
                <div className="text-left">
                  <h5 className="font-bold text-slate-200">Submit Content</h5>
                  <p>Choose an audio or video file from your device (up to 25MB).</p>
                </div>
              </li>
              <li className="flex items-start gap-2">
                <span className="h-5 w-5 rounded-full bg-slate-800 text-slate-100 flex items-center justify-center font-mono font-bold shrink-0">2</span>
                <div className="text-left">
                  <h5 className="font-bold text-slate-200">Secure Processing</h5>
                  <p>Your file is sent securely to the AI engine and is not stored on our servers.</p>
                </div>
              </li>
              <li className="flex items-start gap-2">
                <span className="h-5 w-5 rounded-full bg-slate-800 text-slate-100 flex items-center justify-center font-mono font-bold shrink-0">3</span>
                <div className="text-left">
                  <h5 className="font-bold text-slate-200">AI Speech Mapping</h5>
                  <p>The AI speech pipeline deciphers raw signals into beautifully punctuated transcripts complete with multi-lingual parsing.</p>
                </div>
              </li>
            </ul>
          </div>
        </div>

      </main>


      <div className="max-w-6xl mx-auto px-4 sm:px-6 w-full pb-8">
        <AdSlot slot={BUILD_ENV.VITE_ADSENSE_SLOT} />
      </div>
      {historyError && <div role="alert" className="fixed top-4 left-4 right-4 z-50 bg-amber-50 border border-amber-400 rounded-xl p-4">
        <p>{historyError}</p><button type="button" className="underline" onClick={reloadHistory}>Reload history</button>
      </div>}
      {/* Structured Footer */}
      <footer id="fb-footer" className="bg-slate-900 text-slate-500 py-8 border-t border-slate-800 text-center text-xs pb-24 md:pb-8">
        <div className="max-w-7xl mx-auto px-4 space-y-2">
          <p className="font-medium text-slate-400">&copy; 2026 Universal AI Transcriber</p>
          <p className="text-slate-600 text-[10px] leading-relaxed max-w-lg mx-auto">
            Only transcribe media you own or have permission to use. Video content remains the copyright of its original owners.
          </p>
          <nav aria-label="Legal" className="flex justify-center gap-4 pt-2 text-slate-400">
            <a href="/privacy.html" className="hover:text-white underline-offset-2 hover:underline">Privacy Policy</a>
            <a href="/terms.html" className="hover:text-white underline-offset-2 hover:underline">Terms of Use</a>
            <a href="/imprint.html" className="hover:text-white underline-offset-2 hover:underline">Imprint (Impressum)</a>
          </nav>
        </div>
      </footer>

      {/* Floating Mobile Sticky Taskbar */}
      <div className="lg:hidden fixed bottom-0 left-0 right-0 bg-white/90 backdrop-blur-md border-t border-slate-200/80 py-3 px-6 flex justify-around items-center z-45 shadow-lg">
        <button
          onClick={() => setMobileActiveTab("workspace")}
          className={`flex flex-col items-center gap-1 transition-all cursor-pointer ${
            mobileActiveTab === "workspace" 
              ? "text-slate-950 scale-105 font-bold" 
              : "text-slate-400 hover:text-slate-600"
          }`}
        >
          <Video className="h-5 w-5" />
          <span className="text-[10px]">Workspace</span>
        </button>
        
        <button
          onClick={() => setMobileActiveTab("history")}
          className={`flex flex-col items-center gap-1 transition-all cursor-pointer ${
            mobileActiveTab === "history" 
              ? "text-slate-950 scale-105 font-bold" 
              : "text-slate-400 hover:text-slate-600"
          }`}
        >
          <History className="h-5 w-5" />
          <span className="text-[10px]">Session Log</span>
        </button>

        <button
          onClick={() => setMobileActiveTab("donate")}
          className={`flex flex-col items-center gap-1 transition-all cursor-pointer ${
            mobileActiveTab === "donate" 
              ? "text-rose-600 scale-105 font-bold animate-pulse" 
              : "text-slate-400 hover:text-slate-600"
          }`}
        >
          <Heart className={`h-5 w-5 ${mobileActiveTab === "donate" ? "fill-rose-500 text-rose-600" : ""}`} />
          <span className="text-[10px]">Donate</span>
        </button>
      </div>


    </div>
  );
}
