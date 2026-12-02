import { isCallBusy, newCallChannelName } from "../utils/callSession";
import { showErrorToast, showInfoToast } from "../utils/toastUtils";
import {
  SCREEN_SHARE_UNSUPPORTED_MESSAGE,
  canShareScreen,
  captureScreen,
  findScreenShareCallWith,
  setPendingShare,
  stopStream,
} from "./screenShare";

/**
 * Share my screen with `peerId`: into the call with them when there is one,
 * otherwise start a voice call with them and share once it connects.
 *
 * Call it synchronously from a click (it opens the browser's screen picker,
 * which needs the click). Resolves to true when sharing is under way.
 */
export function shareScreenWith({ myId, peerId, peerName, peerPic } = {}) {
  if (!peerId) return Promise.resolve(false);
  if (!canShareScreen()) {
    showInfoToast(SCREEN_SHARE_UNSUPPORTED_MESSAGE, { toastId: "screen-share-unsupported" });
    return Promise.resolve(false);
  }
  const existing = findScreenShareCallWith(peerId);
  if (existing) {
    existing.startWithCapture(captureScreen());
    return Promise.resolve(true);
  }
  if (isCallBusy()) {
    showInfoToast("Finish your current call to share your screen with someone else.", {
      toastId: "screen-share-busy",
    });
    return Promise.resolve(false);
  }
  return captureScreen().then(
    (stream) => {
      if (!stream) return false; // picker closed
      const call = findScreenShareCallWith(peerId);
      if (call) {
        call.startWithCapture(Promise.resolve(stream));
        return true;
      }
      if (isCallBusy()) {
        stopStream(stream);
        showInfoToast("Finish your current call to share your screen with someone else.", {
          toastId: "screen-share-busy",
        });
        return false;
      }
      // AudioCall takes the screen once the call is registered and shares it
      // as soon as the call connects.
      setPendingShare(peerId, stream);
      window.dispatchEvent(
        new CustomEvent("startAudioCall", {
          detail: {
            to: String(peerId),
            channelName: newCallChannelName(myId, peerId),
            callerName: peerName || "Connect",
            callerProfilePic: peerPic,
          },
        }),
      );
      return true;
    },
    (error) => {
      console.warn("Screen share: capture failed", error);
      showErrorToast("Couldn't share your screen. Check that your browser may record the screen.");
      return false;
    },
  );
}
