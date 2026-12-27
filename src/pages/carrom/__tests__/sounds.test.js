import { act, renderHook } from "@testing-library/react";
import { renderSound as samplesOf, SOUND_NAMES } from "../lib/sounds";
import { useCarromSound } from "../hooks/useCarromSound";
import { useChessSound } from "../../chess/hooks/useChessSound";

let mockContext;
jest.mock("../../../utils/audioUnlock", () => ({
  unlockAudio: () => Promise.resolve(),
  resumeAudioFromGesture: () => mockContext,
  getAudioContext: () => mockContext,
}));

const RATE = 44100;
const NAMES = ["strike", "hit", "wall", "pocket", "queen", "foul", "turn", "start", "win", "lose", "offer", "click", "error"];
const peakOf = (samples) => samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
const lengthOf = (name) => samplesOf(name, RATE).length / RATE;
/** The pitch most of it has, in Hz: how fast it changes for how strong it is. */
const brightness = (name) => {
  const samples = samplesOf(name, RATE);
  let change = 0;
  let strength = 0;
  for (let i = 1; i < samples.length; i += 1) {
    change += (samples[i] - samples[i - 1]) ** 2;
    strength += samples[i] ** 2;
  }
  return (Math.sqrt(change / strength) * RATE) / (2 * Math.PI);
};

/** An AudioContext that remembers what was started, and how loud. */
const makeContext = () => {
  const played = [];
  const destination = {};
  return {
    state: "running",
    sampleRate: 22050,
    destination,
    played,
    createBuffer: (_channels, length) => ({ length, data: new Float32Array(length), getChannelData() { return this.data; } }),
    createGain: () => ({ gain: { value: 1 }, connect(to) { this.to = to; } }),
    createBufferSource: () => ({
      playbackRate: { value: 1 },
      connect(to) { this.to = to; },
      start() {
        const direct = this.to === destination;
        if (direct || this.to.to === destination) played.push({ buffer: this.buffer, rate: this.playbackRate.value, volume: direct ? 1 : this.to.gain.value });
      },
    }),
  };
};

beforeEach(() => {
  mockContext = makeContext();
  localStorage.clear();
});

test("has every sound of the design, none of them clipped, off centre or cut off", () => {
  expect([...SOUND_NAMES].sort()).toEqual([...NAMES].sort());
  NAMES.forEach((name) => {
    const samples = samplesOf(name, RATE);
    expect(samples.every(Number.isFinite)).toBe(true);
    expect(peakOf(samples)).toBeGreaterThan(0.1);
    expect(peakOf(samples)).toBeLessThan(0.98);
    expect(Math.abs(samples.reduce((sum, value) => sum + value, 0) / samples.length)).toBeLessThan(0.001);
    expect(Math.abs(samples[0])).toBeLessThan(0.01);
    expect(peakOf(samples.slice(-20))).toBeLessThan(0.01);
  });
});

test("a sound is the same every time", () => {
  ["hit", "pocket"].forEach((name) => {
    const again = samplesOf(name, RATE);
    expect(samplesOf(name, RATE).every((value, i) => value === again[i])).toBe(true);
  });
});

test("the touches are short, a hit is bright, the finger and the rail are not", () => {
  expect(lengthOf("hit")).toBeGreaterThanOrEqual(0.04);
  expect(lengthOf("hit")).toBeLessThanOrEqual(0.07);
  expect(lengthOf("wall")).toBeLessThanOrEqual(0.1);
  expect(lengthOf("strike")).toBeLessThanOrEqual(0.2);
  expect(lengthOf("pocket")).toBeCloseTo(0.25, 1);
  expect(brightness("hit")).toBeGreaterThan(2000);
  expect(brightness("wall")).toBeLessThan(700);
  expect(brightness("strike")).toBeLessThan(brightness("hit") / 2);
  expect(peakOf(samplesOf("turn"))).toBeLessThan(0.3 * peakOf(samplesOf("hit")));
});

test("twelve hits on top of each other do not clip", () => {
  const hit = samplesOf("hit", RATE);
  const speeds = [3400, 900, 700, 1300, 420, 650, 300, 1500, 220, 500, 180, 90];
  // 26 ms is the nearest tableFeed lets two of them come.
  [26, 9].forEach((gap) => {
    const mix = new Float32Array(RATE);
    speeds.forEach((speed, n) => {
      const from = Math.floor((n * gap * RATE) / 1000);
      hit.forEach((value, i) => {
        mix[from + i] += value * Math.min(1, 0.12 + speed / 2600);
      });
    });
    expect(peakOf(mix)).toBeLessThan(0.98);
  });
});

test("the same sound can overlap itself, each with its own volume and pitch", () => {
  const { result } = renderHook(() => useCarromSound());
  for (let i = 0; i < 12; i += 1) result.current.play("hit", { volume: 0.25 });
  result.current.play("wall", { volume: 3 });
  result.current.play("pocket");
  const { played } = mockContext;
  const hits = played.slice(0, 12);
  expect(new Set(hits.map((sound) => sound.buffer)).size).toBe(1);
  expect(hits.every((sound) => sound.volume === 0.25)).toBe(true);
  expect(hits.every((sound) => Math.abs(sound.rate - 1) <= 0.07)).toBe(true);
  expect(new Set(hits.map((sound) => sound.rate)).size).toBeGreaterThan(6);
  expect(played[12].volume).toBe(1);
  expect(played[13]).toMatchObject({ rate: 1, volume: 1 });
});

test("switched off it is silent, and stays off next time, apart from chess", () => {
  const { result, unmount } = renderHook(() => useCarromSound());
  act(() => result.current.toggle());
  expect(result.current.enabled).toBe(false);
  result.current.play("strike");
  expect(mockContext.played).toHaveLength(0);
  unmount();

  const { result: chess } = renderHook(() => useChessSound());
  expect(chess.current.enabled).toBe(true);
  chess.current.play("move");
  expect(mockContext.played).toHaveLength(1);

  const { result: again } = renderHook(() => useCarromSound());
  expect(again.current.enabled).toBe(false);
  act(() => again.current.toggle());
  expect(mockContext.played).toHaveLength(2); // it says so with a click
});

test("no sound on this device: the game goes on", () => {
  mockContext = null;
  const { result } = renderHook(() => useCarromSound());
  expect(() => result.current.play("hit", { volume: 0.5 })).not.toThrow();
});
