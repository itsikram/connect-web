import React from "react";

/** Two arrows, one up and one down: the board changes sides. */
const TurnIcon = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M8 19V5M4.4 8.6L8 5l3.6 3.6M16 5v14M12.4 15.4L16 19l3.6-3.6" />
  </svg>
);

/** The page's top bar: back, what is going on, and quick switches. */
const Header = ({ title, subtitle, onBack, backLabel, live, buttons = [] }) => (
  <header className="chess-header">
    <button type="button" className="chess-icon" onClick={onBack} aria-label={backLabel} title={backLabel}>
      <i className="fas fa-chevron-left" aria-hidden="true" />
    </button>
    <div className="chess-header__text">
      <h1 className="chess-header__title">
        {title}
        {live && <span className={`chess-live is-${live}`} title={live === "ok" ? "Connected" : "Connecting"} />}
      </h1>
      {subtitle && <p className="chess-header__subtitle">{subtitle}</p>}
    </div>
    <div className="chess-header__buttons">
      {buttons.filter(Boolean).map(({ icon, label, onClick, on, disabled, hint }) => (
        <button
          key={label}
          type="button"
          className={`chess-icon ${on ? "is-on" : ""}`}
          onClick={onClick}
          disabled={disabled}
          aria-label={label}
          aria-pressed={on === undefined ? undefined : Boolean(on)}
          title={hint || label}
        >
          {icon === "turn" ? <TurnIcon /> : <i className={`fas ${icon}`} aria-hidden="true" />}
        </button>
      ))}
    </div>
  </header>
);

export default Header;
