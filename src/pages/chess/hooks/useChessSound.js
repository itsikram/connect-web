import { useCallback, useEffect, useRef, useState } from "react";
import { getAudioContext, resumeAudioFromGesture, unlockAudio } from "../../../utils/audioUnlock";
import { renderSound } from "../lib/sounds";

const STORE_KEY = "chess_sounds"; // "0" when the player switched them off

const buffers = new Map();
const bufferFor = (context, name) => {
  const key = `${name}:${context.sampleRate}`;
  let buffer = buffers.get(key);
  if (!buffer) {
    const samples = renderSound(name, context.sampleRate || 44100);
    buffer = context.createBuffer(1, samples.length, context.sampleRate || 44100);
    buffer.getChannelData(0).set(samples);
    buffers.set(key, buffer);
  }
  return buffer;
};

const readChoice = () => {
  try {
    return localStorage.getItem(STORE_KEY) !== "0";
  } catch (_e) {
    return true;
  }
};

/** Sounds for the chess page, with a switch that is remembered. */
export const useChessSound = () => {
  const [enabled, setEnabled] = useState(readChoice);
  const enabledRef = useRef(enabled);

  // Phones silence web audio until a touch, and again after the page was away.
  useEffect(() => {
    unlockAudio().catch(() => {});
    const resume = () => {
      if (document.visibilityState !== "hidden") resumeAudioFromGesture();
    };
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("pageshow", resume);
    window.addEventListener("focus", resume);
    return () => {
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("pageshow", resume);
      window.removeEventListener("focus", resume);
    };
  }, []);

  const play = useCallback((name) => {
    if (!enabledRef.current) return;
    const context = resumeAudioFromGesture() || getAudioContext();
    if (!context || context.state !== "running") return;
    try {
      const source = context.createBufferSource();
      source.buffer = bufferFor(context, name);
      // Wood never sounds exactly the same twice.
      if (name === "move" || name === "capture") source.playbackRate.value = 0.97 + Math.random() * 0.06;
      source.connect(context.destination);
      source.start(0);
    } catch (_e) {
      // A game without sound is still a game.
    }
  }, []);

  const toggle = useCallback(() => {
    const next = !enabledRef.current;
    enabledRef.current = next;
    setEnabled(next);
    try {
      localStorage.setItem(STORE_KEY, next ? "1" : "0");
    } catch (_e) {}
    if (next) play("click");
  }, [play]);

  return { enabled, toggle, play };
};
