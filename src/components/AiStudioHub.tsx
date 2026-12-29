import {ConfirmedCopy} from './ConfirmedCopy';
import {createClipboardTask} from '../lib/clipboardTask';
import {createAudioAttempt} from '../lib/audioLifecycle';
import NarrationPlayer from './NarrationPlayer';
import {readTtsResponse} from '../lib/ttsAudio';
import {readToolResponse} from '../lib/textTools';
import React, { useState, useRef, useEffect } from "react";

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
  const handleSendChat = async () => {
    if(busy.current.has('chat'))return;busy.current.add('chat');
    const questionToUse = chatQuestion;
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

  const tabs = [
    ["social", "Posts"], ["translate", "Translate"], ["chat", "Ask"],
    ["insights", "Key points"], ["chapters", "Chapters"], ["voice", "Read aloud"]
  ] as const;
  const moveTab = (e: React.KeyboardEvent, index: number) => {
    const next = e.key === "ArrowRight" ? index + 1 : e.key === "ArrowLeft" ? index - 1 : e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : null;
    if (next === null) return;
    e.preventDefault();
    const id = tabs[(next + tabs.length) % tabs.length][0];
    setActiveTab(id);
    document.getElementById(`tool-tab-${id}`)?.focus();
  };
  const errorBox = (message: string | null) => message && <p role="alert" className="notice-error">{message}</p>;
  const resultText = "max-w-[68ch] break-words whitespace-pre-wrap";

  return (
    <section aria-labelledby="tools-heading" className="border-t border-line pt-6">
      <h2 id="tools-heading" className="text-xl font-bold">Use this transcript</h2>
      <div role="tablist" aria-label="Transcript tools" className="mt-2 flex flex-wrap gap-x-6 border-b border-line">
        {tabs.map(([id, label], index) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`tool-tab-${id}`}
            aria-selected={activeTab === id}
            aria-controls="tool-panel"
            tabIndex={activeTab === id ? 0 : -1}
            onClick={() => setActiveTab(id)}
            onKeyDown={e => moveTab(e, index)}
            className={`tab ${activeTab === id ? "tab-active" : ""}`}
          >{label}</button>
        ))}
      </div>

      <div role="tabpanel" id="tool-panel" aria-labelledby={`tool-tab-${activeTab}`} className="space-y-5 pt-5">
        {activeTab === "social" && <>
          <p className="text-muted">Drafts for Facebook, Instagram, X, LinkedIn and YouTube, based on what was said.</p>
          <button type="button" onClick={handleGenerateSocial} disabled={isGeneratingSocial} className="btn">{isGeneratingSocial ? "Writing posts…" : "Write posts"}</button>
          {errorBox(socialError)}
          {socialContent && <>
            <p className={resultText}>{socialContent}</p>
            <ConfirmedCopy text={socialContent} scope={copyScope} task={clipboardTask} label="Copy posts" className="btn" />
          </>}
        </>}

        {activeTab === "translate" && <>
          <div className="flex flex-wrap items-end gap-3">
            <label className="font-semibold">
              <span className="mb-1 block">Translate into</span>
              <select value={targetLang} onChange={(e) => setTargetLang(e.target.value)} className="field font-normal">
                {languagesList.map((lang) => <option key={lang} value={lang}>{lang}</option>)}
              </select>
            </label>
            <button type="button" onClick={handleTranslate} disabled={isTranslating} className="btn">{isTranslating ? "Translating…" : "Translate"}</button>
          </div>
          {errorBox(translateError)}
          {translatedText && <>
            <p className={resultText}>{translatedText}</p>
            <ConfirmedCopy text={translatedText} scope={copyScope} task={clipboardTask} label="Copy translation" className="btn" />
          </>}
        </>}

        {activeTab === "chat" && <>
          <p className="text-muted">Answers come only from this transcript.</p>
          {chatMessages.length > 0 && (
            <div className="max-w-[68ch] space-y-5">
              {chatMessages.map((msg, idx) => (
                <p key={idx} className={`break-words whitespace-pre-wrap ${msg.role === "user" ? "font-bold" : ""}`}>
                  <span className="sr-only">{msg.role === "user" ? "You asked: " : "Answer: "}</span><span>{msg.content}</span>
                </p>
              ))}
            </div>
          )}
          {isSendingChat && <p role="status" className="text-muted">Looking through the transcript…</p>}
          {errorBox(chatError)}
          <form onSubmit={(e) => { e.preventDefault(); handleSendChat(); }} className="flex gap-3">
            <input
              type="text"
              disabled={isSendingChat}
              maxLength={2000}
              aria-label="Question about transcript"
              value={chatQuestion}
              onChange={(e) => setChatQuestion(e.target.value)}
              placeholder="What was decided about the budget?"
              className="field min-w-0 flex-1"
            />
            <button type="submit" disabled={isSendingChat || !chatQuestion.trim()} className="btn">Ask</button>
          </form>
        </>}

        {activeTab === "insights" && <>
          <p className="text-muted">Tone, audience, topics, quotes and next steps.</p>
          <button type="button" onClick={handleAnalyzeInsights} disabled={isAnalyzingInsights} className="btn">{isAnalyzingInsights ? "Reading the transcript…" : "Find key points"}</button>
          {errorBox(insightsError)}
          {insightsData && (
            <dl className="max-w-[68ch] space-y-5">
              <div><dt className="font-bold">Tone</dt><dd>{insightsData.sentiment}</dd></div>
              <div><dt className="font-bold">Audience</dt><dd>{insightsData.targetAudience}</dd></div>
              <div><dt className="font-bold">Topics</dt><dd>{insightsData.keyTopics?.join(", ")}</dd></div>
              <div><dt className="font-bold">Quotes</dt>{insightsData.keyQuotes?.map((quote, i) => <dd key={i} className="mt-1">"{quote}"</dd>)}</div>
              <div><dt className="font-bold">Next steps</dt><dd><ul className="mt-1 list-disc space-y-1 pl-5">{insightsData.actionableTakeaways?.map((item, i) => <li key={i}>{item}</li>)}</ul></dd></div>
            </dl>
          )}
        </>}

        {activeTab === "chapters" && <>
          <p className="text-muted">Chapter titles for a video description. Times are estimates, so check them against your video.</p>
          <button type="button" onClick={handleExtractChapters} disabled={isExtractingChapters} className="btn">{isExtractingChapters ? "Writing chapters…" : "Write chapters"}</button>
          {errorBox(chaptersError)}
          {chaptersText && <>
            <p className={resultText}>{chaptersText}</p>
            <ConfirmedCopy text={chaptersText} scope={copyScope} task={clipboardTask} label="Copy chapters" className="btn" />
          </>}
        </>}

        {activeTab === "voice" && <>
          <p className="text-muted">Works for transcripts up to 1,500 characters. {transcription.length > 1500 && `This one has ${transcription.length.toLocaleString("en")}. `}</p>
          <div className="flex flex-wrap items-end gap-3">
            <label className="font-semibold">
              <span className="mb-1 block">Voice</span>
              <select disabled={isSynthesizingVoice} aria-label="Narration voice" value={selectedVoice} onChange={(e) => setSelectedVoice(e.target.value)} className="field font-normal">
                {["Kore", "Puck", "Charon", "Fenrir", "Zephyr"].map(voice => <option key={voice} value={voice}>{voice}</option>)}
              </select>
            </label>
            <button type="button" onClick={handleSynthesizeVoice} disabled={isSynthesizingVoice || !transcription.trim() || transcription.length>1500} className="btn">{isSynthesizingVoice ? "Creating audio…" : "Create audio"}</button>
          </div>
          {errorBox(voiceError)}
          {audioUrl && (
            <div className="space-y-2">
              <p className="font-semibold">Read by {audioVoice}</p>
              <NarrationPlayer key={audioUrl} url={audioUrl} />
            </div>
          )}
        </>}
      </div>
    </section>
  );
}
