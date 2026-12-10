import { LocalNotifications } from "@capacitor/local-notifications";

// Load Socket.IO from the same Render server before opening the realtime connection.
await new Promise((resolve, reject) => {
  const script = document.createElement("script");
  script.src = "/socket.io/socket.io.js";
  script.onload = resolve;
  script.onerror = () => reject(new Error("Could not load the realtime chat client."));
  document.head.appendChild(script);
});
const socket = io();
const $ = (id) => document.getElementById(id);
const state = {
  room: "", name: "Guest", socketId: "", peerId: null,
  pc: null, localStream: null, remoteStream: null,
  callMode: "voice", incoming: false, muted: false,
  cameraOff: false, facingMode: "user", speaker: true, pendingIce: []
};

let rtcConfig = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" }
  ],
  iceCandidatePoolSize: 10
};
// TURN credentials are supplied securely by the server environment, never hard-coded here.
const iceConfigReady = fetch("/api/ice-servers").then(r => r.ok ? r.json() : null).then(data => {
  if (data?.iceServers?.length) rtcConfig.iceServers = data.iceServers;
}).catch(() => {});

const savedLogin = (() => {
  try { return JSON.parse(localStorage.getItem("lovecall-login") || "null"); }
  catch { return null; }
})();
if (savedLogin?.name) $("nameInput").value = savedLogin.name;
if (savedLogin?.room) $("roomInput").value = savedLogin.room;

async function requestNotificationPermission() {
  if (window.Capacitor?.isNativePlatform?.()) {
    try {
      const permission = await LocalNotifications.checkPermissions();
      if (permission.display !== "granted") await LocalNotifications.requestPermissions();
    } catch (err) { console.warn("Notification permission unavailable", err); }
  } else if ("Notification" in window && Notification.permission === "default") {
    try { await Notification.requestPermission(); } catch {}
  }
}

async function notifyUser(title, body) {
  // Native Android notification through the Capacitor plugin.
  if (window.Capacitor?.isNativePlatform?.()) {
    try {
      const permission = await LocalNotifications.checkPermissions();
      if (permission.display !== "granted") await LocalNotifications.requestPermissions();
      await LocalNotifications.schedule({ notifications: [{
        id: Math.floor(Date.now() % 2147483000), title, body,
        schedule: { at: new Date(Date.now() + 500) }
      }] });
    } catch (err) { console.warn("Local notification unavailable", err); }
    return;
  }
  // Browser notifications work while the page is backgrounded and its socket is still connected.
  if ("Notification" in window && Notification.permission === "granted" && document.hidden) {
    try { new Notification(title, { body, tag: "lovecall-" + title }); } catch {}
  }
}

function toast(message) {
  const el = $("toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove("show"), 2600);
}
function setConnected(yes) {
  $("connectionDot").parentElement.classList.toggle("connected", yes);
  $("connectionText").textContent = yes ? "Connected" : "Connecting";
}
function makeCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({length: 8}, () => chars[Math.floor(Math.random()*chars.length)]).join("");
}
$("makeRoomBtn").onclick = () => $("roomInput").value = makeCode();

socket.on("connect", () => {
  setConnected(true);
  if (savedLogin?.remember && savedLogin.name && savedLogin.room && !$("chatScreen").classList.contains("hidden")) return;
  if (savedLogin?.remember && savedLogin.name && savedLogin.room && $("joinScreen").classList.contains("hidden") === false) {
    joinRoom();
  }
});
socket.on("disconnect", () => setConnected(false));
socket.on("app-error", toast);

$("joinBtn").onclick = joinRoom;
$("roomInput").addEventListener("keydown", e => { if (e.key === "Enter") joinRoom(); });
function joinRoom() {
  const room = $("roomInput").value.trim();
  const name = $("nameInput").value.trim() || "Guest";
  if (!/^[a-zA-Z0-9_-]{4,40}$/.test(room)) return toast("Enter a room code (4–40 letters or numbers).");
  if (!socket.connected) return toast("Connecting to server. Please try again.");
  state.room = room; state.name = name;
  if ($("rememberLogin").checked) {
    localStorage.setItem("lovecall-login", JSON.stringify({ name, room, remember: true }));
  } else {
    localStorage.removeItem("lovecall-login");
  }
  requestNotificationPermission();
  socket.emit("join-room", {room, name});
}
socket.on("room-joined", ({socketId, peers}) => {
  state.socketId = socketId;
  state.peerId = peers.length ? peers[0] : null;
  $("joinScreen").classList.add("hidden");
  $("chatScreen").classList.remove("hidden");
  $("roomCodeLabel").textContent = state.room;
  $("myNameLabel").textContent = state.name;
  $("partnerName").textContent = peers.length ? "Connected" : "Waiting...";
  $("partnerStatus").textContent = peers.length ? "In your room" : "Not connected yet";
  $("partnerDot").classList.toggle("active", peers.length > 0);
  toast("You joined the room.");
});
socket.on("peer-joined", ({socketId, name}) => {
  state.peerId = socketId;
  $("partnerName").textContent = name || "Your person";
  $("partnerStatus").textContent = "Online";
  $("partnerDot").classList.add("active");
  $("conversationTitle").textContent = `Connected with ${name || "your person"}`;
  toast(`${name || "Your person"} joined.`);
});
socket.on("peer-left", () => {
  state.peerId = null;
  $("partnerName").textContent = "Waiting...";
  $("partnerStatus").textContent = "Not connected yet";
  $("partnerDot").classList.remove("active");
  if (state.pc) closeCall(false);
  toast("The other person left the room.");
});
$("copyRoomBtn").onclick = async () => {
  try { await navigator.clipboard.writeText(state.room); toast("Room code copied."); }
  catch { toast("Room code: " + state.room); }
};
$("leaveBtn").onclick = () => {
  if (state.pc) closeCall(true);
  socket.disconnect();
  location.reload();
};

function addMessage({id, from, name, text, at, dataUrl, fileName}) {
  $("emptyState")?.remove();
  const mine = from === state.socketId;
  const wrap = document.createElement("div");
  wrap.className = "message" + (mine ? " mine" : "");
  const meta = document.createElement("div");
  meta.className = "message-meta";
  meta.textContent = `${mine ? "You" : (name || "Partner")} · ${new Date(at || Date.now()).toLocaleTimeString([], {hour:"2-digit", minute:"2-digit"})}`;
  const bubble = document.createElement("div");
  bubble.className = "bubble";
  if (dataUrl) {
    const img = document.createElement("img");
    img.src = dataUrl; img.alt = fileName || "Shared photo";
    img.loading = "lazy";
    bubble.appendChild(img);
  } else {
    bubble.textContent = text || "";
  }
  wrap.append(meta, bubble);
  $("messages").appendChild(wrap);
  $("messages").scrollTop = $("messages").scrollHeight;
}
socket.on("chat-message", (message) => {
  addMessage(message);
  if (message.from !== state.socketId) notifyUser(`Message from ${message.name || "your person"}`, message.text || "New message");
});
socket.on("photo-message", (message) => {
  addMessage(message);
  if (message.from !== state.socketId) notifyUser(`Photo from ${message.name || "your person"}`, "You received a photo.");
});

function sendMessage() {
  const input = $("messageInput");
  const text = input.value.trim();
  if (!text) return;
  socket.emit("chat-message", {text});
  input.value = "";
}
$("sendBtn").onclick = sendMessage;
$("messageInput").addEventListener("keydown", e => { if (e.key === "Enter") sendMessage(); });
$("photoBtn").onclick = () => $("photoInput").click();
$("photoInput").onchange = async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  if (!file.type.startsWith("image/")) return toast("Please select an image.");
  if (file.size > 6 * 1024 * 1024) return toast("Choose a photo under 6 MB.");
  const reader = new FileReader();
  reader.onload = () => socket.emit("photo-message", {dataUrl: reader.result, fileName: file.name});
  reader.readAsDataURL(file);
  e.target.value = "";
};

async function getMedia(video) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("Camera/microphone unavailable. Use HTTPS and allow permissions.");
  return navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true },
    video: video ? { facingMode: state.facingMode, width: {ideal: 1280}, height: {ideal: 720} } : false
  });
}
function makePeerConnection() {
  const pc = new RTCPeerConnection(rtcConfig);
  state.pc = pc;
  state.remoteStream = new MediaStream();
  $("remoteVideo").srcObject = state.remoteStream;
  $("remoteVideo").muted = true; // Audio is played only by the dedicated audio element.
  $("remoteAudio").srcObject = state.remoteStream;
  pc.ontrack = (event) => {
    const incomingTrack = event.track;
    if (!state.remoteStream.getTracks().some(t => t.id === incomingTrack.id)) {
      state.remoteStream.addTrack(incomingTrack);
    }
    if (incomingTrack.kind === "video") {
      $("remotePlaceholder").classList.add("hidden");
      $("remoteVideo").play().catch(() => {});
    }
    // Critical for voice calls: the audio element is outside the hidden video panel.
    $("remoteAudio").play().catch(() => toast("Tap the screen once to enable call audio."));
  };
  pc.onicecandidate = (event) => {
    if (event.candidate) socket.emit("ice-candidate", {candidate: event.candidate});
  };
  pc.onconnectionstatechange = () => {
    const status = pc.connectionState;
    if (status === "connected") {
      $("callStatus").textContent = "Connected";
      $("voiceCallStatus").textContent = "Connected";
    } else if (["failed", "disconnected"].includes(status)) {
      $("callStatus").textContent = "Connection interrupted — check TURN settings";
      $("voiceCallStatus").textContent = "Connection interrupted — check TURN settings";
    }
  };
  pc.oniceconnectionstatechange = () => {
    if (pc.iceConnectionState === "failed") pc.restartIce?.();
  };
  state.localStream.getTracks().forEach(track => pc.addTrack(track, state.localStream));
  return pc;
}
async function startCall(mode) {
  if (!state.room) return toast("Join a room first.");
  if (!state.peerId) return toast("Wait for the other person to join.");
  try {
    await iceConfigReady;
    state.callMode = mode; state.incoming = false;
    state.localStream = await getMedia(mode === "video");
    openCallUI(mode, "Calling...");
    $("localVideo").srcObject = state.localStream;
    $("videoStage").classList.toggle("active", mode === "video");
    $("voiceAvatar").classList.toggle("hidden", mode === "video");
    const pc = makePeerConnection();
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    socket.emit("call-offer", {description: pc.localDescription, mode});
  } catch (err) {
    toast(err.message || "Could not start call.");
    closeCall(false);
  }
}
$("voiceCallBtn").onclick = () => startCall("voice");
$("videoCallBtn").onclick = () => startCall("video");

socket.on("call-offer", async ({description, mode, from}) => {
  if (state.pc) {
    toast("You are already in a call. End it before accepting another call.");
    socket.emit("call-ended", {});
    return;
  }
  state.peerId = from;
  notifyUser("Incoming LoveCall", mode === "video" ? "Incoming video call" : "Incoming voice call");
  state.callMode = mode || "voice";
  state.incoming = true;
  try {
    state.localStream = await getMedia(state.callMode === "video");
    openCallUI(state.callMode, "Incoming call");
    $("acceptBtn").classList.remove("hidden");
    $("endCallBtn").querySelector("small").textContent = "Reject";
    state.pendingOffer = description;
    $("localVideo").srcObject = state.localStream;
  } catch (err) {
    toast("Allow camera and microphone permissions to receive calls.");
    socket.emit("call-ended", {});
    closeCall(false);
  }
});
$("acceptBtn").onclick = async () => {
  try {
    await iceConfigReady;
    const pc = makePeerConnection();
    await pc.setRemoteDescription(state.pendingOffer);
    await flushIceCandidates();
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    socket.emit("call-answer", {description: pc.localDescription});
    $("acceptBtn").classList.add("hidden");
    $("endCallBtn").querySelector("small").textContent = "End";
    $("callStatus").textContent = "Connected";
    $("voiceCallStatus").textContent = "Connected";
  } catch (err) { toast("Could not accept call: " + err.message); closeCall(true); }
};
socket.on("call-answer", async ({description}) => {
  if (!state.pc) return;
  try {
    await state.pc.setRemoteDescription(description);
    await flushIceCandidates();
    $("callStatus").textContent = "Connected";
    $("voiceCallStatus").textContent = "Connected";
  } catch (err) { toast("Call setup failed."); }
});
socket.on("ice-candidate", async ({candidate}) => {
  if (!candidate) return;
  if (!state.pc || !state.pc.remoteDescription) {
    state.pendingIce.push(candidate);
    return;
  }
  try { await state.pc.addIceCandidate(candidate); } catch {}
});
async function flushIceCandidates() {
  if (!state.pc?.remoteDescription) return;
  const queued = state.pendingIce.splice(0);
  for (const candidate of queued) {
    try { await state.pc.addIceCandidate(candidate); } catch {}
  }
}
socket.on("call-ended", () => closeCall(false));
$("endCallBtn").onclick = () => {
  socket.emit("call-ended", {});
  closeCall(false);
};

function openCallUI(mode, status) {
  $("callOverlay").classList.remove("hidden");
  $("callModeLabel").textContent = mode === "video" ? "VIDEO CALL" : "VOICE CALL";
  $("callPartnerName").textContent = $("partnerName").textContent || "Your person";
  $("voicePartnerName").textContent = $("partnerName").textContent || "Your person";
  $("callStatus").textContent = status;
  $("voiceCallStatus").textContent = status;
  $("videoStage").classList.toggle("active", mode === "video");
  $("voiceAvatar").classList.toggle("hidden", mode === "video");
  $("acceptBtn").classList.add("hidden");
  $("muteBtn").classList.remove("active");
  $("cameraBtn").classList.remove("active");
}
function closeCall(notify) {
  if (notify) socket.emit("call-ended", {});
  if (state.pc) { state.pc.ontrack = null; state.pc.close(); state.pc = null; }
  state.localStream?.getTracks().forEach(t => t.stop());
  state.localStream = null;
  state.remoteStream = null;
  state.pendingIce = [];
  $("localVideo").srcObject = null;
  $("remoteVideo").srcObject = null;
  $("remoteAudio").srcObject = null;
  $("callOverlay").classList.add("hidden");
  $("acceptBtn").classList.add("hidden");
  $("endCallBtn").querySelector("small").textContent = "End";
  state.muted = false; state.cameraOff = false;
  $("muteBtn").classList.remove("active");
  $("cameraBtn").classList.remove("active");
  $("muteBtn").querySelector("small").textContent = "Mute";
  $("cameraBtn").querySelector("small").textContent = "Camera off";
}
$("muteBtn").onclick = () => {
  if (!state.localStream) return;
  state.muted = !state.muted;
  state.localStream.getAudioTracks().forEach(t => t.enabled = !state.muted);
  $("muteBtn").classList.toggle("active", state.muted);
  $("muteBtn").querySelector("small").textContent = state.muted ? "Unmute" : "Mute";
};
$("cameraBtn").onclick = () => {
  if (!state.localStream) return;
  state.cameraOff = !state.cameraOff;
  state.localStream.getVideoTracks().forEach(t => t.enabled = !state.cameraOff);
  $("cameraBtn").classList.toggle("active", state.cameraOff);
  $("cameraBtn").querySelector("small").textContent = state.cameraOff ? "Camera on" : "Camera off";
};
$("flipBtn").onclick = async () => {
  if (!state.localStream || state.callMode !== "video") return toast("Camera flip is available during video calls.");
  try {
    state.facingMode = state.facingMode === "user" ? "environment" : "user";
    const newStream = await navigator.mediaDevices.getUserMedia({video:{facingMode:{ ideal: state.facingMode }},audio:false});
    const newTrack = newStream.getVideoTracks()[0];
    const sender = state.pc?.getSenders().find(s => s.track?.kind === "video");
    if (sender) await sender.replaceTrack(newTrack);
    const oldTrack = state.localStream.getVideoTracks()[0];
    if (oldTrack) { state.localStream.removeTrack(oldTrack); oldTrack.stop(); }
    state.localStream.addTrack(newTrack);
    $("localVideo").srcObject = state.localStream;
  } catch (err) {
    state.facingMode = state.facingMode === "user" ? "environment" : "user";
    toast("Could not switch camera. Check camera permission or device support.");
  }
};
$("speakerBtn").onclick = async () => {
  state.speaker = !state.speaker;
  const audio = $("remoteAudio");
  try {
    if (typeof audio.setSinkId === "function") {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const outputs = devices.filter(d => d.kind === "audiooutput");
      if (outputs.length > 1) {
        const chosen = state.speaker ? outputs[0] : outputs[outputs.length - 1];
        await audio.setSinkId(chosen.deviceId);
      } else {
        toast("Speaker routing is controlled by Android/browser on this device.");
      }
    } else {
      toast("Speaker routing is controlled by Android/browser on this device.");
    }
  } catch { toast("Speaker selection is not supported on this device."); }
  $("speakerBtn").classList.toggle("active", state.speaker);
  $("speakerBtn").querySelector("small").textContent = state.speaker ? "Speaker" : "Earpiece";
};

