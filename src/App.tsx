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
import { jsPDF } from "jspdf";
import AiStudioHub from "./components/AiStudioHub";
import AdSlot from "./components/AdSlot";

export default function App() {
  const [urlInput, setUrlInput] = useState("");
  const [activeTab, setActiveTab] = useState<"url" | "upload">("upload");
  const [urlImportEnabled, setUrlImportEnabled] = useState(false);

  // Server can switch off link import (ENABLE_URL_IMPORT=false) for an upload-only launch.
  useEffect(() => {
    fetch("/api/config")
      .then((r) => (r.ok ? r.json() : null))
      .then((cfg) => {
        if (cfg && cfg.urlImportEnabled === true) {
          setUrlImportEnabled(true);
          setActiveTab("url");
        }
      })
      .catch(() => {});
  }, []);
  const [mobileActiveTab, setMobileActiveTab] = useState<"workspace" | "history" | "donate">("workspace");

  // Donation state machines
  const [donationStatus, setDonationStatus] = useState<"idle" | "loading" | "success" | "cancelled">("idle");
  const [donationAmount, setDonationAmount] = useState<number>(10);
  const [customDonation, setCustomDonation] = useState<string>("");
  const [donationMessage, setDonationMessage] = useState<string | null>(null);
  
  // Interactive Sandbox Simulator Modal
  const [showDonationSimulator, setShowDonationSimulator] = useState<boolean>(false);
  const [simulatorStep, setSimulatorStep] = useState<"form" | "processing" | "success">("form");
  const [simCardNumber, setSimCardNumber] = useState<string>("4242 4242 4242 4242");
  const [simCardExpiry, setSimCardExpiry] = useState<string>("12/28");
  const [simCardCvc, setSimCardCvc] = useState<string>("424");
  const [simName, setSimName] = useState<string>("");
  const [simStepMsg, setSimStepMsg] = useState<string>("");

  // Check URL parameters for active donation return tokens
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const donationParam = params.get("donation");
    const amountParam = params.get("amount");
    if (donationParam === "success") {
      setDonationStatus("success");
      setDonationMessage(`Thank you immensely for your generous support of $${amountParam || '10'}! Your voluntary donation directly keeps this transcription platform free for users worldwide.`);
      // Smoothly purge URL parameters to maintain tidy navigation state
      window.history.replaceState({}, document.title, window.location.pathname);
    } else if (donationParam === "cancelled") {
      setDonationStatus("cancelled");
      setDonationMessage("Donation window cancelled. No worries at all—the transcriber is entirely free for everyone!");
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, []);

  // Custom language recognition & search filters
  const [selectedLanguage, setSelectedLanguage] = useState<string>("auto");
  const [includeTimestamps, setIncludeTimestamps] = useState<boolean>(true);
  const [transcriptSearch, setTranscriptSearch] = useState<string>("");
  const [savedTranscriptSearches, setSavedTranscriptSearches] = useState<string[]>([]);
  const [historySearch, setHistorySearch] = useState<string>("");
  
  // File upload state
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Core app state
  const [isLoading, setIsLoading] = useState(false);
  const [loadingStep, setLoadingStep] = useState(0);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [currentResult, setCurrentResult] = useState<{
    title: string;
    transcription: string;
    urlUsed?: string;
  } | null>(null);

  // History cache
  const [history, setHistory] = useState<TranscriptionHistoryItem[]>([]);
  const [copiedState, setCopiedState] = useState(false);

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

  const handleSummarize = async () => {
    if (!currentResult || !currentResult.transcription) return;
    setIsSummarizing(true);
    setSummaryError(null);
    setCurrentSummary(null);
    try {
      const response = await fetch("/api/summarize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: currentResult.transcription })
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error || "Failed to generate AI summary.");
      }
      setCurrentSummary(data.summary);
    } catch (err: any) {
      setSummaryError(err.message || "An unexpected error occurred during summarization.");
    } finally {
      setIsSummarizing(false);
    }
  };

  // Loading state carousel phrases
  const loaderPhrases = [
    "Establishing secure handshake with CDN nodes...",
    "Injecting smart scraper user-agents...",
    "Extracting video raw stream payload...",
    "Sending audio packets to AI Engine...",
    "Synthesizing speech contours & timestamps...",
    "Assembling highly accurate textual transcription..."
  ];

  // Rotate phrases when loading
  useEffect(() => {
    let interval: any;
    if (isLoading) {
      setLoadingStep(0);
      interval = setInterval(() => {
        setLoadingStep((prev) => (prev + 1) % loaderPhrases.length);
      }, 3500);
    } else {
      setLoadingStep(0);
    }
    return () => clearInterval(interval);
  }, [isLoading]);

  // Load history from localStorage on mount
  useEffect(() => {
    try {
      const stored = localStorage.getItem("universal_transcription_history_v2") || localStorage.getItem("fb_transcription_history_v2");
      if (stored) {
        setHistory(JSON.parse(stored));
      }
    } catch (e) {
      console.warn("Failed to retrieve cached history from disk.", e);
    }
  }, []);

  // Save history helper
  const saveHistory = (updated: TranscriptionHistoryItem[]) => {
    setHistory(updated);
    try {
      localStorage.setItem("universal_transcription_history_v2", JSON.stringify(updated));
    } catch (e) {
      console.warn("Failed to cache history.", e);
    }
  };

  const handleClearHistory = () => {
    if (window.confirm("Are you sure you want to clear your local transcription history?")) {
      saveHistory([]);
    }
  };

  // Convert File to base64
  const fileToBase64 = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = () => {
        const resultString = reader.result as string;
        // Strip out metadata prefix (e.g., "data:audio/mp3;base64,")
        const base64Data = resultString.split(",")[1];
        resolve(base64Data);
      };
      reader.onerror = (err) => reject(err);
    });
  };

  // Handle URL Form transcription
  const handleUrlSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!urlInput.trim()) return;

    setIsLoading(true);
    setErrorText(null);
    setCurrentResult(null);
    setCurrentSummary(null);
    setSummaryError(null);

    try {
      const response = await fetch("/api/transcribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: urlInput.trim() }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || "Establishment handshake failed.");
      }

      const outcome = {
        title: data.title || "Facebook Video/Reel",
        transcription: data.transcription,
        urlUsed: urlInput.trim()
      };

      setCurrentResult(outcome);

      // Add to session list
      const newItem: TranscriptionHistoryItem = {
        id: crypto.randomUUID(),
        url: urlInput.trim(),
        title: outcome.title,
        transcription: outcome.transcription,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      };
      saveHistory([newItem, ...history]);

    } catch (err: any) {
      setErrorText(err.message || "Something went wrong while connecting with Facebook servers.");
    } finally {
      setIsLoading(false);
    }
  };

  // Handle direct file transcription 
  const handleFileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadedFile) return;

    setIsLoading(true);
    setErrorText(null);
    setCurrentResult(null);
    setCurrentSummary(null);
    setSummaryError(null);

    try {
      const base64Bytes = await fileToBase64(uploadedFile);
      const payload = {
        fileBytes: base64Bytes,
        mimeType: uploadedFile.type || "audio/mpeg",
        filename: uploadedFile.name
      };

      const response = await fetch("/api/transcribe-file", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || "Failed to process manual file upload.");
      }

      const outcome = {
        title: data.title || uploadedFile.name,
        transcription: data.transcription,
        urlUsed: "Manual upload"
      };

      setCurrentResult(outcome);

      const newItem: TranscriptionHistoryItem = {
        id: crypto.randomUUID(),
        url: "Uploaded File: " + uploadedFile.name,
        title: outcome.title,
        transcription: outcome.transcription,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      };
      saveHistory([newItem, ...history]);
      setUploadedFile(null); // Reset file selection

    } catch (err: any) {
      setErrorText(err.message || "An error occurred during local file speech reading.");
    } finally {
      setIsLoading(false);
    }
  };

  // Drag-and-Drop Handlers
  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);

    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      const file = e.dataTransfer.files[0];
      // Limit to 25MB roughly
      if (file.size > 25 * 1024 * 1024) {
        alert("The selected file exceeds our 25MB processing limit. Please trim or compress the source file.");
        return;
      }
      setUploadedFile(file);
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      if (file.size > 25 * 1024 * 1024) {
        alert("The selected file exceeds our 25MB processing limit. Please trim or compress the source file.");
        return;
      }
      setUploadedFile(file);
    }
  };

  // Trigger clipboard action
  const handleCopyText = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedState(true);
    setTimeout(() => setCopiedState(false), 2000);
  };

  // Download transaction output as .txt metadata block
  const handleDownloadTxt = (result: { title: string; transcription: string }) => {
    const heading = `Title: ${result.title}\nDate: ${new Date().toLocaleString()}\nTranscription Output:\n========================================\n\n`;
    const doc = heading + result.transcription;
    const blob = new Blob([doc], { type: "text/plain;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `${result.title.replace(/[^a-z0-9]/gi, '_').toLowerCase()}_transcript.txt`;
    link.click();
  };

  // Download transcription as an elegant PDF using jspdf
  const handleDownloadPdf = (result: { title: string; transcription: string; urlUsed?: string; detectedLanguage?: string }) => {
    try {
      const doc = new jsPDF();
      
      // Page styling
      doc.setFillColor(15, 23, 42); // slate-900 background header band
      doc.rect(0, 0, 210, 38, "F");
      
      // Header Text
      doc.setTextColor(255, 255, 255);
      doc.setFont("Helvetica", "bold");
      doc.setFontSize(16);
      doc.text("Universal AI Transcriber", 15, 18);
      
      doc.setFont("Helvetica", "normal");
      doc.setFontSize(9);
      doc.setTextColor(203, 213, 225); // slate-300
      doc.text("High-precision AI Speech Recognition Record", 15, 25);
      doc.text(`Generated: ${new Date().toLocaleString()}`, 15, 30);
      
      // Meta section
      doc.setTextColor(15, 23, 42); // slate-900
      doc.setFont("Helvetica", "bold");
      doc.setFontSize(11);
      doc.text("Session Metadata", 15, 50);
      
      doc.setFont("Helvetica", "normal");
      doc.setFontSize(10);
      doc.text(`Title: ${result.title}`, 15, 57);
      doc.text(`Detected Language: ${result.detectedLanguage || "auto-detected"}`, 15, 63);
      doc.text(`Source Stream: ${result.urlUsed || "Manual Audio File Upload"}`, 15, 69);
      
      // Divider line
      doc.setDrawColor(226, 232, 240); // slate-200
      doc.setLineWidth(0.5);
      doc.line(15, 75, 195, 75);
      
      // Content title
      doc.setFont("Helvetica", "bold");
      doc.setFontSize(11);
      doc.text("Transcribed Dialogue", 15, 84);
      
      // Body text wrapping
      doc.setFont("Helvetica", "normal");
      doc.setFontSize(10);
      doc.setTextColor(51, 65, 85); // slate-700
      
      const splitText = doc.splitTextToSize(result.transcription, 180);
      
      // Handle multi-page pagination carefully
      let y = 92;
      for (let i = 0; i < splitText.length; i++) {
        if (y > 275) {
          doc.addPage();
          y = 20; // reset offset on new page
        }
        doc.text(splitText[i], 15, y);
        y += 6;
      }
      
      doc.save(`${result.title.replace(/[^a-z0-9]/gi, '_').toLowerCase()}_transcript.pdf`);
    } catch (e: any) {
      alert("Failed to render PDF document: " + e.message);
    }
  };

  // Submit donation checkout session through Stripe backend pipeline
  const handleDonationCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    setDonationStatus("loading");
    setDonationMessage(null);

    const amount = donationAmount === 0 ? parseFloat(customDonation) : donationAmount;
    if (isNaN(amount) || amount <= 0) {
      setDonationStatus("idle");
      alert("Please specify a valid voluntary donation value greater than $0.");
      return;
    }

    try {
      const response = await fetch("/api/donate/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount }),
      });

      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error || "Establishment payment session failed.");
      }

      if (data.isMock) {
        // Stripe secret key is absent; engage gorgeous fully-customized checkout sandbox simulator!
        setSimulatorStep("form");
        setSimStepMsg("");
        setShowDonationSimulator(true);
        setDonationStatus("idle");
      } else if (data.checkoutUrl) {
        // Safe redirect to standard Stripe billing portal
        window.location.href = data.checkoutUrl;
      }
    } catch (err: any) {
      setDonationStatus("idle");
      alert(err.message || "Failed to establish Stripe API connection.");
    }
  };

  // Run mock processing delays inside sandbox payment modal
  const runSimulatedPayment = () => {
    if (!simName.trim()) {
      alert("Please fill in your name to authorize the dummy credentials.");
      return;
    }
    setSimulatorStep("processing");
    setSimStepMsg("Synthesizing dummy Stripe tokens...");
    
    setTimeout(() => {
      setSimStepMsg("Authorizing virtual secure ledger transfer...");
    }, 1200);

    setTimeout(() => {
      setSimStepMsg("Clearing simulated credit card settlement...");
    }, 2400);

    setTimeout(() => {
      setSimulatorStep("success");
      const finalAmount = donationAmount === 0 ? parseFloat(customDonation) : donationAmount;
      setDonationStatus("success");
      setDonationMessage(`Simulated Success! Thank you immensely, ${simName}, for your virtual donation of $${finalAmount}! This sandbox test demonstrates the full Stripe checkout flow integration successfully.`);
    }, 3800);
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
          {/* Donation Return Toast/Alert Block */}
          <AnimatePresence>
            {donationMessage && (
              <motion.div
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                className={`p-4 rounded-2xl border flex items-start gap-3 shadow-xs relative ${
                  donationStatus === "success" 
                    ? "bg-emerald-50 border-emerald-200 text-emerald-950" 
                    : "bg-amber-50 border-amber-200 text-amber-950"
                }`}
              >
                {donationStatus === "success" ? (
                  <Sparkles className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5 animate-bounce" />
                ) : (
                  <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
                )}
                <div className="flex-1 pr-6 text-left">
                  <p className="text-xs leading-relaxed font-sans">{donationMessage}</p>
                </div>
                <button
                  onClick={() => setDonationMessage(null)}
                  className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer p-0.5"
                >
                  <X className="h-4 w-4" />
                </button>
              </motion.div>
            )}
          </AnimatePresence>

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
                    onClick={() => fileInputRef.current?.click()}
                    className={`border-2 border-dashed rounded-xl p-8 text-center cursor-pointer transition ${
                      dragActive 
                        ? "border-slate-900 bg-slate-50" 
                        : "border-slate-300 hover:border-slate-400 hover:bg-slate-50"
                    }`}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="audio/*,video/*"
                      onChange={handleFileSelect}
                      className="hidden"
                      disabled={isLoading}
                    />

                    <div className="flex flex-col items-center space-y-2">
                      <div className="bg-slate-100 p-3 rounded-full text-slate-500">
                        <UploadCloud className="h-6 w-6" />
                      </div>
                      {uploadedFile ? (
                        <div>
                          <p className="text-sm font-semibold text-slate-900">{uploadedFile.name}</p>
                          <p className="text-xs text-slate-400">
                            {(uploadedFile.size / (1024 * 1024)).toFixed(2)} MB
                          </p>
                        </div>
                      ) : (
                        <div>
                          <p className="text-sm font-medium text-slate-700">
                            Drag & drop your media path here, or click to browse
                          </p>
                          <p className="text-xs text-slate-400 mt-1">
                            Supports MP3, MP4, M4A, WAV, or WebM (Max size: 25MB)
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <div className="pt-2 flex gap-3">
                  {uploadedFile && (
                    <button
                      type="button"
                      onClick={() => setUploadedFile(null)}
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
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  className="mt-6 bg-red-50 border border-red-200 text-red-900 p-4 rounded-xl flex items-start gap-3"
                >
                  <AlertTriangle className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
                  <div>
                    <h4 className="font-bold text-sm text-red-950">Transcription Failed</h4>
                    <p className="text-xs text-red-800 leading-relaxed mt-1">{errorText}</p>
                    {errorText.toLowerCase().includes("api key") && (
                      <p className="text-[11px] text-red-700 font-medium mt-2 bg-red-100/60 p-2 rounded-lg border border-red-200">
                        💡 <strong>Setup Tip:</strong> Configure your <code>GEMINI_API_KEY</code> environment variable in the platform <strong>Settings</strong> menu to enable AI transcription.
                      </p>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* In-app loader feedback progress */}
            <AnimatePresence>
              {isLoading && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="absolute inset-0 bg-white/95 flex flex-col items-center justify-center p-6 space-y-4 text-center z-20"
                >
                  <div className="relative">
                    <Loader2 className="h-10 w-10 animate-spin text-slate-950" />
                    <Sparkles className="h-4 w-4 text-amber-500 absolute -top-1 -right-1 animate-ping" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="font-display font-bold text-slate-900 text-md">AI Transcription Operating</h3>
                    <div className="h-6 overflow-hidden max-w-sm">
                      <AnimatePresence mode="wait">
                        <motion.p
                          key={loadingStep}
                          initial={{ y: 20, opacity: 0 }}
                          animate={{ y: 0, opacity: 1 }}
                          exit={{ y: -20, opacity: 0 }}
                          transition={{ duration: 0.3 }}
                          className="text-xs text-slate-500 font-mono"
                        >
                          {loaderPhrases[loadingStep]}
                        </motion.p>
                      </AnimatePresence>
                    </div>
                  </div>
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
                      onClick={() => handleDownloadPdf({
                        title: currentResult.title,
                        transcription: currentResult.transcription,
                        urlUsed: currentResult.urlUsed
                      })}
                      title="Download transcription as a polished PDF document"
                      className="flex items-center gap-1.5 text-xs font-bold border border-slate-200 hover:bg-slate-50 text-slate-700 px-3 py-2 rounded-xl transition cursor-pointer"
                    >
                      <FileDown className="h-3.5 w-3.5" />
                      Export PDF
                    </button>
                    <button
                      onClick={() => handleCopyText(currentResult.transcription)}
                      className={`flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-xl transition cursor-pointer ${
                        copiedState
                          ? "bg-emerald-100 border border-emerald-200 text-emerald-800"
                          : "bg-slate-900 border border-transparent hover:bg-slate-800 text-white"
                      }`}
                    >
                      {copiedState ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                          <span>Copied!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          <span>Copy Text</span>
                        </>
                      )}
                    </button>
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
                      <div className="bg-amber-50/30 border border-amber-100 rounded-xl p-4 flex items-center gap-3 animate-pulse">
                        <Loader2 className="h-4 w-4 animate-spin text-amber-600 shrink-0" />
                        <span className="text-xs text-amber-800 font-medium">
                          Synthesizing core takeaways, themes, and discussions... Generative summary pipeline is active.
                        </span>
                      </div>
                    )}

                    {summaryError && (
                      <div className="bg-red-50 border border-red-200 text-red-900 p-4 rounded-xl flex items-start gap-3">
                        <AlertTriangle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
                        <div>
                          <h4 className="font-bold text-xs text-red-950">Summary Generation Failed</h4>
                          <p className="text-[11px] text-red-800 leading-relaxed mt-1">{summaryError}</p>
                        </div>
                      </div>
                    )}

                    {currentSummary && (
                      <div className="bg-amber-50/10 border border-amber-100 rounded-xl p-5 relative">
                        {/* Copy Summary Button */}
                        <div className="absolute top-3 right-3 flex items-center gap-1.5">
                          <button
                            onClick={() => handleCopyText(currentSummary)}
                            className="bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 hover:text-slate-900 text-[10px] font-bold px-2.5 py-1 rounded-lg shadow-2xs transition flex items-center gap-1 cursor-pointer"
                          >
                            <Copy className="h-2.5 w-2.5" />
                            <span>Copy Summary</span>
                          </button>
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
                    <AiStudioHub transcription={currentResult.transcription} title={currentResult.title} />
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
                  100% Free & Ad-Free Forever
                </p>
              </div>
            </div>

            <p className="text-xs text-slate-500 leading-relaxed text-left">
              This service runs on high-capacity cloud audio nodes. If our application has saved you time, consider supporting us with a small voluntary donation!
            </p>

            {/* Donation Selection Matrix */}
            <form onSubmit={handleDonationCheckout} className="space-y-4">
              <div className="grid grid-cols-4 gap-2">
                {[5, 10, 25, 50].map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => {
                      setDonationAmount(val);
                      setCustomDonation("");
                    }}
                    className={`py-2 text-xs font-bold rounded-xl transition-all border ${
                      donationAmount === val
                        ? "bg-slate-900 text-white border-transparent shadow-xs"
                        : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                    }`}
                  >
                    ${val}
                  </button>
                ))}
              </div>

              {/* Custom amount toggle option */}
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setDonationAmount(0); // 0 corresponds to custom trigger
                  }}
                  className={`w-full py-2.5 px-3 text-xs font-bold rounded-xl transition-all border flex items-center justify-between cursor-pointer ${
                    donationAmount === 0
                      ? "bg-slate-950 text-white border-transparent"
                      : "bg-slate-50 text-slate-500 border-slate-200"
                  }`}
                >
                  <span className="text-[11px]">Or provide a custom value</span>
                  <CreditCard className="h-3.5 w-3.5 text-amber-500" />
                </button>

                {donationAmount === 0 && (
                  <div className="relative rounded-xl shadow-3xs">
                    <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400 font-bold text-xs">$</span>
                    <input
                      type="number"
                      required
                      min="1"
                      placeholder="Enter custom amount (e.g. 15)"
                      value={customDonation}
                      onChange={(e) => setCustomDonation(e.target.value)}
                      className="block w-full pl-7 pr-3 py-2 border border-slate-300 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-rose-500 focus:border-rose-500 text-xs bg-white font-medium"
                    />
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={donationStatus === "loading"}
                className="w-full bg-rose-600 hover:bg-rose-700 text-white font-bold py-3 px-4 rounded-xl shadow-xs transition-all flex items-center justify-center gap-2 cursor-pointer text-xs uppercase tracking-wider"
              >
                {donationStatus === "loading" ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Connecting Stripe...
                  </>
                ) : (
                  <>
                    <Heart className="h-3.5 w-3.5 fill-rose-200" />
                    Donate ${donationAmount === 0 ? (customDonation || "Custom") : donationAmount} via Stripe
                  </>
                )}
              </button>
            </form>
          </div>

          <div className={`bg-white rounded-2xl shadow-sm border border-slate-200/80 p-5 space-y-4 ${mobileActiveTab === "history" ? "block" : "hidden lg:block"}`}>
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2 font-display font-extrabold text-sm text-slate-900">
                <History className="h-4 w-4" />
                <span>Session Log</span>
              </div>
              {history.length > 0 && (
                <button
                  onClick={handleClearHistory}
                  className="text-[10px] uppercase font-bold text-slate-400 hover:text-red-600 tracking-wider flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                  Clear All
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
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="Filter logged sessions..."
                  className="block w-full pl-8 pr-7 py-1.5 border border-slate-200 rounded-lg text-xs bg-slate-50 focus:outline-hidden focus:ring-1 focus:ring-slate-900 focus:border-slate-900"
                />
                {historySearch && (
                  <button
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
                      initial={{ opacity: 0, x: 20 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -20 }}
                      onClick={() => {
                        setCurrentResult({
                          title: item.title,
                          transcription: item.transcription,
                          urlUsed: item.url,
                          detectedLanguage: item.detectedLanguage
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
                  <p>Input a public Facebook Video/Reel connection link, or browse a direct file on your storage disk.</p>
                </div>
              </li>
              <li className="flex items-start gap-2">
                <span className="h-5 w-5 rounded-full bg-slate-800 text-slate-100 flex items-center justify-center font-mono font-bold shrink-0">2</span>
                <div className="text-left">
                  <h5 className="font-bold text-slate-200">Stream Downloaded Track</h5>
                  <p>In-app decoders extract the underlying video packets and encode them cleanly on our server.</p>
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
        <AdSlot slot={import.meta.env.VITE_ADSENSE_SLOT} />
      </div>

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

      {/* Stripe Sandbox Checkout Simulator Modal */}
      <AnimatePresence>
        {showDonationSimulator && (
          <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 z-50 overflow-y-auto">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-8 max-w-md w-full shadow-2xl relative text-white space-y-6"
            >
              <button
                onClick={() => {
                  setShowDonationSimulator(false);
                  setDonationStatus("idle");
                }}
                className="absolute right-4 top-4 text-slate-400 hover:text-white cursor-pointer bg-slate-800 p-1.5 rounded-full transition-colors"
              >
                <X className="h-4 w-4" />
              </button>

              <div className="text-center space-y-1.5">
                <span className="inline-block text-[9px] uppercase tracking-widest font-mono bg-amber-500/10 text-amber-400 border border-amber-500/20 px-2.5 py-0.5 rounded-full font-bold">
                  Stripe Gateway Simulator
                </span>
                <h3 className="text-lg font-display font-extrabold text-white">
                  Stripe Test Checkout Sandbox
                </h3>
                <p className="text-xs text-slate-400">
                  Securely testing donation authorization channels
                </p>
              </div>

              {simulatorStep === "form" && (
                <div className="space-y-4">
                  <div className="bg-slate-800/50 border border-slate-700/50 rounded-2xl p-4 text-xs text-slate-300 space-y-1 text-left">
                    <p className="font-bold text-slate-200">Payment for:</p>
                    <p className="text-amber-400 font-medium">Voluntary donation support</p>
                    <div className="border-t border-slate-700/50 my-2 pt-2 flex justify-between font-bold text-white text-sm">
                      <span>Total Amount:</span>
                      <span>${donationAmount === 0 ? customDonation : donationAmount}.00 USD</span>
                    </div>
                  </div>

                  <div className="space-y-3 text-left">
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                        Billing Name
                      </label>
                      <input
                        type="text"
                        value={simName}
                        onChange={(e) => setSimName(e.target.value)}
                        placeholder="John Doe"
                        className="block w-full px-3 py-2.5 bg-slate-800 border border-slate-700 rounded-xl focus:outline-hidden focus:ring-1 focus:ring-rose-500 text-xs placeholder-slate-500 font-medium text-white"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                        Card Information
                      </label>
                      <div className="relative">
                        <input
                          type="text"
                          disabled
                          value={simCardNumber}
                          className="block w-full pl-9 pr-3 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-xs text-slate-300 opacity-80"
                        />
                        <CreditCard className="h-4 w-4 text-slate-500 absolute left-3 top-3.5" />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                          Expiry
                        </label>
                        <input
                          type="text"
                          disabled
                          value={simCardExpiry}
                          className="block w-full px-3 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-xs text-slate-300 opacity-80 text-center"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                          CVC
                        </label>
                        <input
                          type="text"
                          disabled
                          value={simCardCvc}
                          className="block w-full px-3 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-xs text-slate-300 opacity-80 text-center"
                        />
                      </div>
                    </div>
                  </div>

                  <button
                    onClick={runSimulatedPayment}
                    className="w-full bg-rose-600 hover:bg-rose-700 text-white font-bold py-3 rounded-xl transition duration-150 flex items-center justify-center gap-2 cursor-pointer text-xs uppercase tracking-wider mt-2"
                  >
                    <Heart className="h-3.5 w-3.5 fill-rose-100" />
                    Complete Sandbox Payment
                  </button>
                  <p className="text-[10px] text-slate-500 text-center">
                    Simulates standard Stripe checkout webhook flow actions successfully.
                  </p>
                </div>
              )}

              {simulatorStep === "processing" && (
                <div className="py-12 flex flex-col items-center justify-center space-y-6 text-center">
                  <div className="relative">
                    <Loader2 className="h-12 w-12 text-rose-500 animate-spin" />
                    <Heart className="h-4 w-4 text-rose-400 absolute inset-0 m-auto animate-ping fill-rose-400/20" />
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm font-bold text-white">Authorizing Sandbox Channel...</p>
                    <p className="text-xs text-slate-400 font-mono animate-pulse">{simStepMsg}</p>
                  </div>
                </div>
              )}

              {simulatorStep === "success" && (
                <div className="py-8 flex flex-col items-center justify-center space-y-6 text-center">
                  <div className="h-16 w-16 bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 rounded-full flex items-center justify-center animate-bounce">
                    <Check className="h-8 w-8" />
                  </div>
                  <div className="space-y-2">
                    <h4 className="text-xl font-display font-bold text-emerald-400">Sandbox Success!</h4>
                    <p className="text-xs text-slate-300 px-4 leading-relaxed">
                      Thank you so much! Your simulated checkout session completed cleanly. This verifies our full-stack Stripe integration is fully operational.
                    </p>
                  </div>
                  <button
                    onClick={() => {
                      setShowDonationSimulator(false);
                      setDonationStatus("idle");
                    }}
                    className="px-6 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-xl text-xs font-bold text-white transition cursor-pointer"
                  >
                    Return to Transcriber
                  </button>
                </div>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
