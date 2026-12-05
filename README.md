# Universal AI Transcriber

Transcribe audio/video with Google Gemini, plus summaries, translation, chat and TTS.

## Run locally

```bash
npm install
cp .env.example .env   # add GEMINI_API_KEY
npm run dev            # http://localhost:3000
```

## Deploy (Google Cloud Run, EU region)

```bash
gcloud run deploy transcriber --source . --region europe-west1 \
  --allow-unauthenticated --memory 1Gi --max-instances 2 \
  --set-env-vars GEMINI_API_KEY=...,ENABLE_URL_IMPORT=false
```

`--max-instances` keeps the per-instance rate limits meaningful and caps costs.
Set a budget alert in Google Cloud Billing and a spend cap on the Gemini API key.

## Before going live

- Fill in the `[placeholders]` in `public/privacy.html`, `public/terms.html`, `public/imprint.html`.
- Use a Gemini API key from a paid project (required for EU users).
- AdSense: apply with your own domain, enable the Google "Privacy & messaging" GDPR consent
  message in AdSense, then rebuild with `VITE_ADSENSE_CLIENT` / `VITE_ADSENSE_SLOT` and fill in `public/ads.txt`.
