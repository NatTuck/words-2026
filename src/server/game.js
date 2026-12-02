import {
  COOLDOWN_MS,
  MAX_LIVES,
  ROUND_MS,
  INTERMISSION_MS,
  EVENTS_KEPT,
  patternOf,
  isSolved,
} from "../shared/protocol.js";
import { WORDS } from "./words.js";

// Only 5-9 letter answers, deduped and lowercased.
const ANSWERS = [...new Set(WORDS.map((w) => w.trim().toLowerCase()))].filter(
  (w) => w.length >= 5 && w.length <= 9 && /^[a-z]+$/.test(w)
);

const shuffle = (arr) => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

const OFFLINE_PRUNE_MS = 30 * 60 * 1000;

export class Game {
  constructor() {
    this.players = new Map(); // id -> player
    this.queue = [];
    this.round = null;
    this.events = [];
    this.eventSeq = 0;
    this.onChange = () => {};
    this.startedAt = Date.now();

    this.startRound();
    setInterval(() => this.tick(), 500).unref();
    setInterval(() => this.prune(), 60_000).unref();
  }

  // ---------- players ----------

  ensurePlayer(id) {
    let p = this.players.get(id);
    if (!p) {
      p = {
        id,
        name: null,
        score: 0,
        correct: 0,
        wrong: 0,
        lives: MAX_LIVES,
        out: false,
        nextGuessAt: 0,
        online: false,
        sockets: 0,
        seenAt: Date.now(),
      };
      this.players.set(id, p);
      p.name = `Player-${id.slice(0, 4)}`;
    }
    return p;
  }

  connect(id) {
    const p = this.ensurePlayer(id);
    p.sockets += 1;
    p.online = true;
    p.seenAt = Date.now();
    this.onChange();
    return p;
  }

  disconnect(id) {
    const p = this.players.get(id);
    if (!p) return;
    p.sockets = Math.max(0, p.sockets - 1);
    if (p.sockets === 0) {
      p.online = false;
      p.seenAt = Date.now();
    }
    this.onChange();
  }

  rename(id, rawName) {
    const p = this.players.get(id);
    if (!p || !rawName) return;
    if (p.name !== rawName) {
      const old = p.name;
      p.name = rawName;
      if (old) this.pushEvent("join", `${rawName} joined`);
      this.onChange();
    }
  }

  prune() {
    const now = Date.now();
    for (const [id, p] of this.players) {
      if (!p.online && p.sockets === 0 && now - p.seenAt > OFFLINE_PRUNE_MS) {
        this.players.delete(id);
      }
    }
  }

  // ---------- round ----------

  nextWord() {
    if (this.queue.length === 0) this.queue = shuffle(ANSWERS);
    return this.queue.pop();
  }

  startRound() {
    const word = this.nextWord().toUpperCase();
    this.round = {
      word,
      guessed: new Set(),
      wrong: [],
      status: "playing",
      startedAt: Date.now(),
      endsAt: Date.now() + ROUND_MS,
      solvedBy: null,
      nextRoundAt: null,
    };
    for (const p of this.players.values()) {
      p.lives = MAX_LIVES;
      p.out = false;
    }
    this.pushEvent("round", `New word — ${word.length} letters`);
    this.onChange();
  }

  endRound(reason, solver = null) {
    if (!this.round || this.round.status !== "playing") return;
    this.round.status = "intermission";
    this.round.solvedBy = solver ? solver.name : null;
    this.round.nextRoundAt = Date.now() + INTERMISSION_MS;
    const word = this.round.word;
    if (reason === "solved") this.pushEvent("solved", `${solver.name} solved it — ${word.toUpperCase()}`);
    else if (reason === "wiped") this.pushEvent("fail", `Everyone is out — the word was ${word.toUpperCase()}`);
    else this.pushEvent("timeout", `Time up — the word was ${word.toUpperCase()}`);
    this.onChange();
  }

  tick() {
    const now = Date.now();
    if (!this.round) return;
    if (this.round.status === "playing") {
      if (now >= this.round.endsAt) this.endRound("timeout");
      else {
        const anyone = [...this.players.values()].some((p) => p.online && !p.out);
        if (!anyone) {
          const connected = [...this.players.values()].some((p) => p.online);
          if (connected) this.endRound("wiped");
        }
      }
    } else if (this.round.status === "intermission" && now >= this.round.nextRoundAt) {
      this.startRound();
    }
  }

  // ---------- guessing ----------

  guess(id, rawLetter) {
    const p = this.players.get(id);
    if (!p) return { ok: false, reason: "unknown" };

    const letter = String(rawLetter || "").toUpperCase();
    if (!/^[A-Z]$/.test(letter)) return { ok: false, reason: "invalid" };

    const r = this.round;
    if (!r || r.status !== "playing") return { ok: false, reason: "between", text: "Wait for the next word." };
    if (p.out) return { ok: false, reason: "out", text: "You're out this round — spectating." };

    const now = Date.now();
    if (now < p.nextGuessAt) {
      return { ok: false, reason: "cooldown", msLeft: p.nextGuessAt - now };
    }
    if (r.guessed.has(letter)) return { ok: false, reason: "used", text: `${letter} was already guessed.` };

    p.nextGuessAt = now + COOLDOWN_MS;
    r.guessed.add(letter);

    if (r.word.includes(letter)) {
      p.correct += 1;
      p.score += 1;
      this.pushEvent("correct", `${p.name} guessed ${letter}`);
      if (isSolved(r.word, r.guessed)) this.endRound("solved", p);
      else this.onChange();
      return { ok: true, hit: true };
    }

    p.wrong += 1;
    p.score -= 1;
    p.lives -= 1;
    r.wrong.push(letter);
    this.pushEvent("wrong", `${p.name} guessed ${letter} — miss`);

    if (p.lives <= 0) {
      p.out = true;
      this.pushEvent("out", `${p.name} is out of lives`);
    }
    const anyLeft = [...this.players.values()].some((q) => !q.out && q.online);
    if (!anyLeft) this.endRound("wiped");
    else this.onChange();

    return { ok: true, hit: false };
  }

  // ---------- serialization ----------

  pushEvent(kind, text) {
    this.events.push({ id: ++this.eventSeq, kind, text, at: Date.now() });
    if (this.events.length > EVENTS_KEPT) this.events.splice(0, this.events.length - EVENTS_KEPT);
  }

  serialize(playerId) {
    const now = Date.now();
    const r = this.round;
    const p = this.players.get(playerId);
    const revealed = r.status !== "playing";

    const players = [...this.players.values()]
      .filter((q) => q.online || q.score !== 0)
      .map((q) => ({
        id: q.id,
        name: q.name,
        score: q.score,
        lives: q.lives,
        online: q.online,
        out: q.out,
        you: q.id === playerId,
      }))
      .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));

    return {
      serverTime: now,
      you: p
        ? {
            id: p.id,
            name: p.name,
            score: p.score,
            lives: p.lives,
            correct: p.correct,
            wrong: p.wrong,
            out: p.out,
            nextGuessAt: Math.max(0, p.nextGuessAt - now),
          }
        : null,
      round: {
        status: r.status,
        len: r.word.length,
        pattern: patternOf(r.word, r.guessed),
        guessed: [...r.guessed],
        wrong: [...r.wrong],
        answer: revealed ? r.word : null,
        solvedBy: r.solvedBy,
        endsIn: Math.max(0, r.endsAt - now),
        nextRoundIn: r.nextRoundAt ? Math.max(0, r.nextRoundAt - now) : null,
      },
      players,
      events: this.events.slice(-EVENTS_KEPT).reverse(),
      online: players.filter((q) => q.online).length,
    };
  }
}
