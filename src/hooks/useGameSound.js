import { useCallback, useEffect, useRef, useState } from "react";
import { getAudioContext, resumeAudioFromGesture, unlockAudio } from "../utils/audioUnlock";

const buffers = new Map();
const bufferFor = (context, set, name) => {
  const rate = context.sampleRate || 44100;
  const key = `${set.storeKey}:${name}:${rate}`;
  let buffer = buffers.get(key);
  if (!buffer) {
    const samples = set.renderSound(name, rate);
    buffer = context.createBuffer(1, samples.length, rate);
    buffer.getChannelData(0).set(samples);
    buffers.set(key, buffer);
  }
  return buffer;
};

const readChoice = (storeKey) => {
  try {
    return localStorage.getItem(storeKey) !== "0";
  } catch (_e) {
    return true;
  }
};

/**
 * Sounds for a game's page, with a switch that is remembered. The set stays
 * outside the component, it must not change:
 *   renderSound(name, sampleRate)   the samples of a sound (a game's lib/sounds.js)
 *   storeKey                        where the choice is kept; "0" when switched off
 *   loose                           { name: 0.03 }: that far up or down in pitch at
 *                                   random, for things that never sound the same twice
 *
 * play(name, { volume }) starts a sound of its own each time, so the same one
 * can overlap itself. volume goes from 0 to 1.
 */
export const useGameSound = (set) => {
  const [enabled, setEnabled] = useState(() => readChoice(set.storeKey));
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

  const play = useCallback(
    (name, { volume = 1 } = {}) => {
      if (!enabledRef.current) return;
      const context = resumeAudioFromGesture() || getAudioContext();
      if (!context || context.state !== "running") return;
      try {
        const source = context.createBufferSource();
        source.buffer = bufferFor(context, set, name);
        const loose = set.loose?.[name];
        if (loose) source.playbackRate.value = 1 + (Math.random() * 2 - 1) * loose;
        if (volume < 1) {
          const quieter = context.createGain();
          quieter.gain.value = Math.max(0, volume);
          source.connect(quieter);
          quieter.connect(context.destination);
        } else source.connect(context.destination);
        source.start(0);
      } catch (_e) {
        // A game without sound is still a game.
      }
    },
    [set],
  );

  const toggle = useCallback(() => {
    const next = !enabledRef.current;
    enabledRef.current = next;
    setEnabled(next);
    try {
      localStorage.setItem(set.storeKey, next ? "1" : "0");
    } catch (_e) {}
    if (next) play("click");
  }, [play, set]);

  return { enabled, toggle, play };
};
