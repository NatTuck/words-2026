// Wire protocol constants shared by server and client.

export const COOLDOWN_MS = 10_000;   // per-player guess cooldown
export const MAX_LIVES = 6;          // wrong guesses before a player is out
export const ROUND_MS = 180_000;     // hard cap on a round
export const INTERMISSION_MS = 6_000;
export const MAX_NAME = 16;
export const MAX_MESSAGE_BYTES = 512;

export const EVENTS_KEPT = 12;

export function sanitizeName(raw) {
  const s = String(raw ?? "")
    .replace(/[^\p{L}\p{N} _.-]/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_NAME);
  return s || null;
}

export function patternOf(word, guessed) {
  return [...word].map((ch) => (guessed.has(ch) ? ch : "_")).join("");
}

export function isSolved(word, guessed) {
  return [...word].every((ch) => guessed.has(ch));
}
