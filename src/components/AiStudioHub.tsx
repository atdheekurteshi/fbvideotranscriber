import {ConfirmedCopy} from './ConfirmedCopy';
import {createClipboardTask} from '../lib/clipboardTask';
import {createAudioAttempt} from '../lib/audioLifecycle';
import NarrationPlayer from './NarrationPlayer';
import {readTtsResponse} from '../lib/ttsAudio';
import {readToolResponse} from '../lib/textTools';
import React, { useState, useRef, useEffect } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  Sparkles,
  Languages,
  MessageSquare,
  BarChart2,
  ListOrdered,
  Volume2,
  Loader2,
  Play,
  Send,
  RefreshCw,
  Share2,
  Bot,
  User,
  Quote,
  Target,
  Smile,
  ChevronDown
} from "lucide-react";

interface AiStudioHubProps {
  key?: string;
  transcription: string;
  title: string;
  clipboardTask: ReturnType<typeof createClipboardTask>;
  copyScope: unknown;
}

export default function AiStudioHub({ transcription, title, clipboardTask, copyScope }: AiStudioHubProps) {
  const [activeTab, setActiveTab] = useState<
    "social" | "translate" | "chat" | "insights" | "chapters" | "voice"
  >("social");

  const busy=useRef(new Set<string>());
  const [chatError,setChatError]=useState<string|null>(null);
  // 1. Social Content State
  const [socialContent, setSocialContent] = useState<string | null>(null);
  const [isGeneratingSocial, setIsGeneratingSocial] = useState(false);
  const [socialError, setSocialError] = useState<string | null>(null);

  // 2. Translation State
  const [targetLang, setTargetLang] = useState("Spanish");
  const [translatedText, setTranslatedText] = useState<string | null>(null);
  const [isTranslating, setIsTranslating] = useState(false);
  const [translateError, setTranslateError] = useState<string | null>(null);

  // 3. Chat State
  const [chatQuestion, setChatQuestion] = useState("");
  const [chatMessages, setChatMessages] = useState<
    { role: "user" | "assistant"; content: string }[]
  >([]);
  const [isSendingChat, setIsSendingChat] = useState(false);

  // 4. Insights State
  const [insightsData, setInsightsData] = useState<{
    sentiment?: string;
    targetAudience?: string;
    keyTopics?: string[];
    keyQuotes?: string[];
    actionableTakeaways?: string[];
  } | null>(null);
  const [isAnalyzingInsights, setIsAnalyzingInsights] = useState(false);
  const [insightsError, setInsightsError] = useState<string | null>(null);

  // 5. Chapters State
  const [chaptersText, setChaptersText] = useState<string | null>(null);
  const [isExtractingChapters, setIsExtractingChapters] = useState(false);
  const [chaptersError, setChaptersError] = useState<string | null>(null);

  // 6. Voice TTS State
  const voiceAttempt=useRef(createAudioAttempt());
  useEffect(()=>()=>{voiceAttempt.current.cancel();},[]);
  const [selectedVoice, setSelectedVoice] = useState("Kore");
  const [audioVoice,setAudioVoice]=useState<string|null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [isSynthesizingVoice, setIsSynthesizingVoice] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  // Generate Social Content
  const handleGenerateSocial = async () => {
    if(busy.current.has('social'))return;busy.current.add('social');
    setIsGeneratingSocial(true);
    setSocialError(null);
    try {
      const res = await fetch("/api/ai/social-content", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: transcription, title })
      });
      const value = await readToolResponse(res,'social');
      setSocialContent(value);
    } catch (err: any) {
      setSocialError(err.message);
    } finally {
      busy.current.delete('social');
      setIsGeneratingSocial(false);
    }
  };

  // Translate
  const handleTranslate = async () => {
    if(busy.current.has('translate'))return;busy.current.add('translate');
    setIsTranslating(true);
    setTranslateError(null);
    try {
      const res = await fetch("/api/ai/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: transcription, targetLanguage: targetLang })
      });
      const value = await readToolResponse(res,'translate');
      setTranslatedText(value);
    } catch (err: any) {
      setTranslateError(err.message);
    } finally {
      busy.current.delete('translate');
      setIsTranslating(false);
    }
  };

  // Send Chat Question
  const handleSendChat = async (q?: string) => {
    if(busy.current.has('chat'))return;busy.current.add('chat');
    const questionToUse = q || chatQuestion;
    if (!questionToUse.trim()){busy.current.delete('chat');return;}
    setChatQuestion(questionToUse);setChatError(null);

    const newMessages = [...chatMessages, { role: "user" as const, content: questionToUse }];

    setIsSendingChat(true);

    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transcription,
          question: questionToUse,
          history: chatMessages.slice(-20)
        })
      });
      const value = await readToolResponse(res,'chat');
      setChatMessages([...newMessages, { role: "assistant", content: value }]);setChatQuestion("");
    } catch (err: any) {
      setChatError(err.message);
    } finally {
      busy.current.delete('chat');
      setIsSendingChat(false);
    }
  };

  // Analyze Insights
  const handleAnalyzeInsights = async () => {
    if(busy.current.has('insights'))return;busy.current.add('insights');
    setIsAnalyzingInsights(true);
    setInsightsError(null);
    try {
      const res = await fetch("/api/ai/insights", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: transcription })
      });
      const value = await readToolResponse(res,'insights');
      setInsightsData(value);
    } catch (err: any) {
      setInsightsError(err.message);
    } finally {
      busy.current.delete('insights');
      setIsAnalyzingInsights(false);
    }
  };

  // Extract Chapters
  const handleExtractChapters = async () => {
    if(busy.current.has('chapters'))return;busy.current.add('chapters');
    setIsExtractingChapters(true);
    setChaptersError(null);
    try {
      const res = await fetch("/api/ai/chapters", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: transcription })
      });
      const value = await readToolResponse(res,'chapters');
      setChaptersText(value);
    } catch (err: any) {
      setChaptersError(err.message);
    } finally {
      busy.current.delete('chapters');
      setIsExtractingChapters(false);
    }
  };

  // Synthesize Voice TTS
  const handleSynthesizeVoice = async () => {
    if(!transcription.trim() || transcription.length>1500 || busy.current.has('voice'))return;busy.current.add('voice');
    const attempt=voiceAttempt.current.begin();
    setIsSynthesizingVoice(true);
    setVoiceError(null);
    try {
      const res = await fetch("/api/ai/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: transcription, voice: selectedVoice }),
        signal: attempt.signal
      });
      const audio=await readTtsResponse(res);
      if(attempt.current()){setAudioUrl(audio.url);setAudioVoice(audio.voice);}
    } catch (err: any) {
      if(attempt.current())setVoiceError("Voice generation was not completed. Previous audio, if any, is kept. Try again.");
    } finally {
      if(attempt.current()){busy.current.delete('voice');setIsSynthesizingVoice(false);}
    }
  };

  const languagesList = [
    "Spanish", "French", "German", "Italian", "Portuguese",
    "Japanese", "Chinese (Mandarin)", "Arabic", "Hindi", "Turkish",
    "Dutch", "Korean", "Russian", "Polish", "Swedish", "Greek", "Vietnamese"
  ];

  return (
    <div className="bg-gradient-to-br from-slate-900 via-slate-900 to-slate-950 text-white rounded-2xl p-6 md:p-8 shadow-xl border border-slate-800 space-y-6">
      {chatError&&<p role="alert">{chatError}</p>}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-5">
        <div className="flex items-center gap-2.5">
          <div className="bg-amber-500/10 p-2 rounded-xl border border-amber-500/20 text-amber-400">
            <Sparkles className="h-5 w-5 animate-pulse" />
          </div>
          <div>
            <h3 className="font-display font-extrabold text-lg text-white tracking-tight flex items-center gap-2">
              Gemini AI Super-Suite
            </h3>
            <p className="text-xs text-slate-400">
              Transform your transcript into social posts, translations, Q&A chat, voice audio, & analytics.
            </p>
          </div>
        </div>
      </div>

      {/* Feature Navigation Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none">
        <button
          onClick={() => setActiveTab("social")}
          className={`px-3.5 py-2.5 min-h-[44px] rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shrink-0 cursor-pointer ${
            activeTab === "social"
              ? "bg-amber-500 text-slate-950 shadow-md font-extrabold"
              : "bg-slate-800/80 text-slate-300 hover:bg-slate-800 hover:text-white border border-slate-700/60"
          }`}
        >
          <Share2 className="h-3.5 w-3.5" />
          Social Content Studio
        </button>

        <button
          onClick={() => setActiveTab("translate")}
          className={`px-3.5 py-2.5 min-h-[44px] rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shrink-0 cursor-pointer ${
            activeTab === "translate"
              ? "bg-amber-500 text-slate-950 shadow-md font-extrabold"
              : "bg-slate-800/80 text-slate-300 hover:bg-slate-800 hover:text-white border border-slate-700/60"
          }`}
        >
          <Languages className="h-3.5 w-3.5" />
          AI Translation
        </button>

        <button
          onClick={() => setActiveTab("chat")}
          className={`px-3.5 py-2.5 min-h-[44px] rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shrink-0 cursor-pointer ${
            activeTab === "chat"
              ? "bg-amber-500 text-slate-950 shadow-md font-extrabold"
              : "bg-slate-800/80 text-slate-300 hover:bg-slate-800 hover:text-white border border-slate-700/60"
          }`}
        >
          <MessageSquare className="h-3.5 w-3.5" />
          Chat with Video
        </button>

        <button
          onClick={() => setActiveTab("insights")}
          className={`px-3.5 py-2.5 min-h-[44px] rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shrink-0 cursor-pointer ${
            activeTab === "insights"
              ? "bg-amber-500 text-slate-950 shadow-md font-extrabold"
              : "bg-slate-800/80 text-slate-300 hover:bg-slate-800 hover:text-white border border-slate-700/60"
          }`}
        >
          <BarChart2 className="h-3.5 w-3.5" />
          Deep Insights
        </button>

        <button
          onClick={() => setActiveTab("chapters")}
          className={`px-3.5 py-2.5 min-h-[44px] rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shrink-0 cursor-pointer ${
            activeTab === "chapters"
              ? "bg-amber-500 text-slate-950 shadow-md font-extrabold"
              : "bg-slate-800/80 text-slate-300 hover:bg-slate-800 hover:text-white border border-slate-700/60"
          }`}
        >
          <ListOrdered className="h-3.5 w-3.5" />
          Smart Chapters
        </button>

        <button
          onClick={() => setActiveTab("voice")}
          className={`px-3.5 py-2.5 min-h-[44px] rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shrink-0 cursor-pointer ${
            activeTab === "voice"
              ? "bg-amber-500 text-slate-950 shadow-md font-extrabold"
              : "bg-slate-800/80 text-slate-300 hover:bg-slate-800 hover:text-white border border-slate-700/60"
          }`}
        >
          <Volume2 className="h-3.5 w-3.5" />
          Voice TTS Studio
        </button>
      </div>

      {/* Tab Panels */}
      <div className="pt-2">
        {/* TAB 1: SOCIAL CONTENT */}
        {activeTab === "social" && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-800/50 p-4 rounded-xl border border-slate-800">
              <div>
                <h4 className="text-sm font-bold text-white">Social Media Post Generator</h4>
                <p className="text-xs text-slate-400">
                  Instantly craft formatted Facebook/Instagram captions, X threads, LinkedIn posts, and YouTube descriptions.
                </p>
              </div>
              <button
                onClick={handleGenerateSocial}
                disabled={isGeneratingSocial}
                className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold px-4 py-2.5 rounded-xl text-xs transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 shrink-0"
              >
                {isGeneratingSocial ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Generating Posts...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5 fill-slate-950" />
                    <span>Generate All Posts</span>
                  </>
                )}
              </button>
            </div>

            {socialError && (
              <div className="bg-red-500/10 border border-red-500/30 text-red-300 p-3 rounded-xl text-xs">
                {socialError}
              </div>
            )}

            {socialContent && (
              <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-5 space-y-4 relative">
                <ConfirmedCopy text={socialContent} scope={copyScope} task={clipboardTask} label="Copy posts" className="min-h-[44px] bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold px-3 py-2 rounded-lg disabled:opacity-50" />
                <div className="prose prose-invert prose-sm text-slate-300 text-xs leading-relaxed max-h-[400px] overflow-y-auto pr-2 whitespace-pre-wrap">
                  {socialContent}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: TRANSLATION */}
        {activeTab === "translate" && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-800/50 p-4 rounded-xl border border-slate-800">
              <div className="flex-1 space-y-1">
                <h4 className="text-sm font-bold text-white">Multilingual AI Translator</h4>
                <p className="text-xs text-slate-400">
                  Translate the transcript into over 15+ world languages while maintaining audio nuance.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <div className="relative">
                  <select
                    value={targetLang}
                    onChange={(e) => setTargetLang(e.target.value)}
                    className="bg-slate-900 border border-slate-700 text-white text-xs font-bold rounded-xl px-3 py-2.5 pr-8 focus:outline-none focus:border-amber-500 appearance-none cursor-pointer"
                  >
                    {languagesList.map((lang) => (
                      <option key={lang} value={lang}>
                        {lang}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="h-3.5 w-3.5 text-slate-400 absolute right-2.5 top-3 pointer-events-none" />
                </div>
                <button
                  onClick={handleTranslate}
                  disabled={isTranslating}
                  className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold px-4 py-2.5 rounded-xl text-xs transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 shrink-0"
                >
                  {isTranslating ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Translating...</span>
                    </>
                  ) : (
                    <>
                      <Languages className="h-3.5 w-3.5" />
                      <span>Translate</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {translateError && (
              <div className="bg-red-500/10 border border-red-500/30 text-red-300 p-3 rounded-xl text-xs">
                {translateError}
              </div>
            )}

            {translatedText && (
              <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-5 space-y-3 relative">
                <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                  <span className="text-xs font-bold text-amber-400 uppercase tracking-wider">
                    {targetLang} Translation
                  </span>
                  <ConfirmedCopy text={translatedText} scope={copyScope} task={clipboardTask} label="Copy translation" className="min-h-[44px] bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold px-3 py-2 rounded-lg disabled:opacity-50" />
                </div>
                <p className="text-slate-200 text-xs leading-relaxed whitespace-pre-wrap max-h-[350px] overflow-y-auto pr-2">
                  {translatedText}
                </p>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: CHAT WITH TRANSCRIPT */}
        {activeTab === "chat" && (
          <div className="space-y-4">
            <div className="bg-slate-800/50 p-4 rounded-xl border border-slate-800 space-y-3">
              <h4 className="text-sm font-bold text-white flex items-center gap-2">
                <Bot className="h-4 w-4 text-amber-400" />
                Ask Anything About This Video
              </h4>
              <p className="text-xs text-slate-400">
                Ask specific questions, request targeted quotes, or verify facts directly from the transcript.
              </p>

              {/* Sample Prompts */}
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-[10px] font-bold text-slate-500 uppercase">Suggested:</span>
                <button
                  onClick={() => handleSendChat("What is the main point of this video?")}
                  className="bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 text-[11px] px-2.5 py-1 rounded-lg transition"
                >
                  Main Point?
                </button>
                <button
                  onClick={() => handleSendChat("Summarize the key quote from the speaker.")}
                  className="bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 text-[11px] px-2.5 py-1 rounded-lg transition"
                >
                  Key Quote?
                </button>
                <button
                  onClick={() => handleSendChat("List all actionable steps mentioned.")}
                  className="bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 text-[11px] px-2.5 py-1 rounded-lg transition"
                >
                  Action Steps?
                </button>
              </div>
            </div>

            {/* Chat History Box */}
            <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 min-h-[220px] max-h-[350px] overflow-y-auto space-y-3">
              {chatMessages.length === 0 ? (
                <div className="text-center py-10 space-y-2 text-slate-500">
                  <MessageSquare className="h-8 w-8 mx-auto text-slate-600" />
                  <p className="text-xs">No questions asked yet. Type a question below!</p>
                </div>
              ) : (
                chatMessages.map((msg, idx) => (
                  <div
                    key={idx}
                    className={`flex items-start gap-2.5 ${
                      msg.role === "user" ? "justify-end" : "justify-start"
                    }`}
                  >
                    {msg.role === "assistant" && (
                      <div className="bg-amber-500/20 text-amber-400 p-1.5 rounded-lg border border-amber-500/30 shrink-0 mt-0.5">
                        <Bot className="h-3.5 w-3.5" />
                      </div>
                    )}
                    <div
                      className={`p-3 rounded-xl text-xs max-w-[85%] leading-relaxed ${
                        msg.role === "user"
                          ? "bg-amber-500 text-slate-950 font-medium"
                          : "bg-slate-900 text-slate-200 border border-slate-800"
                      }`}
                    >
                      {msg.content}
                    </div>
                    {msg.role === "user" && (
                      <div className="bg-slate-800 text-slate-300 p-1.5 rounded-lg shrink-0 mt-0.5">
                        <User className="h-3.5 w-3.5" />
                      </div>
                    )}
                  </div>
                ))
              )}
              {isSendingChat && (
                <div className="flex items-center gap-2 text-xs text-amber-400 animate-pulse py-1">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Gemini is thinking...</span>
                </div>
              )}
            </div>

            {/* Input form */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSendChat();
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                disabled={isSendingChat}
                maxLength={2000}
                aria-label="Question about transcript"
                value={chatQuestion}
                onChange={(e) => setChatQuestion(e.target.value)}
                placeholder="Ask any question about the video transcript..."
                className="flex-1 bg-slate-900 border border-slate-700 rounded-xl px-4 py-3 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-500"
              />
              <button
                type="submit"
                disabled={isSendingChat || !chatQuestion.trim()}
                className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold px-4 py-3 rounded-xl text-xs transition flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer shrink-0"
              >
                <Send className="h-3.5 w-3.5" />
                <span>Ask</span>
              </button>
            </form>
          </div>
        )}

        {/* TAB 4: DEEP INSIGHTS */}
        {activeTab === "insights" && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-800/50 p-4 rounded-xl border border-slate-800">
              <div>
                <h4 className="text-sm font-bold text-white">Transcript Sentiment & Insights Engine</h4>
                <p className="text-xs text-slate-400">
                  Analyze tone, target audience, core topics, top quotes, and actionable takeaways.
                </p>
              </div>
              <button
                onClick={handleAnalyzeInsights}
                disabled={isAnalyzingInsights}
                className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold px-4 py-2.5 rounded-xl text-xs transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 shrink-0"
              >
                {isAnalyzingInsights ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Analyzing Insights...</span>
                  </>
                ) : (
                  <>
                    <BarChart2 className="h-3.5 w-3.5" />
                    <span>Run Deep Analytics</span>
                  </>
                )}
              </button>
            </div>

            {insightsError && (
              <div className="bg-red-500/10 border border-red-500/30 text-red-300 p-3 rounded-xl text-xs">
                {insightsError}
              </div>
            )}

            {insightsData && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Tone & Target */}
                <div className="bg-slate-900 border border-slate-800 p-4 rounded-xl space-y-3">
                  <div className="flex items-center gap-2">
                    <Smile className="h-4 w-4 text-amber-400" />
                    <h5 className="text-xs font-bold uppercase text-slate-400">Tone & Sentiment</h5>
                  </div>
                  <div className="inline-block bg-amber-500/20 text-amber-300 font-bold text-xs px-3 py-1 rounded-full border border-amber-500/30">
                    {insightsData.sentiment || "Neutral"}
                  </div>

                  <div className="pt-2 border-t border-slate-800 space-y-1">
                    <div className="flex items-center gap-2">
                      <Target className="h-4 w-4 text-indigo-400" />
                      <h5 className="text-xs font-bold uppercase text-slate-400">Target Audience</h5>
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      {insightsData.targetAudience || "General audience"}
                    </p>
                  </div>
                </div>

                {/* Key Topics */}
                <div className="bg-slate-900 border border-slate-800 p-4 rounded-xl space-y-3">
                  <h5 className="text-xs font-bold uppercase text-slate-400">Key Topics & Themes</h5>
                  <div className="flex flex-wrap gap-1.5">
                    {insightsData.keyTopics?.map((topic, i) => (
                      <span
                        key={i}
                        className="bg-slate-800 text-slate-200 border border-slate-700 text-xs px-2.5 py-1 rounded-lg"
                      >
                        #{topic}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Quotes */}
                <div className="bg-slate-900 border border-slate-800 p-4 rounded-xl space-y-3 md:col-span-2">
                  <div className="flex items-center gap-2">
                    <Quote className="h-4 w-4 text-emerald-400" />
                    <h5 className="text-xs font-bold uppercase text-slate-400">Standout Quotes</h5>
                  </div>
                  <ul className="space-y-2 text-xs text-slate-300 italic">
                    {insightsData.keyQuotes?.map((quote, i) => (
                      <li key={i} className="bg-slate-950 p-2.5 rounded-lg border border-slate-800">
                        "{quote}"
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Takeaways */}
                <div className="bg-slate-900 border border-slate-800 p-4 rounded-xl space-y-3 md:col-span-2">
                  <h5 className="text-xs font-bold uppercase text-slate-400">Actionable Takeaways</h5>
                  <ul className="space-y-2 text-xs text-slate-300">
                    {insightsData.actionableTakeaways?.map((item, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="text-amber-400 font-bold">•</span>
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 5: SMART CHAPTERS */}
        {activeTab === "chapters" && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-800/50 p-4 rounded-xl border border-slate-800">
              <div>
                <h4 className="text-sm font-bold text-white">Smart Chapter Breakdown</h4>
                <p className="text-xs text-slate-400">
                  Generate structured timeline chapters with timestamps and descriptions for YouTube & Reels.
                </p>
              </div>
              <button
                onClick={handleExtractChapters}
                disabled={isExtractingChapters}
                className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold px-4 py-2.5 rounded-xl text-xs transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 shrink-0"
              >
                {isExtractingChapters ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Structuring Chapters...</span>
                  </>
                ) : (
                  <>
                    <ListOrdered className="h-3.5 w-3.5" />
                    <span>Extract Chapters</span>
                  </>
                )}
              </button>
            </div>

            {chaptersError && (
              <div className="bg-red-500/10 border border-red-500/30 text-red-300 p-3 rounded-xl text-xs">
                {chaptersError}
              </div>
            )}

            {chaptersText && (
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3 relative">
                <ConfirmedCopy text={chaptersText} scope={copyScope} task={clipboardTask} label="Copy chapters" className="min-h-[44px] bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold px-3 py-2 rounded-lg disabled:opacity-50" />
                <div className="font-mono text-xs text-amber-300 leading-relaxed whitespace-pre-wrap max-h-[350px] overflow-y-auto pr-2 pt-2">
                  {chaptersText}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 6: VOICE TTS STUDIO */}
        {activeTab === "voice" && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-800/50 p-4 rounded-xl border border-slate-800">
              <div className="flex-1 space-y-1">
                <h4 className="text-sm font-bold text-white">Gemini AI Text-to-Speech Voice Studio</h4>
                <p className="text-xs text-slate-400">
                  Generate narration for 1–1,500 characters. For longer transcripts, first save a shorter excerpt. Press Play to listen; audio is not saved in history.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <select
                  disabled={isSynthesizingVoice}
                  aria-label="Narration voice"
                  value={selectedVoice}
                  onChange={(e) => setSelectedVoice(e.target.value)}
                  className="bg-slate-900 border border-slate-700 text-white text-xs font-bold rounded-xl px-3 py-2.5 focus:outline-none focus:border-amber-500 cursor-pointer"
                >
                  <option value="Kore">Voice: Kore (Natural Warm)</option>
                  <option value="Puck">Voice: Puck (Friendly Male)</option>
                  <option value="Charon">Voice: Charon (Authoritative)</option>
                  <option value="Fenrir">Voice: Fenrir (Deep Resonance)</option>
                  <option value="Zephyr">Voice: Zephyr (Energetic)</option>
                </select>
                <button
                  onClick={handleSynthesizeVoice}
                  disabled={isSynthesizingVoice || !transcription.trim() || transcription.length>1500}
                  className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold px-4 py-2.5 rounded-xl text-xs transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 shrink-0"
                >
                  {isSynthesizingVoice ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Synthesizing...</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="h-3.5 w-3.5" />
                      <span>Synthesize Voice</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {voiceError && (
              <div role="alert" className="bg-red-500/10 border border-red-500/30 text-red-300 p-3 rounded-xl text-xs">
                {voiceError}
              </div>
            )}

            {audioUrl && (
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3 text-center">
                <span className="text-xs font-bold text-amber-400 uppercase tracking-wider block">
                  Generated audio ({audioVoice}) · press Play
                </span>
                <NarrationPlayer key={audioUrl} url={audioUrl} />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
