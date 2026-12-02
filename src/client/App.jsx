import { useCallback, useEffect, useMemo, useRef, useState } from "react";

const MAX_LIVES = 6;
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

function Hangman({ lives }) {
  const lost = Math.min(MAX_LIVES, MAX_LIVES - Math.max(0, lives));
  const show = (n) => lost >= n;
  return (
    <svg className="gallows" viewBox="0 0 200 240" aria-label={`${lost} of ${MAX_LIVES} lives lost`}>
      <g stroke="var(--ink-dim)" strokeWidth="6" strokeLinecap="round" fill="none">
        <path d="M26 222h108" />
        <path d="M52 222V24" />
        <path d="M52 24h92" />
        <path d="M144 24v22" />
      </g>
      <g stroke="var(--hot)" strokeWidth="6" strokeLinecap="round" fill="none" className="figure">
        {show(1) && <circle cx="144" cy="62" r="16" />}
        {show(2) && <path d="M144 78v44" />}
        {show(3) && <path d="M144 92l-26 22" />}
        {show(4) && <path d="M144 92l26 22" />}
        {show(5) && <path d="M144 122l-22 36" />}
        {show(6) && <path d="M144 122l22 36" />}
      </g>
    </svg>
  );
}

function Word({ pattern, revealed }) {
  const chars = [...pattern];
  return (
    <div className={`word ${revealed ? "revealed" : ""}`} aria-live="polite">
      {chars.map((ch, i) =>
        ch === " " ? (
          <span key={i} className="gap" />
        ) : (
          <span key={i} className={`tile ${ch !== "_" ? "filled" : ""}`}>
            {ch === "_" ? "" : ch.toUpperCase()}
          </span>
        )
      )}
    </div>
  );
}

function Keyboard({ round, you, cooldown, onGuess, disabled }) {
  const correct = new Set(round.pattern.replace(/_/g, "").toUpperCase().split(""));
  const wrong = new Set(round.wrong);
  return (
    <div className="keys">
      {ALPHABET.map((letter) => {
        const isCorrect = correct.has(letter);
        const isWrong = wrong.has(letter);
        const used = isCorrect || isWrong;
        const blocked = disabled || used || cooldown > 0 || you?.out || round.status !== "playing";
        return (
          <button
            key={letter}
            className={`key ${isCorrect ? "hit" : ""} ${isWrong ? "miss" : ""}`}
            disabled={blocked}
            onClick={() => onGuess(letter)}
          >
            {letter}
          </button>
        );
      })}
    </div>
  );
}

function Scoreboard({ players, you, round }) {
  return (
    <div className="panel">
      <h2>
        Leaderboard <span className="muted">score</span>
      </h2>
      <ol className="scores">
        {players.length === 0 && <li className="empty">Nobody here yet.</li>}
        {players.map((p, i) => (
          <li key={p.id} className={`${p.you ? "me" : ""} ${p.online ? "" : "offline"}`}>
            <span className="rank">{i + 1}</span>
            <span className="who">
              {p.name}
              {p.you && <em> you</em>}
            </span>
            <span className="pips">
              {round.status === "playing" &&
                Array.from({ length: MAX_LIVES }).map((_, k) => (
                  <i key={k} className={k < p.lives ? "on" : "off"} />
                ))}
            </span>
            <span className="pts">{p.score > 0 ? `+${p.score}` : p.score}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Feed({ events }) {
  return (
    <div className="panel feed-panel">
      <h2>Activity</h2>
      <ul className="feed">
        {events.length === 0 && <li className="empty">Waiting for the first guess…</li>}
        {events.map((e) => (
          <li key={e.id} className={e.kind}>
            {e.text}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function App() {
  const [state, setState] = useState(null);
  const [name, setName] = useState(() => localStorage.getItem("words.name") || "");
  const [draft, setDraft] = useState(name);
  const [conn, setConn] = useState("connecting");
  const [notice, setNotice] = useState(null);
  const [now, setNow] = useState(Date.now());
  const [recvAt, setRecvAt] = useState(Date.now());
  const [askName, setAskName] = useState(() => !localStorage.getItem("words.name"));

  const wsRef = useRef(null);
  const nameRef = useRef(name);
  const retryRef = useRef(0);
  const aliveRef = useRef(true);

  useEffect(() => {
    nameRef.current = name;
  }, [name]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(t);
  }, []);

  const connect = useCallback(() => {
    if (!aliveRef.current) return;
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${proto}//${location.host}/ws`);
    wsRef.current = ws;
    setConn("connecting");

    ws.onopen = () => {
      retryRef.current = 0;
      setConn("online");
      if (nameRef.current) ws.send(JSON.stringify({ type: "join", name: nameRef.current }));
    };
    ws.onmessage = (ev) => {
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (msg.type === "state") {
        setState(msg.state);
        setRecvAt(Date.now());
      } else if (msg.type === "notice") {
        setNotice({ text: msg.text, at: Date.now(), kind: msg.kind });
      }
    };
    ws.onclose = () => {
      if (!aliveRef.current) return;
      setConn("offline");
      const delay = Math.min(5000, 500 * 2 ** retryRef.current++);
      setTimeout(connect, delay);
    };
    ws.onerror = () => ws.close();
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    connect();
    return () => {
      aliveRef.current = false;
      wsRef.current?.close();
    };
  }, [connect]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 2600);
    return () => clearTimeout(t);
  }, [notice]);

  const join = (value) => {
    const clean = value.trim().slice(0, 16);
    if (!clean) return;
    localStorage.setItem("words.name", clean);
    setName(clean);
    setAskName(false);
    wsRef.current?.send(JSON.stringify({ type: "join", name: clean }));
  };

  const guess = (letter) => {
    if (!wsRef.current || wsRef.current.readyState !== 1) return;
    wsRef.current.send(JSON.stringify({ type: "guess", letter }));
  };

  const elapsed = now - recvAt;
  const cooldown = state?.you ? Math.max(0, state.you.nextGuessAt - elapsed) : 0;
  const cdSeconds = Math.ceil(cooldown / 1000);
  const roundLeft = state ? Math.max(0, Math.round((state.round.endsIn - elapsed) / 1000)) : 0;
  const nextRound = state?.round.nextRoundIn != null ? Math.max(0, state.round.nextRoundIn - elapsed) : 0;
  const revealed = state?.round.status !== "playing";

  const status = useMemo(() => {
    if (!state) return "Connecting…";
    if (state.round.status === "intermission") return `Next word in ${Math.ceil(nextRound / 1000)}s`;
    if (state.you?.out) return "Out this round — spectating";
    if (cooldown > 0) return `Cooling down ${cdSeconds}s`;
    return `Your move — ${roundLeft}s left in the round`;
  }, [state, cooldown, cdSeconds, roundLeft, nextRound]);

  return (
    <div className="app">
      <header>
        <div className="brand">
          <span className="logo">W</span>
          <div>
            <h1>Words</h1>
            <p className="tag">multiplayer hangman</p>
          </div>
        </div>
        <div className="hud">
          <span className={`pill ${conn}`}>{conn === "online" ? "live" : conn}</span>
          <span className="pill ghost">{state?.online ?? 0} online</span>
          <span className="pill ghost">score = hits − misses</span>
        </div>
      </header>

      <main>
        <section className="stage">
          <div className="roundbar">
            <span className="status">{status}</span>
            {roundLeft > 0 && state?.round.status === "playing" && (
              <span className="timer">{roundLeft}s</span>
            )}
          </div>

          <div className="board">
            <Hangman lives={state?.you?.lives ?? MAX_LIVES} />
            <div className="wordwrap">
              {state ? (
                <Word pattern={state.round.pattern} revealed={revealed} />
              ) : (
                <div className="word placeholder">loading…</div>
              )}
              {revealed && state?.round.answer && (
                <p className="answer">
                  {state.round.solvedBy ? `${state.round.solvedBy} got it.` : "The word was"} —{" "}
                  <b>{state.round.answer.toUpperCase()}</b>
                </p>
              )}
              <div className="cooldown">
                <div className="bar" style={{ width: `${100 - (cooldown / 10000) * 100}%` }} />
              </div>
              {state && (
                <Keyboard
                  round={state.round}
                  you={state.you}
                  cooldown={cooldown}
                  onGuess={guess}
                  disabled={conn !== "online"}
                />
              )}
            </div>
          </div>
        </section>

        <aside className="side">
          {state && <Scoreboard players={state.players} you={state.you} round={state.round} />}
          {state && <Feed events={state.events} />}
        </aside>
      </main>

      {notice && <div className={`toast ${notice.kind || ""}`}>{notice.text}</div>}

      {askName && (
        <div className="overlay">
          <form
            className="card"
            onSubmit={(e) => {
              e.preventDefault();
              join(draft);
            }}
          >
            <h2>Pick a name</h2>
            <p>It shows on the leaderboard for everyone in the room.</p>
            <input
              autoFocus
              maxLength={16}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="e.g. Bram"
            />
            <div className="row">
              <button type="submit" disabled={!draft.trim()}>
                Play
              </button>
              <button type="button" className="ghost" onClick={() => join(`Guest-${Math.floor(Math.random() * 900 + 100)}`)}>
                Play as guest
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
