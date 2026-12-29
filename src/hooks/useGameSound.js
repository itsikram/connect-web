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

const limiters = new WeakMap();
/** Where the sounds of a busy table meet: a limiter, so a hard break never crackles. */
const limiterOf = (context) => {
  if (!context.createDynamicsCompressor) return context.destination;
  let limiter = limiters.get(context);
  if (!limiter) {
    limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -4;
    limiter.knee.value = 3;
    limiter.ratio.value = 14;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.14;
    limiter.connect(context.destination);
    limiters.set(context, limiter);
  }
  return limiter;
};

const readChoice = (storeKey) => {
  try {
    return localStorage.getItem(storeKey) !== "0";
  } catch (_e) {
    return true;
  }
};

const WARM_AFTER_MS = 350;
const WARM_GAP_MS = 45;

/**
 * Sounds for a game's page, with a switch that is remembered. The set stays
 * outside the component, it must not change:
 *   renderSound(name, sampleRate)   the samples of a sound (a game's lib/sounds.js)
 *   storeKey                        where the choice is kept; "0" when switched off
 *   loose                           { name: 0.03 }: that far up or down in pitch at
 *                                   random, for things that never sound the same twice
 *   voices                          { name: [more names] }: recordings that take turns
 *   ready                           names made one by one while the page is quiet, so
 *                                   the first shot doesn't have to wait for its sound
 *   busy                            true: many sounds at once, so they share a limiter
 *
 * play(name, { volume, pan }) starts a sound of its own each time, so the same
 * one can overlap itself. volume goes from 0 to 1, pan from -1 (left) to 1.
 */
export const useGameSound = (set) => {
  const [enabled, setEnabled] = useState(() => readChoice(set.storeKey));
  const enabledRef = useRef(enabled);
  const turns = useRef({});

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

  useEffect(() => {
    if (!enabled || !set.ready) return undefined;
    const waiting = [...set.ready];
    let timer = setTimeout(function next() {
      const context = getAudioContext();
      const name = waiting.shift();
      if (!context || !name) return;
      try {
        bufferFor(context, set, name);
      } catch (_e) {
        return;
      }
      timer = setTimeout(next, WARM_GAP_MS);
    }, WARM_AFTER_MS);
    return () => clearTimeout(timer);
  }, [enabled, set]);

  const play = useCallback(
    (name, { volume = 1, pan = 0 } = {}) => {
      if (!enabledRef.current) return;
      const context = resumeAudioFromGesture() || getAudioContext();
      if (!context || context.state !== "running") return;
      try {
        const more = set.voices?.[name];
        const turn = (turns.current[name] || 0) % ((more?.length || 0) + 1);
        turns.current[name] = turn + 1;
        const source = context.createBufferSource();
        source.buffer = bufferFor(context, set, turn ? more[turn - 1] : name);
        const loose = set.loose?.[name];
        if (loose) source.playbackRate.value = 1 + (Math.random() * 2 - 1) * loose;
        let last = source;
        const then = (node) => {
          last.connect(node);
          last = node;
        };
        if (volume < 1) {
          const quieter = context.createGain();
          quieter.gain.value = Math.max(0, volume);
          then(quieter);
        }
        if (pan && context.createStereoPanner) {
          const side = context.createStereoPanner();
          side.pan.value = Math.max(-1, Math.min(1, pan));
          then(side);
        }
        last.connect(set.busy ? limiterOf(context) : context.destination);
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
