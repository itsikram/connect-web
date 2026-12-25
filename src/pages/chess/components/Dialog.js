import React, { useEffect, useId, useRef } from "react";

/** A small dialog over the page: Escape or a tap outside closes it. */
const Dialog = ({ title, text, onClose, children, actions, className = "", testId, art, behind }) => {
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
    <div className="chess-backdrop" role="presentation" onClick={() => onClose?.()}>
      {behind}
      <div
        ref={cardRef}
        className={`chess-dialog ${className}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-testid={testId}
        onClick={(event) => event.stopPropagation()}
      >
        {art}
        <h2 id={titleId} className="chess-dialog__title">
          {title}
        </h2>
        {text && <p className="chess-dialog__text">{text}</p>}
        {children}
        {actions && <div className="chess-dialog__actions">{actions}</div>}
      </div>
    </div>
  );
};

export default Dialog;
