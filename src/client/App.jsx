import { useCallback, useEffect, useMemo, useRef, useState } from "react";

const MAX_LIVES = 6;
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

const BALLOON_COLORS = ["#ff6b6b", "#ffd166", "#4ecdc4", "#a78bfa", "#f472b6", "#60a5fa"];
const BALLOON_SLOTS = [
  [56, 96],
  [110, 52],
  [164, 96],
  [70, 170],
  [150, 170],
  [110, 148],
];
const KNOT = [110, 288];

function Balloons({ lives }) {
  const safeLives = Math.max(0, Math.min(MAX_LIVES, lives ?? MAX_LIVES));
  const prev = useRef(safeLives);
  const [burst, setBurst] = useState(-1);

  useEffect(() => {
    if (safeLives < prev.current) {
      setBurst(prev.current - 1);
      prev.current = safeLives;
      const t = setTimeout(() => setBurst(-1), 520);
      return () => clearTimeout(t);
    }
    prev.current = safeLives;
  }, [safeLives]);

  return (
    <svg className="balloons" viewBox="0 0 220 300" role="img" aria-label={`${safeLives} of ${MAX_LIVES} balloons left`}>
      {BALLOON_SLOTS.map(([cx, cy], i) => {
        const popped = i >= safeLives;
        const color = BALLOON_COLORS[i];
        return (
          <g key={i} className={`balloon ${popped ? "popped" : ""} ${burst === i ? "bursting" : ""}`}>
            <path className="string" d={`M${cx} ${cy + 40} Q ${cx - 4} ${cy + 78} ${KNOT[0]} ${KNOT[1]}`} />
            {popped ? (
              <>
                <ellipse className="ghost" cx={cx} cy={cy} rx="28" ry="34" />
                {burst === i && (
                  <g className="shards" stroke={color}>
                    <path d={`M${cx - 30} ${cy - 14} l-15 -11`} />
                    <path d={`M${cx + 30} ${cy - 14} l15 -11`} />
                    <path d={`M${cx - 34} ${cy + 8} l-17 3`} />
                    <path d={`M${cx + 34} ${cy + 8} l17 3`} />
                    <path d={`M${cx - 13} ${cy + 31} l-7 15`} />
                    <path d={`M${cx + 13} ${cy + 31} l7 15`} />
                  </g>
                )}
              </>
            ) : (
              <>
                <ellipse cx={cx} cy={cy} rx="30" ry="36" fill={color} opacity=".92" />
                <ellipse
                  cx={cx - 9}
                  cy={cy - 13}
                  rx="8"
                  ry="11"
                  fill="#fff"
                  opacity=".35"
                  transform={`rotate(-20 ${cx - 9} ${cy - 13})`}
                />
                <path d={`M${cx - 6} ${cy + 34} L${cx} ${cy + 45} L${cx + 6} ${cy + 34} Z`} fill={color} />
              </>
            )}
          </g>
        );
      })}
      <circle cx={KNOT[0]} cy={KNOT[1]} r="4" fill="#5d6b8a" />
    </svg>
  );
}

function BalloonPips({ lives }) {
  return (
    <span className="pips" aria-label={`${lives} of ${MAX_LIVES} lives left`}>
      {Array.from({ length: MAX_LIVES }).map((_, i) => (
        <svg key={i} viewBox="0 0 12 17" className={i < lives ? "on" : "off"}>
          <ellipse cx="6" cy="6" rx="4.6" ry="5.4" fill={i < lives ? BALLOON_COLORS[i] : "none"} />
          <path d="M6 11.8l-1 1.9h2z" fill={i < lives ? BALLOON_COLORS[i] : "#31405c"} />
        </svg>
      ))}
    </span>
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
            <span className="lives">
              {round.status === "playing" ? <BalloonPips lives={p.lives} /> : null}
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
            <div className="art">
              <Balloons lives={state?.you?.lives ?? MAX_LIVES} />
              <p className={`artHint ${state?.you?.out ? "out" : ""}`}>
                {state?.you?.out
                  ? "All popped — back next word"
                  : `${state?.you?.lives ?? MAX_LIVES} of ${MAX_LIVES} left`}
              </p>
            </div>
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
              <div className={`cooldown ${cooldown > 0 ? "active" : ""}`}>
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
