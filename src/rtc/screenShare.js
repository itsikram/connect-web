// Screen sharing in calls.
//
// Agora lets one client publish one video track, so the shared screen goes
// out from a second Agora client in the same channel under its own uid:
// `screenShareUidFor(myUid)`. Camera/mic uids are a 31-bit hash of the
// profile id (see VideoCall/AudioCall and the app's agoraUid.ts), so every
// uid at or above 2^31 is a screen share. Both the web app and the Expo app
// recognise it and show it as the big picture instead of treating it as the
// other person (its join/leave must never end the call).

export const SCREEN_SHARE_UID_BASE = 2 ** 31;

export const screenShareUidFor = (uid) =>
  SCREEN_SHARE_UID_BASE + (Math.abs(Number(uid) || 0) % SCREEN_SHARE_UID_BASE);

export const isScreenShareUid = (uid) =>
  typeof uid === "number" && uid >= SCREEN_SHARE_UID_BASE;

const isMobileBrowser = () => {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return true;
  // iPadOS reports itself as a Mac with touch.
  return /Macintosh/.test(ua) && (navigator.maxTouchPoints || 0) > 1;
};

/** Whether this browser can share its screen (desktop browsers only). */
export const canShareScreen = () =>
  typeof navigator !== "undefined" &&
  !!navigator.mediaDevices &&
  typeof navigator.mediaDevices.getDisplayMedia === "function" &&
  !isMobileBrowser();

export const SCREEN_SHARE_UNSUPPORTED_MESSAGE =
  "Screen sharing isn't available in this browser. Use Connect on a computer (Chrome, Edge, Firefox or Safari) or the Android app to share your screen. You can still see screens others share.";

/**
 * Opens the browser's screen picker. Browsers only allow this straight from
 * a click, so call it synchronously in the click handler (before any await)
 * and pass the promise on. Resolves to the MediaStream, or null when the
 * person closed the picker.
 */
export const captureScreen = () => {
  if (!canShareScreen()) return Promise.resolve(null);
  let request;
  try {
    request = navigator.mediaDevices.getDisplayMedia({
      video: {
        frameRate: { ideal: 15, max: 30 },
        width: { max: 1920 },
        height: { max: 1080 },
      },
      audio: false,
    });
  } catch (error) {
    return Promise.reject(error);
  }
  return request.then(
    (stream) => {
      const [track] = stream.getVideoTracks();
      // Text and UI stay sharp instead of being smoothed like camera video.
      if (track && "contentHint" in track) track.contentHint = "detail";
      return stream;
    },
    (error) => {
      // Cancelled the picker (or the OS refused screen recording).
      if (error?.name === "NotAllowedError" || error?.name === "AbortError") {
        return null;
      }
      throw error;
    },
  );
};

export const stopStream = (stream) => {
  try {
    stream?.getTracks?.().forEach((t) => t.stop());
  } catch (_) {
    /* already stopped */
  }
};

// ---------------------------------------------------------------------------
// Calls that can take a screen share. AudioCall and VideoCall register the
// call they show (ringing or connected), so the chat menu and the request
// popup can share into it instead of starting a second call.
const activeCalls = new Map(); // kind -> { kind, peerId, channelName, startWithCapture }

export const registerScreenShareCall = (entry) => {
  activeCalls.set(entry.kind, entry);
  return () => {
    if (activeCalls.get(entry.kind) === entry) activeCalls.delete(entry.kind);
  };
};

export const getScreenShareCall = () => [...activeCalls.values()][0] || null;

export const findScreenShareCallWith = (peerId) =>
  [...activeCalls.values()].find((c) => String(c.peerId) === String(peerId)) || null;

// A screen picked before the call that carries it exists (chat menu, Accept
// on a request): the call component takes it once its call is registered.
let pendingShare = null; // { peerId, stream, timer }
const PENDING_SHARE_MS = 90 * 1000;

export const setPendingShare = (peerId, stream) => {
  if (pendingShare) {
    clearTimeout(pendingShare.timer);
    stopStream(pendingShare.stream);
  }
  const entry = { peerId: String(peerId), stream, timer: null };
  // The call never started (busy, declined, failed): release the screen.
  entry.timer = setTimeout(() => {
    if (pendingShare === entry) {
      pendingShare = null;
      stopStream(stream);
    }
  }, PENDING_SHARE_MS);
  pendingShare = entry;
};

export const takePendingShare = (peerId) => {
  if (!pendingShare || pendingShare.peerId !== String(peerId)) return null;
  const { stream, timer } = pendingShare;
  clearTimeout(timer);
  pendingShare = null;
  return stream;
};

export const dropPendingShare = (peerId) => {
  const stream = takePendingShare(peerId);
  stopStream(stream);
};

// The person I asked accepted and will call me to share their screen:
// answer that call without making me press Accept.
const expectedCalls = new Map(); // peerId -> expiresAt
export const expectScreenShareCall = (peerId, ms = 2 * 60 * 1000) => {
  expectedCalls.set(String(peerId), Date.now() + ms);
};
export const consumeExpectedScreenShareCall = (peerId) => {
  const key = String(peerId);
  const until = expectedCalls.get(key);
  expectedCalls.delete(key);
  return !!until && until > Date.now();
};

// Names of people I asked, for the "declined" / "no answer" messages.
const requestedNames = new Map();
export const rememberRequestedName = (peerId, name) => {
  if (peerId) requestedNames.set(String(peerId), name || "");
};
export const requestedNameOf = (peerId) => requestedNames.get(String(peerId)) || "";

export const SCREEN_SHARE_EVENTS = {
  // window CustomEvent: { peerId, peerName, peerPic, channelName }
  REQUEST: "connect:screen-share-request",
};

/** Ask `peerId` to share their screen (sent by the global request manager). */
export const requestScreenShare = ({ peerId, peerName, peerPic, channelName } = {}) => {
  if (!peerId) return;
  window.dispatchEvent(
    new CustomEvent(SCREEN_SHARE_EVENTS.REQUEST, {
      detail: { peerId: String(peerId), peerName, peerPic, channelName },
    }),
  );
};
