# Building an Android APK for AegisQuant Trader

Because this web workspace does **not** include Java (JDK), Gradle, or the Android SDK, a binary `.apk` file cannot be compiled inside this container. The project already includes everything needed to build a real installable Android APK using any of the options below.

> **Important note on Google Sign-In:** Google blocks OAuth pop-ups inside embedded WebViews. If you want **Google Sign-In + Firebase cloud sync** and **push notifications** to work identically to desktop Chrome, prefer **Option 1 (Chrome Install)** or **Option 2 (PWABuilder Trusted Web Activity APK)** over a standard Capacitor WebView.

---

## Option 1 — Instant Android App (No APK needed)
1. Open your live URL on your Android phone in **Chrome**:
   `https://ais-pre-ksitftaeodm3cwcdisbw7w-413854698398.europe-west2.run.app`
2. Tap the **⋮** menu → **Install app** (or **Add to Home screen**).
3. Chrome installs **AegisQuant Trader** as a full-screen standalone app with its icon, offline caching, push notifications, and working Google Sign-In.

## Option 2 — Generate a Real Signed APK / AAB with PWABuilder (Recommended)
1. Publish your app from AI Studio to confirm your live HTTPS URL.
2. Visit **https://www.pwabuilder.com**.
3. Enter your live HTTPS URL and click **Start**.
4. Choose **Package for Stores → Android** (uses Google's Bubblewrap Trusted Web Activity so Google Sign-In and notifications work natively).
5. Download the `.apk` (for direct install) or `.aab` (for Google Play Store).

## Option 3 — Compile APK Automatically via GitHub Actions
This project includes:
- `capacitor.config.json` (configured for `com.aegisquant.trader` and your live HTTPS backend so all `/api/*` market feeds, news, and AI endpoints work)
- `.github/workflows/build-android-apk.yml` (compiles `app-debug.apk` for free in the cloud using Node 24 + Java 21 + Gradle)

Steps:
1. Push this project to a GitHub repository.
2. Open the **Actions** tab → select **Build Android APK** → click **Run workflow** (or wait for the automatic push build).
3. When it finishes (~3–4 min), download **`AegisQuant-Trader-Android-APK`** (`app-debug.apk`) directly from the workflow run's **Artifacts** section.
4. Tap `app-debug.apk` on your Android phone to install (allow "Install unknown apps" when prompted).

> No paid Publish plan is required for Option 1 or Option 3. If you later host your backend on another free HTTPS server (such as Render or Railway), update `server.url` in `capacitor.config.json` before running the workflow.
