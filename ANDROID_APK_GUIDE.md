# Building an Android APK for AegisQuant Trader

Because this cloud workspace does **not** include Java (JDK), Gradle, or the Android SDK, the `.apk` file is compiled for free in **GitHub Actions** (around **5–8 MB** is normal for a Capacitor Android APK because Android uses the phone's built-in System WebView).

## Why an earlier APK showed blank / did not display
Earlier, `capacitor.config.json` pointed `"server.url"` at an unpublished AI Studio preview link that returns **HTTP 404** outside AI Studio. That has now been fixed—`capacitor.config.json` removes `server.url` and loads your **complete bundled `dist/` app directly from inside the APK** on `https://localhost`.

## Step 1 — Build the fixed APK for FREE in GitHub Actions
1. Push this updated project to your GitHub repository.
2. Open **Actions** → **Build Android APK** (wait ~3–4 minutes for it to turn green).
3. Scroll to **Artifacts** and download **`AegisQuant-Trader-Android-APK`** (`app-debug.apk`) directly to your Android phone.
4. Tap `app-debug.apk` to install (allow **Install unknown apps** when prompted).

The build workflow explicitly verifies `android/app/src/main/assets/public/index.html` is bundled inside the APK before uploading.

## Step 2 — Getting live AI / market APIs & Google Sign-In on your phone (Free, no Publish required)
Because AegisQuant Trader uses a Node.js backend (`server.js`) for live market candles, news feeds, and AI endpoints—and Google blocks OAuth pop-ups inside standard Android WebViews—for full live functionality without paying for AI Studio Publish:
1. Connect the same GitHub repository to a free Node.js host (**Render** or **Railway**).
2. Add your API key environment variables privately on that host (`GEMINI_API_KEY`, `TWELVE_DATA_API_KEY`, etc.).
3. Set Build Command: `npm install --legacy-peer-deps && npm run build` and Start Command: `npm start`.
4. Open your new free HTTPS URL in **Chrome on Android → Menu (⋮) → Install app** (full-screen app with working Google Sign-In, live TradingView charts, news, and AI engines), **or** place that live HTTPS URL as `server.url` in `capacitor.config.json` and re-run **Build Android APK**.
