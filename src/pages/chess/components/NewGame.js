import React, { useState } from "react";
import ConnectPicker from "./ConnectPicker";
import Dialog from "./Dialog";
import { PieceArt } from "./Piece";
import { LEVEL_NAMES } from "./PlayerBar";
import { useConnectSearch } from "../../ludo/hooks/useConnectSearch";

export const MODES = [
  { id: "online", title: "Play online", text: "Invite a connect, wherever they are", piece: ["q", "w"], icon: "fa-globe" },
  { id: "computer", title: "Vs computer", text: "Easy, medium or hard", piece: ["n", "w"], icon: "fa-robot" },
  { id: "local", title: "Pass & play", text: "Two players on this device", piece: ["r", "w"], icon: "fa-users" },
];

const COLORS = [
  ["w", "White"],
  ["random", "Random"],
  ["b", "Black"],
];
const LEVEL_TEXT = { easy: "Relaxed, makes mistakes", medium: "A fair fight", hard: "Thinks further ahead" };
const LAST_KEY = "chess_last_setup"; // the level and colour picked last time

const readLast = () => {
  try {
    return JSON.parse(localStorage.getItem(LAST_KEY)) || {};
  } catch (_e) {
    return {};
  }
};

export const LevelPicker = ({ level, onChange, texts = LEVEL_TEXT }) => (
  <div className="chess-levels" role="radiogroup" aria-label="Level">
    {Object.entries(LEVEL_NAMES).map(([id, name], index) => (
      <button key={id} type="button" role="radio" aria-checked={level === id} className="chess-level" onClick={() => onChange(id)}>
        <span className="chess-level__bars" aria-hidden="true">
          {[0, 1, 2].map((bar) => (
            <span key={bar} className={bar <= index ? "is-on" : ""} />
          ))}
        </span>
        <span className="chess-level__name">{name}</span>
        <span className="chess-level__text">{texts[id]}</span>
      </button>
    ))}
  </div>
);

/** What a new game needs to know: who to play, how strong, which colour. */
const NewGame = ({ mode, me, busy, onStart, onClose }) => {
  const [last] = useState(readLast);
  const [level, setLevel] = useState(LEVEL_NAMES[last.level] ? last.level : "medium");
  const [color, setColor] = useState(["w", "b", "random"].includes(last.color) ? last.color : "w");
  const [person, setPerson] = useState(null);
  const [name, setName] = useState("");
  const search = useConnectSearch(me, mode === "online");
  const details = MODES.find((m) => m.id === mode) || MODES[0];

  const start = () => {
    try {
      localStorage.setItem(LAST_KEY, JSON.stringify({ level, color }));
    } catch (_e) {}
    if (mode === "computer") onStart({ opponent: { kind: "bot", level }, color });
    else if (mode === "local") onStart({ opponent: { kind: "local", name: name.trim() || "Player 2" }, color });
    else if (person) onStart({ opponent: { kind: "invite", profileId: String(person._id) }, color });
    else onStart({ opponent: { kind: "open" }, color });
  };

  return (
    <Dialog
      title={details.title}
      text={details.text}
      onClose={onClose}
      className="chess-dialog--sheet"
      testId="chess-new-game"
      actions={
        <button type="button" className="chess-btn chess-btn--main chess-btn--wide" onClick={start} disabled={busy}>
          {busy ? "Setting up…" : mode !== "online" ? "Start game" : person ? `Invite ${String(person.fullName || "player").split(" ")[0]}` : "Create a link to share"}
        </button>
      }
    >
      {mode === "online" && <ConnectPicker search={search} picked={person?._id} onPick={setPerson} />}
      {mode === "computer" && <LevelPicker level={level} onChange={setLevel} />}
      {mode === "local" && (
        <input
          className="chess-field"
          value={name}
          maxLength={40}
          onChange={(event) => setName(event.target.value)}
          placeholder="Name of the second player"
          aria-label="Name of the second player"
        />
      )}
      <div className="chess-colors" role="radiogroup" aria-label="Your colour">
        {COLORS.map(([id, label]) => (
          <button key={id} type="button" role="radio" aria-checked={color === id} className="chess-color" onClick={() => setColor(id)}>
            <span className={`chess-color__art ${id === "random" ? "is-both" : ""}`}>
              {id === "random" ? (
                <>
                  <PieceArt type="k" color="w" />
                  <PieceArt type="k" color="b" />
                </>
              ) : (
                <PieceArt type="k" color={id} />
              )}
            </span>
            {label}
          </button>
        ))}
      </div>
    </Dialog>
  );
};

export default NewGame;
