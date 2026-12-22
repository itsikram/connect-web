import store from "../../store";
import {
  downsampleTo16k,
  floatTo16BitPcm,
  openSpeechSocket,
  speechSocketUrls,
} from "../../hooks/useComposerLiveTranscribe";

/*
 * Live captions of the other person in a call.
 *
 * The words come from the call audio this browser already receives (Agora's
 * audio-frame callback on their remote track), sent to the speech server
 * (/ws/speech, Bangla and English). No second microphone is opened, so the
 * call, voice typing and walkie-talkie keep the microphone to themselves, and
 * the other person needs nothing new on their side.
 */

const SAMPLE_RATE = 16000;
// 2048 samples at 48 kHz: a frame about every 43 ms.
const FRAME_SIZE = 2048;
// Their audio stopped (muted, reconnecting): keep the speech service fed with
// silence, or Deepgram closes an idle stream after about 10 s.
const SILENCE_AFTER_MS = 600;
const SILENCE_CHUNK_MS = 250;
const SILENCE_CHUNK = new ArrayBuffer((SAMPLE_RATE * 2 * SILENCE_CHUNK_MS) / 1000);
// Audio kept while the socket connects (5 s).
const MAX_QUEUED_BYTES = SAMPLE_RATE * 2 * 5;
const RETRY_DELAYS_MS = [1000, 2000, 4000, 8000, 15000];
// A connection that lasted this long was working: start counting retries anew.
const HEALTHY_CONNECTION_MS = 60000;
const WATCH_TRACK_MS = 1000;

/** The other person's audio track (never the audio of a shared screen). */
export const findPeerAudioTrack = (client, isScreenUser) => {
  const users = client?.remoteUsers || [];
  for (const user of users) {
    if (!user || (isScreenUser && isScreenUser(user))) continue;
    if (user.audioTrack) return user.audioTrack;
  }
  return null;
};

/** One Agora AudioBuffer as 16 kHz mono 16-bit PCM. */
export const audioBufferToPcm16k = (buffer) => {
  const channels = Math.max(1, buffer?.numberOfChannels || 1);
  let mono = buffer.getChannelData(0);
  if (channels > 1) {
    const mixed = new Float32Array(mono.length);
    for (let channel = 0; channel < channels; channel += 1) {
      const data = buffer.getChannelData(channel);
      for (let i = 0; i < mixed.length; i += 1) mixed[i] += (data[i] || 0) / channels;
    }
    mono = mixed;
  }
  return floatTo16BitPcm(downsampleTo16k(mono, buffer.sampleRate || SAMPLE_RATE));
};

/**
 * status: "connecting" | "on" | "reconnecting" | "failed" | "off"
 */
export function createCallCaptions({
  getClient,
  isScreenUser,
  onPartial,
  onFinal,
  onStatus,
} = {}) {
  let running = false;
  let ws = null;
  let openedAt = 0;
  let track = null;
  let watchTimer = null;
  let silenceTimer = null;
  let retryTimer = null;
  let retries = 0;
  let lastAudioAt = 0;
  let queue = [];
  let queuedBytes = 0;

  const setStatus = (status) => {
    try {
      onStatus?.(status);
    } catch {
      /* ignore */
    }
  };

  const sendPcm = (pcm) => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(pcm);
      } catch {
        /* the close handler reconnects */
      }
      return;
    }
    if (queuedBytes + pcm.byteLength > MAX_QUEUED_BYTES) {
      queuedBytes -= queue.shift()?.byteLength || 0;
    }
    queue.push(pcm);
    queuedBytes += pcm.byteLength;
  };

  const onFrame = (buffer) => {
    if (!running || !buffer) return;
    lastAudioAt = Date.now();
    try {
      sendPcm(audioBufferToPcm16k(buffer));
    } catch {
      /* one bad frame */
    }
  };

  const detach = () => {
    const current = track;
    track = null;
    if (!current) return;
    try {
      current.setAudioFrameCallback(null);
    } catch {
      /* track already closed */
    }
  };

  // Their track changes when they rejoin or turn the microphone back on.
  const attach = () => {
    if (!running) return;
    let next = null;
    try {
      next = findPeerAudioTrack(getClient?.(), isScreenUser);
    } catch {
      next = null;
    }
    if (next === track) return;
    detach();
    if (!next || typeof next.setAudioFrameCallback !== "function") return;
    try {
      next.setAudioFrameCallback(onFrame, FRAME_SIZE);
      track = next;
    } catch {
      track = null;
    }
  };

  const fillSilence = () => {
    if (!running || !ws || ws.readyState !== WebSocket.OPEN) return;
    if (Date.now() - lastAudioAt < SILENCE_AFTER_MS) return;
    sendPcm(SILENCE_CHUNK);
  };

  const closeSocket = () => {
    const socket = ws;
    ws = null;
    if (!socket) return;
    socket.onclose = null;
    socket.onerror = null;
    socket.onmessage = null;
    try {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "stop" }));
    } catch {
      /* ignore */
    }
    try {
      socket.close();
    } catch {
      /* ignore */
    }
  };

  let connect = () => {};

  const scheduleRetry = () => {
    if (!running || retryTimer) return;
    if (openedAt && Date.now() - openedAt >= HEALTHY_CONNECTION_MS) retries = 0;
    openedAt = 0;
    if (retries >= RETRY_DELAYS_MS.length) {
      running = false;
      stopTimers();
      detach();
      setStatus("failed");
      return;
    }
    setStatus("reconnecting");
    retryTimer = setTimeout(() => {
      retryTimer = null;
      connect();
    }, RETRY_DELAYS_MS[retries]);
    retries += 1;
  };

  const handleMessage = (socket) => (event) => {
    if (!running || socket !== ws) return;
    let payload;
    try {
      payload = JSON.parse(event.data);
    } catch {
      return;
    }
    if (payload.type === "partial") {
      const text = String(payload.text || "").trim();
      if (text) {
        retries = 0;
        onPartial?.(text);
      }
      return;
    }
    if (payload.type === "final") {
      const text = String(payload.text || "").trim();
      if (text) {
        retries = 0;
        onFinal?.(text);
      } else {
        onPartial?.("");
      }
      return;
    }
    if (payload.type === "error") {
      // The server gave this recording up; start a new one.
      closeSocket();
      scheduleRetry();
    }
  };

  connect = async () => {
    if (!running) return;
    setStatus(retries ? "reconnecting" : "connecting");
    let socket = null;
    let urls = [];
    try {
      urls = speechSocketUrls();
    } catch {
      urls = [];
    }
    for (const url of urls) {
      try {
        // Nothing arrives before "start"; the real handler is set below.
        socket = await openSpeechSocket(url, () => {});
        break;
      } catch {
        socket = null;
      }
    }
    if (!running) {
      try {
        socket?.close();
      } catch {
        /* ignore */
      }
      return;
    }
    if (!socket) {
      scheduleRetry();
      return;
    }
    ws = socket;
    openedAt = Date.now();
    socket.onmessage = handleMessage(socket);
    socket.onclose = () => {
      if (ws !== socket) return;
      ws = null;
      scheduleRetry();
    };
    socket.onerror = () => {};
    socket.send(
      JSON.stringify({
        type: "start",
        language: "auto",
        hint: store.getState()?.setting?.language === "bn" ? "bn" : "en",
        mimeType: "audio/l16",
        encoding: "linear16",
        sampleRate: SAMPLE_RATE,
      }),
    );
    const early = queue;
    queue = [];
    queuedBytes = 0;
    early.forEach((chunk) => socket.send(chunk));
    setStatus("on");
  };

  const stopTimers = () => {
    clearInterval(watchTimer);
    clearInterval(silenceTimer);
    clearTimeout(retryTimer);
    watchTimer = null;
    silenceTimer = null;
    retryTimer = null;
  };

  return {
    start() {
      if (running) return;
      running = true;
      retries = 0;
      lastAudioAt = 0;
      attach();
      watchTimer = setInterval(attach, WATCH_TRACK_MS);
      silenceTimer = setInterval(fillSilence, SILENCE_CHUNK_MS);
      connect();
    },
    stop() {
      const wasRunning = running;
      running = false;
      stopTimers();
      detach();
      closeSocket();
      queue = [];
      queuedBytes = 0;
      if (wasRunning) setStatus("off");
    },
    isRunning: () => running,
  };
}
