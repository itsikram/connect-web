import React from "react";
import Dialog from "../../chess/components/Dialog";
import { HOW_TO_PLAY, VARIANT_NAMES, VARIANT_TEXT } from "../lib/words";
import { PieceArt } from "./PieceArt";

const HINT_KEY = "carrom_hint_seen";

/** The aiming hint is shown once on this device. */
export const isHintSeen = () => {
  try {
    return localStorage.getItem(HINT_KEY) === "1";
  } catch (_e) {
    return true;
  }
};
export const rememberHint = () => {
  try {
    localStorage.setItem(HINT_KEY, "1");
  } catch (_e) {}
};

/** The rules in a few lines, and what the two games are about. */
const HowToPlay = ({ variant, onClose }) => (
  <Dialog
    title="How to play"
    onClose={onClose}
    className="chess-dialog--sheet"
    testId="carrom-how"
    actions={
      <button type="button" className="chess-btn chess-btn--main chess-btn--wide" onClick={onClose}>
        Got it
      </button>
    }
  >
    <div className="carrom-how">
      <ol>
        {HOW_TO_PLAY.map(([title, text]) => (
          <li key={title}>
            <strong>{title}</strong>
            {text}
          </li>
        ))}
      </ol>
      {(variant ? [variant] : Object.keys(VARIANT_NAMES)).map((id) => (
        <p key={id}>
          <strong>{VARIANT_NAMES[id]}</strong>
          {VARIANT_TEXT[id]}
        </p>
      ))}
    </div>
  </Dialog>
);

/** A finger that pulls back from the striker, over and over. */
const PullPicture = () => (
  <span className="carrom-pull" aria-hidden="true">
    <span className="carrom-pull__line" />
    <span className="carrom-pull__striker">
      <PieceArt kind="s" />
    </span>
    <span className="carrom-pull__finger" />
  </span>
);

/** On the first turn ever: how to shoot. The board under it stays free to use. */
export const FirstHint = ({ onClose, onMore }) => {
  const [title, text] = HOW_TO_PLAY[1];
  return (
    <div className="carrom-hint" role="note" data-testid="carrom-hint">
      <PullPicture />
      <div className="carrom-hint__text">
        <h2>{title}</h2>
        <p>{text}</p>
        <div className="carrom-hint__actions">
          <button type="button" className="chess-btn chess-btn--small chess-btn--main" onClick={onClose}>
            Got it
          </button>
          <button type="button" className="chess-btn chess-btn--small chess-btn--quiet" onClick={onMore}>
            How to play
          </button>
        </div>
      </div>
    </div>
  );
};

export default HowToPlay;
