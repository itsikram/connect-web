import React, { useEffect, useId, useRef } from "react";
import { HOW_TO_PLAY } from "../lib/words";

export const Avatar = ({ player, size = "md" }) => (
  <span className={`parlor-avatar parlor-avatar--${size}`} aria-hidden="true">
    {player?.avatar ? (
      <img src={player.avatar} alt="" />
    ) : player?.kind === "bot" ? (
      <i className="fas fa-robot" />
    ) : player?.kind === "open" ? (
      <i className="fas fa-user-plus" />
    ) : (
      <span>{String(player?.name || "?").trim().charAt(0).toUpperCase() || "?"}</span>
    )}
  </span>
);

/** The computer's own name repeats its level. */
export const shortName = (player) => String(player?.name || "Player").replace(/^Computer \(\w+\)$/, "Computer");

export const Header = ({ title, subtitle, onBack, backLabel, live, buttons = [] }) => (
  <header className="parlor-header">
    <button type="button" className="parlor-icon" onClick={onBack} aria-label={backLabel} title={backLabel}>
      <i className="fas fa-chevron-left" aria-hidden="true" />
    </button>
    <div className="parlor-header__text">
      <h1>
        {title}
        {live && <span className={`parlor-live is-${live}`} role="img" aria-label={live === "ok" ? "Connected" : "Connecting"} />}
      </h1>
      {subtitle && <p>{subtitle}</p>}
    </div>
    <div className="parlor-header__buttons">
      {buttons.filter(Boolean).map(({ icon, label, onClick, on, disabled }) => (
        <button
          key={label}
          type="button"
          className={`parlor-icon ${on ? "is-on" : ""}`}
          onClick={onClick}
          disabled={disabled}
          aria-label={label}
          aria-pressed={on === undefined ? undefined : Boolean(on)}
          title={label}
        >
          <i className={`fas ${icon}`} aria-hidden="true" />
        </button>
      ))}
    </div>
  </header>
);

export const Button = ({ tone, wide, className = "", ...rest }) => (
  <button
    type="button"
    className={`parlor-btn ${tone ? `parlor-btn--${tone}` : ""} ${wide ? "parlor-btn--wide" : ""} ${className}`}
    {...rest}
  />
);

/** A dialog over the page: Escape or a tap outside closes it. */
export const Dialog = ({ title, text, onClose, children, actions, className = "", testId, art, behind }) => {
  const titleId = useId();
  const cardRef = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const before = document.activeElement;
    if (!cardRef.current?.contains(document.activeElement)) cardRef.current?.focus({ preventScroll: true });
    const onKey = (event) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        closeRef.current?.();
        return;
      }
      if (event.key !== "Tab") return;
      const items = [...(cardRef.current?.querySelectorAll("button:not(:disabled), input, [href]") || [])];
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === cardRef.current)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      before?.focus?.({ preventScroll: true });
    };
  }, []);

  return (
    <div className="parlor-backdrop" role="presentation" onClick={() => onClose?.()}>
      {behind}
      <div
        ref={cardRef}
        className={`parlor-dialog ${className}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-testid={testId}
        onClick={(event) => event.stopPropagation()}
      >
        {art}
        <h2 id={titleId}>{title}</h2>
        {text && <p className="parlor-dialog__text">{text}</p>}
        {children}
        {actions && <div className="parlor-dialog__actions">{actions}</div>}
      </div>
    </div>
  );
};

export const Question = ({ title, text, no = "Keep playing", yes, danger = true, onNo, onYes, testId, extra }) => (
  <Dialog
    title={title}
    text={text}
    onClose={onNo}
    testId={testId}
    actions={
      <>
        <div className="parlor-pair">
          <Button onClick={onNo}>{no}</Button>
          <Button tone={danger ? "danger" : "main"} onClick={onYes}>
            {yes}
          </Button>
        </div>
        {extra}
      </>
    }
  />
);

export const HowToPlay = ({ game, onClose }) => (
  <Dialog
    title={`How to play ${game.name}`}
    onClose={onClose}
    className="parlor-dialog--sheet"
    testId={`${game.key}-how`}
    actions={
      <Button tone="main" wide onClick={onClose}>
        Got it
      </Button>
    }
  >
    <ol className="parlor-how">
      {HOW_TO_PLAY[game.key].map(([title, text]) => (
        <li key={title}>
          <strong>{title}</strong>
          <span>{text}</span>
        </li>
      ))}
    </ol>
  </Dialog>
);

export const Levels = ({ level, onChange, texts, names }) => (
  <div className="parlor-levels" role="radiogroup" aria-label="Level">
    {Object.keys(names).map((id) => (
      <button key={id} type="button" role="radio" aria-checked={level === id} onClick={() => onChange(id)}>
        <strong>{names[id]}</strong>
        <span>{texts[id]}</span>
      </button>
    ))}
  </div>
);

/** A small row of choices, one picked. */
export const Choices = ({ label, value, options, onChange }) => (
  <div className="parlor-choices" role="radiogroup" aria-label={label}>
    {options.map(([id, text]) => (
      <button key={id} type="button" role="radio" aria-checked={value === id} onClick={() => onChange(id)}>
        {text}
      </button>
    ))}
  </div>
);

const PAPER = ["#12c8ea", "#58d8f0", "#f5b81f", "#f6f1e4", "#34d399", "#f0616d"];

/** Paper falling over the winner's card. */
export const Confetti = () => (
  <div className="parlor-confetti" aria-hidden="true">
    {Array.from({ length: 70 }, (_, i) => (
      <span
        key={i}
        style={{
          left: `${(i * 37) % 100}%`,
          background: PAPER[i % PAPER.length],
          animationDelay: `${((i * 13) % 14) / 10}s`,
          animationDuration: `${2.4 + ((i * 7) % 20) / 10}s`,
        }}
      />
    ))}
  </div>
);
