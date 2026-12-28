import {usageLimits} from './server/providerUsage';
import type {ProviderAccessDependencies} from './server/providerAccess';
import {registerTts} from './server/tts';
import {registerTextTools} from './server/textTools';
import {mediaUploadMiddleware} from './server/mediaUpload';
import {holdUpload,uploadBudgetBytes,uploadCapacity} from './server/uploadCapacity';
import {staticSite} from './server/staticSite';
import {AI_PATHS,providerEnabled,requireProviderAccess,callProviderOnce,parsedTranscript} from './server/providerAccess';
import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";
import dotenv from "dotenv";
import { fetchPublicUrl, validatePublicUrl } from "./server/fetchPublicUrl";
import { readBoundedResponse } from "./server/readBoundedResponse";


dotenv.config();

const PORT = Number(process.env.PORT) || 3000;

// Model ids are configurable so a retired model never takes the site down.
// gemini-3.5-flash is no longer on Google's price list; gemini-3.6-flash is the default.
export const TRANSCRIBE_MODEL = process.env.GEMINI_TRANSCRIBE_MODEL?.trim() || "gemini-3.6-flash";
// Fetching media from social platforms by URL is the riskiest feature (platform ToS,
// AdSense "download streaming video" policy). The Dockerfile sets ENABLE_URL_IMPORT=false,
// so deployed builds are upload-only; set it to true there to turn link import back on.
const urlImportEnabled = () => process.env.ENABLE_URL_IMPORT !== "false";

export function createApp(options:ProviderAccessDependencies={}){
const app = express();
// Behind Cloud Run / Render / Fly the client IP arrives in X-Forwarded-For.
app.set("trust proxy", 1);

// Runs before the access gate so a busy answer never uses up a daily request.
app.use("/api/transcribe-file",uploadCapacity(uploadBudgetBytes(process.env)));
app.use(AI_PATHS,requireProviderAccess(()=>providerEnabled(process.env),{...options,limits:options.limits||(()=>usageLimits(process.env))}));
app.use("/api/transcribe-file",...mediaUploadMiddleware());
// Upload-only launch: refuse link import before any body parsing, outbound fetch or provider call.
app.post("/api/transcribe", (_req, res, next) => {
  if (urlImportEnabled()) return next();
  res.set("Cache-Control", "no-store").status(404).json({ success: false, error: "Link import is turned off. Please upload the file instead." });
});

registerTextTools(app,generateContentOnce);
registerTts(app,generateContentOnce);

// Increase limits to allow uploading medium video/audio file payloads direct to server
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ limit: "1mb", extended: true }));

// Function to get Gemini AI client lazily with up-to-date server-side key
function getAIClient(): GoogleGenAI {
  if(!providerEnabled(process.env))throw Error("AI access is not enabled.");
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY environment variable is missing or empty. Please ensure GEMINI_API_KEY is configured.");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      retryOptions:{attempts:1},
      headers: {
        'User-Agent': 'aistudio-build',
      }
    }
  });
}

/** No automatic retry or model fallback. Retry is an explicit user action. */
async function generateContentOnce(params:any) {
  return callProviderOnce(p=>getAIClient().models.generateContent(p),params);
}

/**
 * Detects the media platform from a URL string
 */
function detectPlatform(url: string): { key: string; name: string } {
  const lowercase = url.toLowerCase();
  if (lowercase.includes("youtube.com") || lowercase.includes("youtu.be")) {
    return { key: "youtube", name: "YouTube" };
  }
  if (lowercase.includes("tiktok.com")) {
    return { key: "tiktok", name: "TikTok" };
  }
  if (lowercase.includes("snapchat.com")) {
    return { key: "snapchat", name: "Snapchat" };
  }
  if (lowercase.includes("pinterest.com") || lowercase.includes("pin.it")) {
    return { key: "pinterest", name: "Pinterest" };
  }
  if (lowercase.includes("instagram.com") || lowercase.includes("instagr.am")) {
    return { key: "instagram", name: "Instagram" };
  }
  if (lowercase.includes("facebook.com") || lowercase.includes("fb.watch")) {
    return { key: "facebook", name: "Facebook" };
  }
  if (lowercase.includes("twitter.com") || lowercase.includes("x.com")) {
    return { key: "twitter", name: "X (Twitter)" };
  }
  if (lowercase.includes("vimeo.com")) {
    return { key: "vimeo", name: "Vimeo" };
  }
  return { key: "generic", name: "Web / Media Link" };
}

/**
 * Extracts playable video or audio media URL from page source HTML across various platforms
 */
function extractMediaUrlFromHtml(html: string, platformKey: string): string | null {
  console.log(`[Transcriber] Scanning HTML (${html.length} chars) for platform: ${platformKey}...`);

  // 1. og:video metadata (Standard meta tags)
  const ogVideoMatch = html.match(/<meta\s+property=["']og:video:secure_url["']\s+content=["']([^"']+)["']/i) ||
                       html.match(/<meta\s+property=["']og:video["']\s+content=["']([^"']+)["']/i) ||
                       html.match(/<meta\s+property=["']og:video:url["']\s+content=["']([^"']+)["']/i) ||
                       html.match(/<meta\s+name=["']twitter:player:stream["']\s+content=["']([^"']+)["']/i);
  if (ogVideoMatch) {
    const dec = decodeUnescaped(ogVideoMatch[1]);
    if (dec && dec.startsWith("http")) {
      console.log(`[Transcriber] Found og:video stream URL: ${dec.substring(0, 100)}...`);
      return dec;
    }
  }

  // 2. Platform-specific target script keywords
  const targetKeys = [
    "playable_url_quality_hd",
    "playable_url",
    "browser_native_hd_url",
    "browser_native_sd_url",
    "hd_src_no_ratelimit",
    "sd_src_no_ratelimit",
    "hd_src",
    "sd_src",
    "video_url",
    "stream_url",
    "download_url",
    "media_url",
    "contentUrl",
    "videoUrl",
    "base_url"
  ];

  for (const key of targetKeys) {
    let index = 0;
    while (true) {
      index = html.indexOf(key, index);
      if (index === -1) break;

      const slice = html.substring(index, index + 1500);
      const match = slice.match(/https?(:|%3A|\\\/\\\/|\\\/)[^\s\"'<>\`\{\}]+/gi);
      if (match) {
        for (const rawUrl of match) {
          const cleaned = decodeUnescaped(rawUrl);
          if (cleaned.startsWith("http") && (cleaned.includes(".mp4") || cleaned.includes(".m4a") || cleaned.includes("googlevideo.com") || cleaned.includes("fbcdn.net") || cleaned.includes("tiktokcdn") || cleaned.includes("pinimg.com") || cleaned.includes("snapchat"))) {
            console.log(`[Transcriber] Extracted media URL under parameter '${key}': ${cleaned.substring(0, 100)}...`);
            return cleaned;
          }
        }
      }
      index += key.length;
    }
  }

  // 3. Direct HTML5 <video> or <source> src attribute
  const srcMatch = html.match(/<video[^>]*src=["']([^"']+)["']/i) ||
                   html.match(/<source[^>]*src=["']([^"']+)["']/i);
  if (srcMatch) {
    const dec = decodeUnescaped(srcMatch[1]);
    if (dec && dec.startsWith("http")) {
      console.log(`[Transcriber] Found media URL on <video> tag: ${dec.substring(0, 100)}...`);
      return dec;
    }
  }

  // 4. Fallback search for any media CDN link in page
  const genericMatches = html.match(/https?(:|%3A|\\\/\\\/|\\\/)[^\s\"'<>\`\{\}]+/gi);
  if (genericMatches) {
    for (const rawUrl of genericMatches) {
      const cleaned = decodeUnescaped(rawUrl);
      if (cleaned.startsWith("http") && (cleaned.includes(".mp4") || cleaned.includes(".mp3") || cleaned.includes(".m4a") || cleaned.includes("playable"))) {
        return cleaned;
      }
    }
  }

  return null;
}

/**
 * Sweeps page HTML to detect platform login/bot barrier
 */
function detectPlatformGate(html: string, platformKey: string): string | null {
  if (!html) return null;
  const lowercaseHtml = html.toLowerCase();
  
  if (lowercaseHtml.includes("cookie consent") || 
      lowercaseHtml.includes("cookie-policy") || 
      lowercaseHtml.includes("consent_cookie") || 
      lowercaseHtml.includes("before you continue")) {
    return "Cookie/GDPR Consent Wall";
  }
  
  if (lowercaseHtml.includes("login_form") || 
      lowercaseHtml.includes("checkpoint") || 
      lowercaseHtml.includes("login.php") ||
      lowercaseHtml.includes("accounts.google.com/signin") ||
      (lowercaseHtml.includes("log in to tiktok") && lowercaseHtml.length < 150000) ||
      (lowercaseHtml.includes("instagram.com/accounts/login") && lowercaseHtml.length < 150000)) {
    return "Platform Login Wall";
  }
  
  return null;
}

/**
 * Robustly normalizes unicode escape characters, HTML entity encoding, and escape patterns
 */
function decodeUnescaped(str: string): string {
  if (!str) return "";
  let decoded = str;

  // 1. Unescape HTML Entity encoders first
  decoded = decoded
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');

  // 2. Safely parse and unespace standard Unicode escapes (e.g. \u0025, \u002f)
  try {
    decoded = decoded.replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => {
      return String.fromCharCode(parseInt(hex, 16));
    });
  } catch (err) {
    console.warn("[FB-Transcribe] Failed processing Unicode escape characters:", err);
  }

  // 3. Normalize single/double-escaped slashes (e.g. \/ or \\/)
  decoded = decoded.replace(/\\+(\/)/g, '/');

  // 4. Eliminate redundant escaping backslashes cleanly
  decoded = decoded.replace(/\\/g, '');

  // 5. Decode URL-encoded constructs (e.g. %3A, %2F) if present
  if (decoded.includes('%3A') || decoded.includes('%2F')) {
    try {
      decoded = decodeURIComponent(decoded);
    } catch (err) {
      // Proceed with what we have if url decode has a syntax issue
    }
  }

  return decoded;
}

/**
 * Grabs video titles from title metadata
 */
function extractTitle(html: string): string {
  const ogTitleMatch = html.match(/<meta\s+property=["']og:title["']\s+content=["']([^"']+)["']/i) ||
                       html.match(/<meta\s+property=["']og:title["']\s+content=["']([^"']+)["']/i) ||
                       html.match(/<title>([^<]+)<\/title>/i);
  return ogTitleMatch ? decodeUnescaped(ogTitleMatch[1]).trim() : 'Facebook Video/Reel';
}

// API Routes

app.get("/api/health", (req, res) => {
  res.json({ status: "ok", message: "Server is online and healthy" });
});

app.post("/api/transcribe", async (req, res) => {
  const { url, language = "auto", includeTimestamps = false } = req.body;
  
  if (!url || typeof url !== "string" || !url.startsWith("http")) {
    return res.status(400).json({ 
      success: false, 
      error: "A valid absolute video or audio URL is required (e.g. YouTube, TikTok, Snapchat, Pinterest, Facebook, Instagram, etc.)." 
    });
  }

  try {
    let targetUrl = url.trim();
    targetUrl = targetUrl
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'");

    try {
      targetUrl = validatePublicUrl(targetUrl).href;
    } catch {
      return res.status(400).json({ success: false, error: "Please use a public HTTPS video or audio URL." });
    }
    const platform = detectPlatform(targetUrl);
    console.log(`[Transcriber] Processing media link for platform: ${platform.name} (${platform.key}) - URL: ${targetUrl}`);

    // If it's a direct video or audio stream link (ends in .mp4, .mp3, .m4a, .wav, .webm, etc.)
    const isDirectMediaLink = /\.(mp4|mp3|m4a|wav|webm|ogg|aac|flac)(\?.*)?$/i.test(targetUrl);

    let videoUrl: string | null = isDirectMediaLink ? targetUrl : null;
    let videoTitle = `${platform.name} Media Recording`;

    if (!videoUrl) {
      // Build candidate list based on platform
      const candidates: string[] = [];

      if (platform.key === "youtube") {
        // Extract video ID if present
        const ytMatch = targetUrl.match(/(?:v=|\/shorts\/|\/embed\/|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
        if (ytMatch) {
          const videoId = ytMatch[1];
          candidates.push(`https://www.youtube.com/watch?v=${videoId}`);
          candidates.push(`https://www.youtube.com/embed/${videoId}`);
        } else {
          candidates.push(targetUrl);
        }
      } else if (platform.key === "facebook") {
        const embedUrl = `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(targetUrl)}&show_text=false&show_captions=false`;
        candidates.push(embedUrl);
        if (targetUrl.includes("facebook.com") && !targetUrl.includes("m.facebook.com")) {
          candidates.push(targetUrl.replace(/(www\.|web\.|mbasic\.)?facebook\.com/i, "m.facebook.com"));
        }
        candidates.push(targetUrl);
      } else if (platform.key === "instagram") {
        if (targetUrl.includes("/reel/") || targetUrl.includes("/p/")) {
          candidates.push(targetUrl.replace(/\/$/, "") + "/embed/");
        }
        candidates.push(targetUrl);
      } else if (platform.key === "tiktok") {
        candidates.push(targetUrl);
      } else {
        candidates.push(targetUrl);
      }

      let html = "";
      let lastStatus = 0;
      let detectedBarrier: string | null = null;

      const userAgents = [
        "Mozilla/5.0 (iPhone; CPU iPhone OS 16_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.5 Mobile/15E148 Safari/604.1",
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"
      ];

      outerLoop:
      for (const candidate of candidates) {
        for (const ua of userAgents) {
          try {
            const response = await fetchPublicUrl(candidate, {
              headers: {
                "User-Agent": ua,
                "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                "Accept-Language": "en-US,en;q=0.5",
              },
              signal: AbortSignal.timeout(15000)
            });

            lastStatus = response.status;
            if (response.ok) {
              const pageText = (await readBoundedResponse(response, 2 * 1024 * 1024)).toString('utf8');
              const gate = detectPlatformGate(pageText, platform.key);
              if (gate) {
                detectedBarrier = gate;
                continue;
              }
              html = pageText;
              break outerLoop;
            }
            await response.body?.cancel();
          } catch (fetchErr: any) {
            console.error(`[Transcriber] Error fetching candidate ${candidate}:`, fetchErr.message);
          }
        }
      }

      if (html) {
        videoUrl = extractMediaUrlFromHtml(html, platform.key);
        const extractedTitle = extractTitle(html);
        if (extractedTitle && extractedTitle !== 'Facebook Video/Reel') {
          videoTitle = extractedTitle;
        } else {
          videoTitle = `${platform.name} Video`;
        }
      }

      // Gemini HTML Parser Fallback if regex missed it
      if (!videoUrl && html) {
        try {
          const htmlToAnalyze = html.substring(0, 450000);
          const parserResponse = await generateContentOnce({
            model: TRANSCRIBE_MODEL,
            contents: [
              {
                text: `You are an expert web scraper. Analyze this ${platform.name} page HTML source code and find any direct playable video/audio stream or MP4/M4A URL (e.g. CDN video link, og:video, googlevideo.com, tiktokcdn, fbcdn, pinimg, etc.).
Return ONLY the raw unescaped clean HTTPS URL starting with 'https://'. Do not output markdown, code blocks, or commentary.
If no playable stream URL is present in the source, reply exactly with: NOT_FOUND

HTML SOURCE:
${htmlToAnalyze}`
              }
            ]
          });

          const geminiExtracted = parserResponse.text?.trim() || "";
          const cleanedExtracted = geminiExtracted.replace(/```[a-z]*\s*/gi, "").replace(/```/g, "").trim().replace(/^["']|["']$/g, "");
          if (cleanedExtracted && cleanedExtracted.startsWith("http")) {
            videoUrl = cleanedExtracted;
          }
        } catch (geminiError: any) {
          console.error("[Transcriber] Gemini page parser error:", geminiError);
        }
      }

      if (!videoUrl) {
        let errMsg = `Unable to automatically extract the media stream directly from ${platform.name}.`;
        if (detectedBarrier) {
          errMsg = `${platform.name} requires user login or bot protection verification.`;
        }
        errMsg += `\n\n💡 Quick Solution: Simply download or export the clip/audio file to your device, then drop it into the "Direct Upload File" tab above to try transcription when the service is available.`;
        throw new Error(errMsg);
      }
    }

    console.log(`[Transcriber] Streaming media from: ${videoUrl.substring(0, 80)}...`);
    const videoStreamResponse = await fetchPublicUrl(videoUrl, { signal: AbortSignal.timeout(30000) });
    if (!videoStreamResponse.ok) {
      await videoStreamResponse.body?.cancel();
      throw new Error(`Failed to stream media from ${platform.name}. Server returned HTTP status ${videoStreamResponse.status}`);
    }

    const limitBytes = 30 * 1024 * 1024; // 30 MB max size
    const buffer = await readBoundedResponse(videoStreamResponse, limitBytes);

    const base64Data = buffer.toString("base64");
    let mimeType = "video/mp4";
    const contentTypeHeader = videoStreamResponse.headers.get("content-type");
    if (contentTypeHeader) {
      mimeType = contentTypeHeader.split(";")[0].trim();
    }
    if (mimeType === "application/octet-stream") {
      mimeType = "video/mp4";
    }

    console.log(`[Transcriber] Passing ${buffer.length} bytes to Gemini 3.5 Flash for ${platform.name} (Lang: ${language}, Timestamps: ${includeTimestamps})...`);

    let promptInstruction = "You are an expert high-fidelity speech transcriber.\n\n";
    promptInstruction += "CRITICAL INSTRUCTION ON LANGUAGE DETECTION:\n";
    promptInstruction += "As the very first line of your response, you MUST output 'LANGUAGE: <Language Name>' where <Language Name> is the detected language of the spoken voices (e.g., 'LANGUAGE: English', 'LANGUAGE: Spanish', 'LANGUAGE: French', etc.). Then write an empty line, and then write the actual transcript.\n\n";
    
    if (language && language !== "auto") {
      promptInstruction += `CRITICAL TRANSLATION/TRANSCRIPTION INSTRUCTION:\n`;
      promptInstruction += `The user specified target language: ${language}. Transcribe and translate vocal audio cleanly into ${language}.\n\n`;
    } else {
      promptInstruction += "Transcribe the exact vocal content spoken cleanly in its original spoken language.\n\n";
    }

    if (includeTimestamps) {
      promptInstruction += "Format transcript with estimated timestamp tags (e.g. [00:05], [00:43], [02:10]) at paragraph breaks based on speech timing.\n\n";
    } else {
      promptInstruction += "Use clean paragraph line breaks to structure the transcript.\n\n";
    }

    promptInstruction += "If no human speech is present in the recording, output 'LANGUAGE: None' then 'No voice activity detected in this recording.'";

    const geminiResponse = await generateContentOnce({
      model: TRANSCRIBE_MODEL,
      contents: [
        {
          inlineData: {
            mimeType,
            data: base64Data
          }
        },
        {
          text: promptInstruction
        }
      ]
    });

    const {transcription:finalTranscription,detectedLanguage}=parsedTranscript(geminiResponse.text,geminiResponse.candidates?.[0]?.finishReason);

    res.json({
      success: true,
      title: videoTitle,
      platform: platform.name,
      transcription: finalTranscription,
      detectedLanguage
    });

  } catch (error: any) {
    console.error("[Transcriber] Error running pipeline:", error);
    res.status(500).json({
      success: false,
      error: error.message || "An unexpected error occurred during media transcription."
    });
  }
});

app.post("/api/transcribe-file", async (req, res) => {
  const { fileBytes, mimeType, filename, language = "auto", includeTimestamps = false } = req.body;

  if (!fileBytes || !mimeType) {
    return res.status(400).json({ 
      success: false, 
      error: "Malformed request. Missing fileBytes or mimeType specifications." 
    });
  }

  try {
    console.log(`[FB-Transcribe] Processing uploaded file: ${filename || 'local'} (${mimeType}, Language: ${language}, Timestamps: ${includeTimestamps})`);

    // Build prompt based on language and timestamps preferences
    let promptInstruction = "You are an expert high-fidelity speech transcriber.\n\n";
    promptInstruction += "CRITICAL INSTRUCTION ON LANGUAGE DETECTION:\n";
    promptInstruction += "As the very first line of your response, you MUST output 'LANGUAGE: <Language Name>' where <Language Name> is the detected language of the spoken voices (e.g., 'LANGUAGE: English', 'LANGUAGE: Spanish', 'LANGUAGE: French', etc.). Then write an empty line, and then write the actual transcript.\n\n";
    
    if (language && language !== "auto") {
      promptInstruction += `CRITICAL TRANSLATION/TRANSCRIPTION INSTRUCTION:\n`;
      promptInstruction += `The user has specified the target language: ${language}. Therefore, transcribing/translating the vocal contents into ${language} cleanly is required.\n\n`;
    } else {
      promptInstruction += "Transcribe the exact vocal content / narration spoken cleanly in its original language.\n\n";
    }

    if (includeTimestamps) {
      promptInstruction += "Format the transcript with estimated timestamp tags (e.g. [00:05], [00:43], [02:10]) at the start of each natural paragraph or conversational pause based on the rhythm/timing of the media stream. Use paragraph line breaks.\n\n";
    } else {
      promptInstruction += "Use paragraph line breaks to format transcripts.\n\n";
    }

    promptInstruction += "If there are no spoken voices or human speech in the file, still output the 'LANGUAGE: None' line, then followed by exactly: 'No voice activity detected in this recording.'";

    const geminiResponse = await holdUpload(res,()=>generateContentOnce({
      model: TRANSCRIBE_MODEL,
      contents: [
        {
          inlineData: {
            mimeType,
            data: fileBytes
          }
        },
        {
          text: promptInstruction
        }
      ]
    }));

    const {transcription:finalTranscription,detectedLanguage}=parsedTranscript(geminiResponse.text,geminiResponse.candidates?.[0]?.finishReason);

    res.json({
      success: true,
      title: filename || "Manual Upload Attachment",
      transcription: finalTranscription,
      detectedLanguage
    });

  } catch (error: any) {
    console.error("[FB-Transcribe] Error in file transcriber:", error);
    res.status(500).json({
      success: false,
      error: error.message || "Failed to transcribe uploaded system file."
    });
  }
});

// No checkout until trusted receipts, amount/origin validation and reconciliation exist.
// Fail closed regardless of key presence; never simulate settlement or invoke a payment SDK.
app.post("/api/donate/checkout", (_req,res)=>res.set("Cache-Control","no-store").status(503).json({success:false,error:"Donations are currently unavailable. No checkout was created."}));

// Dev and build configurations
return app;
}
export const app=createApp();

async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(...staticSite(distPath));
    // Serve index.html for other assets
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Express dev-production server initialized at http://localhost:${PORT}`);
  });
}

if(process.env.NODE_ENV!=='test')void startServer();
