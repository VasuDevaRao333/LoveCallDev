# LoveCall — Web + Android (Capacitor)

## Included
- Real-time text chat and photo sharing
- One-to-one WebRTC voice/video calls
- Microphone mute, camera on/off, front/back camera flip
- Express + Socket.IO server serving the same web app
- Capacitor Android wrapper

## 1. Run locally
Install Node.js 20 or newer.

```bash
npm install
npm start
```

Open http://localhost:3000 in a browser. For camera/microphone testing, use HTTPS or localhost. Open the same URL in two browser sessions and join the same room code.

## 2. Deploy to Render
1. Push this folder to a GitHub repository.
2. In Render choose **New → Web Service** and connect the repository.
3. Build command: `npm install`
4. Start command: `npm start`
5. Deploy. Your app will be available at `https://YOUR-SERVICE.onrender.com`.

The included `render.yaml` can also be used as a Blueprint.

## 3. Build Android with Capacitor
The Android wrapper loads the deployed Render URL.

1. Replace `YOUR-RENDER-SERVICE` in `capacitor.config.json` with your actual Render hostname (without `https://`).
2. Run:

```bash
npm install
npx cap add android
npx cap sync android
npx cap open android
```

3. In Android Studio, build an APK using **Build → Build Bundle(s) / APK(s) → Build APK(s)**.

If you change the web code hosted on Render, the Android app loads the updated site from that URL. Rebuild the APK when changing native Capacitor configuration or native permissions.

## 4. Camera and microphone permissions
Android WebView asks for camera/microphone permissions when needed. Confirm permissions in AndroidManifest if Android Studio's generated project does not include them:

```xml
<uses-permission android:name="android.permission.INTERNET" />
<uses-permission android:name="android.permission.CAMERA" />
<uses-permission android:name="android.permission.RECORD_AUDIO" />
<uses-feature android:name="android.hardware.camera" android:required="false" />
<uses-feature android:name="android.hardware.microphone" android:required="false" />
```

For Android WebView media capture, the native WebChromeClient must grant WebRTC permission requests. Capacitor's Android bridge normally provides the WebView integration; test on a physical device and verify the generated app requests both permissions.

## Important limitations / production checklist
- This starter relays chat/photos live but does not save chat history. Render's local filesystem is not persistent storage.
- Photo transfer is limited to about 6 MB per image in this starter.
- Calls use public STUN servers. Some carrier/Wi-Fi networks require a TURN server. Configure a private TURN service and add its `urls`, `username`, and `credential` to `public/app.js` for production reliability.
- The Speaker button attempts to select an available audio output using `setSinkId`. Android/browser support varies; a guaranteed native speakerphone route requires a dedicated native audio-routing plugin or native Android integration. Mute/unmute is supported.
- Room codes are not authentication. Do not use sensitive conversations without adding account authentication, private room access, rate limits, HTTPS-only deployment, and a TURN service.
- Render free instances may sleep when idle, causing a cold start.

## Room use
Both people open the same Render URL, enter the same room code, and join. Share the room code privately. Only two participants are intended.
