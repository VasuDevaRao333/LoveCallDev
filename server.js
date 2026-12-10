import express from "express";
import http from "http";
import path from "path";
import { fileURLToPath } from "url";
import { Server } from "socket.io";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  maxHttpBufferSize: 12e6,
  cors: { origin: "*" }
});

const builtWebDir = path.join(__dirname, "dist");
const sourceWebDir = path.join(__dirname, "public");
app.use(express.static(builtWebDir));
app.use(express.static(sourceWebDir));
app.get("/health", (_req, res) => res.json({ ok: true, service: "LoveCall" }));
app.get("/api/ice-servers", (_req, res) => {
  const servers = [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" }
  ];
  const turnUrls = (process.env.TURN_URLS || "").split(",").map(v => v.trim()).filter(Boolean);
  if (turnUrls.length && process.env.TURN_USERNAME && process.env.TURN_CREDENTIAL) {
    servers.push({ urls: turnUrls, username: process.env.TURN_USERNAME, credential: process.env.TURN_CREDENTIAL });
  }
  res.json({ iceServers: servers, hasTurn: turnUrls.length > 0 });
});

io.on("connection", (socket) => {
  socket.on("join-room", ({ room, name } = {}) => {
    if (typeof room !== "string" || !/^[a-zA-Z0-9_-]{4,40}$/.test(room)) {
      socket.emit("app-error", "Room code must be 4–40 letters or numbers.");
      return;
    }
    const existing = io.sockets.adapter.rooms.get(room);
    if (existing && existing.size >= 2) {
      socket.emit("app-error", "This room already has two people.");
      return;
    }
    socket.data.room = room;
    socket.data.name = String(name || "Guest").slice(0, 32);
    socket.join(room);
    const peers = [...(io.sockets.adapter.rooms.get(room) || [])]
      .filter((id) => id !== socket.id);
    socket.emit("room-joined", { socketId: socket.id, peers });
    socket.to(room).emit("peer-joined", {
      socketId: socket.id,
      name: socket.data.name
    });
  });

  socket.on("chat-message", (payload = {}) => {
    const room = socket.data.room;
    if (!room || typeof payload.text !== "string") return;
    const text = payload.text.trim().slice(0, 4000);
    if (!text) return;
    io.to(room).emit("chat-message", {
      id: `${Date.now()}-${socket.id}`,
      from: socket.id,
      name: socket.data.name,
      text,
      at: Date.now()
    });
  });

  socket.on("photo-message", (payload = {}) => {
    const room = socket.data.room;
    if (!room || typeof payload.dataUrl !== "string") return;
    if (!/^data:image\/(png|jpeg|webp|gif);base64,/.test(payload.dataUrl)) return;
    if (payload.dataUrl.length > 8_000_000) {
      socket.emit("app-error", "Photo is too large. Please choose an image under 6 MB.");
      return;
    }
    io.to(room).emit("photo-message", {
      id: `${Date.now()}-${socket.id}`,
      from: socket.id,
      name: socket.data.name,
      dataUrl: payload.dataUrl,
      fileName: String(payload.fileName || "photo").slice(0, 100),
      at: Date.now()
    });
  });

  for (const event of ["call-offer", "call-answer", "ice-candidate", "call-ended"]) {
    socket.on(event, (payload) => {
      const room = socket.data.room;
      if (room) socket.to(room).emit(event, { ...payload, from: socket.id });
    });
  }

  socket.on("disconnect", () => {
    if (socket.data.room) {
      socket.to(socket.data.room).emit("peer-left", { socketId: socket.id });
    }
  });
});

const port = process.env.PORT || 3000;
server.listen(port, "0.0.0.0", () => {
  console.log(`LoveCall listening on ${port}`);
});

