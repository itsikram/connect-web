import { useCallback, useEffect, useRef, useState } from "react";
import {
  agentSpeechCancelled,
  agentSpeechEnded,
  agentSpeechStarted,
} from "../components/modal/AIAgentModal/agentEcho";
import { isCallBusy, onCallBusyChange } from "../utils/callSession";

const hasBangla = (text) => /[\u0980-\u09FF]/.test(String(text || ""));

const SENTENCE_RE = /[.!?।…]+(?:["')\]]+)?(?:\s+|$)/g;

export const stripForSpeech = (text = "") =>
  String(text || "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_#`>~]+/g, " ")
    .replace(/[🤖✅❌⚠️ℹ️]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const takeSpeakable = (buffer) => {
  const pieces = [];
  let last = 0;
  const re = new RegExp(SENTENCE_RE.source, "g");
  let match = re.exec(buffer);
  while (match) {
    const end = match.index + match[0].length;
    const piece = buffer.slice(last, end).trim();
    if (piece) pieces.push(piece);
    last = end;
    match = re.exec(buffer);
  }
  let rest = buffer.slice(last);
  const words = rest.trim().split(/\s+/).filter(Boolean);
  const banglaChars = (rest.match(/[\u0980-\u09FF]/g) || []).length;
  const ready = words.length >= 2 || banglaChars >= 4;
  if (!pieces.length && ready) {
    const comma = rest.search(/[,;:،]\s+/);
    if (comma >= 4) {
      pieces.push(rest.slice(0, comma + 1).trim());
      rest = rest.slice(comma + 1);
    } else if (words.length >= 2) {
      const take = Math.min(words.length, 3);
      const head = words.slice(0, take).join(" ");
      const at = rest.indexOf(head);
      pieces.push(head);
      rest = at >= 0 ? rest.slice(at + head.length) : "";
    } else {
      pieces.push(rest.trim());
      rest = "";
    }
  }
  return { pieces, rest };
};

const pickVoice = (lang) => {
  if (typeof window === "undefined" || !window.speechSynthesis) return null;
  const voices = window.speechSynthesis.getVoices() || [];
  const prefix = String(lang || "en")
    .split("-")[0]
    .toLowerCase();
  const ranked = voices
    .filter((voice) => String(voice.lang || "").toLowerCase().startsWith(prefix))
    .sort((a, b) => {
      const score = (voice) => {
        const label = `${voice.name} ${voice.lang}`.toLowerCase();
        if (/natural|neural|premium|enhanced|online|google/.test(label)) return 0;
        if (/microsoft/.test(label)) return 1;
        if (voice.localService) return 3;
        return 2;
      };
      return score(a) - score(b);
    });
  return ranked[0] || null;
};

const speechLanguageFor = (text, langHint = "") => {
  const hint = String(langHint || "").toLowerCase();
  if (hint === "bn" || hint === "banglish" || hint.startsWith("bn")) {
    return "bn-BD";
  }
  return hasBangla(text) ? "bn-BD" : "en-US";
};

const utteranceTimeoutMs = (text = "") =>
  Math.min(18000, 900 + String(text).length * 70);

export default function useAgentSpeech() {
  const [speaking, setSpeaking] = useState(false);
  const [supported] = useState(
    () => typeof window !== "undefined" && "speechSynthesis" in window,
  );
  const generationRef = useRef(0);
  const streamIdRef = useRef(null);
  const spokenLenRef = useRef(0);
  const restRef = useRef("");
  const pendingRef = useRef(0);
  const onIdleRef = useRef(null);
  const lastSpeakAtRef = useRef(0);
  // Utterances the agent queued that have not ended yet. speechSynthesis is
  // shared with the rest of the app ("speak message", voice help, the recovery
  // coach), so the agent only cancels or resumes it while one of its own
  // utterances is queued or playing.
  const ownUtterancesRef = useRef(new Set());
  const timersRef = useRef(new Set());

  const ownsSynth = useCallback(() => ownUtterancesRef.current.size > 0, []);

  /** Cancels the browser's speech only when the agent started it. */
  const cancelOwnSpeech = useCallback(() => {
    if (!ownUtterancesRef.current.size) return;
    ownUtterancesRef.current.clear();
    try {
      window.speechSynthesis.cancel();
    } catch {
      /* ignore */
    }
  }, []);

  const later = useCallback((fn, ms) => {
    const timer = setTimeout(() => {
      timersRef.current.delete(timer);
      fn();
    }, ms);
    timersRef.current.add(timer);
    return timer;
  }, []);

  const markIdleIfDone = useCallback(() => {
    if (pendingRef.current > 0) return;
    setSpeaking(false);
    const onIdle = onIdleRef.current;
    onIdleRef.current = null;
    onIdle?.();
  }, []);

  const forceIdle = useCallback(() => {
    agentSpeechCancelled();
    pendingRef.current = 0;
    onIdleRef.current = null;
    setSpeaking(false);
  }, []);

  useEffect(() => {
    if (!supported) return undefined;
    const warm = () => window.speechSynthesis.getVoices();
    warm();
    window.speechSynthesis.addEventListener("voiceschanged", warm);
    const timers = timersRef.current;
    const ownUtterances = ownUtterancesRef.current;
    const keepAlive = setInterval(() => {
      const synth = window.speechSynthesis;
      const browserIdle = !synth.speaking && !synth.pending;
      // Nothing is playing, so none of it is the agent's any more (some
      // browsers never fire "end" for a cancelled utterance).
      if (browserIdle && Date.now() - lastSpeakAtRef.current > 1500) {
        ownUtterancesRef.current.clear();
      }
      // Chrome pauses long speech; resume only the agent's own.
      if (synth.speaking && synth.paused && ownsSynth()) synth.resume();
      if (pendingRef.current <= 0) return;
      const idleFor = Date.now() - lastSpeakAtRef.current;
      if (idleFor < 3000) return;
      if (idleFor > 14000 || browserIdle) {
        pendingRef.current = 0;
        if (idleFor > 14000) cancelOwnSpeech();
        markIdleIfDone();
      }
    }, 1200);
    return () => {
      window.speechSynthesis.removeEventListener("voiceschanged", warm);
      clearInterval(keepAlive);
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
      generationRef.current += 1;
      pendingRef.current = 0;
      // Settle a pending speak() promise; its timer was just cleared.
      const onIdle = onIdleRef.current;
      onIdleRef.current = null;
      onIdle?.();
      // Stop the agent's voice when it closes, but never another feature's.
      if (ownUtterances.size) agentSpeechCancelled();
      cancelOwnSpeech();
    };
  }, [cancelOwnSpeech, markIdleIfDone, ownsSynth, supported]);

  const enqueue = useCallback(
    (raw, langHint) => {
      // Never talk over a call (both sides would hear it).
      if (!supported || isCallBusy()) return;
      const text = stripForSpeech(raw).slice(0, 280);
      if (!text) return;
      const lang = speechLanguageFor(text, langHint);
      const utterance = new SpeechSynthesisUtterance(text);
      const voice = pickVoice(lang);
      // Keep Bengali as the requested language even when the device has no
      // Bengali voice; falling back to English made Bangla responses sound
      // incorrectly pronounced.
      utterance.lang = voice ? voice.lang || lang : lang;
      utterance.rate = 1.08;
      utterance.pitch = 1;
      utterance.volume = 1;
      if (voice) utterance.voice = voice;
      const generation = generationRef.current;
      pendingRef.current += 1;
      lastSpeakAtRef.current = Date.now();
      setSpeaking(true);
      ownUtterancesRef.current.add(utterance);
      // Tracked so the mic stays closed while the agent talks and its own
      // words are never taken as a new command.
      agentSpeechStarted(text);
      let finished = false;
      let echoClosed = false;
      const finishUtterance = () => {
        // A cancel already reset the echo tracker; a late "end" from the
        // cancelled utterance must not count down a newer one.
        if (!echoClosed && generation === generationRef.current) {
          echoClosed = true;
          agentSpeechEnded();
        }
        if (finished || generation !== generationRef.current) return;
        finished = true;
        clearTimeout(watchdog);
        timersRef.current.delete(watchdog);
        pendingRef.current = Math.max(0, pendingRef.current - 1);
        markIdleIfDone();
      };
      const watchdog = later(finishUtterance, utteranceTimeoutMs(text));
      const release = () => {
        ownUtterancesRef.current.delete(utterance);
        finishUtterance();
      };
      utterance.onend = release;
      utterance.onerror = release;
      try {
        // Resume only when nothing else is talking: another feature may have
        // paused its own speech on purpose.
        if (!window.speechSynthesis.speaking) window.speechSynthesis.resume();
        window.speechSynthesis.speak(utterance);
      } catch {
        release();
      }
    },
    [later, markIdleIfDone, supported],
  );

  const cancel = useCallback(() => {
    generationRef.current += 1;
    streamIdRef.current = null;
    spokenLenRef.current = 0;
    restRef.current = "";
    pendingRef.current = 0;
    onIdleRef.current = null;
    lastSpeakAtRef.current = 0;
    agentSpeechCancelled();
    if (supported) cancelOwnSpeech();
    setSpeaking(false);
  }, [cancelOwnSpeech, supported]);

  const feed = useCallback(
    (id, fullText, langHint) => {
      if (!supported) return;
      if (streamIdRef.current !== id) {
        streamIdRef.current = id;
        spokenLenRef.current = 0;
        restRef.current = "";
      }
      const clean = stripForSpeech(fullText);
      if (clean.length <= spokenLenRef.current) return;
      const unread = `${restRef.current}${clean.slice(spokenLenRef.current)}`;
      const { pieces, rest } = takeSpeakable(unread);
      pieces.forEach((piece) => enqueue(piece, langHint));
      restRef.current = rest;
      spokenLenRef.current = clean.length;
    },
    [enqueue, supported],
  );

  const flush = useCallback(
    (id, fullText, langHint) => {
      if (!supported) return;
      if (id && streamIdRef.current !== id) {
        feed(id, fullText, langHint);
      } else if (fullText) {
        feed(id || streamIdRef.current, fullText, langHint);
      }
      const leftover = restRef.current.trim();
      restRef.current = "";
      streamIdRef.current = null;
      spokenLenRef.current = 0;
      if (leftover) enqueue(leftover, langHint);
    },
    [enqueue, feed, supported],
  );

  const speak = useCallback(
    (text, { lang, onEnd } = {}) =>
      new Promise((resolve) => {
        cancel();
        const startGeneration = generationRef.current;
        const cleaned = stripForSpeech(text);
        if (!supported || !cleaned || isCallBusy()) {
          onEnd?.();
          resolve();
          return;
        }
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          onEnd?.();
          resolve();
        };
        onIdleRef.current = finish;
        enqueue(text, lang);
        // Do not cancel normal replies on a short fixed timer. Bengali and
        // mixed-language speech can naturally take longer than 2.8 seconds.
        const ms = utteranceTimeoutMs(cleaned) + 1500;
        later(() => {
          finish();
          if (generationRef.current !== startGeneration) return;
          // Only cut off the agent's own stuck line, never speech another
          // feature started after it finished.
          cancelOwnSpeech();
          forceIdle();
        }, ms);
      }),
    [cancel, cancelOwnSpeech, enqueue, forceIdle, later, supported],
  );

  // A call started: stop talking at once.
  useEffect(
    () =>
      onCallBusyChange((busy) => {
        if (busy) cancel();
      }),
    [cancel],
  );

  return { supported, speaking, speak, feed, flush, cancel };
}
