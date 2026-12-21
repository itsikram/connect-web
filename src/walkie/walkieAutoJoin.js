// What to do with a walkie-talkie invite. The one place that decides, so the
// rules against other features live together (the app has the same file):
//   a call always wins                       -> "decline" (the friend sees "can't talk right now")
//   already talking with this person         -> "ignore"
//   the person joined with them before and
//   nothing else needs the speaker or mic    -> "join" (by itself, minimized, listening only)
//   everything else                          -> "ask" (the Join / Not now question)
// Joining by itself never opens the microphone: talking needs a press.
export const inviteAction = ({
  from,
  autoJoin,
  sessionPeerId,
  callBusy,
  micBusy,
  canPlaySound,
  locked,
}) => {
  if (sessionPeerId && String(sessionPeerId) === String(from)) return "ignore";
  if (callBusy) return "decline";
  if (autoJoin !== true) return "ask";
  // In a walkie-talkie with someone else: never swap it by itself.
  if (sessionPeerId) return "ask";
  // Recording a voice message or typing by voice: the friend's voice would
  // end up in it.
  if (micBusy) return "ask";
  // The browser has not let this page play sound yet, or the app is locked.
  if (!canPlaySound || locked) return "ask";
  return "join";
};

// A page may only start sound after the person has clicked or typed in it.
let activated = false;
if (typeof window !== "undefined") {
  const mark = () => {
    activated = true;
    window.removeEventListener("pointerdown", mark, true);
    window.removeEventListener("keydown", mark, true);
  };
  window.addEventListener("pointerdown", mark, true);
  window.addEventListener("keydown", mark, true);
}

export const pageCanPlaySound = () => {
  if (typeof navigator !== "undefined" && navigator.userActivation) {
    return navigator.userActivation.hasBeenActive === true;
  }
  return activated;
};

// A tab that is not on screen waits a moment, so a device the person is
// looking at joins first (the server lets only one join by itself).
export const autoJoinDelayMs = () =>
  typeof document !== "undefined" && document.visibilityState === "hidden" ? 1500 : 0;
