import { useCallback, useEffect, useRef, useState } from "react";
import AgoraRTC from "../rtc/agoraInit";
import { joinWithRetry } from "../rtc/agoraClient";
import { fetchAgoraToken } from "../api/agora";
import socket from "../common/socket";
import { showErrorToast, showInfoToast } from "../utils/toastUtils";
import {
  SCREEN_SHARE_UNSUPPORTED_MESSAGE,
  canShareScreen,
  captureScreen,
  isScreenShareUid,
  registerScreenShareCall,
  screenShareUidFor,
  stopStream,
  takePendingShare,
} from "../rtc/screenShare";

const SCREEN_FIT = { fit: "contain" };

/**
 * Screen sharing for one call component (AudioCall / VideoCall).
 *
 * Sending: `startSharing()` from a click opens the picker; the screen is
 * published from a second Agora client (uid `screenShareUidFor(myUid)`) once
 * the call's own client has joined (`setJoined(true)`). The browser's native
 * "Stop sharing" bar ends it through the track's `ended` event.
 *
 * Receiving: the call's client event handlers hand screen-share users to
 * `handleRemotePublished` / `handleRemoteUnpublished` / `handleRemoteLeft`
 * (check `isScreenUser(user)` first), which play the screen into
 * `remoteScreenRef`. Those users are never the other person: their joining
 * or leaving must not touch the call.
 */
export default function useScreenShare({ kind, myUid, peerId, channelName }) {
  const [localState, setLocalState] = useState("idle"); // idle | starting | sharing
  const [remoteScreenOn, setRemoteScreenOn] = useState(false);
  const [joined, setJoinedState] = useState(false);
  const remoteScreenRef = useRef(null);

  const live = useRef({});
  live.current = { kind, myUid, peerId, channelName, joined };

  const screenClientRef = useRef(null);
  const screenTrackRef = useRef(null);
  const streamRef = useRef(null);
  const pendingStreamRef = useRef(null);
  const sessionRef = useRef(0);
  const stateRef = useRef("idle");
  const remoteScreenUserRef = useRef(null);

  const setState = (next) => {
    stateRef.current = next;
    setLocalState(next);
  };

  const notifyPeer = (sharing) => {
    const { peerId: to, channelName: channel } = live.current;
    if (!to || !channel) return;
    try {
      socket.emit("screen-share-state", { to: String(to), channelName: channel, sharing });
    } catch (_) {
      /* socket down; Agora still carries the picture */
    }
  };

  const stopSharing = useCallback(async () => {
    sessionRef.current += 1;
    const wasSharing = stateRef.current === "sharing";
    const client = screenClientRef.current;
    const track = screenTrackRef.current;
    const stream = streamRef.current;
    screenClientRef.current = null;
    screenTrackRef.current = null;
    streamRef.current = null;
    stopStream(pendingStreamRef.current);
    pendingStreamRef.current = null;
    setState("idle");
    if (wasSharing) notifyPeer(false);
    try {
      if (client && track) await client.unpublish(track).catch(() => {});
    } catch (_) {}
    try {
      track?.close();
    } catch (_) {}
    stopStream(stream);
    try {
      if (client) {
        await client.leave();
        client.removeAllListeners();
      }
    } catch (_) {}
  }, []);

  const publishStream = useCallback(
    async (stream) => {
      const session = ++sessionRef.current;
      const stale = () => session !== sessionRef.current;
      const mediaTrack = stream?.getVideoTracks?.()[0];
      if (!mediaTrack || mediaTrack.readyState === "ended") {
        stopStream(stream);
        setState("idle");
        return;
      }
      streamRef.current = stream;
      // The browser's own "Stop sharing" button (or the shared window closing).
      mediaTrack.addEventListener("ended", () => {
        if (streamRef.current === stream) stopSharing();
      });
      const { myUid: uid, channelName: channel } = live.current;
      const screenUid = screenShareUidFor(uid);
      let client = null;
      try {
        const { appId, token } = await fetchAgoraToken(channel, screenUid);
        if (stale()) return;
        client = AgoraRTC.createClient({ mode: "rtc", codec: "vp8" });
        screenClientRef.current = client;
        client.on("token-privilege-will-expire", async () => {
          try {
            const next = await fetchAgoraToken(channel, screenUid);
            await client.renewToken(next.token);
          } catch (error) {
            console.warn("Screen share: token renewal failed", error);
          }
        });
        const track = AgoraRTC.createCustomVideoTrack({
          mediaStreamTrack: mediaTrack,
          bitrateMin: 400,
          bitrateMax: 2000,
        });
        screenTrackRef.current = track;
        await joinWithRetry(
          client,
          { appId, channel, token, uid: screenUid },
          { isCancelled: stale },
        );
        if (stale()) return;
        await client.publish(track);
        if (stale()) return;
        setState("sharing");
        notifyPeer(true);
      } catch (error) {
        if (stale()) return;
        console.error("Screen share: publish failed", error);
        showErrorToast("Couldn't share your screen. Please try again.");
        stopSharing();
      }
    },
    [stopSharing],
  );

  /** Takes a capture (promise of a MediaStream or null) and shares it. */
  const startWithCapture = useCallback(
    async (capture) => {
      if (stateRef.current !== "idle") {
        // Already sharing: release the extra capture.
        Promise.resolve(capture).then(stopStream, () => {});
        return;
      }
      setState("starting");
      let stream = null;
      try {
        stream = await capture;
      } catch (error) {
        console.warn("Screen share: capture failed", error);
        showErrorToast("Couldn't share your screen. Check that your browser may record the screen.");
      }
      if (stateRef.current !== "starting") {
        stopStream(stream);
        return;
      }
      if (!stream) {
        setState("idle"); // picker closed
        return;
      }
      if (!live.current.channelName) {
        stopStream(stream); // the call ended while the picker was open
        setState("idle");
        return;
      }
      if (!live.current.joined) {
        // Still ringing / connecting: share as soon as the call connects.
        pendingStreamRef.current = stream;
        stream.getVideoTracks()[0]?.addEventListener("ended", () => {
          if (pendingStreamRef.current === stream) {
            pendingStreamRef.current = null;
            setState("idle");
          }
        });
        return;
      }
      await publishStream(stream);
    },
    [publishStream],
  );

  /** For the call screen's button; must run inside the click. */
  const startSharing = useCallback(() => {
    if (!canShareScreen()) {
      showInfoToast(SCREEN_SHARE_UNSUPPORTED_MESSAGE, { toastId: "screen-share-unsupported" });
      return;
    }
    if (stateRef.current !== "idle") return;
    startWithCapture(captureScreen());
  }, [startWithCapture]);

  const toggleSharing = useCallback(() => {
    if (stateRef.current === "idle") startSharing();
    else stopSharing();
  }, [startSharing, stopSharing]);

  const setJoined = useCallback((value) => {
    live.current.joined = !!value;
    setJoinedState(!!value);
  }, []);

  // A share picked before the call connected goes out once it has.
  useEffect(() => {
    if (!joined || !pendingStreamRef.current) return;
    const stream = pendingStreamRef.current;
    pendingStreamRef.current = null;
    publishStream(stream);
  }, [joined, publishStream]);

  // Offer this call to the chat menu / request popup, and pick up a screen
  // chosen for it before it existed.
  useEffect(() => {
    if (!peerId || !channelName) return undefined;
    const unregister = registerScreenShareCall({ kind, peerId: String(peerId), channelName, startWithCapture });
    const pending = takePendingShare(peerId);
    if (pending) startWithCapture(Promise.resolve(pending));
    return unregister;
  }, [kind, peerId, channelName, startWithCapture]);

  const clearRemoteScreen = useCallback(() => {
    remoteScreenUserRef.current = null;
    setRemoteScreenOn(false);
    try {
      remoteScreenRef.current?.replaceChildren();
    } catch (_) {}
  }, []);

  // The call ended: stop sharing and drop the other side's screen.
  useEffect(() => {
    if (channelName) return;
    if (stateRef.current !== "idle" || pendingStreamRef.current) stopSharing();
    setJoinedState(false);
    live.current.joined = false;
    clearRemoteScreen();
  }, [channelName, stopSharing, clearRemoteScreen]);

  useEffect(() => () => {
    stopSharing();
  }, [stopSharing]);

  const isScreenUser = useCallback((user) => isScreenShareUid(user?.uid), []);

  const playRemoteScreen = useCallback((user) => {
    const el = remoteScreenRef.current;
    if (!el || !user?.videoTrack) return;
    try {
      el.replaceChildren();
      user.videoTrack.play(el, SCREEN_FIT);
      remoteScreenUserRef.current = user;
      setRemoteScreenOn(true);
    } catch (error) {
      console.warn("Screen share: remote play failed", error);
    }
  }, []);

  const handleRemotePublished = useCallback(
    async (client, user, mediaType) => {
      // My own screen client, seen from my call client.
      if (user.uid === screenShareUidFor(live.current.myUid)) return;
      try {
        await client.subscribe(user, mediaType);
        if (mediaType === "video") playRemoteScreen(user);
        if (mediaType === "audio") {
          const played = user.audioTrack?.play();
          if (played?.catch) played.catch(() => {});
        }
      } catch (error) {
        console.warn("Screen share: subscribe failed", error);
      }
    },
    [playRemoteScreen],
  );

  const handleRemoteUnpublished = useCallback(
    (user, mediaType) => {
      if (mediaType === "video" && remoteScreenUserRef.current?.uid === user.uid) clearRemoteScreen();
    },
    [clearRemoteScreen],
  );

  const handleRemoteLeft = useCallback(
    (user) => {
      if (remoteScreenUserRef.current?.uid === user.uid) clearRemoteScreen();
    },
    [clearRemoteScreen],
  );

  /** For "already in the channel" loops right after joining. */
  const handleExistingUser = useCallback(
    (client, user) => {
      if (user.hasVideo) handleRemotePublished(client, user, "video");
    },
    [handleRemotePublished],
  );

  /** Replays a remote screen the browser paused (periodic checks). */
  const replayRemoteScreen = useCallback(() => {
    const user = remoteScreenUserRef.current;
    const video = remoteScreenRef.current?.querySelector("video");
    if (user && (!video || video.paused)) playRemoteScreen(user);
  }, [playRemoteScreen]);

  return {
    supported: canShareScreen(),
    localState,
    sharing: localState === "sharing",
    starting: localState === "starting",
    remoteScreenOn,
    remoteScreenRef,
    startSharing,
    stopSharing,
    toggleSharing,
    startWithCapture,
    setJoined,
    isScreenUser,
    handleRemotePublished,
    handleRemoteUnpublished,
    handleRemoteLeft,
    handleExistingUser,
    replayRemoteScreen,
    // For call recording: the pictures of the moment (Agora tracks or null).
    getLocalScreenTrack: () => (localState === "sharing" ? screenTrackRef.current : null),
    getRemoteScreenTrack: () => remoteScreenUserRef.current?.videoTrack || null,
  };
}
