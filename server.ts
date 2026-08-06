import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";
import dotenv from "dotenv";
import Stripe from "stripe";


dotenv.config();

const app = express();
const PORT = 3000;

// Increase limits to allow uploading medium video/audio file payloads direct to server
app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ limit: "50mb", extended: true }));

// Function to get Gemini AI client lazily with up-to-date server-side key
function getAIClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY environment variable is missing or empty. Please ensure GEMINI_API_KEY is configured.");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      }
    }
  });
}

/**
 * Helper to call Gemini models with automatic retries and fallback to alternative models
 * on transient errors like 503 (unavailable/high demand).
 */
async function generateContentWithRetryAndFallback(params: any, maxRetries = 3) {
  const primaryModel = params.model || "gemini-3.5-flash";
  const fallbackModel = primaryModel === "gemini-3.5-flash" ? "gemini-flash-latest" : "gemini-3.5-flash";

  let currentModel = primaryModel;
  let attempts = 0;

  while (true) {
    try {
      console.log(`[FB-Transcribe] Calling Gemini with model: ${currentModel} (Attempt ${attempts + 1}/${maxRetries * 2})`);
      const apiParams = { ...params, model: currentModel };
      const client = getAIClient();
      return await client.models.generateContent(apiParams);
    } catch (err: any) {
      attempts++;
      const errMsg = err.message || String(err);

      // Check for API Key errors - fail immediately rather than retrying in vain
      if (errMsg.includes("API key not valid") || errMsg.includes("API_KEY_INVALID") || errMsg.includes("INVALID_ARGUMENT")) {
        console.error("[FB-Transcribe] Invalid or missing Gemini API key:", errMsg);
        throw new Error("Invalid or missing Gemini API key. Please verify your GEMINI_API_KEY configuration in platform settings.");
      }

      const isTransient = 
        errMsg.includes("503") || 
        errMsg.includes("UNAVAILABLE") || 
        errMsg.includes("high demand") || 
        errMsg.includes("ResourceExhausted") ||
        errMsg.includes("rate-limit") ||
        errMsg.includes("429");

      console.warn(`[FB-Transcribe] Gemini call failed with model ${currentModel} on attempt ${attempts}:`, errMsg);

      if (isTransient && attempts < maxRetries * 2) {
        // Switch to fallback model if we are halfway through the retries and still encountering issues
        if (attempts >= maxRetries && currentModel === primaryModel) {
          console.log(`[FB-Transcribe] Switching to fallback model due to persistent failures: ${fallbackModel}`);
          currentModel = fallbackModel;
        }
        // Exponential backoff delay
        const delay = Math.pow(2, attempts) * 1000 + Math.random() * 500;
        console.log(`[FB-Transcribe] Retrying in ${(delay / 1000).toFixed(1)} seconds...`);
        await new Promise((resolve) => setTimeout(resolve, delay));
      } else {
        throw err;
      }
    }
  }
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
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
        "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
        "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"
      ];

      outerLoop:
      for (const candidate of candidates) {
        for (const ua of userAgents) {
          try {
            const response = await fetch(candidate, {
              method: "GET",
              headers: {
                "User-Agent": ua,
                "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                "Accept-Language": "en-US,en;q=0.5",
              },
              redirect: "follow"
            });

            lastStatus = response.status;
            if (response.ok) {
              const pageText = await response.text();
              const gate = detectPlatformGate(pageText, platform.key);
              if (gate) {
                detectedBarrier = gate;
                continue;
              }
              html = pageText;
              break outerLoop;
            }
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
          const parserResponse = await generateContentWithRetryAndFallback({
            model: "gemini-3.5-flash",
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
        errMsg += `\n\n💡 Quick Solution: Simply download or export the clip/audio file to your device, then drop it into the "Direct Upload File" tab above for 100% instant AI transcription!`;
        throw new Error(errMsg);
      }
    }

    console.log(`[Transcriber] Streaming media from: ${videoUrl.substring(0, 80)}...`);
    const videoStreamResponse = await fetch(videoUrl);
    if (!videoStreamResponse.ok) {
      throw new Error(`Failed to stream media from ${platform.name}. Server returned HTTP status ${videoStreamResponse.status}`);
    }

    const arrayBuffer = await videoStreamResponse.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    
    const limitBytes = 30 * 1024 * 1024; // 30 MB max size
    if (buffer.length > limitBytes) {
      throw new Error(`Extracted media file size (${(buffer.length / (1024 * 1024)).toFixed(1)}MB) exceeds the 30MB processing limit. Please download and trim the file or use the 'Direct Upload File' tab!`);
    }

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

    const geminiResponse = await generateContentWithRetryAndFallback({
      model: "gemini-3.5-flash",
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

    const transcription = geminiResponse.text || "";
    let detectedLanguage = "Unknown";
    let finalTranscription = transcription.trim();

    if (finalTranscription.startsWith("LANGUAGE: ")) {
      const firstLineEnd = finalTranscription.indexOf("\n");
      if (firstLineEnd !== -1) {
        const langLine = finalTranscription.substring(0, firstLineEnd);
        detectedLanguage = langLine.replace("LANGUAGE: ", "").trim();
        finalTranscription = finalTranscription.substring(firstLineEnd).trim();
      }
    }

    res.json({
      success: true,
      title: videoTitle,
      platform: platform.name,
      transcription: finalTranscription || "Empty or non-audible speech.",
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

    const geminiResponse = await generateContentWithRetryAndFallback({
      model: "gemini-3.5-flash",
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
    });

    const transcription = geminiResponse.text || "";
    let detectedLanguage = "Unknown";
    let finalTranscription = transcription.trim();

    if (finalTranscription.startsWith("LANGUAGE: ")) {
      const firstLineEnd = finalTranscription.indexOf("\n");
      if (firstLineEnd !== -1) {
        const langLine = finalTranscription.substring(0, firstLineEnd);
        detectedLanguage = langLine.replace("LANGUAGE: ", "").trim();
        finalTranscription = finalTranscription.substring(firstLineEnd).trim();
      }
    }

    res.json({
      success: true,
      title: filename || "Manual Upload Attachment",
      transcription: finalTranscription || "Empty or invalid vocal tracks.",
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

app.post("/api/summarize", async (req, res) => {
  const { text } = req.body;

  if (!text || typeof text !== "string") {
    return res.status(400).json({ 
      success: false, 
      error: "Text content is required for summarization." 
    });
  }

  try {
    console.log(`[FB-Transcribe] Summarizing block size: ${text.length} characters`);

    const geminiResponse = await generateContentWithRetryAndFallback({
      model: "gemini-3.6-flash",
      contents: [
        {
          text: `Provide a concise, highly polished bulleted summary of the following transcribed content. Use clear bullet points (-) and bold key concepts where appropriate, focusing purely on the core message, key takeaways, and relevant context.

Transcript to summarize:
${text}`
        }
      ]
    });

    const summary = geminiResponse.text;
    res.json({
      success: true,
      summary: summary ? summary.trim() : "Could not generate summary."
    });

  } catch (error: any) {
    console.error("[FB-Transcribe] Error summarizing content:", error);
    res.status(500).json({
      success: false,
      error: error.message || "Failed to generate AI summary."
    });
  }
});

/**
 * AI Feature 1: Social Media Content Generator
 */
app.post("/api/ai/social-content", async (req, res) => {
  const { text, title } = req.body;
  if (!text || typeof text !== "string") {
    return res.status(400).json({ success: false, error: "Transcription text is required." });
  }

  try {
    const prompt = `You are a world-class social media strategist and content creator. Based on the video transcript provided below (Title: "${title || 'Video'}"), generate 4 ready-to-publish social media content variations:

1. Facebook & Instagram Post: Engaging caption with emojis, call to action, and 5-8 relevant hashtags.
2. X (Twitter) Thread: A 3-4 tweet thread breaking down the main insights clearly.
3. LinkedIn Post: A professional, insightful post highlighting key takeaways for industry professionals.
4. YouTube/Video Description: A complete video description with a short intro, bullet highlights, and chapter list.

Format your response cleanly in clear markdown sections using "### 1. Facebook & Instagram Caption", "### 2. X (Twitter) Thread", "### 3. LinkedIn Article", and "### 4. YouTube Description".

Transcript:
${text}`;

    const response = await generateContentWithRetryAndFallback({
      model: "gemini-3.6-flash",
      contents: [{ text: prompt }]
    });

    res.json({ success: true, content: response.text?.trim() });
  } catch (err: any) {
    console.error("[FB-Transcribe] Social content error:", err);
    res.status(500).json({ success: false, error: err.message || "Failed to generate social content." });
  }
});

/**
 * AI Feature 2: Multilingual Translation
 */
app.post("/api/ai/translate", async (req, res) => {
  const { text, targetLanguage } = req.body;
  if (!text || !targetLanguage) {
    return res.status(400).json({ success: false, error: "Text and targetLanguage are required." });
  }

  try {
    const prompt = `Translate the following video transcript accurately into ${targetLanguage}. Preserve any timestamp tags like [00:15] if present. Return ONLY the translated text cleanly.

Text:
${text}`;

    const response = await generateContentWithRetryAndFallback({
      model: "gemini-3.6-flash",
      contents: [{ text: prompt }]
    });

    res.json({ success: true, translation: response.text?.trim() });
  } catch (err: any) {
    console.error("[FB-Transcribe] Translation error:", err);
    res.status(500).json({ success: false, error: err.message || "Failed to translate text." });
  }
});

/**
 * AI Feature 3: Interactive Q&A Chatbot ("Chat with Transcript")
 */
app.post("/api/ai/chat", async (req, res) => {
  const { transcription, question, history = [] } = req.body;
  if (!transcription || !question) {
    return res.status(400).json({ success: false, error: "Transcription and question are required." });
  }

  try {
    const systemInstruction = `You are an expert AI Video Assistant. Answer the user's question accurately and concisely based ONLY on the provided video transcript context below. If the answer is not in the transcript, state politely that the transcript doesn't mention it.

Transcript Context:
${transcription}`;

    const formattedHistory = history.map((item: any) => ({
      role: item.role === "user" ? "user" : "model",
      parts: [{ text: item.content }]
    }));

    const contents = [
      ...formattedHistory,
      { role: "user", parts: [{ text: question }] }
    ];

    const client = getAIClient();
    const response = await client.models.generateContent({
      model: "gemini-3.6-flash",
      contents,
      config: {
        systemInstruction
      }
    });

    res.json({ success: true, answer: response.text?.trim() });
  } catch (err: any) {
    console.error("[FB-Transcribe] Chat error:", err);
    res.status(500).json({ success: false, error: err.message || "Failed to process chat question." });
  }
});

/**
 * AI Feature 4: Deep Insights & Sentiment Analytics
 */
app.post("/api/ai/insights", async (req, res) => {
  const { text } = req.body;
  if (!text) {
    return res.status(400).json({ success: false, error: "Transcript text is required." });
  }

  try {
    const prompt = `Analyze the following video transcript and return a structured JSON response with deep insights.

Format your response strictly as valid JSON with the following structure:
{
  "sentiment": "Overall tone and sentiment (e.g., Enthusiastic, Educational, Inspirational, Persuasive, Neutral)",
  "targetAudience": "Description of the intended audience",
  "keyTopics": ["Topic 1", "Topic 2", "Topic 3", "Topic 4"],
  "keyQuotes": ["Quote 1", "Quote 2"],
  "actionableTakeaways": ["Takeaway 1", "Takeaway 2", "Takeaway 3"]
}

Transcript:
${text}`;

    const response = await generateContentWithRetryAndFallback({
      model: "gemini-3.6-flash",
      contents: [{ text: prompt }],
      config: {
        responseMimeType: "application/json"
      }
    });

    const jsonStr = response.text?.trim() || "{}";
    const insights = JSON.parse(jsonStr);

    res.json({ success: true, insights });
  } catch (err: any) {
    console.error("[FB-Transcribe] Insights error:", err);
    res.status(500).json({ success: false, error: err.message || "Failed to analyze transcript insights." });
  }
});

/**
 * AI Feature 5: Smart Chapters Breakdown
 */
app.post("/api/ai/chapters", async (req, res) => {
  const { text } = req.body;
  if (!text) {
    return res.status(400).json({ success: false, error: "Transcript text is required." });
  }

  try {
    const prompt = `Analyze this transcript and break it into clear timeline chapters with timestamps and short descriptions.

Format each chapter line as:
[MM:SS] Chapter Title - Short summary description

Transcript:
${text}`;

    const response = await generateContentWithRetryAndFallback({
      model: "gemini-3.6-flash",
      contents: [{ text: prompt }]
    });

    res.json({ success: true, chapters: response.text?.trim() });
  } catch (err: any) {
    console.error("[FB-Transcribe] Chapters error:", err);
    res.status(500).json({ success: false, error: err.message || "Failed to extract video chapters." });
  }
});

/**
 * AI Feature 6: Gemini Text-to-Speech Voice Studio
 */
app.post("/api/ai/tts", async (req, res) => {
  const { text, voice = "Kore" } = req.body;
  if (!text) {
    return res.status(400).json({ success: false, error: "Text is required for TTS." });
  }

  try {
    const client = getAIClient();
    // Trim text to avoid exceeding TTS audio length limits if very long
    const cleanText = text.substring(0, 1500).replace(/\[\d{2}:\d{2}\]/g, "").trim();

    const response = await client.models.generateContent({
      model: "gemini-3.1-flash-tts-preview",
      contents: [{ parts: [{ text: cleanText }] }],
      config: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: voice }
          }
        }
      }
    });

    const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (!base64Audio) {
      throw new Error("No audio payload returned from Gemini TTS engine.");
    }

    res.json({ success: true, audioBase64: base64Audio, voiceUsed: voice });
  } catch (err: any) {
    console.error("[FB-Transcribe] TTS error:", err);
    res.status(500).json({ success: false, error: err.message || "Failed to synthesize speech." });
  }
});

let stripeClient: Stripe | null = null;

function getStripe(): Stripe | null {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) {
    return null;
  }
  if (!stripeClient) {
    stripeClient = new Stripe(key, {
      apiVersion: "2023-10-16" as any,
    });
  }
  return stripeClient;
}

app.post("/api/donate/checkout", async (req, res) => {
  const { amount } = req.body;
  const usdAmount = parseFloat(amount) || 10;

  const stripe = getStripe();
  if (!stripe) {
    console.log(`[FB-Transcribe] Stripe secret key missing; running in simulated checkout sandbox mode.`);
    return res.json({
      success: true,
      isMock: true,
      checkoutUrl: null,
      message: "Sandbox mode activated! Thank you for simulating a donation of $" + usdAmount + "."
    });
  }

  try {
    const session = await stripe.checkout.sessions.create({
      payment_method_types: ["card"],
      line_items: [
        {
          price_data: {
            currency: "usd",
            product_data: {
              name: "Donation to Facebook Video Transcriber",
              description: "Thank you for supporting this free high-precision transcription service!",
            },
            unit_amount: Math.round(usdAmount * 100),
          },
          quantity: 1,
        },
      ],
      mode: "payment",
      success_url: `${req.headers.origin || "http://localhost:3000"}/?donation=success&amount=${usdAmount}`,
      cancel_url: `${req.headers.origin || "http://localhost:3000"}/?donation=cancelled`,
    });

    res.json({
      success: true,
      isMock: false,
      checkoutUrl: session.url
    });
  } catch (error: any) {
    console.error("[FB-Transcribe] Stripe Session creation failure:", error);
    res.status(500).json({
      success: false,
      error: error.message || "Failed to create Stripe payment checkout session."
    });
  }
});

// Dev and build configurations
async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    // Serve index.html for other assets
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Express dev-production server initialized at http://localhost:${PORT}`);
  });
}

startServer();
