import { Game } from "../src/server/game.js";
import { MAX_LIVES } from "../src/shared/protocol.js";

const g = new Game();
g.onChange = () => {};
const ok = [];
const bad = [];
const check = (cond, label, extra = "") => (cond ? ok : bad).push(label + (extra ? ` (${extra})` : ""));

const idA = "a".repeat(24);
const idB = "b".repeat(24);
const A = g.connect(idA);
const B = g.connect(idB);
g.rename(idA, "Alpha");
g.rename(idB, "Beta");

const word = g.round.word;
check(word.length >= 5 && word.length <= 9, "answer length 5-9", word);

// correct guess reveals + scores
const hit = g.guess(idA, word[0].toUpperCase());
check(hit.ok && hit.hit, "correct guess accepted");
check(A.score === 1 && A.correct === 1, "score +1 on hit", `score=${A.score}`);

// cooldown blocks the next immediate guess
const blocked = g.guess(idA, "q");
check(!blocked.ok && blocked.reason === "cooldown", "cooldown blocks second guess", blocked.reason);

// repeat letter rejected once cooldown cleared
A.nextGuessAt = 0;
const repeat = g.guess(idA, word[0].toUpperCase());
check(!repeat.ok && repeat.reason === "used", "repeat letter rejected", repeat.reason);

// wrong guess costs a life and a point
const other = "qzxjkwvy".split("").find((l) => !word.toUpperCase().includes(l));
A.nextGuessAt = 0;
const miss = g.guess(idA, other);
check(miss.ok && miss.hit === false, "wrong guess accepted");
check(A.lives === MAX_LIVES - 1 && A.score === 0, "wrong guess costs life+point", `lives=${A.lives} score=${A.score}`);

// solve the word with B
for (const ch of new Set(word.toUpperCase().split(""))) {
  B.nextGuessAt = 0;
  g.guess(idB, ch);
}
check(g.round.status === "intermission", "round ends on solve", g.round.status);
check(g.round.solvedBy === "Beta", "solver recorded", g.round.solvedBy);
const snap = g.serialize(idA);
check(snap.round.answer?.toLowerCase() === word.toLowerCase(), "answer revealed between rounds", snap.round.answer);
check(snap.players[0].name === "Beta" && snap.players[0].score > 0, "leaderboard sorted by score", JSON.stringify(snap.players.map((p) => [p.name, p.score])));

// new round resets lives but keeps scores
const scoreB = B.score;
g.round.nextRoundAt = Date.now() - 1;
g.tick();
check(g.round.status === "playing", "next round starts after intermission");
check(B.lives === MAX_LIVES && B.score === scoreB, "lives reset, score kept", `lives=${B.lives} score=${B.score}`);

// six misses puts a player out
A.out = false;
A.lives = MAX_LIVES;
A.nextGuessAt = 0;
const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
for (let i = 0; i < MAX_LIVES; i++) {
  const letter = alphabet.find((l) => !g.round.word.includes(l) && !g.round.guessed.has(l));
  A.nextGuessAt = 0;
  const r = g.guess(idA, letter);
  if (!r.ok) console.log("  .. guess rejected:", letter, r.reason);
}
check(A.out === true, "player out after max lives", `lives=${A.lives}`);
const outGuess = g.guess(idA, "e");
check(!outGuess.ok && outGuess.reason === "out", "out player cannot guess");

console.log("PASS:", ok.length);
ok.forEach((l) => console.log("  ok  ", l));
if (bad.length) {
  console.log("FAIL:", bad.length);
  bad.forEach((l) => console.log("  XX  ", l));
  process.exit(1);
}
process.exit(0);
