import { showInfoToast } from "../utils/toastUtils";

// Whether the walkie-talkie panel is open. Its voices play on the speaker and
// it uses the microphone, so the AI agent's hands-free listening pauses while
// it is open (otherwise it takes the other person's words as commands).
let active = false;
const listeners = new Set();

export const isWalkieActive = () => active;

export const setWalkieActive = (next) => {
  const value = Boolean(next);
  if (value === active) return;
  active = value;
  listeners.forEach((listener) => {
    try {
      listener(value);
    } catch (error) {
      console.warn("walkieSession: listener failed", error);
    }
  });
};

/** Calls `listener(active)` when the walkie-talkie opens or closes. */
export const onWalkieActiveChange = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const WALKIE_BUSY_MESSAGE =
  "The walkie-talkie is open. Close it to use the microphone here.";

/**
 * For voice messages and voice typing: returns true (and tells the user why)
 * while the walkie-talkie is open, so the friend's voice is not recorded into
 * them and two things never fight over the microphone.
 */
export const refuseIfWalkieActive = (message = WALKIE_BUSY_MESSAGE) => {
  if (!active) return false;
  try {
    showInfoToast(message, { toastId: "walkie-busy-microphone" });
  } catch (_) {
    /* toast container not mounted */
  }
  return true;
};
