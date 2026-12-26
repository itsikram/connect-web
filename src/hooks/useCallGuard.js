import { useCallback, useEffect, useRef } from "react";
import socket from "../common/socket";
import { CALL_RING_DURATION_MS } from "../utils/callRingtone";
import { fetchCallState } from "../utils/callState";

// The server ends an unanswered call after CALL_RING_DURATION_MS and tells
// both sides. This is how much longer a call screen waits for that message
// before it closes by itself.
export const UNANSWERED_LIMIT_MS = CALL_RING_DURATION_MS + 8 * 1000;
// Answered, but the other person never arrives in the call (their app was
// closed the moment it was answered, their network is gone).
export const CONNECT_LIMIT_MS = 45 * 1000;

/**
 * Closes a call screen that would otherwise stay up for ever because a message
 * got lost: the socket was down when the other person hung up or answered, or
 * the call came from a notification that was opened late.
 *
 * `phase`: null (no call) | "incoming" | "outgoing" | "connecting" | "connected".
 * `onOver(reason)`: "no_answer", "not_connected", "answered_elsewhere" or
 *   "finished"; the component closes the call on screen.
 * `onAnswered()`: my outgoing call was answered while I was offline.
 *
 * Returns `askWhenShown()`: call it for a call that came by push. It may have
 * ended already, so the server is asked as soon as it is on screen.
 */
export default function useCallGuard({ channelName, peerId, phase, onOver, onAnswered }) {
  const live = useRef({});
  live.current = { channelName, peerId, phase, onOver, onAnswered };
  const askRef = useRef(false);
  const askWhenShown = useCallback(() => {
    askRef.current = true;
  }, []);

  const checkNow = useCallback(async () => {
    const asked = live.current;
    if (!asked.channelName || (asked.phase !== "incoming" && asked.phase !== "outgoing")) return;
    const state = await fetchCallState({ channelName: asked.channelName, callerId: asked.peerId });
    const now = live.current;
    // Closed, connected or replaced by another call while the server was asked.
    if (now.channelName !== asked.channelName || !now.phase || now.phase === "connected") return;
    if (state === "finished") now.onOver?.("finished");
    if (state !== "accepted" || now.phase !== asked.phase) return;
    if (now.phase === "incoming") now.onOver?.("answered_elsewhere");
    else now.onAnswered?.();
  }, []);

  useEffect(() => {
    if (!channelName || !phase || phase === "connected") return undefined;
    const waiting = phase === "connecting";
    const timer = setTimeout(
      () => live.current.onOver?.(waiting ? "not_connected" : "no_answer"),
      waiting ? CONNECT_LIMIT_MS : UNANSWERED_LIMIT_MS,
    );
    if (waiting) return () => clearTimeout(timer);
    if (askRef.current) {
      askRef.current = false;
      checkNow();
    }
    socket.on("connect", checkNow);
    return () => {
      clearTimeout(timer);
      socket.off("connect", checkNow);
    };
  }, [channelName, phase, checkNow]);

  return askWhenShown;
}
