// Throwaway smoke test: two players over the public wss endpoint.
import WebSocket from "ws";

const BASE = process.env.BASE || "https://words.homework.quest";
const WS = BASE.replace(/^http/, "ws") + "/ws";

async function session(name) {
  const res = await fetch(BASE + "/", { redirect: "manual" });
  const cookie = (res.headers.getSetCookie?.() || []).map((c) => c.split(";")[0]).join("; ");
  if (!cookie) throw new Error("no session cookie");
  const ws = new WebSocket(WS, { headers: { Cookie: cookie } });
  const inbox = [];
  ws.on("message", (d) => inbox.push(JSON.parse(d.toString())));
  await new Promise((r, j) => {
    ws.once("open", r);
    ws.once("error", j);
  });
  ws.send(JSON.stringify({ type: "join", name }));
  return { ws, inbox };
}

const a = await session("SmokeA");
const b = await session("SmokeB");
await new Promise((r) => setTimeout(r, 400));

const latest = (s) => [...s.inbox].reverse().find((m) => m.type === "state")?.state;

const before = latest(a);
console.log("round len:", before.round.len, "pattern:", before.round.pattern);
console.log("players:", before.players.map((p) => `${p.name}=${p.score}`).join(", "));

// pick a letter that is certainly wrong if possible, else any
const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
const answer = before.round.pattern;
const wrong = letters.find((l) => !answer.includes(l));
const right = [...new Set(answer.replace(/_/g, ""))][0] || null;

a.ws.send(JSON.stringify({ type: "guess", letter: wrong }));
await new Promise((r) => setTimeout(r, 300));
const afterMiss = latest(a);
console.log("A after miss:", { score: afterMiss.you.score, lives: afterMiss.you.lives, cd: afterMiss.you.nextGuessAt });

// immediate second guess should be rejected by cooldown
a.ws.send(JSON.stringify({ type: "guess", letter: wrong === "Z" ? "Y" : "Z" }));
await new Promise((r) => setTimeout(r, 300));
const notice = [...a.inbox].reverse().find((m) => m.type === "notice");
console.log("cooldown notice:", notice?.text, notice?.kind);

// B guesses a correct letter if available
if (right) {
  b.ws.send(JSON.stringify({ type: "guess", letter: right }));
  await new Promise((r) => setTimeout(r, 300));
}
const finalState = latest(a);
console.log("B score:", finalState.players.find((p) => p.name === "SmokeB")?.score);
console.log("pattern now:", finalState.round.pattern);
console.log("events:", finalState.events.slice(0, 3).map((e) => e.text));

a.ws.close();
b.ws.close();
setTimeout(() => process.exit(0), 200);
