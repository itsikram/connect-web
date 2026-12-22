import { useCallback, useEffect, useRef } from "react";

/** Pull a bubble this far to the right to reply to it. */
export const REPLY_THRESHOLD = 56;
const MAX_PULL = 84;
const LONG_PRESS_MS = 450;
const SLOP = 10;

const vibrate = (ms) => {
  try {
    navigator.vibrate?.(ms);
  } catch (_e) {}
};

/**
 * Touch gestures on a chat message row:
 * - swipe the bubble to the right → onReply (with a small vibration when the
 *   reply point is reached, like the app);
 * - hold it still → onLongPress (the message menu).
 * Mouse and pen keep the normal hover toolbar; vertical moves keep scrolling.
 * The pull is written straight to the row's style (--cg-swipe) so a drag never
 * re-renders the message.
 */
export default function useMessageGestures({ onReply, onLongPress, disabled }) {
  const rowRef = useRef(null);
  const gesture = useRef(null);
  const timer = useRef(null);
  const suppressClick = useRef(false);

  const setPull = (pull, dragging) => {
    const row = rowRef.current;
    if (!row) return;
    row.style.setProperty("--cg-swipe", `${pull}px`);
    row.style.setProperty("--cg-swipe-p", String(Math.min(1, pull / REPLY_THRESHOLD)));
    row.classList.toggle("cg-dragging", Boolean(dragging));
  };

  const clearTimer = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };

  useEffect(() => clearTimer, []);

  const onPointerDown = useCallback(
    (e) => {
      if (disabled || e.pointerType !== "touch" || !e.isPrimary) return;
      if (e.target.closest?.("button, input, textarea, .chat-message-options, .voice-slider")) return;
      gesture.current = { id: e.pointerId, x: e.clientX, y: e.clientY, mode: "wait", pull: 0, armed: false };
      clearTimer();
      timer.current = setTimeout(() => {
        const g = gesture.current;
        if (!g || g.mode !== "wait") return;
        g.mode = "pressed";
        suppressClick.current = true;
        vibrate(10);
        onLongPress?.();
      }, LONG_PRESS_MS);
    },
    [disabled, onLongPress],
  );

  const onPointerMove = useCallback((e) => {
    const g = gesture.current;
    if (!g || e.pointerId !== g.id) return;
    const dx = e.clientX - g.x;
    const dy = e.clientY - g.y;
    if (g.mode === "wait") {
      if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return;
      clearTimer();
      if (dx > SLOP && dx > Math.abs(dy) * 1.8) {
        g.mode = "swipe";
        try {
          rowRef.current?.setPointerCapture?.(e.pointerId);
        } catch (_e) {}
      } else {
        gesture.current = null; // scrolling or a left swipe: not ours
        return;
      }
    }
    if (g.mode !== "swipe") return;
    const raw = Math.max(0, dx);
    const pull =
      raw <= REPLY_THRESHOLD
        ? raw
        : Math.min(MAX_PULL, REPLY_THRESHOLD + (raw - REPLY_THRESHOLD) * 0.35);
    const armed = pull >= REPLY_THRESHOLD;
    if (armed && !g.armed) vibrate(8);
    g.armed = armed;
    g.pull = pull;
    setPull(pull, true);
  }, []);

  const finish = useCallback(
    (e, cancelled) => {
      const g = gesture.current;
      clearTimer();
      if (!g || (e && e.pointerId !== g.id)) return;
      gesture.current = null;
      if (g.mode !== "swipe") return;
      suppressClick.current = true;
      setPull(0, false);
      if (!cancelled && g.armed) onReply?.();
    },
    [onReply],
  );

  const onPointerUp = useCallback((e) => finish(e, false), [finish]);
  const onPointerCancel = useCallback((e) => finish(e, true), [finish]);

  // A swipe or a long press is not also a tap on the photo or link under it.
  const onClickCapture = useCallback((e) => {
    if (!suppressClick.current) return;
    suppressClick.current = false;
    e.preventDefault();
    e.stopPropagation();
  }, []);

  // The phone's own long-press menu (copy image, open link) would cover ours.
  const onContextMenu = useCallback(
    (e) => {
      if (!disabled && (gesture.current?.mode === "pressed" || suppressClick.current)) e.preventDefault();
    },
    [disabled],
  );

  return {
    rowRef,
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onClickCapture, onContextMenu },
  };
}
