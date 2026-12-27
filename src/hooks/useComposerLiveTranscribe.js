import { useCallback, useEffect, useRef, useState } from "react";
import { mergeTranscriptChunk } from "./transcriptText";
import { getUserFromStorage } from "../utils/storageUtils";
import store from "../store";
import { getServerAddress } from "../utils/offlineUtils";
import { isCallBusy, onCallBusyChange } from "../utils/callSession";
import { isWalkieActive } from "../walkie/walkieSession";
import { isMediaAccessProblem } from "../utils/mediaPermissions";

const TARGET_SAMPLE_RATE = 16000;
// Smaller buffers reduce the delay before Deepgram receives each audio frame.
const PCM_PROCESSOR_BUFFER_SIZE = 1024;
const AUDIO_TIMESLICE_MS = 80;

const SpeechRecognitionCtor = () =>
  typeof window !== "undefined"
    ? window.SpeechRecognition || window.webkitSpeechRecognition
    : null;

const canUseDeepgram = () =>
  typeof window !== "undefined" &&
  !!window.WebSocket &&
  !!navigator?.mediaDevices?.getUserMedia &&
  !!(window.AudioContext || window.webkitAudioContext);

// One live transcription at a time (the AI agent, voice typing in a chat, a
// name field). On iPhone Safari a second microphone capture mutes the first
// one, which went on showing "Listening…" without hearing anything.
let activeListener = null; // { token, stop }

// The microphone is checked while it listens: a track the browser muted or
// ended, or audio that stopped arriving, is taken back; if that keeps
// failing, listening stops instead of pretending.
const MIC_HEALTH_TICK_MS = 1000;
const MIC_STALL_MS = 3000;
const MIC_TROUBLE_MS = 2500;
const MAX_MIC_REVIVALS = 2;
const MIC_REVIVE_WINDOW_MS = 20000;

const START_ERRORS = new Set([
  "not-allowed",
  "audio-capture",
  "language-not-supported",
  "service-not-allowed",
  "network",
]);

const stopTracks = (stream) => {
  stream?.getTracks?.().forEach((track) => {
    try {
      track.stop();
    } catch {
      /* ignore */
    }
  });
};

const requestMicStream = async () => {
  if (!navigator?.mediaDevices?.getUserMedia) {
    throw new Error("microphone-unavailable");
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
  } catch {
    return navigator.mediaDevices.getUserMedia({ audio: true });
  }
};

const downsampleTo16k = (float32, inputSampleRate) => {
  if (!float32?.length) return float32;
  if (Math.abs(Number(inputSampleRate) - TARGET_SAMPLE_RATE) < 1) {
    return float32;
  }
  const ratio = Number(inputSampleRate) / TARGET_SAMPLE_RATE;
  if (!Number.isFinite(ratio) || ratio <= 0) return float32;
  const newLength = Math.max(1, Math.floor(float32.length / ratio));
  const result = new Float32Array(newLength);
  for (let i = 0; i < newLength; i += 1) {
    const start = Math.floor(i * ratio);
    const end = Math.min(float32.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    const count = Math.max(1, end - start);
    for (let j = start; j < end; j += 1) sum += float32[j];
    result[i] = sum / count;
  }
  return result;
};

const floatTo16BitPcm = (float32) => {
  const pcm = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i += 1) {
    const sample = Math.max(-1, Math.min(1, float32[i] || 0));
    pcm[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }
  return pcm.buffer;
};

const pickRecorderMime = () => {
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
  ];
  for (const mimeType of candidates) {
    if (window.MediaRecorder?.isTypeSupported?.(mimeType)) return mimeType;
  }
  return "";
};

const resolveSpeechServerBase = () => {
  const fromEnv = String(
    process.env.REACT_APP_SOCKET_URL || getServerAddress() || "",
  )
    .trim()
    .replace(/\/+$/, "");
  if (fromEnv) return fromEnv;
  if (typeof window === "undefined") return "http://localhost:4000";
  const { hostname, protocol } = window.location;
  if (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "[::1]"
  ) {
    return `${protocol}//${hostname}:4000`;
  }
  return window.location.origin;
};

const speechSocketUrls = () => {
  const url = new URL(resolveSpeechServerBase());
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.pathname = "/ws/speech";
  if (typeof window !== "undefined") {
    const pageHost = window.location.hostname;
    const socketIsLoopback =
      url.hostname === "localhost" || url.hostname === "127.0.0.1";
    const pageIsLoopback =
      pageHost === "localhost" ||
      pageHost === "127.0.0.1" ||
      pageHost === "[::1]";
    if (socketIsLoopback && !pageIsLoopback) {
      url.hostname = pageHost;
    }
  }
  const urls = [url.toString()];
  if (url.hostname === "localhost") {
    const ipv4Url = new URL(url.toString());
    ipv4Url.hostname = "127.0.0.1";
    urls.push(ipv4Url.toString());
  }
  return urls;
};

// The login token goes along as a "protocol", the only header a browser lets a
// page set here. In the address it would end up in the logs along the way.
const speechProtocols = () => {
  const token = getUserFromStorage()?.accessToken;
  return token ? ["connect-speech", `token.${token}`] : ["connect-speech"];
};

const openSpeechSocket = (socketUrl, onMessage) =>
  new Promise((resolve, reject) => {
    const ws = new WebSocket(socketUrl, speechProtocols());
    ws.onmessage = onMessage;
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      try {
        ws.close();
      } catch {
        /* ignore */
      }
      reject(new Error("Speech socket connection timed out"));
    }, 5000);
    const cleanup = () => {
      clearTimeout(timer);
      ws.removeEventListener("open", handleOpen);
      ws.removeEventListener("error", handleError);
      ws.removeEventListener("close", handleClose);
    };
    const handleOpen = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(ws);
    };
    const handleError = () => {
      if (settled) return;
      settled = true;
      cleanup();
      try {
        ws.close();
      } catch {
        /* ignore */
      }
      reject(new Error("Unable to connect to speech server"));
    };
    const handleClose = (event) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(
        new Error(
          `Speech socket closed during connection (${event.code || "unknown"})`,
        ),
      );
    };
    ws.addEventListener("open", handleOpen);
    ws.addEventListener("error", handleError);
    ws.addEventListener("close", handleClose);
  });

/**
 * Browser recognizer language used when the speech server fails. Auto falls
 * back to the app language, since the browser cannot detect it itself.
 */
const browserFallbackLang = (langCode) => {
  const value = String(langCode || "").toLowerCase();
  if (value.startsWith("bn")) return langCode;
  if (value === "auto") {
    return store.getState()?.setting?.language === "bn" ? "bn-BD" : "en-US";
  }
  return null;
};

const toDeepgramLang = (langCode) =>
  String(langCode || "").toLowerCase() === "auto"
    ? "multi"
    : String(langCode || "").toLowerCase().startsWith("bn")
      ? "bn"
      : "en";

// Call captions (components/CallTranscript) talk to the same speech server.
export { downsampleTo16k, floatTo16BitPcm, openSpeechSocket, speechSocketUrls };

// After "stop", the server sends the checked text of the last sentence,
// normally within a second. Keep the socket open this long for it.
const REFINED_FINAL_WAIT_MS = 4500;

export default function useComposerLiveTranscribe({
  onFinal,
  onInterim,
  onRefining,
  // Only the in-call transcript may listen while a call holds the mic.
  allowDuringCall = false,
} = {}) {
  const [listening, setListening] = useState(false);
  const [browserEnglishSupported, setBrowserEnglishSupported] = useState(false);
  const [deepgramSupported, setDeepgramSupported] = useState(false);
  const onFinalRef = useRef(onFinal);
  const onInterimRef = useRef(onInterim);
  const recRef = useRef(null);
  const wantListenRef = useRef(false);
  // Bumped by every stop(): a start still waiting for the microphone checks
  // it afterwards, so a stop during getUserMedia can't leave the mic open.
  const sessionRef = useRef(0);
  const wsRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const audioContextRef = useRef(null);
  const audioSourceRef = useRef(null);
  const audioProcessorRef = useRef(null);
  const audioGainRef = useRef(null);
  const langRef = useRef("en-US");
  const lastPartialRef = useRef("");
  const lastFinalRef = useRef({ text: "", at: 0 });
  const engineRef = useRef(null);
  const onRefiningRef = useRef(onRefining);
  // The server sends a checked text for each sentence; the live one is only
  // a preview.
  const refineRef = useRef(false);
  // Why the last start() failed, so the composer can say what is wrong
  // (blocked, in use, no microphone, speech service down) instead of always
  // "allow microphone access". A microphone problem outranks the rest.
  const startErrorRef = useRef(null);
  const noteStartError = (error) => {
    if (!error || isMediaAccessProblem(startErrorRef.current)) return;
    if (!startErrorRef.current || isMediaAccessProblem(error)) startErrorRef.current = error;
  };
  const drainingRef = useRef(null);

  const allowDuringCallRef = useRef(allowDuringCall);
  allowDuringCallRef.current = allowDuringCall;
  const blockedByCall = useCallback(
    () => isCallBusy() && !allowDuringCallRef.current,
    [],
  );
  onFinalRef.current = onFinal;
  onInterimRef.current = onInterim;
  onRefiningRef.current = onRefining;

  /** True when finals come from the accurate server pass, not drafts. */
  const awaitingRefinedFinal = () =>
    engineRef.current === "deepgram" && refineRef.current;

  useEffect(() => {
    setBrowserEnglishSupported(Boolean(SpeechRecognitionCtor()));
    setDeepgramSupported(canUseDeepgram());
  }, []);

  const emitFinal = useCallback((text) => {
    const next = mergeTranscriptChunk("", text);
    if (!next) return;
    const now = Date.now();
    const prev = lastFinalRef.current;
    if (prev.text && now - prev.at < 3500) {
      if (next.toLowerCase() === prev.text.toLowerCase()) return;
      const merged = mergeTranscriptChunk(prev.text, next);
      if (merged.toLowerCase() === prev.text.toLowerCase()) return;
    }
    lastFinalRef.current = { text: next, at: now };
    lastPartialRef.current = "";
    onFinalRef.current?.(next, { refined: refineRef.current });
  }, []);
  const startBrowserRef = useRef(null);
  const startDeepgramRef = useRef(null);
  const ownerTokenRef = useRef({});
  const healthTimerRef = useRef(null);
  const reviveRef = useRef({ count: 0, at: 0, busy: false });

  const haltBrowserRec = useCallback(() => {
    const rec = recRef.current;
    recRef.current = null;
    if (!rec) return;
    try {
      rec.onstart = null;
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
    } catch {
      /* ignore */
    }
    try {
      rec.abort?.();
    } catch {
      try {
        rec.stop?.();
      } catch {
        /* ignore */
      }
    }
  }, []);

  const stopBrowser = useCallback(() => {
    wantListenRef.current = false;
    haltBrowserRec();
  }, [haltBrowserRec]);

  const stopDeepgramHardware = useCallback(() => {
    if (healthTimerRef.current) {
      clearInterval(healthTimerRef.current);
      healthTimerRef.current = null;
    }
    try {
      audioProcessorRef.current?.disconnect();
    } catch {
      /* ignore */
    }
    try {
      audioSourceRef.current?.disconnect();
    } catch {
      /* ignore */
    }
    try {
      audioGainRef.current?.disconnect();
    } catch {
      /* ignore */
    }
    audioProcessorRef.current = null;
    audioSourceRef.current = null;
    audioGainRef.current = null;
    const audioContext = audioContextRef.current;
    audioContextRef.current = null;
    if (audioContext && audioContext.state !== "closed") {
      audioContext.close().catch(() => {});
    }
    try {
      if (mediaRecorderRef.current?.state !== "inactive") {
        mediaRecorderRef.current?.stop?.();
      }
    } catch {
      /* ignore */
    }
    mediaRecorderRef.current = null;
    mediaStreamRef.current?.getTracks?.().forEach((track) => {
      try {
        track.stop();
      } catch {
        /* ignore */
      }
    });
    mediaStreamRef.current = null;
  }, []);

  const closeSocket = useCallback(() => {
    if (!wsRef.current) return;
    try {
      wsRef.current.close();
    } catch {
      /* ignore */
    }
    wsRef.current = null;
  }, []);

  const stop = useCallback(() => {
    sessionRef.current += 1;
    if (activeListener?.token === ownerTokenRef.current) activeListener = null;
    const ws = wsRef.current;
    const drain =
      wantListenRef.current &&
      engineRef.current === "deepgram" &&
      refineRef.current &&
      ws?.readyState === WebSocket.OPEN;
    wantListenRef.current = false;
    if (ws?.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify({ type: "stop" }));
      } catch {
        /* ignore */
      }
    }
    stopBrowser();
    stopDeepgramHardware();
    if (drain) {
      // Mic is already off; only wait for the corrected transcript.
      wsRef.current = null;
      ws.onclose = null;
      ws.onerror = null;
      const finish = () => {
        if (drainingRef.current?.ws !== ws) return;
        clearTimeout(drainingRef.current.timer);
        drainingRef.current = null;
        try {
          ws.close();
        } catch {
          /* ignore */
        }
      };
      drainingRef.current = {
        ws,
        finish,
        timer: setTimeout(finish, REFINED_FINAL_WAIT_MS),
      };
    } else {
      closeSocket();
    }
    engineRef.current = null;
    lastPartialRef.current = "";
    setListening(false);
  }, [closeSocket, stopBrowser, stopDeepgramHardware]);

  const startBrowser = useCallback(
    (langCode = "en-US") =>
      new Promise((resolve, reject) => {
        const Ctor = SpeechRecognitionCtor();
        if (!Ctor) {
          reject(new Error("no-speech-recognition"));
          return;
        }
        if (blockedByCall()) {
          reject(new Error("call-in-progress"));
          return;
        }
        haltBrowserRec();
        wantListenRef.current = true;
        langRef.current = langCode;
        const rec = new Ctor();
        rec.lang = langCode;
        rec.interimResults = true;
        rec.continuous = true;
        rec.maxAlternatives = 1;
        let settled = false;
        let timer = 0;
        const finish = (error) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (error) {
            haltBrowserRec();
            reject(error);
            return;
          }
          engineRef.current = "browser";
          setListening(true);
          resolve(true);
        };
        timer = setTimeout(() => {
          finish(new Error("speech-start-timeout"));
        }, 4000);
        rec.onstart = () => finish(null);
        rec.onresult = (event) => {
          if (!wantListenRef.current) return;
          let interimText = "";
          let finalText = "";
          for (let i = event.resultIndex; i < event.results.length; i += 1) {
            const piece = event.results[i][0]?.transcript || "";
            if (event.results[i].isFinal) finalText += piece;
            else interimText += piece;
          }
          if (interimText) onInterimRef.current?.(interimText);
          if (finalText) emitFinal(finalText.trim());
        };
        rec.onerror = (event) => {
          const err = String(event?.error || "").trim();
          if (!err || err === "no-speech" || err === "aborted") {
            return;
          }
          if (!settled && START_ERRORS.has(err)) {
            finish(new Error(err));
            return;
          }
          if (
            (err === "language-not-supported" || err === "service-not-allowed") &&
            canUseDeepgram() &&
            startDeepgramRef.current
          ) {
            haltBrowserRec();
            startDeepgramRef.current(toDeepgramLang(langCode)).catch(() => {
              wantListenRef.current = false;
              setListening(false);
            });
            return;
          }
          if (err === "not-allowed" || err === "audio-capture") {
            wantListenRef.current = false;
            setListening(false);
          }
        };
        rec.onend = () => {
          if (recRef.current !== rec) return;
          if (wantListenRef.current) {
            window.setTimeout(() => {
              if (!wantListenRef.current || recRef.current !== rec) return;
              try {
                rec.start();
                setListening(true);
              } catch {
                wantListenRef.current = false;
                setListening(false);
                recRef.current = null;
              }
            }, 60);
            return;
          }
          wantListenRef.current = false;
          setListening(false);
          recRef.current = null;
        };
        recRef.current = rec;
        try {
          rec.start();
        } catch (error) {
          finish(
            error instanceof Error
              ? error
              : new Error(String(error || "speech-start-failed")),
          );
        }
      }),
    [blockedByCall, emitFinal, haltBrowserRec],
  );

  startBrowserRef.current = startBrowser;

  const handleSocketMessage = useCallback((event) => {
    // Only the socket still draining its last final counts as draining; a
    // new session's socket must not be mistaken for it.
    const draining =
      drainingRef.current && event?.target === drainingRef.current.ws
        ? drainingRef.current
        : null;
    if (!wantListenRef.current && !draining) return;
    let payload;
    try {
      payload = JSON.parse(event.data);
    } catch {
      return;
    }
    if (payload.type === "ready") {
      refineRef.current = payload.refine === true;
      return;
    }
    if (payload.type === "status") {
      if (payload.message === "refining") onRefiningRef.current?.(true);
      return;
    }
    if (payload.type === "final") onRefiningRef.current?.(false);
    if (draining && payload.type !== "final") return;
    if (draining && payload.type === "final") {
      const text = String(payload.text || "").trim();
      if (text) emitFinal(text);
      // Earlier sentences may still be finishing; "done" marks the last one.
      if (payload.done) draining.finish();
      return;
    }
    if (payload.type === "error") {
      console.warn("[speech]", payload.message || "Speech recognition failed");
      const lang = browserFallbackLang(langRef.current);
      if (lang && SpeechRecognitionCtor() && engineRef.current === "deepgram") {
        stopDeepgramHardware();
        closeSocket();
        startBrowserRef.current?.(lang)?.catch(() => {});
      }
      return;
    }
    if (payload.type === "partial") {
      const partial = String(payload.text || "").trim();
      if (partial) {
        lastPartialRef.current = partial;
        // Only a preview; the real final arrives when the sentence ends.
        if (payload.isFinal && !awaitingRefinedFinal()) {
          emitFinal(partial);
        } else {
          onInterimRef.current?.(partial, {
            awaitingFinal: awaitingRefinedFinal(),
          });
        }
      }
      return;
    }
    if (payload.type === "final" || payload.type === "utterance-end") {
      // Nothing was said: never fall back to the rough live text.
      if (payload.empty || (refineRef.current && !payload.text)) {
        lastPartialRef.current = "";
        return;
      }
      const finalText = String(
        payload.text || lastPartialRef.current || "",
      ).trim();
      lastPartialRef.current = "";
      if (finalText) emitFinal(finalText);
    }
  }, [closeSocket, emitFinal, stopDeepgramHardware]);

  /**
   * The microphone stopped under us (iPhone Safari mutes or ends the track
   * when something else captures, or after an interruption): open it again.
   */
  const reviveDeepgram = useCallback(
    async (language, session) => {
      const state = reviveRef.current;
      if (state.busy) return;
      if (
        !wantListenRef.current ||
        sessionRef.current !== session ||
        engineRef.current !== "deepgram"
      )
        return;
      const now = Date.now();
      if (now - state.at > MIC_REVIVE_WINDOW_MS) state.count = 0;
      if (state.count >= MAX_MIC_REVIVALS) {
        stop();
        return;
      }
      state.count += 1;
      state.at = now;
      state.busy = true;
      const ws = wsRef.current;
      if (ws) {
        ws.onclose = null;
        ws.onerror = null;
      }
      stopDeepgramHardware();
      closeSocket();
      try {
        const ok = await startDeepgramRef.current(language, session);
        if (!ok && sessionRef.current === session) stop();
      } catch {
        if (sessionRef.current === session) stop();
      } finally {
        state.busy = false;
      }
    },
    [closeSocket, stop, stopDeepgramHardware],
  );

  const watchMicHealth = useCallback(
    ({ stream, micTrack, session, language, hasPcm, heardAt }) => {
      if (healthTimerRef.current) clearInterval(healthTimerRef.current);
      const mine = () =>
        wantListenRef.current &&
        sessionRef.current === session &&
        mediaStreamRef.current === stream;
      micTrack?.addEventListener?.("ended", () => {
        if (mine()) reviveDeepgram(language, session);
      });
      let troubleSince = 0;
      healthTimerRef.current = setInterval(() => {
        if (!mine()) return;
        // A hidden tab is throttled by the browser; judge it when it is back.
        if (typeof document !== "undefined" && document.hidden) {
          troubleSince = 0;
          return;
        }
        const context = audioContextRef.current;
        const ended = micTrack?.readyState === "ended";
        const muted = micTrack?.muted === true;
        const paused = hasPcm && !!context && context.state !== "running";
        const silent = hasPcm && Date.now() - heardAt() > MIC_STALL_MS;
        if (paused) {
          try {
            context.resume?.()?.catch?.(() => {});
          } catch {
            /* ignore */
          }
        }
        if (!ended && !muted && !paused && !silent) {
          troubleSince = 0;
          return;
        }
        if (!troubleSince) troubleSince = Date.now();
        if (ended || Date.now() - troubleSince >= MIC_TROUBLE_MS) {
          troubleSince = 0;
          reviveDeepgram(language, session);
        }
      }, MIC_HEALTH_TICK_MS);
    },
    [reviveDeepgram],
  );

  const startDeepgram = useCallback(
    async (language, session = sessionRef.current) => {
      if (blockedByCall()) throw new Error("call-in-progress");
      refineRef.current = false;
      const socketUrls = speechSocketUrls();
      // Connect and open the mic at the same time; capture starts as soon as
      // the mic is ready, and audio is held until the socket is open so the
      // first words after the tap are never lost.
      const wsPromise = (async () => {
        let lastError = null;
        for (const socketUrl of socketUrls) {
          try {
            return await openSpeechSocket(socketUrl, handleSocketMessage);
          } catch (error) {
            lastError = error;
          }
        }
        throw lastError || new Error("Unable to connect to speech server");
      })();
      wsPromise.catch(() => {});

      let stream = null;
      try {
        stream = await requestMicStream();
        // Stopped while the mic was opening.
        if (sessionRef.current !== session) {
          stopTracks(stream);
          throw new Error("stopped");
        }
        // A call started while the mic was opening.
        if (blockedByCall()) {
          stopTracks(stream);
          throw new Error("call-in-progress");
        }
      } catch (error) {
        wsPromise.then((socket) => socket?.close()).catch(() => {});
        throw error;
      }
      mediaStreamRef.current = stream;
      wantListenRef.current = true;
      const micTrack =
        stream.getAudioTracks?.()[0] || stream.getTracks?.()[0] || null;
      let lastAudioAt = Date.now();

      const earlyChunks = [];
      let earlyBytes = 0;
      const MAX_EARLY_BYTES = TARGET_SAMPLE_RATE * 2 * 15;
      let pcmReady = false;
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        let audioContext;
        try {
          audioContext = new AudioCtx({ sampleRate: TARGET_SAMPLE_RATE });
        } catch {
          audioContext = new AudioCtx();
        }
        if (audioContext.state === "suspended") await audioContext.resume();
        const source = audioContext.createMediaStreamSource(stream);
        const processor = audioContext.createScriptProcessor(
          PCM_PROCESSOR_BUFFER_SIZE,
          1,
          1,
        );
        const silence = audioContext.createGain();
        silence.gain.value = 0;
        processor.onaudioprocess = (audioEvent) => {
          lastAudioAt = Date.now();
          if (!wantListenRef.current) return;
          const input = audioEvent.inputBuffer.getChannelData(0);
          const pcm = floatTo16BitPcm(
            downsampleTo16k(input, audioContext.sampleRate),
          );
          const socket = wsRef.current;
          if (socket && socket.readyState === WebSocket.OPEN) {
            socket.send(pcm);
          } else if (earlyBytes < MAX_EARLY_BYTES) {
            earlyChunks.push(pcm);
            earlyBytes += pcm.byteLength || 0;
          }
        };
        source.connect(processor);
        processor.connect(silence);
        silence.connect(audioContext.destination);
        audioContextRef.current = audioContext;
        audioSourceRef.current = source;
        audioProcessorRef.current = processor;
        audioGainRef.current = silence;
        pcmReady = true;
        // The mic is live now; show it straight away.
        setListening(true);
      } catch {
        pcmReady = false;
      }

      let ws = null;
      try {
        ws = await wsPromise;
      } catch (error) {
        wantListenRef.current = false;
        stopDeepgramHardware();
        stopTracks(stream);
        setListening(false);
        throw error;
      }
      if (!wantListenRef.current) {
        // Stopped while connecting.
        try {
          ws.close();
        } catch {
          /* ignore */
        }
        return false;
      }

      ws.onerror = () => {
        const fallbackLang = browserFallbackLang(langRef.current);
        if (wantListenRef.current && fallbackLang && SpeechRecognitionCtor()) {
          stopDeepgramHardware();
          closeSocket();
          startBrowserRef.current?.(fallbackLang)?.catch(() => {});
          return;
        }
        stop();
      };
      ws.onclose = () => {
        wsRef.current = null;
        if (!wantListenRef.current || engineRef.current !== "deepgram") return;
        const fallbackLang = browserFallbackLang(langRef.current);
        if (fallbackLang && SpeechRecognitionCtor()) {
          stopDeepgramHardware();
          startBrowserRef.current?.(fallbackLang)?.catch(() => {});
          return;
        }
        stop();
      };

      let mimeType = "audio/l16";
      let encoding = "linear16";
      if (!pcmReady) {
        mimeType = pickRecorderMime() || "audio/webm";
        encoding = "";
        const recorder = new MediaRecorder(
          stream,
          mimeType ? { mimeType } : undefined,
        );
        recorder.addEventListener("dataavailable", async (ev) => {
          if (!ev.data?.size || !wsRef.current) return;
          try {
            const audioBuffer = await ev.data.arrayBuffer();
            if (wsRef.current.readyState === WebSocket.OPEN) {
              wsRef.current.send(audioBuffer);
            }
          } catch {
            /* ignore */
          }
        });
        mediaRecorderRef.current = recorder;
      }

      ws.send(
        JSON.stringify({
          type: "start",
          language,
          hint: store.getState()?.setting?.language === "bn" ? "bn" : "en",
          mimeType,
          encoding,
          sampleRate: TARGET_SAMPLE_RATE,
          chunkDurationMs: AUDIO_TIMESLICE_MS,
        }),
      );
      // Audio captured while connecting goes first, in order.
      earlyChunks.splice(0).forEach((chunk) => ws.send(chunk));
      wsRef.current = ws;
      if (mediaRecorderRef.current) {
        mediaRecorderRef.current.start(AUDIO_TIMESLICE_MS);
      }
      engineRef.current = "deepgram";
      setListening(true);
      watchMicHealth({
        stream,
        micTrack,
        session,
        language,
        hasPcm: pcmReady,
        heardAt: () => lastAudioAt,
      });
      return true;
    },
    [
      blockedByCall,
      closeSocket,
      handleSocketMessage,
      stop,
      stopDeepgramHardware,
      watchMicHealth,
    ],
  );

  startDeepgramRef.current = startDeepgram;

  const start = useCallback(
    async (langCode) => {
      // The call owns the microphone: a second capture can silence it.
      if (blockedByCall()) {
        stop();
        return false;
      }
      // Never beside the walkie-talkie (as in the app): a second capture
      // silences its microphone on iPhone, and the friend's voice would be
      // typed.
      if (isWalkieActive()) {
        stop();
        return false;
      }
      startErrorRef.current = null;
      try {
        stop();
        const session = sessionRef.current;
        // Whoever was listening before (the agent's pill, voice typing in a
        // chat) lets go: two captures at once silence each other on iPhone.
        const other = activeListener;
        if (other && other.token !== ownerTokenRef.current) {
          try {
            other.stop();
          } catch {
            /* ignore */
          }
        }
        activeListener = { token: ownerTokenRef.current, stop };
        reviveRef.current = { count: 0, at: 0, busy: false };
        lastPartialRef.current = "";
        const requested = String(
          langCode ||
            (store.getState()?.setting?.language === "bn" ? "bn-BD" : "en-US"),
        );
        langRef.current = requested;
        if (requested.toLowerCase() === "auto") {
          if (!canUseDeepgram()) {
            throw new Error("auto-language-detection-unavailable");
          }
          await startDeepgram("multi", session);
          return true;
        }
        const isBangla = requested.toLowerCase().startsWith("bn");
        const browserLangs = isBangla
          ? requested.toLowerCase().startsWith("bn-in")
            ? ["bn-IN", "bn-BD"]
            : ["bn-BD", "bn-IN"]
          : ["en-US"];

        const tryBrowser = async () => {
          if (!SpeechRecognitionCtor()) return false;
          for (const lang of browserLangs) {
            try {
              await startBrowser(lang);
              return true;
            } catch (error) {
              console.warn(
                `Browser speech recognition failed (${lang}):`,
                error,
              );
              noteStartError(error);
            }
          }
          return false;
        };

        // Browser recognition is the lowest-latency path for English. Bangla
        // uses the speech server first, which opens its connection and the
        // microphone at the same time.
        if (isBangla && canUseDeepgram()) {
          try {
            await startDeepgram("bn", session);
            return true;
          } catch (error) {
            if (sessionRef.current !== session) return false;
            console.warn("Speech server failed:", error);
            noteStartError(error);
          }
        }

        if (await tryBrowser()) return true;
        if (sessionRef.current !== session) return false;

        if (canUseDeepgram()) {
          try {
            await startDeepgram(toDeepgramLang(requested), session);
            return true;
          } catch (error) {
            console.warn("Deepgram speech recognition failed:", error);
            noteStartError(error);
          }
        }

        if (activeListener?.token === ownerTokenRef.current) activeListener = null;
        return false;
      } catch (error) {
        // Stopped by the user while starting: not a failure to report.
        if (error?.message === "stopped") return false;
        console.error("Live transcription failed:", error);
        noteStartError(error);
        try {
          stop();
        } catch {
          /* ignore */
        }
        return false;
      }
    },
    [blockedByCall, startBrowser, startDeepgram, stop],
  );

  useEffect(() => () => stop(), [stop]);

  const getStartError = useCallback(() => startErrorRef.current, []);

  // A call started: give the microphone up straight away.
  useEffect(() => {
    if (allowDuringCall) return undefined;
    return onCallBusyChange((busy) => {
      if (busy && (wantListenRef.current || recRef.current || mediaStreamRef.current)) {
        stop();
      }
    });
  }, [allowDuringCall, stop]);

  return {
    listening,
    start,
    stop,
    browserEnglishSupported,
    deepgramSupported,
    supported: browserEnglishSupported || deepgramSupported,
    /** Why the last start() returned false (null if it did not fail). */
    getStartError,
  };
}
