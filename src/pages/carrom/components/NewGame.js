import React, { useState } from "react";
import ConnectPicker from "../../chess/components/ConnectPicker";
import Dialog from "../../chess/components/Dialog";
import { LevelPicker } from "../../chess/components/NewGame";
import { LEVEL_NAMES } from "../../chess/components/PlayerBar";
import { useConnectSearch } from "../../ludo/hooks/useConnectSearch";
import { VARIANT_NAMES, VARIANT_TEXT } from "../lib/words";
import { PieceArt } from "./PieceArt";

export const MODES = [
  { id: "online", title: "Play online", text: "Invite a connect, wherever they are", tab: "A connect" },
  { id: "computer", title: "Vs computer", text: "Easy, medium or hard", tab: "Computer" },
  { id: "local", title: "Pass & play", text: "Two players on this device", tab: "Same device" },
];

export const LEVEL_TEXT = { easy: "Misses a lot", medium: "A fair fight", hard: "Seldom misses" };

const STARTS = [
  ["w", "You"],
  ["random", "Random"],
  ["b", "Them"],
];
const LAST_KEY = "carrom_last_setup"; // what was picked last time

const readLast = () => {
  try {
    return JSON.parse(localStorage.getItem(LAST_KEY)) || {};
  } catch (_e) {
    return {};
  }
};

/** The colour that comes with it: white always plays first. */
const StartArt = ({ id }) => (
  <span className={`carrom-start__art ${id === "random" ? "is-both" : ""}`} aria-hidden="true">
    {id !== "b" && <PieceArt kind="w" />}
    {id !== "w" && <PieceArt kind="b" />}
  </span>
);

/** What a new game needs to know: who to play, which game, and who starts. */
const NewGame = ({ mode: first, me, busy, onStart, onClose }) => {
  const [last] = useState(readLast);
  const [mode, setMode] = useState(first);
  const [level, setLevel] = useState(LEVEL_NAMES[last.level] ? last.level : "medium");
  const [variant, setVariant] = useState(VARIANT_NAMES[last.variant] ? last.variant : "classic");
  const [color, setColor] = useState(STARTS.some(([id]) => id === last.color) ? last.color : "w");
  const [person, setPerson] = useState(null);
  const [name, setName] = useState("");
  const search = useConnectSearch(me, mode === "online");

  const start = () => {
    try {
      localStorage.setItem(LAST_KEY, JSON.stringify({ level, variant, color }));
    } catch (_e) {}
    const opponent = {
      computer: { kind: "bot", level },
      local: { kind: "local", name: name.trim() || "Player 2" },
      online: person ? { kind: "invite", profileId: String(person._id) } : { kind: "open" },
    }[mode];
    onStart({ opponent, variant, color });
  };

  return (
    <Dialog
      title="New game"
      onClose={onClose}
      className="chess-dialog--sheet"
      testId="carrom-new-game"
      actions={
        <button type="button" className="chess-btn chess-btn--main chess-btn--wide" onClick={start} disabled={busy}>
          {busy ? "Setting up…" : mode !== "online" ? "Start game" : person ? `Invite ${String(person.fullName || "player").split(" ")[0]}` : "Create a link to share"}
        </button>
      }
    >
      <div className="carrom-setup">
        <div className="carrom-tabs" role="radiogroup" aria-label="Who you play">
          {MODES.map(({ id, tab }) => (
            <button key={id} type="button" role="radio" aria-checked={mode === id} onClick={() => setMode(id)}>
              {tab}
            </button>
          ))}
        </div>
        {mode === "online" && <ConnectPicker search={search} picked={person?._id} onPick={setPerson} />}
        {mode === "computer" && <LevelPicker level={level} onChange={setLevel} texts={LEVEL_TEXT} />}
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

        <h3>Game</h3>
        <div className="carrom-variants" role="radiogroup" aria-label="Game">
          {Object.entries(VARIANT_NAMES).map(([id, label]) => (
            <button key={id} type="button" role="radio" aria-checked={variant === id} onClick={() => setVariant(id)}>
              <strong>{label}</strong>
              <span>{VARIANT_TEXT[id]}</span>
            </button>
          ))}
        </div>

        <h3>Who starts</h3>
        <div className="carrom-starts" role="radiogroup" aria-label="Who starts">
          {STARTS.map(([id, label]) => (
            <button key={id} type="button" role="radio" aria-checked={color === id} onClick={() => setColor(id)}>
              <StartArt id={id} />
              {label}
            </button>
          ))}
        </div>
      </div>
    </Dialog>
  );
};

export default NewGame;
