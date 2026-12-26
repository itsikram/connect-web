import config from "../config/config.json";

// Caller-side feedback shared by AudioCall and VideoCall: the ringback tone
// you hear while the other phone rings, and the short labels shown on the
// call screen after a call closes (WhatsApp / Messenger behaviour).

// How long the "Call ended" / "Declined" screen stays up before closing.
export const ENDED_SCREEN_MS = 1500;

let ringbackAudio = null;
let ringbackWanted = false;
let ringbackLimitTimer = null;
// Backstop: the server ends an unanswered call after 60 s (call-not-accepted).
// If that event is lost (socket dropped), the beep must not loop forever.
export const RINGBACK_MAX_MS = 65 * 1000;

export const startRingback = () => {
  if (typeof Audio === "undefined") return;
  const src = config?.callingBeep;
  if (!src) return;
  ringbackWanted = true;
  clearTimeout(ringbackLimitTimer);
  ringbackLimitTimer = setTimeout(() => stopRingback(), RINGBACK_MAX_MS);
  try {
    if (!ringbackAudio) {
      ringbackAudio = new Audio(src);
      ringbackAudio.loop = true;
      ringbackAudio.preload = "auto";
      ringbackAudio.volume = 0.55;
    }
    ringbackAudio.currentTime = 0;
    const result = ringbackAudio.play();
    if (result?.catch) {
      result
        .then(() => {
          // Stopped while play() was pending.
          if (!ringbackWanted) ringbackAudio?.pause();
        })
        .catch(() => {});
    }
  } catch (_) {}
};

export const stopRingback = () => {
  ringbackWanted = false;
  clearTimeout(ringbackLimitTimer);
  ringbackLimitTimer = null;
  if (!ringbackAudio) return;
  try {
    ringbackAudio.pause();
    ringbackAudio.currentTime = 0;
  } catch (_) {}
};

export const endedLabelFor = (reason) => {
  switch (reason) {
    case "busy":
      return "On another call";
    case "declined":
    case "rejected":
      return "Declined";
    case "timeout":
    case "no_answer":
      return "No answer";
    case "failed":
      return "Call failed";
    case "not_connected":
      return "Couldn't connect";
    case "answered_elsewhere":
      return "Answered on another device";
    default:
      return "Call ended";
  }
};

// Agora reports why a remote user left the media channel. "Quit" means they
// left on purpose (hung up). Anything else ("ServerTimeOut") means their
// connection dropped — a network switch, a phone that locked, a lost signal —
// so, like WhatsApp, show "Reconnecting…" and give them time to come back
// before closing the call.
export const PEER_RECONNECT_GRACE_MS = 15000;
export const peerLeftOnPurpose = (reason) => !reason || reason === "Quit";
