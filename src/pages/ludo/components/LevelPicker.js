import React from "react";
import { LEVEL_NAMES, LEVEL_TEXT } from "../utils/levels";

/** Easy, medium or hard. */
export const LevelPicker = ({ level, onChange, label = "Computer level" }) => (
  <div className="ludo-levels" role="radiogroup" aria-label={label}>
    {Object.entries(LEVEL_NAMES).map(([id, name], index) => (
      <button
        key={id}
        type="button"
        role="radio"
        aria-checked={level === id}
        className={`ludo-choice ludo-level ${level === id ? "ludo-choice--active" : ""}`}
        onClick={() => onChange(id)}
        data-testid={`ludo-level-${id}`}
      >
        <span className="ludo-level__bars" aria-hidden="true">
          {[0, 1, 2].map((bar) => (
            <span key={bar} className={bar <= index ? "is-on" : ""} />
          ))}
        </span>
        <span className="ludo-level__name">{name}</span>
        <span className="ludo-choice__label">{LEVEL_TEXT[id]}</span>
      </button>
    ))}
  </div>
);
