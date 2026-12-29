# Universal AI Transcriber

Transcribe audio/video with Google Gemini, plus summaries, translation, chat and TTS.

## Run locally

```bash
npm install
cp .env.example .env   # add GEMINI_API_KEY
npm run dev            # http://localhost:3000
```

Tests: each `npm run test:*` script runs one area (`test:verified-access`, `test:history-recovery`, ...).

## AI access gate

All AI routes (`/api/transcribe`, `/api/transcribe-file`, `/api/summarize`, `/api/ai/*`) pass through
`server/providerAccess.ts`. They answer 503 unless `TRANSCRIBER_AI_ENABLED=true`, a Gemini key,
daily limits, a verified sign-in (`verifyIdentity`) and a durable usage store (`reserveUsage`) are all
configured. Sign-in and the usage store are not wired in yet, so a deployed site loads but cannot
transcribe until they are.

## Deploy (Google Cloud Run, EU region)

The Dockerfile builds upload-only (`ENABLE_URL_IMPORT=false`, `VITE_ENABLE_URL_IMPORT=false`) and
listens on `PORT` (8080 on Cloud Run).

```bash
gcloud run deploy transcriber --source . --region europe-west1 \
  --allow-unauthenticated --memory 1Gi --max-instances 2 \
  --set-secrets GEMINI_API_KEY=gemini-api-key:latest
```

Each server accepts about 150 MB of simultaneous uploads and answers "busy" above that. This is sized for
`--memory 1Gi`; change `UPLOAD_MEMORY_BUDGET_MB` in proportion if you change the memory.

Set a budget alert in Google Cloud Billing.

## Before going live

- Fill in the `[placeholders]` in `public/privacy.html`, `public/terms.html`, `public/imprint.html`.
- Use a Gemini API key from a paid project (required for EU users).
- AdSense: apply with your own domain, enable the Google "Privacy & messaging" GDPR consent
  message in AdSense, then rebuild with `VITE_ADSENSE_CLIENT` / `VITE_ADSENSE_SLOT` and fill in `public/ads.txt`.
