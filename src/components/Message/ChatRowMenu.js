import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import "./ChatRowMenu.css";

// What each choice does, in the words of the confirmation step.
export const ROW_ACTIONS = {
  clear: {
    label: "Clear conversation",
    icon: "fas fa-broom",
    title: (name) => `Clear conversation with ${name}?`,
    text: (name) =>
      `Every message is deleted for both of you and can't be brought back. ${name} stays in your list.`,
    confirm: "Clear",
    busy: "Clearing…",
  },
  delete: {
    label: "Delete chat",
    icon: "fas fa-trash",
    title: (name) => `Delete chat with ${name}?`,
    // Without messages there is nothing to lose: only the row goes.
    text: (name, hasMessages = true) =>
      hasMessages
        ? `Every message is deleted for both of you and can't be brought back. ${name} leaves your message list until one of you writes again.`
        : `${name} leaves your message list until one of you writes again.`,
    confirm: "Delete",
    busy: "Deleting…",
    danger: true,
  },
  block: {
    label: "Block",
    icon: "fas fa-ban",
    title: (name) => `Block ${name}?`,
    text: (name) =>
      `${name} can no longer message or call you. You can unblock them from this menu at any time.`,
    confirm: "Block",
    busy: "Blocking…",
    danger: true,
  },
  unblock: {
    label: "Unblock",
    icon: "fas fa-unlock",
    busy: "Unblocking…",
  },
};

const EDGE = 8;
const SHEET_MAX_WIDTH = 768;

const isSheet = (menu) =>
  Boolean(menu?.touch) ||
  (typeof window !== "undefined" && window.innerWidth <= SHEET_MAX_WIDTH);

/**
 * The menu of one row of the message list: clear the conversation, delete the
 * chat, block or unblock the person. A small popover at the pointer on a
 * computer, a sheet from the bottom on a phone. Clear, delete and block ask
 * once more before anything happens.
 *
 * `menu`: { id, name, x, y, touch, hasMessages }. `onAction(kind)` returns a
 * promise; the menu shows it as busy and the parent closes it when done.
 */
// How long after the finger lifts the browser's own mouse press can still come.
const LIFT_GRACE_MS = 400;

const ChatRowMenu = ({ menu, blocked, busy, onAction, onClose }) => {
  const [confirming, setConfirming] = useState(null);
  const [position, setPosition] = useState(null);
  const panelRef = useRef(null);
  const sheet = isSheet(menu);
  const name = menu?.name || "this person";

  // Another row's menu starts at its list of choices. (The position is set
  // by the layout effect below, before the browser paints.)
  useEffect(() => {
    setConfirming(null);
  }, [menu?.id, menu?.x, menu?.y]);

  // Keep the popover inside the window.
  useLayoutEffect(() => {
    if (!menu || sheet) return;
    const panel = panelRef.current;
    if (!panel) return;
    const { width, height } = panel.getBoundingClientRect();
    const left = Math.max(EDGE, Math.min(menu.x, window.innerWidth - width - EDGE));
    const top = Math.max(EDGE, Math.min(menu.y, window.innerHeight - height - EDGE));
    setPosition((prev) => (prev && prev.left === left && prev.top === top ? prev : { left, top }));
  }, [menu, sheet, confirming]);

  useEffect(() => {
    if (!menu) return undefined;
    const onKeyDown = (event) => {
      if (event.key !== "Escape" || busy) return;
      event.stopPropagation();
      if (confirming) setConfirming(null);
      else onClose();
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [menu, busy, confirming, onClose]);

  // Keyboard users land on the first choice (or on Cancel when confirming).
  // A menu opened with a finger takes the focus itself: no keyboard is in
  // use, and a focus ring around one choice would look like a selection.
  useEffect(() => {
    if (!menu) return;
    const first = menu.touch
      ? panelRef.current
      : panelRef.current?.querySelector("[data-autofocus]");
    if (first && typeof first.focus === "function") first.focus({ preventScroll: true });
  }, [menu, confirming]);

  // A menu opened by holding a row appears under the finger. When the finger
  // lifts, the browser may send a mouse press to whatever is there now: the
  // backdrop (which would close the menu at once) or one of the choices.
  // Nothing in the menu reacts until the finger is up and that press is over.
  const fingersRef = useRef(0);
  const guardRef = useRef({ untilLift: false, until: 0 });
  useEffect(() => {
    const count = (event) => {
      fingersRef.current = event.touches ? event.touches.length : 0;
      if (fingersRef.current === 0 && guardRef.current.untilLift) {
        guardRef.current = { untilLift: false, until: Date.now() + LIFT_GRACE_MS };
      }
    };
    const options = { capture: true, passive: true };
    const types = ["touchstart", "touchend", "touchcancel"];
    types.forEach((type) => window.addEventListener(type, count, options));
    return () => types.forEach((type) => window.removeEventListener(type, count, options));
  }, []);
  useLayoutEffect(() => {
    if (!menu) return;
    guardRef.current =
      fingersRef.current > 0
        ? { untilLift: true, until: 0 }
        : { untilLift: false, until: menu.touch ? Date.now() + LIFT_GRACE_MS : 0 };
    // Only when another menu opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menu?.id, menu?.x, menu?.y]);
  const swallowWhileLifting = (event) => {
    const guard = guardRef.current;
    if (!guard.untilLift && Date.now() >= guard.until) return;
    event.stopPropagation();
    event.preventDefault();
  };

  const choose = useCallback(
    (kind) => {
      if (busy) return;
      if (ROW_ACTIONS[kind]?.confirm) setConfirming(kind);
      else onAction(kind);
    },
    [busy, onAction],
  );

  if (!menu || typeof document === "undefined") return null;

  const kinds = [
    ...(menu.hasMessages ? ["clear"] : []),
    "delete",
    blocked ? "unblock" : "block",
  ];
  const action = confirming ? ROW_ACTIONS[confirming] : null;

  return createPortal(
    <div
      className={`chat-row-menu-layer ${sheet ? "is-sheet" : "is-popover"}`}
      onMouseDownCapture={swallowWhileLifting}
      onClickCapture={swallowWhileLifting}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className={`chat-row-menu ${confirming ? "is-confirming" : ""}`}
        role={confirming ? "alertdialog" : "menu"}
        aria-label={confirming ? action.title(name) : `Options for ${name}`}
        aria-busy={busy || undefined}
        style={
          sheet
            ? undefined
            : {
                left: position ? position.left : menu.x,
                top: position ? position.top : menu.y,
                visibility: position ? "visible" : "hidden",
              }
        }
      >
        {confirming ? (
          <div className="chat-row-menu-confirm">
            <h3 className="chat-row-menu-title">{action.title(name)}</h3>
            <p className="chat-row-menu-text">{action.text(name, Boolean(menu.hasMessages))}</p>
            <div className="chat-row-menu-buttons">
              <button
                type="button"
                className="chat-row-menu-btn"
                onClick={() => setConfirming(null)}
                disabled={busy}
                data-autofocus
              >
                Cancel
              </button>
              <button
                type="button"
                className="chat-row-menu-btn is-danger"
                onClick={() => onAction(confirming)}
                disabled={busy}
              >
                {busy ? action.busy : action.confirm}
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="chat-row-menu-name" aria-hidden="true">
              {name}
            </div>
            <ul className="chat-row-menu-list">
              {kinds.map((kind, index) => {
                const item = ROW_ACTIONS[kind];
                return (
                  <li key={kind} role="none">
                    <button
                      type="button"
                      role="menuitem"
                      className={`chat-row-menu-item ${item.danger ? "is-danger" : ""}`}
                      onClick={() => choose(kind)}
                      disabled={busy}
                      {...(index === 0 ? { "data-autofocus": true } : {})}
                    >
                      <i className={item.icon} aria-hidden="true"></i>
                      <span>{busy && !item.confirm ? item.busy : item.label}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {sheet && (
              <button
                type="button"
                className="chat-row-menu-btn chat-row-menu-cancel"
                onClick={onClose}
                disabled={busy}
              >
                Cancel
              </button>
            )}
          </>
        )}
      </div>
    </div>,
    document.body,
  );
};

export default ChatRowMenu;
