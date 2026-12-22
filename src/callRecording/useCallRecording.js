import { useCallback, useEffect, useRef, useState } from "react";
import socket from "../common/socket";
import {
  createCallRecorder,
  pickRecordingFormat,
  playRecordingTone,
  recordingSize,
} from "./callRecorderEngine";
import { freeRecordingSpace, newRecordingId, recordingStore } from "./recordingStore";
import { showSuccessToast } from "../utils/toastUtils";

/*
 * Recording one call on this device, with the other person's consent.
 *
 *   Record -> call-record-request -> they see "<name> wants to record this call"
 *   Allow  -> call-record-response allowed -> the recorder starts
 *          -> call-record-state started -> their badge and tone
 *   Stop / hang up -> call-record-state stopped -> the file is saved here
 *
 * Without the server (socket gone for 10 s) a recording stops by itself: the
 * other side could no longer be shown the badge.
 */

const OFFLINE_STOP_MS = 10000;
const NOTICE_MS = 4500;
// Space a recording needs before it may start.
const MIN_FREE_BYTES = 40 * 1024 * 1024;

const firstName = (name) => String(name || "").trim().split(/\s+/)[0] || "";

const DENIED = {
  declined: (n) => `${n} declined the recording`,
  "auto-declined": (n) => `${n} doesn't allow call recording`,
  timeout: (n) => `${n} didn't answer`,
  "other-recording": (n) => `${n} is already recording this call`,
  "other-asking": (n) => `${n} is asking to record. Answer them first`,
  "already-recording": () => "This call is already being recorded",
  "too-soon": () => "Wait a moment before asking again",
  "too-many": () => "You've asked too many times in this call",
  "no-call": () => "Recording can start once the call is connected",
};

const mediaTrackOf = (agoraTrack) => {
  try {
    return agoraTrack?.getMediaStreamTrack?.() || null;
  } catch {
    return null;
  }
};

const isOff = (agoraTrack) => !agoraTrack || agoraTrack.enabled === false || agoraTrack.muted === true;

/**
 * The tracks of the moment, for the recorder. Remote users that are a shared
 * screen (isScreenUser) give the screen picture, everyone else the camera.
 */
export function callRecordingSources({ client, localTracks, isScreenUser, screen, kind, peerName, myName }) {
  const audio = [];
  const video = { remoteScreen: null, remoteCamera: null, localScreen: null, localCamera: null };
  const local = Array.isArray(localTracks) ? localTracks : [];
  const mic = local.find((t) => t?.trackMediaType === "audio");
  if (mic && mic.enabled !== false) {
    const track = mediaTrackOf(mic);
    if (track) audio.push({ id: track.id, track, remote: false });
  }
  for (const user of client?.remoteUsers || []) {
    const screenUser = Boolean(isScreenUser?.(user));
    const sound = mediaTrackOf(user.audioTrack);
    if (sound) audio.push({ id: sound.id, track: sound, remote: true });
    if (kind !== "video" && !screenUser) continue;
    const picture = mediaTrackOf(user.videoTrack);
    if (!picture) continue;
    if (screenUser) video.remoteScreen = video.remoteScreen || { id: picture.id, track: picture };
    else video.remoteCamera = video.remoteCamera || { id: picture.id, track: picture };
  }
  const remoteScreen = mediaTrackOf(screen?.getRemoteScreenTrack?.());
  if (remoteScreen && !video.remoteScreen) video.remoteScreen = { id: remoteScreen.id, track: remoteScreen };
  const localScreen = mediaTrackOf(screen?.getLocalScreenTrack?.());
  if (localScreen) video.localScreen = { id: localScreen.id, track: localScreen };
  const cam = local.find((t) => t?.trackMediaType === "video");
  if (kind === "video" && !isOff(cam)) {
    const track = mediaTrackOf(cam);
    if (track) video.localCamera = { id: track.id, track };
  }
  return { audio, video, peerName, myName };
}

export default function useCallRecording({
  active,
  channelName,
  peerId,
  peerName,
  peerPic,
  myId,
  myName,
  kind,
  getClient,
  getLocalTracks,
  isScreenUser,
  getScreen,
  store: storeOverride,
  socketImpl,
}) {
  const sock = socketImpl || socket;
  const store = storeOverride || recordingStore();
  // idle | asking | starting | recording | saving
  const [mine, setMine] = useState("idle");
  const [theirs, setTheirs] = useState(false);
  const [prompt, setPrompt] = useState(null);
  const [notice, setNotice] = useState(null);
  const [startedAt, setStartedAt] = useState(0);
  const [theirStartedAt, setTheirStartedAt] = useState(0);
  const [, setTick] = useState(0);

  const live = useRef({});
  live.current = {
    channelName, peerId, peerName, peerPic, myId, myName, kind, getClient, getLocalTracks, isScreenUser, getScreen,
  };
  const requestIdRef = useRef(null);
  const recorderRef = useRef(null);
  const recordingIdRef = useRef(null);
  const mineRef = useRef("idle");
  const offlineTimerRef = useRef(null);
  // A recorder made by the Record tap, waiting for the other person's answer.
  const pendingRef = useRef(null);
  const setMineState = (next) => {
    mineRef.current = next;
    setMine(next);
  };

  const peer = firstName(peerName) || "They";
  const showNotice = useCallback((text, extra) => setNotice({ text, at: Date.now(), ...extra }), []);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(null), notice.link ? NOTICE_MS + 2500 : NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  // A ticking clock for the badges.
  useEffect(() => {
    if (mine !== "recording" && !theirs) return undefined;
    const id = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [mine, theirs]);

  const emit = (event, payload) => {
    try {
      sock.emit(event, { to: String(live.current.peerId || ""), channelName: live.current.channelName, ...payload });
    } catch {
      /* the socket reconnects */
    }
  };

  /** Ends my recording and saves it. */
  const stopRecording = useCallback(async (reason = "stopped") => {
    const recorder = recorderRef.current;
    const id = recordingIdRef.current;
    if (!recorder) {
      if (mineRef.current === "asking" && requestIdRef.current) {
        emit("call-record-cancel", { requestId: requestIdRef.current });
      }
      if (pendingRef.current && mineRef.current !== "starting") {
        pendingRef.current.recorder.stop("cancelled");
        pendingRef.current = null;
      }
      requestIdRef.current = null;
      if (mineRef.current !== "saving") setMineState("idle");
      return;
    }
    recorderRef.current = null;
    if (offlineTimerRef.current) clearTimeout(offlineTimerRef.current);
    offlineTimerRef.current = null;
    setMineState("saving");
    // The badge goes at once on both sides; saving finishes after.
    emit("call-record-state", { requestId: requestIdRef.current, state: "stopped" });
    requestIdRef.current = null;
    playRecordingTone("stop");
    let saved = null;
    try {
      const result = await recorder.stop(reason);
      saved = await store.finish(id, { durationMs: result?.durationMs });
    } catch (error) {
      console.warn("Call recording: saving failed", error);
    }
    recordingIdRef.current = null;
    setStartedAt(0);
    setMineState("idle");
    if (saved) {
      // A toast: it stays when the call screen closes.
      showSuccessToast(
        reason === "offline" ? "Connection lost, so the recording stopped. It's saved." : "Saved on this device.",
        { title: "Call recording saved", link: "/call-recordings" },
      );
    } else if (reason !== "unmount") {
      showNotice("The recording could not be saved");
    }
  }, [store, showNotice]); // eslint-disable-line react-hooks/exhaustive-deps

  // Made inside the Record tap, so its sound mixer may start (browsers want a
  // gesture for that); started once the other person allows.
  const makeRecorder = () => {
    const ctx = live.current;
    const recorderKind = ctx.kind === "video" ? "video" : "audio";
    const id = newRecordingId();
    const format = pickRecordingFormat(recorderKind, (type) => window.MediaRecorder?.isTypeSupported?.(type));
    if (!format) throw new Error(recorderKind === "video" ? "this browser can't record video" : "this browser can't record sound");
    let begun = null;
    const recorder = createCallRecorder({
      kind: recorderKind,
      size: recordingSize(window.innerWidth, window.innerHeight),
      getSources: () =>
        callRecordingSources({
          client: live.current.getClient?.(),
          localTracks: live.current.getLocalTracks?.(),
          isScreenUser: live.current.isScreenUser,
          screen: live.current.getScreen?.(),
          kind: recorderKind,
          peerName: live.current.peerName,
          myName: live.current.myName,
        }),
      // The entry exists before the first chunk is stored.
      onChunk: (blob, { seq }) => begun.then(() => store.addChunk(id, seq, blob)),
      onState: (state, detail) => {
        if (state === "stopping" && detail?.reason === "store-failed" && recorderRef.current === recorder) {
          stopRecording("store-failed");
        }
      },
      log: (text) => console.warn(text),
    });
    recorder.prepare();
    return {
      recorder,
      id,
      begin: () => {
        const c = live.current;
        begun = store.begin({
          id,
          ownerId: String(c.myId),
          peerId: String(c.peerId || ""),
          peerName: c.peerName || "",
          peerPic: c.peerPic || "",
          kind: recorderKind,
          mimeType: format.mimeType,
          ext: format.ext,
          channelName: c.channelName,
          startedAt: Date.now(),
        });
        return begun;
      },
    };
  };
  const startRecording = useCallback(async (requestId) => {
    const pending = pendingRef.current;
    pendingRef.current = null;
    const recorder = pending?.recorder;
    try {
      if (!pending) throw new Error("try again");
      await pending.begin();
      await recorder.start();
    } catch (error) {
      console.warn("Call recording: could not start", error);
      try {
        await recorder?.stop("failed");
        if (pending) await store.remove(pending.id);
      } catch {
        /* ignore */
      }
      emit("call-record-state", { requestId, state: "stopped" });
      requestIdRef.current = null;
      setMineState("idle");
      showNotice(error?.message ? `Recording didn't start: ${error.message}` : "Recording didn't start");
      return;
    }
    recorderRef.current = recorder;
    recordingIdRef.current = pending.id;
    setStartedAt(Date.now());
    setMineState("recording");
    emit("call-record-state", { requestId, state: "started" });
    playRecordingTone("start");
  }, [store, showNotice]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Record tapped: ask the other person. */
  const request = useCallback(async () => {
    if (mineRef.current !== "idle" || !active) return;
    if (theirs) {
      showNotice(`${peer} is already recording this call`);
      return;
    }
    if (typeof window.MediaRecorder === "undefined") {
      showNotice("This browser can't record calls");
      return;
    }
    const free = await freeRecordingSpace();
    if (free !== null && free < MIN_FREE_BYTES) {
      showNotice("Not enough free space to record");
      return;
    }
    try {
      pendingRef.current?.recorder.stop("replaced");
      pendingRef.current = makeRecorder();
    } catch (error) {
      pendingRef.current = null;
      showNotice(`Can't record here: ${error?.message || "not supported"}`);
      return;
    }
    playRecordingTone("unlock");
    setMineState("asking");
    emit("call-record-request", { kind: live.current.kind === "video" ? "video" : "audio" });
  }, [active, theirs, peer, showNotice]); // eslint-disable-line react-hooks/exhaustive-deps

  const cancel = useCallback(() => {
    if (mineRef.current === "asking") stopRecording("cancelled");
  }, [stopRecording]);

  const answer = useCallback((allow) => {
    const current = prompt;
    if (!current) return;
    setPrompt(null);
    try {
      sock.emit("call-record-answer", {
        to: String(current.from), channelName: current.channelName, requestId: current.requestId, allow: !!allow,
      });
    } catch {
      /* ignore */
    }
  }, [prompt, sock]);

  // Socket events for this call.
  useEffect(() => {
    if (!active || !channelName) return undefined;
    const mineChannel = (payload) => String(payload?.channelName || "") === String(channelName);

    const onRequest = (payload) => {
      if (!mineChannel(payload) || String(payload.from) !== String(peerId)) return;
      setPrompt({
        from: String(payload.from),
        channelName: payload.channelName,
        requestId: payload.requestId,
        kind: payload.kind,
        name: payload.name || peerName || "",
      });
    };
    const onCancelled = (payload) => {
      if (!mineChannel(payload)) return;
      setPrompt((current) => (current && current.requestId === payload.requestId ? null : current));
      if (payload.reason === "timeout") showNotice("The recording request ran out of time");
    };
    const onAsked = (payload) => {
      if (!mineChannel(payload) || mineRef.current !== "asking") return;
      requestIdRef.current = payload.requestId;
    };
    const onResponse = (payload) => {
      if (!mineChannel(payload) || mineRef.current !== "asking") return;
      if (payload.requestId && requestIdRef.current && payload.requestId !== requestIdRef.current) return;
      if (payload.allowed) {
        requestIdRef.current = payload.requestId;
        setMineState("starting");
        startRecording(payload.requestId);
        return;
      }
      requestIdRef.current = null;
      pendingRef.current?.recorder.stop("declined");
      pendingRef.current = null;
      setMineState("idle");
      const text = DENIED[payload.reason] || DENIED.declined;
      showNotice(text(firstName(peerName) || "They"));
    };
    const onState = (payload) => {
      if (!mineChannel(payload)) return;
      const by = String(payload.by || payload.from || "");
      if (by && by === String(myId)) {
        // The server ended my recording (it lost me for too long).
        if (payload.state === "stopped" && recorderRef.current) stopRecording("offline");
        return;
      }
      const on = payload.state === "started";
      setTheirs((was) => {
        if (was !== on && !payload.sync) playRecordingTone(on ? "start" : "stop");
        else if (was !== on && payload.sync && on) playRecordingTone("start");
        return on;
      });
      setTheirStartedAt((at) => (on ? at || Date.now() : 0));
    };
    const onConnect = () => {
      if (offlineTimerRef.current) clearTimeout(offlineTimerRef.current);
      offlineTimerRef.current = null;
      if (recorderRef.current && requestIdRef.current) {
        emit("call-record-state", { requestId: requestIdRef.current, state: "started" });
      }
      emit("call-record-sync", {});
    };
    const onDisconnect = () => {
      if (!recorderRef.current || offlineTimerRef.current) return;
      offlineTimerRef.current = setTimeout(() => {
        offlineTimerRef.current = null;
        if (recorderRef.current) stopRecording("offline");
      }, OFFLINE_STOP_MS);
    };

    sock.on("call-record-request", onRequest);
    sock.on("call-record-cancelled", onCancelled);
    sock.on("call-record-asked", onAsked);
    sock.on("call-record-response", onResponse);
    sock.on("call-record-state", onState);
    sock.on("connect", onConnect);
    sock.on("disconnect", onDisconnect);
    // Joined (or came back to) a call that may already be recorded.
    emit("call-record-sync", {});
    return () => {
      sock.off("call-record-request", onRequest);
      sock.off("call-record-cancelled", onCancelled);
      sock.off("call-record-asked", onAsked);
      sock.off("call-record-response", onResponse);
      sock.off("call-record-state", onState);
      sock.off("connect", onConnect);
      sock.off("disconnect", onDisconnect);
    };
  }, [active, channelName, peerId, peerName, myId, sock, showNotice, startRecording, stopRecording]); // eslint-disable-line react-hooks/exhaustive-deps

  // The call ended (or another one began): save what was recorded.
  useEffect(() => {
    if (active) return undefined;
    setPrompt(null);
    setTheirs(false);
    setTheirStartedAt(0);
    if (recorderRef.current || mineRef.current === "asking") stopRecording("call-ended");
    return undefined;
  }, [active, channelName, stopRecording]);

  useEffect(() => () => {
    if (recorderRef.current || mineRef.current === "asking") stopRecording("unmount");
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Recordings a crash or a closed tab left unfinished are closed.
  useEffect(() => {
    if (!myId) return;
    store.recoverInterrupted(String(myId), recordingIdRef.current ? [recordingIdRef.current] : []).catch(() => {});
  }, [myId, store]);

  const now = Date.now();
  return {
    mine,
    theirs,
    prompt,
    notice,
    peer,
    elapsedMs: mine === "recording" && startedAt ? now - startedAt : 0,
    theirElapsedMs: theirs && theirStartedAt ? now - theirStartedAt : 0,
    request,
    cancel,
    stop: () => stopRecording("stopped"),
    allow: () => answer(true),
    decline: () => answer(false),
    dismissNotice: () => setNotice(null),
  };
}
