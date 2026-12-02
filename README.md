# Words — multiplayer hangman

A real-time, many-player hangman for a single shared room. Anyone can join,
everyone sees the same word and board, each player has their own lives and their
own 10-second guess cooldown.

Live at **https://words.homework.quest**

## Rules

- One shared word (5–9 letters) per round; the board and guessed letters are shared.
- Every player has **6 lives** per round. A wrong letter costs a life and a point.
- **Score = correct guesses − wrong guesses**, kept across rounds; the leaderboard
  is sorted highest first.
- **10-second cooldown** per player per guess, enforced server-side.
- Lose all lives and you spectate until the next word. A round also ends when the
  word is solved or the 3-minute cap expires; then a 6-second intermission shows
  the answer before the next word.

## Stack

- React 19 + Vite front end
- `vite-express` serving the SPA (Vite middleware in dev, `dist/` in production)
- `express` + `ws` for HTTP and the game socket at `/ws`
- In-memory game state only — a restart starts a fresh room

## Design notes

- **Server-authoritative.** Guesses are validated for turn, cooldown, duplicates
  and whether the player is still alive before they count. The client only
  renders state.
- **The answer never reaches a live client.** While a round is playing, the wire
  carries only the masked pattern (`_ _ a _ _`) and the guessed-letter sets; the
  answer is included in the state only during the intermission.
- **Identity survives a refresh.** A signed `wsid` cookie (HMAC, `httpOnly`)
  keys the player, so reloading keeps your score and remaining cooldown rather
  than resetting them. Nothing is persisted server-side beyond memory.
- **Health check** at `/healthz`: uptime, players, online count, round status.

## Run it

```bash
npm install

# development (Vite middleware + HMR on the same port)
npm run dev

# production
npm run build
NODE_ENV=production PORT=3001 node src/server/index.js
```

The server binds `127.0.0.1:3001` and expects nginx to terminate TLS in front of
it (WebSocket upgrade on `/ws`).

## Tests

```bash
node scripts/game-test.mjs   # 15 in-process checks of scoring, cooldown, lives, rounds
node scripts/smoke.mjs       # two real clients against the live wss:// endpoint
```

## Layout

```
src/client/     React UI (App.jsx, style.css)
src/server/     index.js (HTTP + ws), game.js (state machine), words.js (answer list)
src/shared/     protocol.js — constants and helpers imported by both sides
```
