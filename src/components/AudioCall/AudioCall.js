import React, {
  useEffect,
  useState,
  useRef,
  useCallback,
  useMemo,
} from "react";
import socket from "../../common/socket";
import CallScreen, { formatCallDuration } from "../CallScreen/CallScreen";
import AgoraRTC from "agora-rtc-sdk-ng";
import { useSelector } from "react-redux";
import ringtones from "../../config/ringtones.json";
import { normalizeRingtoneId } from "../../utils/normalizeRingtoneId";
import { resolveRingtoneIdForCaller } from "../../utils/connectSounds";
import api from "../../api/api";
import { useCallMinimize } from "../../contexts/CallMinimizeContext";
import config from "../../config/config.json";
import {
  unlockAudio,
  playAudioWithWebAudio,
  initializeAudioUnlock,
  isAudioContextRunning,
  onNextUserGesture,
} from "../../utils/audioUnlock";
import {
  showCallNotification,
  closeCallNotification,
} from "../../utils/callNotification";
import audioPreloader from "../../utils/audioPreloader";
import { CALL_RING_DURATION_MS } from "../../utils/callRingtone";
import CallTranscript from "../CallTranscript/CallTranscript";
import CallRecording from "../../callRecording/CallRecording";
import {
  startRingback,
  stopRingback,
  endedLabelFor,
  ENDED_SCREEN_MS,
  PEER_RECONNECT_GRACE_MS,
  peerLeftOnPurpose,
} from "../../utils/callFeedback";
import {
  markCallActive,
  markCallAnswered,
  markCallHandled,
  markCallIdle,
  markCalling,
  forgetHandledCall,
  isCallingPeer,
  isOtherCallActive,
  wasCallHandled,
} from "../../utils/callSession";
import { takePendingIncomingCall } from "../../utils/incomingCallFromPush";
import useCallGuard from "../../hooks/useCallGuard";
import { joinWithRetry } from "../../rtc/agoraClient";
import { releaseCall } from "../../rtc/releaseCall";
import useScreenShare from "../../hooks/useScreenShare";
import { answerAndWaitForConfirm, FROM_WEBSITE } from "../../rtc/answerGate";
import {
  consumeExpectedScreenShareCall,
  requestScreenShare,
} from "../../rtc/screenShare";
import {
  describeMediaError,
  isMediaAccessProblem,
  reportMediaFailure,
} from "../../utils/mediaPermissions";
import {
  devicesAllowed,
  MIC_SLOW_NOTE,
  MIC_STUCK_NOTE,
  SLOW_DEVICE_MS,
  STUCK_DEVICE_MS,
} from "../../rtc/callDevices";

const RINGTONE_DB_NAME = "connect-audio-cache";
const RINGTONE_DB_VERSION = 1;
const RINGTONE_STORE_NAME = "ringtones";

const isSoundBlob = (blob) =>
  !!blob && blob.size > 0 && /^(audio\/|application\/octet-stream|$)/.test(blob.type || "");

const closeAgoraTrack = (track) => {
  try {
    track.getMediaStreamTrack?.()?.stop();
  } catch (error) {
    console.warn("AudioCall: Error stopping browser media track:", error);
  }
  try {
    track.close();
  } catch (error) {
    console.warn("AudioCall: Error closing Agora track:", error);
  }
};

const playRemoteAudioTrack = (track) => {
  if (!track) return;
  try {
    const result = track.play();
    if (result?.catch) {
      result.catch((error) => {
        console.warn("AudioCall: Remote audio playback was blocked:", error);
      });
    }
  } catch (error) {
    console.warn("AudioCall: Failed to play remote audio:", error);
  }
};

const AudioCall = ({ myId }) => {
  const mySettings = useSelector((state) => state.setting);
  const myName = useSelector((state) => state.profile?.fullName || "");
  const [isAudioCall, setIsAudioCall] = useState(false);
  const [callerName, setCallerName] = useState("");
  const [callerProfilePic, setCallerProfilePic] = useState("");
  const [receivingCall, setReceivingCall] = useState(false);

  // Keep receivingCall ref in sync with state (must be after receivingCall declaration)
  useEffect(() => {
    receivingCallRef.current = receivingCall;
  }, [receivingCall]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);
  const [caller, setCaller] = useState("");
  const [callAccepted, setCallAccepted] = useState(false);
  const [isMicrophone, setIsMicrophone] = useState(true);
  const [incomingCall, setIncomingCall] = useState(null);
  const [currentChannel, setCurrentChannel] = useState(null);
  const [isMinimized, setIsMinimized] = useState(false);
  const [callDuration, setCallDuration] = useState(0);
  const [outgoingCallStatus, setOutgoingCallStatus] = useState("");
  // My microphone takes too long: shown next to the call time.
  const [deviceNote, setDeviceNote] = useState("");
  // True once the other person is actually in the media channel; the call
  // timer starts from here (like WhatsApp), not from the socket "accept".
  const [mediaConnected, setMediaConnected] = useState(false);
  const [isReconnecting, setIsReconnecting] = useState(false);
  // The other side's connection dropped; waiting for them to rejoin.
  const [peerReconnecting, setPeerReconnecting] = useState(false);
  const peerGoneTimerRef = useRef(null);
  // Snapshot shown for a moment after the call closes ("Call ended",
  // "Declined", "On another call", "No answer").
  const [endedInfo, setEndedInfo] = useState(null);
  const endedTimerRef = useRef(null);
  const tokenRequestRef = useRef(null);
  const startCallRef = useRef(null);
  // Microphone being opened while an outgoing call rings; startCall waits for
  // it instead of opening a second one.
  const micPromiseRef = useRef(null);
  const callStartTime = useRef(null);

  const ringtoneAudio = useRef();
  const ringtoneBufferSource = useRef(null);
  // Bumped by every play/stop so async ringtone work started earlier can tell
  // it has been superseded and must not (re)start audio.
  const ringtonePlaybackToken = useRef(0);
  // True only between an incoming call arriving and the ringtone being
  // stopped (accept, decline, end, cancel, failure, timeout).
  const ringtoneAllowedRef = useRef(false);
  const ringtoneCanPlayHandlerRef = useRef(null);
  const ringtoneStopTimer = useRef(null);
  const ringtoneStartedAt = useRef(null);
  const ringtoneObjectUrlRef = useRef(null);
  const ringtoneObjectUrlSourceRef = useRef("");
  // Cancels a pending "start ringtone on next interaction" listener.
  const ringtoneGestureRetryRef = useRef(null);
  // Counts the calls joined or closed here: work started for an earlier call
  // finds its number is old and stops, so it can't touch the call after it.
  const callAttemptRef = useRef(0);
  const isMountedRef = useRef(true);
  const receivingCallRef = useRef(receivingCall);
  const callAcceptedRef = useRef(callAccepted);
  const currentChannelRef = useRef(currentChannel);
  const callerRef = useRef(caller);
  const callSeenStatusSentRef = useRef(false);
  const callIgnoredStatusSentRef = useRef(false);
  const pendingAutoAcceptRef = useRef(false);
  const answerCallRef = useRef(null);

  // Agora RTC refs for audio (fresh client per call)
  const clientRef = useRef(null);
  const localTracks = useRef([]);
  const isJoiningOrJoined = useRef(false);
  const hasBoundClientEvents = useRef(false);
  const remoteUserCheckInterval = useRef(null);
  const cleanupAudioCallRef = useRef(null);
  const askWhenShownRef = useRef(null);

  const { minimizeCall, endMinimizedCall } = useCallMinimize();

  const normalizeAudioSrc = (src) => {
    try {
      return new URL(src, window.location.href).href;
    } catch (error) {
      return src;
    }
  };

  const openRingtoneDb = useCallback(
    () =>
      new Promise((resolve) => {
        if (typeof window === "undefined" || !window.indexedDB) {
          resolve(null);
          return;
        }

        try {
          const request = window.indexedDB.open(
            RINGTONE_DB_NAME,
            RINGTONE_DB_VERSION,
          );

          request.onupgradeneeded = () => {
            const db = request.result;
            if (!db.objectStoreNames.contains(RINGTONE_STORE_NAME)) {
              db.createObjectStore(RINGTONE_STORE_NAME);
            }
          };

          request.onsuccess = () => resolve(request.result);
          request.onerror = () => {
            console.warn(
              "AudioCall: Failed to open ringtone IndexedDB",
              request.error,
            );
            resolve(null);
          };
        } catch (error) {
          console.warn(
            "AudioCall: IndexedDB unavailable for ringtone cache",
            error,
          );
          resolve(null);
        }
      }),
    [],
  );

  const getCachedRingtoneBlob = useCallback(
    async (src) => {
      const normalizedSrc = normalizeAudioSrc(src);
      const db = await openRingtoneDb();
      if (!db) return null;

      return new Promise((resolve) => {
        try {
          const tx = db.transaction(RINGTONE_STORE_NAME, "readonly");
          const store = tx.objectStore(RINGTONE_STORE_NAME);
          const request = store.get(normalizedSrc);

          // Anything but sound (an error page saved while the site was being
          // updated) would keep this ringtone silent for ever.
          request.onsuccess = () =>
            resolve(isSoundBlob(request.result) ? request.result : null);
          request.onerror = () => resolve(null);
        } catch (error) {
          resolve(null);
        }
      });
    },
    [openRingtoneDb],
  );

  const saveRingtoneBlob = useCallback(
    async (src, blob) => {
      const normalizedSrc = normalizeAudioSrc(src);
      const db = await openRingtoneDb();
      if (!db) return false;

      return new Promise((resolve) => {
        try {
          const tx = db.transaction(RINGTONE_STORE_NAME, "readwrite");
          const store = tx.objectStore(RINGTONE_STORE_NAME);
          store.put(blob, normalizedSrc);

          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
          tx.onabort = () => resolve(false);
        } catch (error) {
          resolve(false);
        }
      });
    },
    [openRingtoneDb],
  );

  const cacheRingtoneInIndexedDb = useCallback(
    async (src) => {
      if (!src) return false;

      const normalizedSrc = normalizeAudioSrc(src);
      const existing = await getCachedRingtoneBlob(normalizedSrc);
      if (existing) return true;

      try {
        const response = await fetch(normalizedSrc, { cache: "force-cache" });
        if (!response.ok) return false;
        const blob = await response.blob();
        if (!isSoundBlob(blob)) return false;
        return saveRingtoneBlob(normalizedSrc, blob);
      } catch (error) {
        console.warn("AudioCall: Failed to cache ringtone in IndexedDB", error);
        return false;
      }
    },
    [getCachedRingtoneBlob, saveRingtoneBlob],
  );

  // The socket listeners below are set up once, when the page opens: read the
  // settings as they are when the call comes in, not as they were then (a call
  // used to ring with the default tone until its screen was drawn).
  const ringSettingsRef = useRef({ myId, mySettings });
  ringSettingsRef.current = { myId, mySettings };
  // The tone chosen for the call that rings now.
  const ringtoneSrcRef = useRef("");
  const ringtoneRequestRef = useRef(0);

  // callerId: a ringtone picked for that connection (chat → User
  // information → Sounds) wins over my default.
  const resolveIncomingRingtoneSrc = useCallback((callerId) => {
    const ringtoneId = resolveRingtoneIdForCaller({
      userId: ringSettingsRef.current.myId,
      callerId,
      settings: ringSettingsRef.current.mySettings,
    });
    const ringtone = ringtones.find((r) => r.id === ringtoneId);
    return (
      ringtone?.src || config?.defaultRingtone || config?.callingBeep || ""
    );
  }, []);

  const ensureRingtoneSourceReady = useCallback(async (callerId) => {
    if (!ringtoneAudio?.current) return "";

    const sourceSrc = resolveIncomingRingtoneSrc(callerId);
    if (!sourceSrc) return "";
    ringtoneSrcRef.current = sourceSrc;
    const request = ++ringtoneRequestRef.current;

    const normalizedSourceSrc = normalizeAudioSrc(sourceSrc);
    const audio = ringtoneAudio.current;

    let playbackSrc = normalizedSourceSrc;

    try {
      const cachedBlob = await getCachedRingtoneBlob(normalizedSourceSrc);
      // Another tone was asked for meanwhile: that one sets the player.
      if (request !== ringtoneRequestRef.current) return "";
      if (cachedBlob) {
        if (
          !ringtoneObjectUrlRef.current ||
          ringtoneObjectUrlSourceRef.current !== normalizedSourceSrc
        ) {
          if (ringtoneObjectUrlRef.current) {
            URL.revokeObjectURL(ringtoneObjectUrlRef.current);
          }
          ringtoneObjectUrlRef.current = URL.createObjectURL(cachedBlob);
          ringtoneObjectUrlSourceRef.current = normalizedSourceSrc;
        }
        playbackSrc = ringtoneObjectUrlRef.current;
      } else {
        cacheRingtoneInIndexedDb(normalizedSourceSrc).catch(() => {});
      }
    } catch (_) {
      cacheRingtoneInIndexedDb(normalizedSourceSrc).catch(() => {});
    }

    if (!audio.src || audio.src !== playbackSrc) {
      audio.setAttribute("src", playbackSrc);
      audio.load();
    }

    return playbackSrc;
  }, [
    cacheRingtoneInIndexedDb,
    getCachedRingtoneBlob,
    resolveIncomingRingtoneSrc,
  ]);

  const stopRingtone = () => {
    ringtonePlaybackToken.current += 1;
    ringtoneAllowedRef.current = false;
    if (ringtoneGestureRetryRef.current) {
      ringtoneGestureRetryRef.current();
      ringtoneGestureRetryRef.current = null;
    }
    if (ringtoneStopTimer.current) {
      clearTimeout(ringtoneStopTimer.current);
      ringtoneStopTimer.current = null;
    }
    ringtoneStartedAt.current = null;
    try {
      if (ringtoneAudio?.current) {
        const audio = ringtoneAudio.current;
        if (ringtoneCanPlayHandlerRef.current) {
          audio.removeEventListener(
            "canplaythrough",
            ringtoneCanPlayHandlerRef.current,
          );
          ringtoneCanPlayHandlerRef.current = null;
        }
        audio.pause();
        audio.currentTime = 0;
        audio.loop = false;
        audio.muted = false;
      }

      try {
        const toneSrc = ringtoneAudio?.current?.src || null;
        if (toneSrc) {
          audioPreloader.stopBuffer(toneSrc);
        }
      } catch (_) {}

      if (ringtoneBufferSource.current) {
        try {
          ringtoneBufferSource.current.stop();
        } catch (_) {}
        try {
          ringtoneBufferSource.current.disconnect();
        } catch (_) {}
        ringtoneBufferSource.current = null;
      }
    } catch (err) {
      // ignore
    }

    closeCallNotification();
  };

  const isRingtoneCurrent = (token) =>
    token === ringtonePlaybackToken.current &&
    ringtoneAllowedRef.current &&
    receivingCallRef.current &&
    !callAcceptedRef.current;

  // The call is still ringing here. An attempt that a newer playRingtone
  // superseded must leave the element alone (the newer one owns it): its
  // pause() used to silence the ringtone the newer attempt had just started.
  const ringtoneWanted = () =>
    ringtoneAllowedRef.current &&
    receivingCallRef.current &&
    !callAcceptedRef.current;

  // The browser blocked autoplay (page never interacted with since load).
  // Start the ringtone synchronously inside the user's next interaction.
  const armRingtoneGestureRetry = () => {
    if (ringtoneGestureRetryRef.current) return;
    ringtoneGestureRetryRef.current = onNextUserGesture(() => {
      ringtoneGestureRetryRef.current = null;
      const audio = ringtoneAudio?.current;
      if (
        !audio ||
        !audio.paused ||
        ringtoneBufferSource.current ||
        !isRingtoneCurrent(ringtonePlaybackToken.current)
      ) {
        return;
      }
      audio.muted = false;
      audio.volume = 1.0;
      audio.loop = true;
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === "function") {
        playPromise.catch((err) =>
          console.warn("Ringtone play on user gesture failed:", err),
        );
      }
    });
  };

  // Resume the element ringtone after the tab was hidden. Never restarts a
  // ringtone that was stopped, and never doubles one playing via AudioBuffer.
  const resumeRingtoneIfNeeded = async (reason) => {
    const audio = ringtoneAudio?.current;
    if (!audio || ringtoneBufferSource.current) return;
    if (!audio.paused || !audio.src || audio.src === window.location.href) {
      return;
    }
    const token = ringtonePlaybackToken.current;
    if (!isRingtoneCurrent(token)) return;
    console.log(`AudioCall: Resuming ringtone on ${reason}`);
    await unlockAudio();
    if (!isRingtoneCurrent(token)) return;
    audio.muted = false;
    audio.volume = 1.0;
    try {
      await playAudioWithWebAudio(audio);
    } catch (error) {
      try {
        await audio.play();
      } catch (e) {
        console.warn(`Failed to resume ringtone on ${reason}:`, e);
        armRingtoneGestureRetry();
      }
    }
    if (!isRingtoneCurrent(token) && !ringtoneWanted()) audio.pause();
  };

  const markCallSeenIfNeeded = useCallback(() => {
    if (
      // Seen once more after "Call ignored": they came back to the call.
      (callSeenStatusSentRef.current && !callIgnoredStatusSentRef.current) ||
      !receivingCallRef.current ||
      callAcceptedRef.current
    ) {
      return;
    }

    const to = callerRef.current;
    if (!to) return;

    callSeenStatusSentRef.current = true;
    callIgnoredStatusSentRef.current = false;
    socket.emit("update-call-status", {
      to: String(to),
      status: "Call seen",
      channelName: currentChannelRef.current,
    });
  }, []);

  const markCallIgnoredIfNeeded = useCallback(() => {
    if (
      callIgnoredStatusSentRef.current ||
      !callSeenStatusSentRef.current ||
      !receivingCallRef.current ||
      callAcceptedRef.current
    ) {
      return;
    }

    const to = callerRef.current;
    if (!to) return;

    callIgnoredStatusSentRef.current = true;
    socket.emit("update-call-status", {
      to: String(to),
      status: "Call ignored",
      channelName: currentChannelRef.current,
    });
  }, []);

  const playRingtone = useCallback(async () => {
    if (!ringtoneAllowedRef.current) return;
    // Supersede any earlier in-flight playRingtone call.
    const playbackToken = ++ringtonePlaybackToken.current;
    await unlockAudio();

    if (!ringtoneAudio?.current || !isRingtoneCurrent(playbackToken)) return;

    if (ringtoneStartedAt.current === null) {
      ringtoneStartedAt.current = Date.now();
    }
    const remainingMs =
      CALL_RING_DURATION_MS - (Date.now() - ringtoneStartedAt.current);
    if (remainingMs <= 0) {
      stopRingtone();
      return;
    }
    if (!ringtoneStopTimer.current) {
      ringtoneStopTimer.current = setTimeout(() => {
        ringtoneStopTimer.current = null;
        stopRingtone();
      }, remainingMs);
    }

    const audio = ringtoneAudio.current;

    if (!audio.src || audio.src === window.location.href) {
      await ensureRingtoneSourceReady(callerRef.current);
    }

    if (!isRingtoneCurrent(playbackToken)) return;

    if (!audio.src || audio.src === window.location.href) {
      console.warn("Ringtone audio has no valid source");
      return;
    }

    audio.muted = false;
    audio.volume = 1.0;
    audio.currentTime = 0;
    audio.loop = true;

    const toneSrc = audio.src;

    try {
      // A suspended context would "play" the buffer silently, so only use it
      // when it is actually running; otherwise use the <audio> element.
      if (isAudioContextRunning() && audioPreloader.hasBuffer(toneSrc)) {
        // Never stack a second looping buffer on top of an earlier one.
        audioPreloader.stopBuffer(toneSrc);
        const source = audioPreloader.playBuffer(toneSrc, { loop: true });
        if (source) {
          ringtoneBufferSource.current = source;
          console.log("Ringtone playing via AudioBuffer");
          return;
        }
      }
    } catch (err) {
      console.warn("AudioBuffer play attempt failed:", err);
    }

    const tryElementPlay = async () => {
      let played = false;
      try {
        await playAudioWithWebAudio(audio);
        console.log(
          "Ringtone playing successfully (element via WebAudio helper)",
        );
        played = true;
      } catch (err) {
        console.warn("playAudioWithWebAudio failed:", err);
      }
      if (!played && isRingtoneCurrent(playbackToken)) {
        try {
          await audio.play();
          console.log("Ringtone playing with audio.play fallback");
          played = true;
        } catch (err) {
          console.warn("audio.play fallback failed:", err);
        }
      }
      // The call may have been answered/declined/ended while play() was
      // pending; don't leave the ringtone running.
      if (!isRingtoneCurrent(playbackToken)) {
        if (!ringtoneWanted()) audio.pause();
        return false;
      }
      if (!played) armRingtoneGestureRetry();
      return played;
    };

    if (audio.readyState < 2) {
      if (ringtoneCanPlayHandlerRef.current) {
        audio.removeEventListener(
          "canplaythrough",
          ringtoneCanPlayHandlerRef.current,
        );
      }
      const onCanPlay = async () => {
        audio.removeEventListener("canplaythrough", onCanPlay);
        if (ringtoneCanPlayHandlerRef.current === onCanPlay) {
          ringtoneCanPlayHandlerRef.current = null;
        }
        if (isRingtoneCurrent(playbackToken)) {
          await tryElementPlay();
        }
      };
      ringtoneCanPlayHandlerRef.current = onCanPlay;
      audio.addEventListener("canplaythrough", onCanPlay);
      if (audio.readyState === 0) audio.load();
    } else if (isRingtoneCurrent(playbackToken)) {
      await tryElementPlay();
    }
  }, [ensureRingtoneSourceReady]);


  // Call duration tracking
  useEffect(() => {
    let interval = null;
    if (callAccepted && mediaConnected && !isMinimized) {
      if (!callStartTime.current) {
        callStartTime.current = Date.now();
      }
      setCallDuration(
        Math.floor((Date.now() - callStartTime.current) / 1000),
      );
      interval = setInterval(() => {
        const elapsed = Math.floor((Date.now() - callStartTime.current) / 1000);
        setCallDuration(elapsed);
      }, 1000);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [callAccepted, mediaConnected, isMinimized]);

  // Stable numeric UID for Agora (avoids string-UID warning)
  const numericUid = useMemo(() => {
    if (!myId) return 0;
    let hash = 0;
    for (let i = 0; i < myId.length; i++) {
      hash = (hash << 5) - hash + myId.charCodeAt(i);
      hash |= 0;
    }
    return Math.abs(hash);
  }, [myId]);

  // Screen sharing in this call (sending mine, showing theirs).
  const screen = useScreenShare({
    kind: "audio",
    myUid: numericUid,
    peerId: caller,
    channelName: currentChannel,
  });
  const screenRef = useRef(screen);
  screenRef.current = screen;

  // Get Agora token. Requests are shared per channel so the token fetched
  // while the call is ringing is reused the moment it is answered.
  const getToken = (channelName, { fresh = false } = {}) => {
    const cached = tokenRequestRef.current;
    if (
      !fresh &&
      cached &&
      cached.channelName === channelName &&
      cached.uid === numericUid &&
      Date.now() - cached.at < 10 * 60 * 1000
    ) {
      return cached.promise;
    }
    const promise = api
      .post("/agora/token", {
        channelName,
        uid: numericUid,
        role: "publisher",
      })
      .then(({ data }) => data) // { appId, token }
      .catch((error) => {
        if (tokenRequestRef.current?.promise === promise) {
          tokenRequestRef.current = null;
        }
        throw error;
      });
    tokenRequestRef.current = {
      channelName,
      uid: numericUid,
      at: Date.now(),
      promise,
    };
    return promise;
  };
  const prefetchToken = (channelName) => {
    getToken(channelName).catch(() => {});
  };

  // Start an audio call (join & publish)
  const startCall = useCallback(
    async (channelName, { answered = null } = {}) => {
      // Prevent double join attempts (race-safe)
      if (isJoiningOrJoined.current) {
        console.warn("Audio join skipped: client already joining/joined");
        return;
      }
      isJoiningOrJoined.current = true;
      const attempt = ++callAttemptRef.current;
      const isStale = () => attempt !== callAttemptRef.current;
      try {
        console.log("Starting Agora audio call with channel:", channelName);
        markCallAnswered("audio");
        setCallAccepted(true);
        setCurrentChannel(channelName);
        // Mark the channel synchronously so a late reject/cancel event cannot
        // tear down a call whose acceptance is already being processed.
        callAcceptedRef.current = true;
        currentChannelRef.current = channelName;

        stopRingback();
        // Unlock browser audio while the call is still associated with the
        // user's accept/start gesture. Remote tracks arrive asynchronously.
        await unlockAudio();
        if (isStale()) return;

        const { appId, token } = await getToken(channelName);
        // Hung up while the token was fetched.
        if (isStale()) return;
        console.log("Got Agora token for audio channel:", channelName);

        // Create a fresh client and join
        const client = AgoraRTC.createClient({
          mode: "rtc",
          codec: "vp8",
        });
        clientRef.current = client;
        AgoraRTC.onAudioAutoplayFailed = () => {
          for (const user of client.remoteUsers || []) {
            playRemoteAudioTrack(user.audioTrack);
          }
        };

        // Bind on every fresh client. The client is recreated for each call.
        hasBoundClientEvents.current = true;
        client.on("user-published", async (user, mediaType) => {
          // The other side's shared screen (a second Agora user).
          if (screenRef.current.isScreenUser(user)) {
            screenRef.current.handleRemotePublished(client, user, mediaType);
            return;
          }
          if (mediaType !== "audio") return;
          try {
            await client.subscribe(user, "audio");
            playRemoteAudioTrack(user.audioTrack);
            console.log("Playing remote audio from user:", user.uid);
          } catch (error) {
            console.error("Error subscribing to remote audio:", error);
          }
        });
        client.on("user-unpublished", (user, mediaType) => {
          if (screenRef.current.isScreenUser(user)) {
            screenRef.current.handleRemoteUnpublished(user, mediaType);
          }
        });
        client.on("user-joined", (user) => {
          // A screen share is not the other person (re)joining.
          if (screenRef.current.isScreenUser(user)) return;
          setMediaConnected(true);
          // The other side came back after a dropped connection.
          if (peerGoneTimerRef.current) {
            clearTimeout(peerGoneTimerRef.current);
            peerGoneTimerRef.current = null;
          }
          setPeerReconnecting(false);
        });
        client.on("connection-state-change", (curState) => {
          setIsReconnecting(curState === "RECONNECTING");
        });
        client.on("token-privilege-will-expire", async () => {
          try {
            const { token: nextToken } = await getToken(channelName, {
              fresh: true,
            });
            await client.renewToken(nextToken);
          } catch (error) {
            console.warn("AudioCall: token renewal failed", error);
          }
        });
        client.on("user-left", (user, reason) => {
          // A screen share stopping must never end the call.
          if (screenRef.current.isScreenUser(user)) {
            screenRef.current.handleRemoteLeft(user);
            return;
          }
          console.log("AudioCall - Remote user left the channel:", user?.uid, reason);
          if (!callAcceptedRef.current) return;
          // The peer is gone for good (left, app killed, never came back) —
          // tell the server so the call is closed on every device and
          // logged, then clean up locally.
          const endForPeer = () => {
            peerGoneTimerRef.current = null;
            if (!callAcceptedRef.current || clientRef.current !== client) return;
            const peer = callerRef.current;
            if (peer) {
              socket.emit("audio-call-end", { to: String(peer), channelName });
            }
            showEndedRef.current?.("Call ended");
            cleanupAudioCallRef.current?.();
          };
          if (peerLeftOnPurpose(reason)) {
            endForPeer();
            return;
          }
          // Their connection dropped: give them time to rejoin.
          setPeerReconnecting(true);
          if (peerGoneTimerRef.current) clearTimeout(peerGoneTimerRef.current);
          peerGoneTimerRef.current = setTimeout(endForPeer, PEER_RECONNECT_GRACE_MS);
        });

        // Open the microphone while joining instead of after it: the two are
        // independent and doing them in parallel connects the call faster.
        const micReady = (async () => {
          if (micPromiseRef.current) {
            await micPromiseRef.current.catch(() => {});
          }
          if (isStale()) return [];
          if (localTracks.current && localTracks.current.length > 0) {
            return localTracks.current;
          }
          const track = await AgoraRTC.createMicrophoneAudioTrack({
            AEC: true,
            ANS: true,
            AGC: true,
          });
          // The call closed while the browser asked for the microphone.
          if (isStale()) {
            closeAgoraTrack(track);
            return [];
          }
          localTracks.current = [track];
          return localTracks.current;
        })();
        micReady.catch(() => {}); // awaited below; never unhandled
        // A microphone that hangs leaves them hearing nothing: say so.
        const sayMicIsSlow = async (note) => {
          if (isStale() || !(await devicesAllowed(["microphone"])) || isStale()) return;
          if (!localTracks.current?.length) setDeviceNote(note);
        };
        const slowMic = setTimeout(() => sayMicIsSlow(MIC_SLOW_NOTE), SLOW_DEVICE_MS);
        const stuckMic = setTimeout(() => sayMicIsSlow(MIC_STUCK_NOTE), STUCK_DEVICE_MS);
        const micSettled = () => {
          clearTimeout(slowMic);
          clearTimeout(stuckMic);
          if (!isStale()) setDeviceNote("");
        };
        micReady.then(micSettled, micSettled);
        // Answering: join only once the server says this device's answer
        // won (see rtc/answerGate); the microphone opens meanwhile.
        const joinWhenAnswered = async () => {
          if (answered && (await answered) === "cancelled") return false;
          if (isStale()) return false;
          await joinWithRetry(
            client,
            { appId, channel: channelName, token, uid: numericUid },
            { isCancelled: isStale },
          );
          return true;
        };
        const [joinedChannel] = await Promise.all([joinWhenAnswered(), micReady]);
        if (isStale()) return;
        if (!joinedChannel) {
          // Answered on another device: the cancel listener closes this
          // screen and releases the microphone.
          console.log("AudioCall: answered on another device; not joining", channelName);
          return;
        }
        console.log("Joined Agora audio channel successfully");
        if ((client.remoteUsers || []).some((u) => !screenRef.current.isScreenUser(u))) {
          setMediaConnected(true);
        }

        // Publish with one retry if needed
        try {
          await client.publish(localTracks.current);
        } catch (pubErr) {
          if (isStale()) return;
          console.warn("AudioCall: publish failed, retrying", pubErr);
          await new Promise((resolve) => setTimeout(resolve, 300));
          if (isStale()) return;
          const missing = localTracks.current.filter(
            (t) => !(client.localTracks || []).includes(t),
          );
          if (missing.length) await client.publish(missing);
        }
        if (isStale()) return;
        console.log("Published local audio track");
        // A screen picked while the call rang goes out now.
        screenRef.current.setJoined(true);

        // Check for existing remote users who may have already published before we joined
        setTimeout(async () => {
          if (isStale()) return;
          try {
            const remoteUsers = client.remoteUsers;
            console.log(
              "Checking for existing remote users:",
              remoteUsers.length,
            );

            for (const user of remoteUsers) {
              if (screenRef.current.isScreenUser(user)) {
                screenRef.current.handleExistingUser(client, user);
                continue;
              }
              console.log(
                "Found existing remote user:",
                user.uid,
                "hasAudio:",
                user.hasAudio,
              );

              // Subscribe to audio if available
              if (user.hasAudio && !user.audioTrack) {
                console.log("Subscribing to existing user audio:", user.uid);
                await client.subscribe(user, "audio");
                if (user.audioTrack) {
                  playRemoteAudioTrack(user.audioTrack);
                  console.log("Playing existing remote user audio");
                }
              } else if (user.hasAudio && user.audioTrack) {
                // Audio track already exists, just play it
                playRemoteAudioTrack(user.audioTrack);
                console.log("Playing already subscribed remote audio");
              }
            }
          } catch (error) {
            console.error("Error checking for existing remote users:", error);
          }
        }, 1000); // Small delay to ensure everything is properly initialized

        // Additional periodic check for the first few seconds to catch any missed remote users
        let checkCount = 0;
        const maxChecks = 3;
        remoteUserCheckInterval.current = setInterval(async () => {
          if (checkCount >= maxChecks || isStale()) {
            clearInterval(remoteUserCheckInterval.current);
            remoteUserCheckInterval.current = null;
            return;
          }

          try {
            const remoteUsers = client.remoteUsers;
            screenRef.current.replayRemoteScreen();
            for (const user of remoteUsers) {
              if (
                user.hasAudio &&
                user.audioTrack &&
                !user.audioTrack.isPlaying
              ) {
                console.log(
                  "Found missed remote audio, playing now:",
                  user.uid,
                );
                playRemoteAudioTrack(user.audioTrack);
              }
            }
          } catch (error) {
            console.error("Error in periodic remote user check:", error);
          }

          checkCount++;
        }, 2000);
      } catch (error) {
        // The call was closed meanwhile; another one may be on screen by now.
        if (isStale()) return;
        console.error("Failed to start audio call:", error);
        // The other side already accepted/placed the call and is waiting in
        // the channel; end it for them instead of leaving them connected
        // to nobody.
        const peer = callerRef.current;
        if (peer) {
          socket.emit("audio-call-end", { to: String(peer), channelName });
        }
        cleanupAudioCallRef.current?.();
        // Say what is wrong with the microphone: a busy one (another app
        // or tab has it) used to be reported as "needs microphone access".
        if (isMediaAccessProblem(error)) reportMediaFailure(error, "microphone");
        else alert("Failed to start audio call. Please try again.");
      }
    },
    [myId, getToken],
  );

  useEffect(() => {
    const defaultRingtoneSrc =
      config?.defaultRingtone || ringtones.find((r) => r.id === 1)?.src;
    if (defaultRingtoneSrc) {
      cacheRingtoneInIndexedDb(defaultRingtoneSrc).catch(() => {});
    }
  }, [cacheRingtoneInIndexedDb]);

  useEffect(() => {
    const selectedRingtoneSrc = resolveIncomingRingtoneSrc();
    if (selectedRingtoneSrc) {
      cacheRingtoneInIndexedDb(selectedRingtoneSrc).catch(() => {});
    }
  }, [
    cacheRingtoneInIndexedDb,
    resolveIncomingRingtoneSrc,
    mySettings?.ringtone,
    mySettings?.connectChatSettings,
  ]);

  const ringNow = useCallback(
    async (from) => {
      try {
        if (await ensureRingtoneSourceReady(from)) await playRingtone();
      } catch (error) {
        console.warn("AudioCall: Failed to prepare/play ringtone", error);
      }
    },
    [ensureRingtoneSourceReady, playRingtone],
  );

  // My settings arrived or changed while it rings (the page was opened by the
  // call itself): go on with the right tone.
  useEffect(() => {
    if (!receivingCall || callAccepted || !incomingCall || !ringtoneAllowedRef.current) return;
    if (resolveIncomingRingtoneSrc(incomingCall.from) === ringtoneSrcRef.current) return;
    ringNow(incomingCall.from);
  }, [
    receivingCall,
    callAccepted,
    incomingCall,
    mySettings?.ringtone,
    mySettings?.connectChatSettings,
    resolveIncomingRingtoneSrc,
    ringNow,
  ]);

  // Local cleanup without emitting to server
  // IMPORTANT: Define this BEFORE the useEffect that uses it
  const cleanupAudioCall = useCallback(async () => {
    console.log("AudioCall: cleanupAudioCall - doing local cleanup only");

    // Everything this call held is let go of at once and only then released:
    // leaving the channel takes a moment, and a call that came in meanwhile
    // used to be ignored, or wiped when the leaving was done.
    callAttemptRef.current += 1;
    const client = clientRef.current;
    const tracks = localTracks.current;
    clientRef.current = null;
    localTracks.current = [];

    stopRingtone();
    stopRingback();
    markCallIdle("audio");

    // End minimized call if exists. Read the ref: socket listeners call this
    // through a ref, and the channel in an older closure may be stale.
    const activeChannel = currentChannelRef.current;
    if (activeChannel) {
      endMinimizedCall(`audio-${activeChannel}`);
      markCallHandled(activeChannel);
    }

    isJoiningOrJoined.current = false;
    hasBoundClientEvents.current = false;
    callStartTime.current = null;
    pendingAutoAcceptRef.current = false;

    // Clear remote user check interval
    if (remoteUserCheckInterval.current) {
      clearInterval(remoteUserCheckInterval.current);
      remoteUserCheckInterval.current = null;
    }
    if (peerGoneTimerRef.current) {
      clearTimeout(peerGoneTimerRef.current);
      peerGoneTimerRef.current = null;
    }
    setPeerReconnecting(false);

    setCallAccepted(false);
    callAcceptedRef.current = false;
    setIsAudioCall(false);
    setCurrentChannel(null);
    setReceivingCall(false);
    setIncomingCall(null);
    setCaller("");
    setCallerName("");
    setCallerProfilePic("");
    setIsMinimized(false);
    setCallDuration(0);
    setMediaConnected(false);
    setIsReconnecting(false);
    setIsMicrophone(true);
    setOutgoingCallStatus("");
    receivingCallRef.current = false;
    currentChannelRef.current = null;
    callerRef.current = "";
    tokenRequestRef.current = null;
    micPromiseRef.current = null;
    setDeviceNote("");
    callSeenStatusSentRef.current = false;
    callIgnoredStatusSentRef.current = false;
    await releaseCall(client, tracks);
  }, [endMinimizedCall]);

  useEffect(() => {
    cleanupAudioCallRef.current = cleanupAudioCall;
  }, [cleanupAudioCall]);

  const callerNameRef = useRef("");
  const callerPicRef = useRef("");
  callerNameRef.current = callerName;
  callerPicRef.current = callerProfilePic;
  const showEndedRef = useRef(null);
  // Keep the call screen up for a moment with the outcome, like WhatsApp.
  showEndedRef.current = (label) => {
    if (endedTimerRef.current) clearTimeout(endedTimerRef.current);
    setEndedInfo({
      label,
      name: callerNameRef.current,
      pic: callerPicRef.current,
    });
    endedTimerRef.current = setTimeout(() => {
      endedTimerRef.current = null;
      setEndedInfo(null);
    }, ENDED_SCREEN_MS);
  };
  const clearEnded = () => {
    if (endedTimerRef.current) clearTimeout(endedTimerRef.current);
    endedTimerRef.current = null;
    setEndedInfo(null);
  };

  useEffect(
    () => () => {
      if (endedTimerRef.current) clearTimeout(endedTimerRef.current);
      stopRingback();
    },
    [],
  );

  useEffect(() => {
    return () => {
      cleanupAudioCallRef.current?.();
    };
  }, []);

  // Keep receivingCallRef and callAcceptedRef in sync with state
  useEffect(() => {
    receivingCallRef.current = receivingCall;
  }, [receivingCall]);

  useEffect(() => {
    callAcceptedRef.current = callAccepted;
  }, [callAccepted]);

  useEffect(() => {
    currentChannelRef.current = currentChannel;
  }, [currentChannel]);

  useEffect(() => {
    callerRef.current = caller;
  }, [caller]);

  useEffect(() => {
    const applyIncomingAudioCall = ({
      from,
      channelName,
      callerName,
      callerProfilePic,
      fromPush = false,
      autoAccept = false,
    }) => {
      if (!from || !channelName) return;
      // Don't process incoming calls if component is unmounting
      if (!isMountedRef.current) return;
      if (!fromPush) {
        forgetHandledCall(channelName);
      } else if (wasCallHandled(channelName)) {
        // Its push came after the call had ended (or was answered) here.
        console.log("AudioCall: Ignoring a push for a call that is over", channelName);
        return;
      }
      // Don't process if already handling this same call (prevents duplicate from socket + push)
      if (
        receivingCallRef.current &&
        currentChannelRef.current === channelName
      ) {
        // Accept pressed on the notification of the call ringing here.
        if (autoAccept && !callAcceptedRef.current) answerCallRef.current?.();
        return;
      }
      // We are calling each other at this very moment. The server closes my
      // call and rings theirs here next.
      if (isCallingPeer(from)) {
        console.log("AudioCall: Calling each other; waiting for the server");
        return;
      }
      // Already in a call — auto-reject
      // Only reject if: currently joined to a channel, accepted a call, or already receiving another incoming call
      if (
        isJoiningOrJoined.current ||
        callAcceptedRef.current ||
        receivingCallRef.current ||
        // Placing a call of my own right now.
        (currentChannelRef.current && currentChannelRef.current !== channelName) ||
        isOtherCallActive("audio")
      ) {
        console.warn("AudioCall: Busy — rejecting incoming call", {
          isJoiningOrJoined: isJoiningOrJoined.current,
          callAccepted: callAcceptedRef.current,
          alreadyReceiving: receivingCallRef.current,
        });
        socket.emit("audio-call-reject", {
          ...FROM_WEBSITE,
          to: String(from),
          channelName,
          reason: "busy",
        });
        return;
      }
      clearEnded();
      markCallActive("audio", channelName);
      // I asked this person to share their screen and they are calling to
      // do it: answer straight away.
      pendingAutoAcceptRef.current = consumeExpectedScreenShareCall(from) || autoAccept;
      // It may have ended before this page could hear about it.
      if (fromPush) askWhenShownRef.current?.();
      prefetchToken(channelName);
      socket.emit("update-call-status", {
        to: String(from),
        status: "Ringing...",
        channelName,
      });
      console.log(
        "AudioCall: Accepting incoming call from",
        from,
        "channel:",
        channelName,
      );
      receivingCallRef.current = true;
      callAcceptedRef.current = false;
      ringtoneAllowedRef.current = true;
      currentChannelRef.current = channelName;
      callerRef.current = String(from);
      callSeenStatusSentRef.current = false;
      callIgnoredStatusSentRef.current = false;

      setIsAudioCall(true);
      setReceivingCall(true);
      setCaller(from);
      setIncomingCall({
        from,
        channelName,
        name: callerName || "Unknown Caller",
        profilePic: callerProfilePic,
      });
      setCallerName(callerName || "Unknown Caller");
      setCallerProfilePic(callerProfilePic || config?.defaultProfile);
      setCurrentChannel(channelName);

      // About to be answered by itself: nothing to ring or announce.
      if (pendingAutoAcceptRef.current) return;
      ringNow(from);

      showCallNotification({
        callerName: callerName || "Unknown Caller",
        callerProfilePic: callerProfilePic || config?.defaultProfile,
        callType: "audio",
        callData: { from, channelName },
        onClick: () => {
          window.focus();
        },
      });
    };

    const onIncomingAudioCall = ({
      from,
      channelName,
      isAudio,
      callerName,
      callerProfilePic,
      crossed,
    }) => {
      console.log(
        "AudioCall - Received incoming-audio-call event from socket:",
        { from, channelName, isAudio },
      );
      if (isAudio) {
        applyIncomingAudioCall({
          from,
          channelName,
          callerName,
          callerProfilePic,
          // I was calling them as well: we both want this call.
          autoAccept: crossed === true,
        });
      } else {
        console.log("AudioCall - Ignoring video call (isAudio: false)");
      }
    };
    socket.on("incoming-audio-call", onIncomingAudioCall);

    // Web Push → open app while backgrounded (iOS Home Screen)
    const onPushIncoming = (event) => {
      const detail = event.detail || {};
      if (!detail.isAudio) return;
      console.log(
        "AudioCall: Push notification received for incoming call:",
        detail.channelName,
      );
      event.preventDefault(); // taken (see incomingCallFromPush)
      applyIncomingAudioCall({
        from: detail.from,
        channelName: detail.channelName,
        callerName: detail.callerName,
        callerProfilePic: detail.callerProfilePic,
        fromPush: true,
        autoAccept: detail.autoAccept,
      });
    };
    window.addEventListener("incomingCallFromPush", onPushIncoming);
    // The call whose notification opened this page.
    const waiting = takePendingIncomingCall("audio");
    if (waiting) {
      onPushIncoming({ detail: waiting, preventDefault: () => {} });
    }

    const onRejectFromPush = (event) => {
      const detail = event.detail || {};
      if (!detail.isAudio) return;
      const to = detail.from;
      const channelName = detail.channelName;
      // The server ignores a decline for a call that was already answered.
      if (to && channelName) {
        socket.emit("audio-call-reject", { to: String(to), channelName, ...FROM_WEBSITE });
      }
      // A Reject pressed on an old notification must not close the call on
      // screen: only the call that is ringing here, and only before answering.
      const isRingingCall =
        !currentChannelRef.current ||
        !channelName ||
        String(channelName) === String(currentChannelRef.current);
      if (!isRingingCall || callAcceptedRef.current || isJoiningOrJoined.current) return;
      stopRingtone();
      cleanupAudioCallRef.current?.();
    };
    window.addEventListener("rejectCallFromPush", onRejectFromPush);

    // Listen for audio calls initiated by this user (outgoing calls)
    const handleOutgoingAudioCall = (event) => {
      const { to, channelName, callerName, callerProfilePic } =
        event.detail || {};
      if (!to || !channelName) return;
      console.log(
        "AudioCall - Starting outgoing audio call to",
        to,
        "channel:",
        channelName,
      );
      console.log("AudioCall - Connect info:", { callerName, callerProfilePic });
      // Only allow outgoing call if not already in a call or receiving a call
      if (
        isJoiningOrJoined.current ||
        callAcceptedRef.current ||
        receivingCallRef.current ||
        currentChannelRef.current ||
        isOtherCallActive("audio")
      ) {
        console.warn("AudioCall: Cannot start outgoing call - already busy");
        return;
      }
      clearEnded();
      markCallActive("audio", channelName);
      markCalling("audio", to);
      // Place the call from here (not from the chat header) so the other
      // side never rings for a call this tab refused to start.
      socket.emit("audio-call", { to: String(to), channelName, isAudio: true });
      startRingback();
      prefetchToken(channelName);
      currentChannelRef.current = channelName;
      callerRef.current = String(to);
      receivingCallRef.current = false;
      // Ask for the microphone as soon as the call is placed (not after the
      // other side answers) and keep it open, so audio flows on connect.
      if (!localTracks.current || localTracks.current.length === 0) {
        micPromiseRef.current = AgoraRTC.createMicrophoneAudioTrack({
          AEC: true,
          ANS: true,
          AGC: true,
        });
        micPromiseRef.current
          .then((track) => {
            const stillCalling =
              currentChannelRef.current === channelName &&
              (!localTracks.current || localTracks.current.length === 0);
            if (stillCalling) {
              localTracks.current = [track];
            } else {
              closeAgoraTrack(track);
            }
          })
          .catch((error) => {
            if (currentChannelRef.current !== channelName) return;
            // Blocked or missing: the call cannot work, cancel it and say
            // why. A busy microphone may free up before the answer, when
            // the call tries again.
            const { reason } = describeMediaError(error);
            if (["blocked", "system-blocked", "not-found", "insecure"].includes(reason)) {
              socket.emit("audio-call-cancel", { to: String(to), channelName });
              reportMediaFailure(error, "microphone");
              cleanupAudioCallRef.current?.();
            }
          });
      }
      callSeenStatusSentRef.current = false;
      callIgnoredStatusSentRef.current = false;
      callAcceptedRef.current = false;
        setIsAudioCall(true);
      setReceivingCall(false);
      setCaller(to);
      setCallerName(callerName || "Connect");
      setCallerProfilePic(callerProfilePic || config?.defaultProfile);
      setCurrentChannel(channelName);
      setIncomingCall({
        from: myId,
        to,
        channelName,
        name: callerName || "Connect",
        profilePic: callerProfilePic,
      });
      console.log(
        "AudioCall - Outgoing call modal should now be visible, setting status to Calling...",
      );
      setOutgoingCallStatus("Calling...");
    };

    window.addEventListener("startAudioCall", handleOutgoingAudioCall);

    const onCallAccepted = ({ channelName, isAudio, callerId }) => {
      // Caller side should join upon acceptance; callee already joined in answerCall
      if (isAudio) {
        // Only the tab that placed THIS call may join. Without this, an idle
        // tab (or a stale event for another channel) auto-joined the channel.
        if (
          !currentChannelRef.current ||
          (channelName && String(channelName) !== String(currentChannelRef.current))
        ) {
          return;
        }
        stopRingtone();
        if (!receivingCallRef.current) {
          console.log(
            "AudioCall: Call accepted (caller side) - joining channel:",
            channelName,
          );
          console.log("Call accepted data:", {
            channelName,
            isAudio,
            callerId,
          });
          setOutgoingCallStatus("");
          stopRingback();
          callAcceptedRef.current = true;
            startCallRef.current?.(channelName);
        } else {
          console.log(
            "AudioCall: Call accepted but we are the receiver (receivingCall=true), already joined",
          );
        }
      }
    };
    socket.on("call-accepted", onCallAccepted);

    // Ignore end/cancel events that belong to a different call than the one
    // on screen (e.g. an old call's late event, or a busy-rejected caller),
    // and all of them while no call is on screen.
    const isForActiveCall = (channelName) =>
      !!currentChannelRef.current &&
      (!channelName || String(channelName) === String(currentChannelRef.current));

    const onAudioCallEnded = async ({ channelName } = {}) => {
      if (!isForActiveCall(channelName)) return;
      console.log("AudioCall: Received audio-call-ended event from server");
      stopRingtone();
      if (callAcceptedRef.current) showEndedRef.current?.("Call ended");
      await cleanupAudioCallRef.current?.();
    };
    socket.on("audio-call-ended", onAudioCallEnded);

    const onAudioCallCancelled = async ({ channelName, reason } = {}) => {
      if (!isForActiveCall(channelName)) {
        // Over before it got here: its push may still be on the way.
        markCallHandled(channelName);
        return;
      }
      console.log("AudioCall: Received audio-call-cancelled event from server");
      stopRingtone();
      // I had already pressed Accept: say why there is no call.
      if (callAcceptedRef.current) showEndedRef.current?.(endedLabelFor(reason));
      await cleanupAudioCallRef.current?.();
    };
    socket.on("audio-call-cancelled", onAudioCallCancelled);

    const onAudioCallRejected = async ({ channelName, reason } = {}) => {
      console.log("AudioCall: Received audio-call-rejected event from server");
      // A reject can arrive from a duplicate socket/push delivery after the
      // callee has already accepted. Never tear down the accepted call.
      if (
        callAcceptedRef.current ||
        isJoiningOrJoined.current ||
        !isForActiveCall(channelName)
      ) {
        console.warn("AudioCall: Ignoring stale rejection for active call", {
          channelName,
          activeChannel: currentChannelRef.current,
        });
        return;
      }
      console.warn("AudioCall: Call was rejected by recipient");
      stopRingtone();
      stopRingback();
      showEndedRef.current?.(endedLabelFor(reason || "declined"));
      cleanupAudioCallRef.current?.();
    };
    socket.on("audio-call-rejected", onAudioCallRejected);

    const onCallNotAccepted = async ({ isAudio, channelName }) => {
      if (!isAudio) return;
      const activeChannel = currentChannelRef.current;
      if (!activeChannel) return;
      if (channelName && channelName !== activeChannel) return;
      console.log("AudioCall: Call not accepted (timeout)", {
        channelName,
        activeChannel,
      });
      stopRingtone();
      stopRingback();
      if (!receivingCallRef.current) showEndedRef.current?.("No answer");
      cleanupAudioCallRef.current?.();
    };
    socket.on("call-not-accepted", onCallNotAccepted);

    const handleUpdatedCallStatus = ({ from, status, channelName }) => {
      // Only for outgoing (caller) side: receivingCall is false
      if (
        !receivingCallRef.current &&
        !callAcceptedRef.current &&
        callerRef.current &&
        String(from) === String(callerRef.current) &&
        (!channelName ||
          !currentChannelRef.current ||
          String(channelName) === String(currentChannelRef.current))
      ) {
        setOutgoingCallStatus(status || "");
      }
    };
    socket.on("updated-call-status", handleUpdatedCallStatus);

    return () => {
      isMountedRef.current = false;
      console.log("AudioCall: Cleaning up socket listeners");
      socket.off("incoming-audio-call", onIncomingAudioCall);
      window.removeEventListener("incomingCallFromPush", onPushIncoming);
      window.removeEventListener("rejectCallFromPush", onRejectFromPush);
      socket.off("call-accepted", onCallAccepted);
      socket.off("audio-call-ended", onAudioCallEnded);
      socket.off("audio-call-cancelled", onAudioCallCancelled);
      socket.off("audio-call-rejected", onAudioCallRejected);
      socket.off("call-not-accepted", onCallNotAccepted);
      window.removeEventListener("startAudioCall", handleOutgoingAudioCall);
      console.log("AudioCall: All listeners removed");
      stopRingtone();
      socket.off("updated-call-status", handleUpdatedCallStatus);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // No dependencies - setup listeners once on mount only

  // Auto-answer when user pressed Accept on the system notification
  useEffect(() => {
    if (
      pendingAutoAcceptRef.current &&
      receivingCall &&
      incomingCall &&
      !callAccepted
    ) {
      pendingAutoAcceptRef.current = false;
      const t = setTimeout(() => {
        answerCallRef.current?.();
      }, 250);
      return () => clearTimeout(t);
    }
  }, [receivingCall, incomingCall, callAccepted]);

  // Resume ringtone playback when tab becomes visible
  useEffect(() => {
    const handleVisibilityChange = async () => {
      if (document.visibilityState === "hidden") {
        markCallIgnoredIfNeeded();
        return;
      }

      // Only resume if tab is visible, we're receiving a call, and we haven't accepted yet
      if (
        document.visibilityState === "visible" &&
        receivingCallRef.current &&
        !callAcceptedRef.current &&
        ringtoneAudio?.current
      ) {
        markCallSeenIfNeeded();
        // Resume playback if it was paused due to tab being hidden
        await resumeRingtoneIfNeeded("visibility change");
      }
    };

    const handleWindowFocus = async () => {
      // Also try to resume ringtone on window focus - only if receiving and not accepted
      if (
        receivingCallRef.current &&
        !callAcceptedRef.current &&
        ringtoneAudio?.current
      ) {
        markCallSeenIfNeeded();
        await resumeRingtoneIfNeeded("window focus");
      }
    };

    const handleWindowBlur = () => {
      markCallIgnoredIfNeeded();
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("focus", handleWindowFocus);
    window.addEventListener("blur", handleWindowBlur);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("focus", handleWindowFocus);
      window.removeEventListener("blur", handleWindowBlur);
    };
  }, [markCallIgnoredIfNeeded, markCallSeenIfNeeded]);

  // Initialize audio unlock on component mount
  useEffect(() => {
    initializeAudioUnlock();
  }, []);

  // Cleanup on component unmount
  useEffect(() => {
    return () => {
      stopRingtone();
      if (ringtoneObjectUrlRef.current) {
        URL.revokeObjectURL(ringtoneObjectUrlRef.current);
        ringtoneObjectUrlRef.current = null;
      }
      ringtoneObjectUrlSourceRef.current = "";
    };
  }, []);

  const answerCall = useCallback(async () => {
    stopRingtone(); // This also closes notification
    if (!incomingCall) return;
    // A second tap (or the notification's Accept on top of the button) must
    // not answer again: the caller would get call-accepted twice.
    if (callAcceptedRef.current || isJoiningOrJoined.current) return;
    callAcceptedRef.current = true;

    console.log("Answering Agora audio call");
    // Tell the caller first so both sides join the channel in parallel; the
    // microphone is opened while joining (see startCall).
    // This device joins once the server confirms its answer: the call may
    // also be ringing on my phone or another tab, and only one may join.
    const answered = answerAndWaitForConfirm(socket, {
      to: incomingCall.from,
      channelName: incomingCall.channelName,
      isAudio: true,
    });
    await startCall(incomingCall.channelName, { answered });
  }, [incomingCall, startCall]);

  useEffect(() => {
    startCallRef.current = startCall;
  }, [startCall]);

  useEffect(() => {
    answerCallRef.current = answerCall;
  }, [answerCall]);

  // End call - called when user clicks end button
  const endCall = useCallback(async () => {
    // Explicitly stop ringtone first
    stopRingtone();
    // Closed already (a second tap, or the other side was faster).
    if (currentChannel && currentChannelRef.current !== currentChannel) return;

    // Determine the connect ID to notify
    // If we have incomingCall, use incomingCall.from (the person who called us)
    // If we don't have incomingCall, we initiated the call, so use caller (the person we called)
    let connectIdToNotify;
    if (incomingCall?.from && incomingCall.from !== myId) {
      // We received this call, so notify the person who called us
      connectIdToNotify = incomingCall.from;
      if (!callAccepted) {
        socket.emit("audio-call-reject", {
          ...FROM_WEBSITE,
          to: String(connectIdToNotify),
          channelName: currentChannel,
        });
        console.log(
          "AudioCall: Emitting audio-call-reject to connect:",
          connectIdToNotify,
        );
        await cleanupAudioCall();
        return;
      }
    } else if (caller && caller !== myId) {
      // We initiated this call, so notify the person we called
      connectIdToNotify = caller;
      if (!callAccepted) {
        socket.emit("audio-call-cancel", {
          to: String(connectIdToNotify),
          channelName: currentChannel,
        });
        console.log(
          "AudioCall: Emitting audio-call-cancel to connect:",
          connectIdToNotify,
        );
        await cleanupAudioCall();
        return;
      }
    }

    if (connectIdToNotify && connectIdToNotify !== myId && currentChannel) {
      socket.emit("audio-call-end", {
        to: String(connectIdToNotify),
        channelName: currentChannel,
      });
      showEndedRef.current?.("Call ended");
      console.log(
        "AudioCall: Successfully emitted audio-call-end to connect:",
        connectIdToNotify,
      );
    } else {
      console.log(
        "AudioCall: No connect ID to notify or trying to notify self, cannot emit audio-call-end",
      );
      console.log(
        "AudioCall: connectIdToNotify:",
        connectIdToNotify,
        "myId:",
        myId,
      );
    }
    // Do local cleanup
    await cleanupAudioCall();
    return;
  }, [
    caller,
    incomingCall,
    myId,
    cleanupAudioCall,
    callAccepted,
    currentChannel,
  ]);

  const handleMicrophoneClick = useCallback(async () => {
    const track = localTracks.current[0];
    if (track) {
      // setMuted keeps the track published, so unmuting is instant.
      if (typeof track.setMuted === "function") {
        await track.setMuted(isMicrophone);
      } else {
        await track.setEnabled(!isMicrophone);
      }
    }
    setIsMicrophone((prev) => !prev);
  }, [isMicrophone]);

  const minimizeAudioCall = useCallback(() => {
    if (!callAccepted || !currentChannel) return;

    const callId = `audio-${currentChannel}`;
    const callData = {
      id: callId,
      type: "audio",
      callerName: callerName || "Unknown Caller",
      callerProfilePic: callerProfilePic,
      callerId: caller,
      status: "connected",
      duration: callDuration,
      isMuted: !isMicrophone,
      isCameraOn: false, // Audio calls don't have camera
      onRestore: () => {
        setIsMinimized(false);
        setIsAudioCall(true);
      },
      onEnd: () => {
        endCall();
      },
      onToggleMute: () => {
        handleMicrophoneClick();
      },
    };

    minimizeCall(callData);
    setIsMinimized(true);
    setIsAudioCall(false);
  }, [
    callAccepted,
    currentChannel,
    callerName,
    callerProfilePic,
    caller,
    callDuration,
    isMicrophone,
    minimizeCall,
    handleMicrophoneClick,
    endCall,
  ]);

  let phase = "outgoing";
  if (callAccepted) phase = mediaConnected ? "connected" : "connecting";
  else if (receivingCall) phase = "incoming";

  let statusText = outgoingCallStatus || "Calling…";
  if (phase === "incoming") statusText = "Incoming voice call";
  else if (phase === "connecting") statusText = "Connecting…";
  else if (phase === "connected") {
    statusText = formatCallDuration(callDuration);
    if (deviceNote) statusText += ` · ${deviceNote}`;
  }

  // Closes this call if the message that should close it never arrives.
  askWhenShownRef.current = useCallGuard({
    channelName: currentChannel,
    peerId: caller,
    phase: currentChannel ? phase : null,
    onAnswered: () => startCallRef.current?.(currentChannelRef.current),
    onOver: (reason) => {
      const peer = callerRef.current;
      const channelName = currentChannelRef.current;
      if (reason === "not_connected") {
        socket.emit("audio-call-end", { to: String(peer), channelName });
      } else if (reason === "no_answer" && !receivingCallRef.current) {
        socket.emit("audio-call-cancel", { to: String(peer), channelName });
      }
      if (reason === "not_connected" || !receivingCallRef.current) {
        showEndedRef.current?.(endedLabelFor(reason));
      }
      cleanupAudioCallRef.current?.();
    },
  });

  const showEnded = !!endedInfo && !isAudioCall;
  const screenOpen = (isAudioCall && !isMinimized) || showEnded;

  return (
    <div>
      <CallScreen
        open={screenOpen}
        type="audio"
        phase={showEnded ? "ended" : phase}
        name={showEnded ? endedInfo.name : callerName}
        avatar={showEnded ? endedInfo.pic : callerProfilePic}
        statusText={showEnded ? endedInfo.label : statusText}
        reconnecting={!showEnded && (isReconnecting || peerReconnecting)}
        muted={!isMicrophone}
        onAccept={answerCall}
        onDecline={endCall}
        onEnd={endCall}
        onToggleMute={callAccepted ? handleMicrophoneClick : undefined}
        onMinimize={minimizeAudioCall}
        remoteScreenRef={screen.remoteScreenRef}
        remoteScreenOn={screen.remoteScreenOn}
        screenShareSupported={screen.supported}
        screenSharing={screen.sharing}
        screenShareStarting={screen.starting}
        onToggleScreenShare={screen.toggleSharing}
        onRequestScreenShare={
          caller
            ? () =>
                requestScreenShare({
                  peerId: caller,
                  peerName: callerName,
                  peerPic: callerProfilePic,
                  channelName: currentChannel,
                })
            : undefined
        }
      >
        {callAccepted && !showEnded && (
          <CallTranscript
            enabled={!isMinimized}
            channelName={currentChannel}
            myId={myId}
            peerName={callerName}
            getClient={() => clientRef.current}
            isScreenUser={(user) => screenRef.current.isScreenUser(user)}
          />
        )}
        <CallRecording
          active={callAccepted && !showEnded && !!currentChannel}
          connected={mediaConnected}
          minimized={isMinimized}
          channelName={currentChannel}
          peerId={caller}
          peerName={callerName}
          peerPic={callerProfilePic}
          myId={myId}
          myName={myName}
          kind="audio"
          getClient={() => clientRef.current}
          getLocalTracks={() => localTracks.current}
          isScreenUser={(user) => screenRef.current.isScreenUser(user)}
          getScreen={() => screenRef.current}
        />
      </CallScreen>
      {/* Always render audio element to avoid autoplay issues when tab is not focused */}
      <audio
        ref={ringtoneAudio}
        loop
        preload="auto"
        playsInline
        crossOrigin="anonymous"
        style={{ display: "none" }}
      >
        <track kind="captions" />
      </audio>
    </div>
  );
};

export default React.memo(AudioCall);
