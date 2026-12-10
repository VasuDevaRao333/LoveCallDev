# LoveCall v2 — Web + Android (Capacitor)

## Included
- Real-time text chat and photo sharing (live relay; no permanent history)
- One-to-one WebRTC voice and video calls
- Dedicated remote audio playback element (fixes voice audio hidden inside the video panel)
- ICE candidate buffering, connection state handling, STUN and configurable TURN servers
- Microphone mute, camera on/off, front/back camera switching
- Browser notifications while the page is backgrounded but connected
- Capacitor Android local notifications while the app process is active
- Remember-me login: stores display name and room code on the same device and rejoins on next open

## 1. Run locally
Use Node.js 20 or newer.

```bash
npm install
npm run build
npm start
```

Open http://localhost:3000 in two browser sessions. Use the same room code. Camera/microphone require HTTPS or localhost.

For frontend development, `npm run dev` starts Vite; use the deployed Node server for Socket.IO signaling.

## 2. Deploy to Render
1. Push the entire project to GitHub.
2. In Render choose **New → Web Service** and connect the repository.
3. Root Directory: leave blank.
4. Build Command: `npm install && npm run build`
5. Start Command: `npm start`
6. Deploy. Render assigns `https://YOUR-SERVICE.onrender.com`.

## 3. Improve call connectivity with TURN (strongly recommended)
STUN alone cannot connect every mobile carrier, Wi-Fi router, or NAT. Use a TURN provider (for example, a managed TURN service) and add these Render environment variables:

- `TURN_URLS` — comma-separated URLs, e.g. `turn:turn.example.com:3478, turns:turn.example.com:5349`
- `TURN_USERNAME` — TURN username
- `TURN_CREDENTIAL` — TURN password/credential

The server exposes these credentials to the browser only through `/api/ice-servers` for WebRTC negotiation. Use short-lived TURN credentials from your provider for production rather than permanent credentials.

## 4. Build Android APK
1. Update `capacitor.config.json` with the actual Render URL.
2. Run:

```bash
npm install
npm run build
npx cap add android
npx cap sync android
npx cap open android
```

3. In Android Studio choose **Build → Build Bundle(s) / APK(s) → Build APK(s)**.

The app uses the deployed Render URL. Changes to the hosted web app appear in the Android app without rebuilding, but native plugin/configuration changes require `npx cap sync android` and a new APK.

## 5. Android permissions
Check `android/app/src/main/AndroidManifest.xml` contains:

```xml
<uses-permission android:name="android.permission.INTERNET" />
<uses-permission android:name="android.permission.CAMERA" />
<uses-permission android:name="android.permission.RECORD_AUDIO" />
<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
<uses-feature android:name="android.hardware.camera" android:required="false" />
<uses-feature android:name="android.hardware.microphone" android:required="false" />
```

Capacitor Local Notifications is included as a dependency. `npx cap sync android` installs its native implementation. Test permissions on a physical Android device.

## 6. Remember-me login
The checkbox stores the display name and room code in local browser/app storage and automatically rejoins on next open. This is convenience-only, not secure account authentication. Anyone with access to the device/browser storage may be able to re-enter that room. For real account login, add a user database, password/OTP verification, session tokens, and private room membership.

## 7. Notification limitations
- Browser notifications work when the page is backgrounded only while its Socket.IO connection remains alive.
- Capacitor local notifications can display notifications triggered while the app is running.
- **Push notifications when the app is fully closed or Android has suspended it require Firebase Cloud Messaging (FCM)** and a Firebase project/service-account setup. This starter does not claim to provide closed-app push.

## 8. Known platform limitation
The speaker button attempts audio output selection through `setSinkId` where supported. Android WebView does not consistently expose speaker/earpiece routing to web JavaScript. Guaranteed speakerphone switching requires a native Android audio-routing plugin.

## Security and production
- Room codes are not authentication; share them privately.
- Add real user authentication, rate limits, abuse protection, and private room membership before public release.
- Photo messages are relayed through Socket.IO and are not stored.
- Render free services may sleep when idle.
