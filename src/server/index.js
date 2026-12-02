import express from "express";
import http from "http";
import crypto from "crypto";
import { WebSocketServer } from "ws";
import ViteExpress from "vite-express";
import { Game } from "./game.js";
import { sanitizeName, MAX_MESSAGE_BYTES } from "../shared/protocol.js";

const PORT = Number(process.env.PORT || 3001);
const SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex");
const MAX_CONNECTIONS = 300;
const MAX_PER_IP = 20;

const app = express();
const server = http.createServer(app);
app.disable("x-powered-by");
app.set("trust proxy", true);

const game = new Game();

// ---------- session cookie ----------
const sign = (id) => crypto.createHmac("sha256", SECRET).update(id).digest("base64url").slice(0, 16);

const parseCookies = (header) =>
  Object.fromEntries(
    String(header || "")
      .split(";")
      .map((p) => p.trim().split("="))
      .filter((p) => p.length === 2)
      .map(([k, v]) => [k, decodeURIComponent(v)])
  );

function readSession(header) {
  const raw = parseCookies(header).wsid;
  if (!raw || !raw.includes(".")) return null;
  const [id, sig] = raw.split(".");
  if (!/^[a-f0-9]{24}$/.test(id)) return null;
  if (sign(id) !== sig) return null;
  return id;
}

app.use((req, res, next) => {
  let id = readSession(req.headers.cookie);
  if (!id) {
    id = crypto.randomBytes(12).toString("hex");
    res.cookie("wsid", `${id}.${sign(id)}`, {
      httpOnly: true,
      sameSite: "lax",
      secure: req.secure || req.get("x-forwarded-proto") === "https",
      maxAge: 30 * 24 * 60 * 60 * 1000,
      path: "/",
    });
  }
  req.sessionId = id;
  next();
});

app.get("/healthz", (req, res) => {
  res.json({
    ok: true,
    uptime: Math.round(process.uptime()),
    players: game.players.size,
    online: [...game.players.values()].filter((p) => p.online).length,
    round: game.round && {
      status: game.round.status,
      len: game.round.word.length,
      guessed: game.round.guessed.size,
    },
  });
});

// ---------- websocket ----------
const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });
const perIp = new Map();

game.onChange = () => broadcast();

function broadcast() {
  for (const ws of wss.clients) {
    if (ws.readyState === 1 && ws.playerId) {
      ws.send(JSON.stringify({ type: "state", state: game.serialize(ws.playerId) }));
    }
  }
}

function send(ws, payload) {
  if (ws.readyState === 1) ws.send(JSON.stringify(payload));
}

server.on("upgrade", (req, socket, head) => {
  let pathname;
  try {
    pathname = new URL(req.url, "http://localhost").pathname;
  } catch {
    return;
  }
  // Anything else (Vite HMR in dev) is left to its own handler.
  if (pathname !== "/ws") return;

  const id = readSession(req.headers.cookie);
  if (!id) {
    socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
    socket.destroy();
    return;
  }
  if (wss.clients.size >= MAX_CONNECTIONS) {
    socket.write("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n");
    socket.destroy();
    return;
  }
  const ip = (req.socket.remoteAddress || "?").replace(/^::ffff:/, "");
  const count = perIp.get(ip) || 0;
  if (count >= MAX_PER_IP) {
    socket.write("HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n");
    socket.destroy();
    return;
  }
  perIp.set(ip, count + 1);

  wss.handleUpgrade(req, socket, head, (ws) => {
    ws.playerId = id;
    ws.ip = ip;
    wss.emit("connection", ws, req);
  });
});

wss.on("connection", (ws) => {
  ws.isAlive = true;
  ws.on("pong", () => {
    ws.isAlive = true;
  });

  const player = game.connect(ws.playerId);
  send(ws, { type: "state", state: game.serialize(ws.playerId) });
  if (!player || !player.seenAt) return;

  ws.on("message", (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (!msg || typeof msg !== "object") return;

    if (msg.type === "join") {
      const name = sanitizeName(msg.name);
      if (name) game.rename(ws.playerId, name);
      return;
    }

    if (msg.type === "guess") {
      const result = game.guess(ws.playerId, msg.letter);
      if (!result.ok) {
        const text =
          result.text ||
          (result.reason === "cooldown"
            ? `Cooling down — ${Math.ceil(result.msLeft / 1000)}s left`
            : "That guess didn't take.");
        send(ws, { type: "notice", kind: result.reason, text });
      }
      return;
    }

    if (msg.type === "ping") send(ws, { type: "pong", t: Date.now() });
  });

  ws.on("close", () => {
    const ip = ws.ip;
    const c = (perIp.get(ip) || 1) - 1;
    if (c <= 0) perIp.delete(ip);
    else perIp.set(ip, c);
    game.disconnect(ws.playerId);
  });

  ws.on("error", () => {});
});

const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    try {
      ws.ping();
    } catch {}
  }
}, 30_000);
heartbeat.unref();

// ---------- static / dev server ----------
await ViteExpress.bind(app, server);
server.listen(PORT, "127.0.0.1", () => {
  console.log(`[words] listening on http://127.0.0.1:${PORT} (${process.env.NODE_ENV || "development"})`);
});

process.on("uncaughtException", (err) => console.error("[words] uncaught", err));
process.on("unhandledRejection", (err) => console.error("[words] unhandled", err));
